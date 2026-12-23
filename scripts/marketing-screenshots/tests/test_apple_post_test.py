import base64, copy, hashlib, hmac, io, json, tempfile, unittest, zipfile
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlparse,parse_qs
from unittest.mock import patch
from apple_post_test import *
from test_xcode_capture import Fake,U

class Memory:
    def __init__(self):self.objects={};self.key="a"*32;self.secret="b"*64
    def read(self,path,limit,optional=False):
        if optional and path not in self.objects:return None
        return self.objects[path]
    def exact(self,path,value):
        if path in self.objects:assert self.objects[path]==value
        else:self.objects[path]=value

def packet():
    return {"requestId":"11111111-1111-4111-8111-111111111111","app":"iwatch"}

def sample(record=None):
    c=Fake();r=c.config["apps"]["iwatch"][0]
    run={"row":r,"sourceRefId":U(502),"runId":U(100),"actionId":U(800),"buildNumber":123}
    return c,run

class ReceiptTests(unittest.TestCase):
    def test_one_exact_create_only_url_and_expiry(self):
        _,run=sample();path=native_path(packet()["requestId"],run["runId"])
        url,headers=presign_put(path,"a"*32,"b"*64,when=datetime(2026,12,22,10,tzinfo=timezone.utc))
        u=urlparse(url);q=parse_qs(u.query)
        self.assertEqual(u.path,path);self.assertEqual(q["X-Amz-Expires"],["7200"])
        self.assertEqual(q["X-Amz-SignedHeaders"],["content-type;host;if-none-match"])
        self.assertEqual(headers,{"Content-Type":"application/zip","If-None-Match":"*"})
        self.assertEqual(q["X-Amz-Signature"][0],presign_put(path,"a"*32,"b"*64,when=datetime(2026,12,22,10,tzinfo=timezone.utc))[0].split("X-Amz-Signature=")[1])
        self.assertNotIn("b"*64,url)
        with self.assertRaises(ValueError):presign_put("/marketing-fixtures/approved/iwatch/anything","a"*32,"b"*64)
        with self.assertRaises(ValueError):presign_put(path,"a"*32,"b"*64,expires=86400)
    def test_lease_binding_and_immutable(self):
        _,run=sample();t=Memory();now=datetime(2026,12,22,10,tzinfo=timezone.utc)
        lease=ensure_lease(t,packet(),run,now=now)
        same=ensure_lease(t,packet(),run,now=now)
        self.assertEqual(lease,same)
        wrong=copy.deepcopy(run);wrong["row"]["sha"]="z"*40
        with self.assertRaises(ValueError):ensure_lease(t,packet(),wrong,now=now)
    def test_authenticated_log_receipt_exact_identity_and_integrity(self):
        _,run=sample();body=b"native archive";receipt=receipt_fields(packet(),run,body)
        marker=encode_receipt(receipt)
        self.assertEqual(parse_receipts([b"log\n"+marker+b"\n"],packet(),run),receipt)
        self.assertEqual(parse_receipts([marker,marker],packet(),run),receipt)
        bad=receipt.copy();bad["sourceCommit"]="b"*40
        with self.assertRaises(ValueError):parse_receipts([encode_receipt(bad)],packet(),run)
        conflict=receipt.copy();conflict["archiveSha256"]="1"*64
        with self.assertRaises(ValueError):parse_receipts([marker,encode_receipt(conflict)],packet(),run)
        with self.assertRaises(ValueError):parse_receipts([b"no marker"],packet(),run)
        with self.assertRaises(ValueError):verify_archive(receipt,b"substitution")
        verify_archive(receipt,body)
        signed=sign_verified_receipt(receipt,"b"*64)
        verify_signed_receipt(signed,"b"*64)
        signed["receipt"]["archiveBytes"]+=1
        with self.assertRaises(ValueError):verify_signed_receipt(signed,"b"*64)
    def test_authenticated_apple_nanosecond_timestamp_receipt_prefix(self):
        _,run=sample();record=packet();receipt=receipt_fields(record,run,b'native')
        marker=encode_receipt(receipt);prefix=b'2025-01-02T03:04:05.123456789Z\t'
        self.assertEqual(parse_receipts([prefix+marker],record,run),receipt)
        self.assertEqual(parse_receipts([marker,prefix+marker,prefix+marker],record,run),receipt)
        conflict=receipt.copy();conflict['archiveSha256']='1'*64
        with self.assertRaises(ValueError):parse_receipts([prefix+marker,prefix+encode_receipt(conflict)],record,run)
        for invalid in (b'untrusted '+marker,b'2025-01-02T03:04:05.123456789Z '+marker,
            b'2025-01-02T03:04:05.123Z\t'+marker,prefix+marker+b' untrusted',prefix+MARKER+b'not!base64'):
            with self.assertRaises(ValueError):parse_receipts([invalid],record,run)
    def test_log_zip_reads_only_expected_members(self):
        b=io.BytesIO()
        with zipfile.ZipFile(b,"w") as z:
            z.writestr("Logs/ci_post_xcodebuild.log","stdout")
            z.writestr("other.log","not trusted")
        self.assertEqual(log_texts(b.getvalue(),{"format":"zip","members":["Logs/ci_post_xcodebuild.log"]}),[b"stdout"])
        with self.assertRaises(ValueError):log_texts(b.getvalue(),{"format":"zip","members":["unknown.log"]})
        with self.assertRaises(ValueError):log_texts(b.getvalue(),{"format":"zip","members":["../bad.log"]})
    def test_dynamic_post_log_member_expands_exact_actual_build(self):
        policy={'format':'zip','fileNameTemplate':'{product} Build {build} Logs for {scheme} test-without-building on {device}.zip','members':['{product} Build {build} Logs for {scheme} test-without-building on {device}/ci_post_xcodebuild.log']}
        data=expand_log_policy(policy,product='iWatch',build=190,scheme='iWatch-MarketingCapture',device='iPad Pro 13-inch (M5)')
        self.assertEqual(data['members'],['iWatch Build 190 Logs for iWatch-MarketingCapture test-without-building on iPad Pro 13-inch (M5)/ci_post_xcodebuild.log'])
        bad=dict(policy,members=['{product.__class__}/bad']);
        with self.assertRaises(ValueError):expand_log_policy(bad,product='iWatch',build=190,scheme='iWatch-MarketingCapture',device='iPad Pro 13-inch (M5)')
    def test_authenticated_log_receipt_expands_member_template_on_retrieval(self):
        from unittest.mock import Mock
        _,run=sample()
        record=packet();run['row']['role']='ipad';run['row']['appearance']='dark';run['buildNumber']=191
        product='iWatch';scheme=run['row']['scheme'];device=DEVICES['ipad'][0]
        template='{product} Build {build} Logs for {scheme} test-without-building on {device} (default runtime).zip'
        policy={'format':'zip','fileNameTemplate':template,'members':[template[:-4]+'/ci_post_xcodebuild.log']}
        name=template.format(product=product,build=191,scheme=scheme,device=device)
        log=io.BytesIO();receipt=receipt_fields(record,run,b'archive')
        with zipfile.ZipFile(log,'w') as z:z.writestr(name[:-4]+'/ci_post_xcodebuild.log',encode_receipt(receipt))
        data=log.getvalue();attrs={'fileType':'LOG_BUNDLE','fileName':name,'fileSize':len(data),'downloadUrl':'https://cvws.icloud-content.com/example'}
        c=Mock();c.req.side_effect=[{'data':{'id':run['row']['productId'],'attributes':{'productType':'APP','name':product}}},{'data':{'attributes':attrs}}]
        c.list.return_value=[{'id':U(701),'attributes':attrs}]
        c.download.side_effect=lambda url,path,size,hosts:path.write_bytes(data)
        with tempfile.TemporaryDirectory() as d:
            actual,logid=authenticated_log_receipt(c,{'postTestLogPolicy':policy,'artifactHosts':['cvws.icloud-content.com']},record,run,Path(d))
        self.assertEqual(actual,receipt);self.assertEqual(logid,U(701))
    def test_native_inventory_archive_traversal(self):
        b=io.BytesIO()
        with zipfile.ZipFile(b,"w") as z:z.writestr("../escape","bad")
        with tempfile.TemporaryDirectory() as d:
            with self.assertRaises(ValueError):unpack_native(b.getvalue(),Path(d)/"dest",{"capture.json"})
    def test_successful_run_does_not_require_result_bundle_singleton(self):
        c,run=sample()
        c.runs[run["runId"]]=run["row"]["workflowId"]
        record=verify_post_run(c,run,require_complete=True)
        self.assertEqual(record["actionId"],run["actionId"])
        c.archive=True
        with self.assertRaises(ValueError):verify_post_run(c,run,require_complete=True)
    def test_completed_without_lease_never_issues_late_upload(self):
        c,run=sample();c.runs[run["runId"]]=run["row"]["workflowId"];t=Memory()
        with self.assertRaisesRegex(ValueError,"completed before lease"):wait_post(c,t,packet(),[run],sleep=lambda _:None,attempts=1)
        self.assertFalse(t.objects)
    def test_writer_signs_authenticated_log_id_as_well(self):
        _,run=sample();r=receipt_fields(packet(),run,b"x")
        signed=sign_verified_receipt(r,"b"*64,{"logArtifactId":U(801)})
        self.assertEqual(verify_signed_receipt(signed,"b"*64),r)
        signed["proof"]["logArtifactId"]=U(802)
        with self.assertRaises(ValueError):verify_signed_receipt(signed,"b"*64)
    def test_scoped_r2_receipt_and_lease_paths_only(self):
        from review_batch import request
        _,run=sample();rid=packet()["requestId"]
        for path in (lease_path(run["runId"]), native_path(rid,run["runId"]),receipt_path(rid,run["runId"])):
            self.assertEqual(request(path,"a"*32,"b"*64,b"x").full_url,"https://"+HOST+path)
        with self.assertRaises(ValueError):request("/"+BUCKET+"/studio/leases/anything.json","a"*32,"b"*64,b"x")
        with self.assertRaises(ValueError):request("/"+BUCKET+"/studio/captures/"+rid+"/apple-native/evil.zip","a"*32,"b"*64,b"x")
    def test_post_test_policy_opt_in_and_exact_log_template(self):
        self.assertFalse(validate_post_policy({},"iwatch"))
        c={"postTestApps":["iwatch"],"artifactHosts":["cvws.icloud-content.com"],"postTestLogPolicy":{"fileNameTemplate":"{product} Build {build} Log for {scheme} test-without-building on {device}.zip","format":"zip","members":["post.log"]}}
        self.assertTrue(validate_post_policy(c,"iwatch"))
        self.assertFalse(validate_post_policy(c,"homestead"))
        c["postTestLogPolicy"]["fileNameTemplate"]="{product.__class__}"
        with self.assertRaises(ValueError):validate_post_policy(c,"iwatch")
    def test_empty_action_while_pending_waits_no_lease(self):
        c,run=sample();c.runs[run["runId"]]=run["row"]["workflowId"]
        orig=c.req
        def req(m,path,body=None):
            rv=orig(m,path,body)
            if "ciBuildRuns" in path:rv["data"]["attributes"]["completionStatus"]=None
            return rv
        c.req=req;c.list=lambda path:[]
        self.assertIsNone(verify_post_run(c,run,require_complete=False))
if __name__=="__main__":unittest.main()
