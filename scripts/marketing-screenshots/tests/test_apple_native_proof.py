import copy,hashlib,io,json,tempfile,unittest,zipfile
from contextlib import redirect_stdout
from urllib.error import URLError
from pathlib import Path
from unittest.mock import Mock,patch
from apple_native_proof import *

RID='11111111-1111-4111-8111-111111111111'
RUN='22222222-2222-4222-8222-222222222222'
REF='33333333-3333-4333-8333-333333333333'
ROW={'role':'ipad','appearance':'dark','workflowId':WORKFLOW,'productId':PRODUCT,'branch':BRANCH,'scheme':SCHEME,'sha':'a'*40,'workflowFingerprint':'b'*64}
CONFIG={'schemaVersion':1,'row':ROW,'artifactHosts':['cvws.icloud-content.com'],'postTestApps':['iwatch'],'postTestLogPolicy':{'fileNameTemplate':'{product} Build {build} Logs for {scheme} test-without-building on {device}.zip','format':'zip','members':['{product} Build {build} Logs for {scheme} test-without-building on {device}/ci_post_xcodebuild.log']}}
class Memory:
 def __init__(self): self.objects={};self.key='a'*32;self.secret='b'*64
 def read(self,path,limit,optional=False):
  if optional and path not in self.objects:return None
  return self.objects[path]
 def create(self,path,data):
  if path in self.objects:return False
  self.objects[path]=data;return True
 def exact(self,path,data):
  if not self.create(path,data):assert self.objects[path]==data
class ProofTests(unittest.TestCase):
 def test_discovery_fingerprint_prevalidates_and_emits_only_hash(self):
  c=Mock(); attrs={'name':'Marketing Matrix iPad (Private)'}
  res={'data':{'id':WORKFLOW,'attributes':attrs,'relationships':{'product':link('ciProducts',PRODUCT),'repository':link('scmRepositories',REF),'xcodeVersion':link('ciXcodeVersions',RUN),'macOsVersion':link('ciMacOsVersions',REF)}}}
  c.req.return_value=res
  expected=hashv({'product':PRODUCT,'repository':REF,'attributes':attrs,'xcodeVersion':RUN,'macOsVersion':REF})
  with patch('apple_native_proof.workflow_snapshot',return_value=REF) as validate:
   self.assertEqual(discover_workflow_fingerprint(c),expected)
   self.assertEqual(validate.call_args.args[2]['workflowFingerprint'],expected)
  res['data']['attributes']['name']='Default'
  with self.assertRaises(ValueError):discover_workflow_fingerprint(c)
 def test_discovery_diagnostics_disclose_only_fixed_categories(self):
  private='untrusted sensitive response body https://signed.example/token'
  cases=[
   (RuntimeError('Apple request failed: HTTP 403'),'Apple HTTP 403'),
   (RuntimeError('Apple request failed: HTTP 429'),'Apple HTTP 429'),
   (RuntimeError('Apple request failed: HTTP 403 '+private),'unexpected runtime error'),
   (URLError(private),'network or TLS error'),
   (TimeoutError(private),'network timeout'),
   (json.JSONDecodeError(private,'',0),'invalid JSON response'),
   (KeyError(private),'missing or incompatible response field'),
   (ValueError('wrong Apple proof workflow'),'wrong Apple proof workflow'),
   (ValueError(private),'unrecognized validation failure')]
  for exc,wanted in cases:
   self.assertEqual(safe_discovery_reason(exc),wanted)
   self.assertNotIn(private,safe_discovery_reason(exc))
 def test_discovery_runs_both_independent_read_only_checks_and_fails_closed(self):
  c=Mock(); data={'runId':RUN,'sourceRefId':REF,'actionId':'44444444-4444-4444-8444-444444444444','artifactId':'55555555-5555-4555-8555-555555555555'}
  s=io.StringIO()
  with patch('apple_native_proof.discover_workflow_fingerprint',side_effect=RuntimeError('Apple request failed: HTTP 403')) as workflow,patch('apple_native_proof.discover_prior_log',side_effect=ValueError('private body must not escape')) as control,redirect_stdout(s):
   with self.assertRaisesRegex(ValueError,'read-only discovery incomplete'):run_discovery(c,data)
  workflow.assert_called_once_with(c);control.assert_called_once_with(c,data)
  self.assertIn('workflow snapshot): Apple HTTP 403',s.getvalue());self.assertIn('prior action and log): unrecognized validation failure',s.getvalue())
  self.assertNotIn('private body',s.getvalue());c.req.assert_not_called()
  with patch('apple_native_proof.discover_workflow_fingerprint',return_value='a'*64),patch('apple_native_proof.discover_prior_log',return_value={'format':'zip'}):
   self.assertEqual(run_discovery(c,data),{'workflowFingerprint':'a'*64,'logPolicy':{'format':'zip'}})
  with patch('apple_native_proof.discover_workflow_fingerprint') as workflow,patch('apple_native_proof.discover_prior_log') as control:
   with self.assertRaises(ValueError):run_discovery(c,{'private':'invalid'})
  workflow.assert_not_called();control.assert_not_called()
 def test_workflow_private_config_is_masked_in_public_actions_logs(self):
  p=Path(__file__).resolve().parents[3]/'.github/workflows/marketing-native-post-test-proof.yml';source=p.read_text()
  for name in ('ASC_NATIVE_POST_TEST_DISCOVERY_CONFIG','ASC_NATIVE_POST_TEST_PROOF_CONFIG'):
   self.assertIn('${{ secrets.'+name+' }}',source)
   self.assertNotIn('${{ vars.'+name+' }}',source)
 def test_discovery_ids_are_supplied_only_by_protected_config(self):
  data={'runId':RUN,'sourceRefId':REF,'actionId':'44444444-4444-4444-8444-444444444444','artifactId':'55555555-5555-4555-8555-555555555555'}
  self.assertEqual(validate_discovery_config(data),data)
  for invalid in ({},dict(data,artifactId='../../danger'),dict(data,app='renfo')):
   with self.assertRaises(ValueError):validate_discovery_config(invalid)
 def test_log_policy_metadata_does_not_print_content_or_accept_traversal(self):
  b=io.BytesIO()
  base='iWatch Build 189 Logs for iWatch-MarketingCapture test-without-building on iPad Pro 13-inch (M5) (default runtime)'
  with zipfile.ZipFile(b,'w') as z:
   z.writestr(base+'/ci_pre_xcodebuild.log','');z.writestr(base+'/xcodebuild-test-without-building.log','secret-looking log payload never exposed')
  facts=describe_prior_log('iWatch Build 189 Logs for iWatch-MarketingCapture test-without-building on iPad Pro 13-inch (M5) (default runtime).zip',b.getvalue())
  self.assertEqual(facts['fileNameTemplate'],'{product} Build {build} Logs for {scheme} test-without-building on {device} (default runtime).zip')
  self.assertEqual(facts['members'],[facts['fileNameTemplate'][:-4]+'/ci_post_xcodebuild.log']);self.assertNotIn('payload',str(facts))
  b=io.BytesIO()
  with zipfile.ZipFile(b,'w') as z:z.writestr('../danger','bad')
  with self.assertRaises(ValueError):describe_prior_log('iWatch Build 189 Logs for iWatch-MarketingCapture test-without-building on iPad Pro 13-inch (M5) (default runtime).zip',b.getvalue())
 def test_proof_policy_requires_dynamic_post_script_member(self):
  c=copy.deepcopy(CONFIG);c['postTestLogPolicy']['members']=['post.log']
  with self.assertRaises(ValueError):validate_config(c)
  c=copy.deepcopy(CONFIG);c['postTestLogPolicy']['members']=[c['postTestLogPolicy']['fileNameTemplate'][:-4]+'/../ci_post_xcodebuild.log']
  with self.assertRaises(ValueError):validate_config(c)
 def test_exact_fixed_row_and_policy(self):
  self.assertEqual(validate_config(CONFIG),ROW)
  for key,value in [('role','iphone'),('appearance','both'),('branch','main'),('workflowId',RUN),('productId',RUN),('scheme','Renfo')]:
   c=copy.deepcopy(CONFIG);c['row'][key]=value
   with self.assertRaises(ValueError):validate_config(c)
 def test_exact_one_post_and_same_owner_resume(self):
  t=Memory();c=Mock();c.req.return_value={'data':{'id':RUN,'attributes':{'sourceCommit':{'commitSha':ROW['sha']}}}}
  with patch('apple_native_proof.verify_remote_head'),patch('apple_native_proof.workflow_snapshot',return_value=REF):
   started=prepare_run(t,c,CONFIG,RID,'123',True);self.assertEqual(started['runId'],RUN)
   self.assertEqual(prepare_run(t,c,CONFIG,RID,'123',True),started)
   with self.assertRaises(ValueError):prepare_run(t,c,CONFIG,RID,'124',True)
  c.req.assert_called_once();self.assertEqual(c.req.call_args.args[:2],('POST','/v1/ciBuildRuns'))
  self.assertEqual(c.req.call_args.args[2]['data']['relationships']['workflow']['data']['id'],WORKFLOW)
 def test_preflight_no_post_or_objects(self):
  t=Memory();c=Mock()
  with patch('apple_native_proof.verify_remote_head'),patch('apple_native_proof.workflow_snapshot',return_value=REF):self.assertIsNone(prepare_run(t,c,CONFIG,RID,'123',False))
  c.req.assert_not_called();self.assertFalse(t.objects)
 def test_ambiguous_claim_never_reposts(self):
  t=Memory();c=Mock();c.req.side_effect=TimeoutError()
  with patch('apple_native_proof.verify_remote_head'),patch('apple_native_proof.workflow_snapshot',return_value=REF):
   with self.assertRaises(TimeoutError):prepare_run(t,c,CONFIG,RID,'123',True)
   with self.assertRaisesRegex(ValueError,'ambiguous'):prepare_run(t,c,CONFIG,RID,'123',True)
  self.assertEqual(c.req.call_count,1)
 def test_proof_cannot_reuse_an_existing_studio_request(self):
  t=Memory();c=Mock();t.objects[f'/{BUCKET}/studio/requests/{RID}.json']=b'existing'
  with self.assertRaises(ValueError):prepare_run(t,c,CONFIG,RID,'123',True)
  c.req.assert_not_called()
 def test_scoped_proof_write_and_existing_recovery_and_smoke_paths(self):
  from review_batch import request
  for path in (proof_path(RID,'claim'),proof_path(RID,'started'),proof_path(RID,'result'),f'/{BUCKET}/studio/captures/{RID}/recovery-after-123.json',f'/{BUCKET}/studio/smoke/{RID}/result.json'):
   self.assertEqual(request(path,'a'*32,'b'*64,b'x').full_url,'https://'+HOST+path)
  with self.assertRaises(ValueError):proof_path(RID,'arbitrary')
 def test_no_final_result_without_verified_receipt(self):
  t=Memory(); c=Mock();c.req.return_value={'data':{'id':RUN,'attributes':{}}}
  with patch('apple_native_proof.verify_remote_head'),patch('apple_native_proof.workflow_snapshot',return_value=REF),patch('apple_native_proof.wait_post',side_effect=ValueError('no lease')):
   with self.assertRaisesRegex(ValueError,'no lease'):run_proof(t,c,CONFIG,RID,'123',True)
  self.assertNotIn(proof_path(RID,'result'),t.objects)
 def test_verified_five_native_pngs_finish_proof_only_and_tampering_fails(self):
  from apple_post_test import receipt_fields
  from PIL import Image
  png=io.BytesIO(); Image.new('RGB',(2752,2064),'black').save(png,format='PNG'); pixels=png.getvalue()
  ready={'row':ROW,'sourceRefId':REF,'runId':RUN,'actionId':'44444444-4444-4444-8444-444444444444','buildNumber':190}
  logid='55555555-5555-4555-8555-555555555555';record={'requestId':RID,'app':'iwatch'}
  manifest={'schemaVersion':1,'app':'iWatch','source':{'kind':'xcode-cloud-native','result':'passed','runID':RUN},'width':2752,'height':2064,'build':{'baseSHA':ROW['sha'],'device':'iPad Pro 13-inch (M5)','orientation':'landscape','posture':None,'profile':'ipad','osVersion':'27.3','osBuild':'24C64'},'files':{}}
  archive=io.BytesIO()
  with zipfile.ZipFile(archive,'w') as z:
   for name in source_expected('iwatch',ready)-{'capture.json'}:
    z.writestr(name,pixels);manifest['files'][name]={'bytes':len(pixels),'sha256':hashlib.sha256(pixels).hexdigest()}
   z.writestr('capture.json',canonical(manifest))
  body=archive.getvalue();receipt=receipt_fields(record,ready,body)
  for payload,success in ((body,True),(body[:-1]+b'X',False)):
   t=Memory();c=Mock();c.req.return_value={'data':{'id':RUN,'attributes':{}}}
   path=native_path(RID,RUN);t.objects[path]=payload;t.objects[lease_path(RUN)]=canonical({'identity':identity(record,ready),'objectPath':path})
   with patch('apple_native_proof.verify_remote_head'),patch('apple_native_proof.workflow_snapshot',return_value=REF),patch('apple_native_proof.wait_post',return_value=[ready]),patch('apple_native_proof.authenticated_log_receipt',return_value=(receipt,logid)):
    if success:
     final=run_proof(t,c,CONFIG,RID,'123',True);self.assertEqual(final['status'],'verified-native-proof');self.assertEqual(len(final['files']),5)
     self.assertEqual(set(t.objects),{path,lease_path(RUN),proof_path(RID,'claim'),proof_path(RID,'started'),proof_path(RID,'result'),receipt_path(RID,RUN)})
    else:
     with self.assertRaises(ValueError):run_proof(t,c,CONFIG,RID,'123',True)
     self.assertNotIn(proof_path(RID,'result'),t.objects)
if __name__=='__main__':unittest.main()
