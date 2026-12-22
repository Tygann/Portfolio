import copy,json,tempfile,unittest,zipfile
from pathlib import Path
from xcode_capture import *

U=lambda n:f"00000000-0000-4000-8000-{n:012d}"

class Fake:
    def __init__(self):
        self.workflow={};self.calls=[];self.runs={};self.failed=False;self.archive=False
        self.config={"schemaVersion":1,"apps":{"iwatch":[]},"artifactHosts":["example.apple.com"]}
        for n,(role,appearance) in enumerate(ROLE_APPEARANCES["iwatch"],1):
            row={"workflowId":U(n),"productId":U(500),"role":role,"appearance":appearance,"branch":"arc/capture-only","sha":"a"*40,"scheme":"Marketing Capture"}
            a={"isEnabled":True, "lastModifiedDate":"2026-12-22T00:00:00Z", "actions":[{"actionType":"TEST","platform":"IOS","isRequiredToPass":True,"scheme":row["scheme"],"testConfiguration":{"testDestinations":[{"kind":"SIMULATOR","runtimeIdentifier":RUNTIME,"deviceTypeIdentifier":"com.apple.CoreSimulator.SimDeviceType."+sorted(DEVICE_IDS[role])[0]}]}}]}
            self.workflow[row["workflowId"]]={"id":row["workflowId"],"attributes":a,"relationships":{"product":link("ciProducts",U(500)),"repository":link("scmRepositories",U(501)),"xcodeVersion":link("ciXcodeVersions","Xcode29"),"macOsVersion":link("ciMacOsVersions","macOS27")}}
            row["workflowFingerprint"]=hashv({"product":row["productId"],"repository":U(501),"attributes":a,"xcodeVersion":"Xcode29","macOsVersion":"macOS27"})
            self.config["apps"]["iwatch"].append(row)
    def req(self,method,path,body=None):
        self.calls.append((method,path))
        if method=="POST":
            row=body["data"]["relationships"]["workflow"]["data"]["id"];rid=U(100+len(self.runs))
            self.runs[rid]=row
            return {"data":{"id":rid,"attributes":{"sourceCommit":{"commitSha":"a"*40}}}}
        if path.startswith("/v1/ciWorkflows/"):return {"data":self.workflow[path.split("/")[-1]]}
        if path.startswith("/v1/scmRepositories/"):return {"data":{"attributes":{"ownerName":"Tygann","repositoryName":"iWatch"}}}
        if "ciBuildRuns/" in path:
            rid=path.split("/")[-1].split("?")[0];w=self.runs[rid]
            return {"data":{"id":rid,"attributes":{"sourceCommit":{"commitSha":"a"*40},"isPullRequestBuild":False,"startReason":"MANUAL","completionStatus":"FAILED" if self.failed else "SUCCEEDED","finishedDate":"now","number":123},"relationships":{"workflow":link("ciWorkflows",w),"product":link("ciProducts",U(500)),"sourceBranchOrTag":link("scmGitReferences",U(502))}}}
        raise AssertionError(path)
    def list(self,path):
        if path.endswith("/gitReferences"):return [{"id":U(502),"attributes":{"canonicalName":"refs/heads/arc/capture-only","isDeleted":False}}]
        if path.endswith("/builds"):return [{"id":"unexpected"}] if self.archive else []
        if path.endswith("/actions"):return [{"id":U(800),"attributes":{"actionType":"TEST","completionStatus":"SUCCEEDED","isRequiredToPass":True}}]
        if path.endswith("/artifacts"):return [{"id":U(801),"attributes":{"fileType":"RESULT_BUNDLE"}}]
        raise AssertionError(path)

class CaptureTests(unittest.TestCase):
    def test_plan_read_only_and_full_matrix(self):
        c=Fake();self.assertEqual(len(plan(c,c.config,"iwatch",lambda a,r:None)),4)
        self.assertTrue(all(m=="GET" for m,_ in c.calls))
    def test_no_dispatch_if_one_workflow_became_archive(self):
        c=Fake();c.workflow[U(4)]["attributes"]["actions"][0]["actionType"]="ARCHIVE"
        with self.assertRaises(ValueError):start(c,c.config,"iwatch",lambda x:None,lambda a,r:None)
        self.assertTrue(all(m=="GET" for m,_ in c.calls))
    def test_modified_or_wrong_destination(self):
        c=Fake();c.workflow[U(1)]["attributes"]["lastModifiedDate"]="changed"
        with self.assertRaisesRegex(ValueError,"workflow changed"):plan(c,c.config,"iwatch",lambda a,r:None)
        c=Fake();c.workflow[U(1)]["attributes"]["actions"][0]["testConfiguration"]["testDestinations"][0]["runtimeIdentifier"]="wrong"
        with self.assertRaisesRegex(ValueError,"destination mismatch"):plan(c,c.config,"iwatch",lambda a,r:None)
    def test_start_journal_and_artifact(self):
        c=Fake();saved=[]
        runs=start(c,c.config,"iwatch",lambda r:saved.append(copy.deepcopy(r)),lambda a,r:None)
        self.assertEqual([len(x) for x in saved],[1,2,3,4])
        evidence=wait_all(c,runs,sleep=lambda s:None)
        self.assertEqual(len(evidence),4);self.assertEqual(evidence[0]["artifactId"],U(801))
        c.archive=True
        with self.assertRaisesRegex(ValueError,"unexpected App Store"):match_run(c,runs[0])
        c.archive=False;c.failed=True
        with self.assertRaisesRegex(ValueError,"did not succeed"):match_run(c,runs[0])
    def test_duplicate_workflow_and_wrong_commit_rejected(self):
        c=Fake();c.config["apps"]["iwatch"][0]["workflowId"]=U(2)
        with self.assertRaisesRegex(ValueError,"Each role"):config_rows(c.config,"iwatch")
        c=Fake();runs=start(c,c.config,"iwatch",lambda _:None,lambda *_:None);runs[0]["row"]["sha"]="b"*40
        with self.assertRaisesRegex(ValueError,"does not match"):match_run(c,runs[0])
    def test_zip_extraction_rejects_unsafe_path(self):
        with tempfile.TemporaryDirectory() as td:
            root=Path(td);zp=root/"result.zip"
            with zipfile.ZipFile(zp,"w") as z:z.writestr("Result.xcresult/Data/a","abc")
            self.assertEqual(unpack_result(zp,root/"ok").name,"Result.xcresult")
            with zipfile.ZipFile(zp,"w") as z:z.writestr("../escape","bad")
            with self.assertRaisesRegex(ValueError,"unsafe"):unpack_result(zp,root/"bad")
            self.assertFalse((root/"escape").exists())
    def test_api_cannot_archive_change_workflow_or_upload(self):
        c=CloudClient(lambda:"dummy")
        for method,path in [("POST","/v1/appStoreVersionSubmissions"),("PATCH","/v1/ciWorkflows/a"),("POST","/v1/builds")]:
            with self.assertRaises(ValueError):c.req(method,path,{})
        with self.assertRaises(ValueError):c.download("https://evil.example/path",Path("/tmp/no"),10,{"apple.example"})
    def test_iwatch_exporter_all_five_selected_duo_scenes_and_posture(self):
        from xcode_capture import normalize
        with tempfile.TemporaryDirectory() as td:
            root=Path(td);(root/"dark").mkdir()
            scene_ids=[x["id"] for x in build_profiles("iwatch")[0]["iphone"]["shots"]]
            data={}
            for scene in scene_ids:
                rel=f"dark/{scene}.png";body=scene.encode();(root/rel).write_bytes(body)
                data[rel]={"bytes":len(body),"sha256":hashlib.sha256(body).hexdigest()}
            rec={"row":{"role":"duo-inner","appearance":"dark","sha":"a"*40},"runId":U(100),"actionId":U(101),"artifactId":U(102)}
            meta={"schemaVersion":1,"app":"iWatch","source":{"kind":"xcode-cloud-native","runID":U(100)},"width":2853,"height":2007,
                  "build":{"baseSHA":"a"*40,"posture":"unfolded","osVersion":"27.3","osBuild":"24C64"},"files":data}
            (root/"capture.json").write_bytes(canonical(meta))
            result=normalize("iwatch",rec,root)
            self.assertEqual(result["build"]["posture"],"open")
            self.assertEqual(set(result["files"]),{"dark/shows.png","dark/episode-progress.png","dark/movie-details.png"})
            self.assertEqual(len(list((root/"dark").iterdir())),3)
    def test_exporter_commands_bind_actual_app_scripts(self):
        data={"row":{"role":"duo-inner","appearance":"dark","sha":"a"*40,"fixtureSha256":"b"*64},"actionId":U(1),"runId":U(2)}
        args=exporter("renfo",data,Path("/source"),Path("/result"),Path("/output"),Path("/origin"))
        self.assertIn("/source/ios/scripts/marketing-capture/evidence.py",args)
        self.assertEqual(args[args.index("--verified-apple-action")+1],U(1))
        args=exporter("homestead",data,Path("/source"),Path("/result"),Path("/output"),Path("/origin"))
        self.assertIn("/source/ci_scripts/marketing_capture.py",args)
        self.assertEqual(args[args.index("--cloud-build-id")+1],U(2))

if __name__=="__main__":unittest.main()
