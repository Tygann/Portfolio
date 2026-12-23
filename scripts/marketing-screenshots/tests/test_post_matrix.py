import copy, unittest, tempfile
from unittest.mock import patch
from test_xcode_capture import Fake,U
from test_capture_hosted import Memory
from xcode_capture import *
from apple_post_test import identity, check_receipt, receipt_fields
from capture_hosted import dispatch, capture_path

def config():
    c=Fake()
    c.config['postTestApps']=['iwatch']
    c.config['postTestLogPolicy']={'format':'zip','fileNameTemplate':'{product} Build {build} Logs for {scheme} test-without-building on {device}.zip','members':['post.log']}
    for row in c.config['apps']['iwatch']:
        row['fixtureSha256']='f'*64
        row['postTestHost']={'workflowId':row['workflowId'],'productId':row['productId'],'selection':'Latest Release','name':'macOS Golden Gate 27.3.1','build':'26C91','uiModifiedMinuteUTC':'2026-12-22T00:00Z','apiLastModifiedDate':'2026-12-22T00:00:00Z','apiLinkage':'macOS27'}
    return c

class PostMatrix(unittest.TestCase):
    def test_explicit_transport_and_all_roles(self):
        from capture_hosted import capture_transport
        c=config();self.assertEqual(capture_transport(c.config,'iwatch'),'post-test')
        self.assertEqual(capture_transport(Fake().config,'iwatch'),'xcresult')
        for app,roles in ROLE_APPEARANCES.items():
            rows=[{'role':r,'appearance':a,'workflowId':U(i+100),'productId':U(500),'fixtureSha256':'f'*64,'sha':'a'*40,'branch':'arc/capture-only','workflowFingerprint':'b'*64,
                   'postTestHost':{'workflowId':U(i+100),'productId':U(500),'selection':'Latest Release','name':'macOS Golden Gate 27.3.1','build':'26C91','uiModifiedMinuteUTC':'2026-12-22T00:00Z','apiLastModifiedDate':'2026-12-22T00:00:00Z','apiLinkage':'macOS27'}} for i,(r,a) in enumerate(roles)]
            for i,row in enumerate(rows):
                if app=='homestead':row.pop('fixtureSha256',None)
                rec={'app':app,'requestId':U(999)};run={'row':row,'actionId':U(888),'runId':U(i+700),'buildNumber':1}
                self.assertEqual(identity(rec,run)['macOSBuild'],'26C91')
                receipt=receipt_fields(rec,run,b'archive');receipt['macOSBuild']='26C92'
                with self.assertRaises(ValueError):check_receipt(receipt,rec,run)
        wrong=config();wrong.config['apps']['iwatch'][0]['fixtureSha256']='e'*64
        with self.assertRaises(ValueError):capture_transport(wrong.config,'iwatch')
        del c.config['apps']['iwatch'][0]['postTestHost']
        with self.assertRaises(ValueError):capture_transport(c.config,'iwatch')
    def test_host_attestation_catalog_and_conflicts(self):
        from stable_host import verify_host
        c=config();row=c.config['apps']['iwatch'][0];w=c.workflow[row['workflowId']]
        mac={'type':'ciMacOsVersions','id':'macOS27','attributes':{'name':'Latest Release','version':'lateststable'}}
        response={'data':w,'included':[mac,c.xcode]}
        with patch.object(c,'list',return_value=[{'type':'ciMacOsVersions','attributes':{'name':'macOS Golden Gate 27.3.1','version':'26C91'}}]):
            self.assertEqual(verify_host(c,row,response),'macOS27')
            for change in ['timestamp','link','name']:
                bad=copy.deepcopy(response)
                if change=='timestamp':bad['data']['attributes']['lastModifiedDate']='2026-12-22T00:00:01Z'
                if change=='link':bad['data']['relationships']['macOsVersion']['data']['id']='other'
                if change=='name':bad['included'][0]['attributes']['name']='Latest Beta'
                with self.assertRaises(ValueError):verify_host(c,row,bad)
        with patch.object(c,'list',return_value=[{'type':'ciMacOsVersions','attributes':{'name':'macOS Golden Gate 27.4','version':'26D99'}}]):
            with self.assertRaises(ValueError):verify_host(c,row,response)
    def test_invalid_native_config_claims_nothing_and_starts_nothing(self):
        c=config();del c.config['apps']['iwatch'][0]['postTestHost'];t=Memory()
        rec={'schemaVersion':1,'requestId':'11111111-1111-4111-8111-111111111111','app':'iwatch','action':'capture','status':'queued'}
        with patch('capture_hosted.start') as start:
            with self.assertRaises(ValueError):dispatch(t,rec,c.config,'123',True,c)
            start.assert_not_called()
        self.assertFalse(t.objects)

    def test_direct_dispatch_and_resume_no_legacy_artifact_or_redispatch(self):
        c=config();t=Memory()
        rec={'schemaVersion':1,'requestId':'11111111-1111-4111-8111-111111111111','app':'iwatch','action':'capture','status':'queued'}
        rows=c.config['apps']['iwatch']
        runs=[{'row':r,'sourceRefId':U(502),'runId':U(n+600)} for n,r in enumerate(rows)]
        ready=[dict(r,actionId=U(n+800),buildNumber=42+n) for n,r in enumerate(runs)]
        def starter(client,cfg,app,save):save(runs);return runs
        with patch('capture_hosted.start',side_effect=starter) as start,patch('capture_hosted.wait_post',return_value=ready) as wait,patch('capture_hosted.wait_all') as old:
            dispatch(t,rec,c.config,'123',True,c)
            dispatch(t,rec,c.config,'123',True,c)
            self.assertEqual(start.call_count,1);self.assertEqual(wait.call_count,2);old.assert_not_called()
        self.assertTrue(t.objects[capture_path(rec['requestId'],'ready.json')])

    def test_workflow_transport_is_server_derived_and_legacy_only_mac(self):
        path=Path(__file__).resolve().parents[3]/'.github/workflows/screenshot-studio.yml'
        source=path.read_text()
        self.assertIn("transport: ${{ steps.transport.outputs.transport }}",source)
        self.assertIn("needs.capture.outputs.transport == 'post-test' && 'ubuntu-latest'",source)
        self.assertIn("if: needs.capture.outputs.transport == 'xcresult'",source)
        self.assertIn("CAPTURE_PHASE: transport",source)
        self.assertIn('case "$transport" in post-test|xcresult)',source)

    def test_recovery_uses_exact_authenticated_post_test_run(self):
        from capture_hosted import recover, result_path
        c=config();t=Memory();rec={'schemaVersion':1,'requestId':'11111111-1111-4111-8111-111111111111','app':'iwatch','action':'capture','status':'queued'}
        runs=[{'row':r,'sourceRefId':U(502),'runId':U(i+600)} for i,r in enumerate(c.config['apps']['iwatch'])]
        ready=[dict(r, actionId=U(i+800),buildNumber=42+i) for i,r in enumerate(runs)]
        def starter(client,cfg,app,save):save(runs);return runs
        with patch('capture_hosted.start',side_effect=starter),patch('capture_hosted.wait_post',return_value=ready):
            dispatch(t,rec,c.config,'123',True,c)
        with patch('capture_hosted.start') as start,patch('capture_hosted.match_run') as legacy,patch('capture_hosted.verify_post_run',side_effect=ready):
            recover(t,rec,c.config,'456','123',c);start.assert_not_called();legacy.assert_not_called()
        with patch('capture_hosted.verify_post_run',side_effect=ready[:-1]+[dict(ready[-1],actionId=U(999))]):
            with self.assertRaises(ValueError):recover(t,rec,c.config,'456','123',c)

    def test_every_app_full_native_manifest_assembly(self):
        from apple_post_test import source_expected, receive_all, verify_all_receipts, native_path, lease_path
        from capture_hosted import expected_native
        from PIL import Image
        import io,zipfile,hashlib
        for app,profiles in ROLE_APPEARANCES.items():
            c=config(); cfg=c.config; cfg['postTestApps']=[app]; rows=[]
            for i,(role,appearance) in enumerate(profiles):
                row=copy.deepcopy(cfg['apps']['iwatch'][0])
                row.update(role=role,appearance=appearance,workflowId=U(i+1))
                row['postTestHost']['workflowId']=row['workflowId']
                if app in ('iwatch','renfo'):row['fixtureSha256']='f'*64
                else:row.pop('fixtureSha256',None)
                rows.append(row)
            cfg['apps'][app]=rows
            rec={'app':app,'requestId':U(999)}
            runs=[];receipts={};t=Memory();t.key='a'*32;t.secret='b'*64
            for i,row in enumerate(rows):
                run={'row':row,'sourceRefId':U(502),'runId':U(i+600),'actionId':U(i+800),'buildNumber':i+42};runs.append(run)
                model,orientation,posture,size=DEVICES[row['role']]
                if app=='iwatch' and row['role'].startswith('duo-'):posture={'duo-outer':'folded','duo-inner':'unfolded'}[row['role']]
                png=io.BytesIO();Image.new('RGB',size,'black').save(png,format='PNG'); pixels=png.getvalue()
                manifest={'schemaVersion':1,'app':REPOS[app],'dimensions':list(size),'source':{'kind':'xcode-cloud-native','runID':run['actionId'] if app=='renfo' else run['runId']},'build':{'device':model,'orientation':orientation,'posture':posture,'profile':row['role'],'baseSHA':row['sha'],'osVersion':'27.3','osBuild':'24C64'},'files':{}}
                archive=io.BytesIO()
                with zipfile.ZipFile(archive,'w') as z:
                    for name in source_expected(app,run)-{'capture.json'}:
                        z.writestr(name,pixels);manifest['files'][name]={'bytes':len(pixels),'sha256':hashlib.sha256(pixels).hexdigest()}
                    z.writestr('capture.json',canonical(manifest))
                body=archive.getvalue();path=native_path(rec['requestId'],run['runId'])
                t.objects[path]=body
                t.objects[lease_path(run['runId'])]=canonical({'identity':identity(rec,run),'objectPath':path})
                receipts[run['runId']]=(receipt_fields(rec,run,body),U(i+1000))
            with tempfile.TemporaryDirectory() as d,patch('apple_post_test.verify_post_run',side_effect=lambda client,run,require_complete:run),patch('apple_post_test.authenticated_log_receipt',side_effect=lambda client,cfg,rec,run,work:receipts[run['runId']]):
                output=receive_all(c,t,cfg,rec,runs,Path(d))
                self.assertEqual({p.relative_to(output).as_posix() for p in output.rglob('*') if p.is_file()},expected_native(app))
                verify_all_receipts(t,rec,runs)
            # No result may be assembled when one role's archive is substituted.
            path=native_path(rec['requestId'],runs[-1]['runId']);t.objects[path]=b'bad'
            with tempfile.TemporaryDirectory() as d,patch('apple_post_test.verify_post_run',side_effect=lambda client,run,require_complete:run),patch('apple_post_test.authenticated_log_receipt',side_effect=lambda client,cfg,rec,run,work:receipts[run['runId']]):
                with self.assertRaises(ValueError):receive_all(c,t,cfg,rec,runs,Path(d))
                self.assertFalse((Path(d)/'captures'/app).exists())

if __name__=='__main__':unittest.main()
