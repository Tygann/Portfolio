import tempfile,unittest,json
from pathlib import Path
from unittest.mock import patch
from capture_hosted import *
from test_xcode_capture import Fake
class Memory:
    def __init__(self):self.objects={}
    def read(self,p,n,optional=False):
        if optional and p not in self.objects:return None
        return self.objects[p]
    def create(self,p,d):
        if p in self.objects:return False
        self.objects[p]=d;return True
    def exact(self,p,d):
        if not self.create(p,d):assert self.objects[p]==d

class HostedTests(unittest.TestCase):
    def setUp(self):
        self.rec={"schemaVersion":1,"requestId":"11111111-1111-4111-8111-111111111111","app":"iwatch","action":"capture","status":"queued"}
        self.c=Fake();self.t=Memory();self.rid=self.rec["requestId"]
    def test_preflight_no_state_and_no_dispatch(self):
        with patch("capture_hosted.plan",return_value=[]):dispatch(self.t,self.rec,self.c.config,"123",False,self.c)
        self.assertFalse(self.t.objects);self.assertFalse(self.c.calls)
    def test_journal_bound_and_resume_no_duplicate_dispatch(self):
        from xcode_capture import start as actual_start
        with patch("capture_hosted.start",side_effect=lambda c,cfg,app,save:actual_start(c,cfg,app,save,lambda *_:None)):
            dispatch(self.t,self.rec,self.c.config,"123",True,self.c)
            self.assertEqual(len(self.c.runs),4)
            dispatch(self.t,self.rec,self.c.config,"123",True,self.c)
            self.assertEqual(len(self.c.runs),4)
        with self.assertRaises(ValueError):dispatch(self.t,self.rec,self.c.config,"456",True,self.c)
    def test_recover_completed_matrix_never_starts_apple_build(self):
        from xcode_capture import start as actual_start
        with patch("capture_hosted.start",side_effect=lambda c,cfg,app,save:actual_start(c,cfg,app,save,lambda *_:None)):
            dispatch(self.t,self.rec,self.c.config,"123",True,self.c)
        before=len(self.c.runs)
        original=self.t.objects[result_path(self.rid,"claim")]
        with patch("capture_hosted.start") as start:
            recover(self.t,self.rec,self.c.config,"456","123",self.c)
            start.assert_not_called()
        self.assertEqual(len(self.c.runs),before)
        self.assertEqual(self.t.objects[result_path(self.rid,"claim")],original)
        self.assertEqual(recovery_owner(self.t,self.rec,self.c.config,"456","123"),"123")
        with self.assertRaises(ValueError):recovery_owner(self.t,self.rec,self.c.config,"789","123")
        self.assertTrue(finish(self.t.create,self.rec,"123","complete",recovery_run_id="456"))
        self.assertEqual(json.loads(self.t.objects[result_path(self.rid,"terminal")])["recoveryRunId"],"456")
        with self.assertRaises(ValueError):recovery_owner(self.t,self.rec,self.c.config,"456","123")
    def make_recovered(self):
        from xcode_capture import start as actual_start
        with patch("capture_hosted.start",side_effect=lambda c,cfg,app,save:actual_start(c,cfg,app,save,lambda *_:None)):
            dispatch(self.t,self.rec,self.c.config,"123",True,self.c)
        recover(self.t,self.rec,self.c.config,"456","123",self.c)
    def test_successor_is_append_only_and_never_dispatches_apple(self):
        self.make_recovered()
        claim_raw=self.t.objects[result_path(self.rid,"claim")]
        marker_raw=self.t.objects[capture_path(self.rid,"recovery.json")]
        proof={"runId":"456","attempts":[{"attempt":1,"importJobId":"2001"}]}
        with patch("capture_hosted.prove_import_never_started",return_value=proof) as verify,patch("capture_hosted.start") as start:
            recover(self.t,self.rec,self.c.config,"789","123",self.c,"456")
            start.assert_not_called()
            verify.assert_called_once_with("456")
        self.assertEqual(len(self.c.runs),4)
        self.assertEqual(self.t.objects[result_path(self.rid,"claim")],claim_raw)
        self.assertEqual(self.t.objects[capture_path(self.rid,"recovery.json")],marker_raw)
        self.assertEqual(recovery_owner(self.t,self.rec,self.c.config,"789","123","456"),"123")
        with self.assertRaises(ValueError):recovery_owner(self.t,self.rec,self.c.config,"456","123")
        with self.assertRaises(ValueError):recover(self.t,self.rec,self.c.config,"987","123",self.c,"456")
        self.assertTrue(finish(self.t.create,self.rec,"123","complete",recovery_run_id="789"))
        self.assertEqual(json.loads(self.t.objects[result_path(self.rid,"terminal")])["recoveryRunId"],"789")
    def test_successor_requires_exact_predecessor_and_authenticated_no_runner_proof(self):
        self.make_recovered()
        with patch("capture_hosted.prove_import_never_started",side_effect=ValueError("has started")):
            with self.assertRaisesRegex(ValueError,"has started"):
                recover(self.t,self.rec,self.c.config,"789","123",self.c,"456")
        self.assertIsNone(self.t.read(capture_path(self.rid,"recovery-after-456.json"),16384,True))
        with self.assertRaises(ValueError):recover(self.t,self.rec,self.c.config,"789","123",self.c,"999")
        self.assertEqual(recovery_owner(self.t,self.rec,self.c.config,"456","123"),"123")
    def test_github_proof_checks_all_attempts_and_refuses_assigned_import(self):
        run={"id":456,"name":"Screenshot Studio","path":".github/workflows/screenshot-studio.yml","head_branch":"main",
             "event":"workflow_dispatch","status":"completed","conclusion":"failure","run_attempt":2,
             "repository":{"full_name":"Tygann/Portfolio"}}
        def attempt(n,assigned=False):
            return {"total_count":4,"jobs":[
                {"name":"intake","run_id":456,"status":"completed","conclusion":"success"},
                {"name":"capture","run_id":456,"status":"completed","conclusion":"success"},
                {"name":"capture-import","run_id":456,"id":2000+n,"run_attempt":n,"status":"completed",
                 "conclusion":"cancelled","runner_id":10 if assigned else 0,"runner_name":"worker" if assigned else "","steps":[]},
                {"name":"capture-render","run_id":456,"status":"completed","conclusion":"skipped"}]}
        def fetch(path):
            return attempt(1) if "/attempts/1/" in path else attempt(2) if "/attempts/2/" in path else run
        proof=prove_import_never_started("456",fetch)
        self.assertEqual(proof,{"runId":"456","attempts":[{"attempt":1,"importJobId":"2001"},{"attempt":2,"importJobId":"2002"}]})
        def bad_fetch(path):
            return attempt(1,True) if "/attempts/1/" in path else attempt(2) if "/attempts/2/" in path else run
        with self.assertRaisesRegex(ValueError,"import started"):
            prove_import_never_started("456",bad_fetch)
        def missing_runner_fetch(path):
            if "/attempts/1/" in path:
                p=attempt(1);p["jobs"][2].pop("runner_name");return p
            return attempt(2) if "/attempts/2/" in path else run
        with self.assertRaisesRegex(ValueError,"import started"):
            prove_import_never_started("456",missing_runner_fetch)
    def test_recovery_requires_exact_original_claim_and_ready_journal(self):
        self.assertTrue(claim(self.t.create,self.rec,"123"))
        with self.assertRaises(ValueError):recover(self.t,self.rec,self.c.config,"456","123",self.c)
        with self.assertRaises(ValueError):recover(self.t,self.rec,self.c.config,"456","999",self.c)
        self.assertFalse(self.c.runs)
    def test_recovery_rejects_tampered_ready(self):
        from xcode_capture import start as actual_start
        with patch("capture_hosted.start",side_effect=lambda c,cfg,app,save:actual_start(c,cfg,app,save,lambda *_:None)):
            dispatch(self.t,self.rec,self.c.config,"123",True,self.c)
        ready=capture_path(self.rid,"ready.json")
        data=json.loads(self.t.objects[ready]);data["runs"][0]["artifactBytes"]+=1
        self.t.objects[ready]=canonical(data)
        with self.assertRaises(ValueError):recover(self.t,self.rec,self.c.config,"456","123",self.c)
        self.assertEqual(len(self.c.runs),4)
    def test_partial_dispatch_not_resubmitted(self):
        self.assertTrue(claim(self.t.create,self.rec,"123"))
        self.t.exact(capture_path(self.rid,"started-0.json"),canonical(envelope(self.rec,self.c.config,[])))
        with self.assertRaisesRegex(ValueError,"partial dispatch"):dispatch(self.t,self.rec,self.c.config,"123",True,self.c)
        self.assertFalse(self.c.runs)
    def test_exact_native_handoff_hash_tamper(self):
        selected={"iphone/capture.json","iphone/dark/shows.png"}
        with tempfile.TemporaryDirectory() as td:
            root=Path(td)/"source";root.mkdir()
            for rel in selected:
                f=root/rel;f.parent.mkdir(exist_ok=True,parents=True);f.write_bytes(rel.encode())
            with patch("capture_hosted.expected_native",return_value=selected),patch("capture_hosted.build_profiles",return_value=({"iphone":{}},None)),patch("capture_hosted.validate_capture",return_value=True):
                upload_native(self.t,self.rid,"iwatch",root)
                dest=Path(td)/"new";download_native(self.t,self.rid,"iwatch",dest)
                self.assertEqual((dest/"iphone/dark/shows.png").read_bytes(),b"iphone/dark/shows.png")
                self.t.objects[capture_path(self.rid,"native/iphone/dark/shows.png")]=b"tamper"
                with self.assertRaisesRegex(ValueError,"hash mismatch"):download_native(self.t,self.rid,"iwatch",Path(td)/"bad")
    def test_workflow_environment_gate_only_inside_dependent_jobs(self):
        workflow=(Path(__file__).resolve().parents[3]/".github/workflows/screenshot-studio.yml").read_text()
        for job,dependency in (("capture-import","capture"),("capture-render","capture-import")):
            block=re.split(r"\n  [a-z-]+:\n",workflow.split(f"  {job}:\n",1)[1])[0]
            self.assertRegex(block,rf"(?m)^    needs: {dependency}$" if job=="capture-import" else r"(?m)^    needs: \[capture, capture-import\]$")
            self.assertRegex(block,r"(?m)^    if: inputs.execute && success\(\)$")
            self.assertIn("environment: marketing-fixtures",block)
            self.assertIn('ENABLE: ${{ vars.ASC_CAPTURE_ENABLED }}',block)
            self.assertIn('run: test "$ENABLE" = true',block)
            self.assertIn("RECOVER_FROM_RUN: ${{ inputs.recover_from_run }}",block)
        self.assertIn("if: needs.intake.outputs.action == 'website' && !inputs.recover_from_run",workflow)
        self.assertIn("RECOVER_AFTER_RUN: ${{ inputs.recover_after_run }}",workflow)
        self.assertIn("actions: read",workflow)
        self.assertIn("'xcode-27'",workflow)
        self.assertIn("/Applications/Xcode_27.3.app/Contents/Developer",workflow)
        self.assertIn("27C47",workflow)
        self.assertIn("if: needs.intake.outputs.action == 'appstore' && !inputs.recover_from_run",workflow)
    def test_signer_restricts_capture_paths(self):
        request(capture_path(self.rid,"ready.json"),"a"*32,"b"*64,b"data")
        with self.assertRaises(ValueError):capture_path(self.rid,"native/../../evil")
        with self.assertRaises(ValueError):request(f"/{BUCKET}/studio/captures/{self.rid}/evil.json","a"*32,"b"*64,b"data")
if __name__=="__main__":unittest.main()
