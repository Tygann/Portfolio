import copy,hashlib,io,json,tempfile,unittest,zipfile
from contextlib import redirect_stdout
from urllib.error import URLError
from pathlib import Path
from unittest.mock import Mock,patch
from apple_native_proof import *

RID='11111111-1111-4111-8111-111111111111'
RUN='22222222-2222-4222-8222-222222222222'
REF='33333333-3333-4333-8333-333333333333'
ROW={'role':'ipad','appearance':'dark','workflowId':WORKFLOW,'productId':PRODUCT,'branch':BRANCH,'scheme':SCHEME,'sha':PROOF_SOURCE,'workflowFingerprint':'b'*64}
OBSERVATION={'workflowId':WORKFLOW,'productId':PRODUCT,'uiModifiedMinuteUTC':'2025-02-03T04:05Z','name':PROOF_MACOS_NAME,'build':PROOF_MACOS_BUILD,'selection':'Latest Release'}
ATTESTATION={**OBSERVATION,'apiLastModifiedDate':'2025-02-03T04:05:00Z','apiLinkage':None}
CONFIG={'schemaVersion':1,'macOSObservation':OBSERVATION,'macOSLinkageNull':True,'row':ROW,'artifactHosts':['cvws.icloud-content.com'],'postTestApps':['iwatch'],'postTestLogPolicy':{'fileNameTemplate':'{product} Build {build} Logs for {scheme} test-without-building on {device}.zip','format':'zip','members':['{product} Build {build} Logs for {scheme} test-without-building on {device}/ci_post_xcodebuild.log']}}
def stable_catalog():
 return [{'type':'ciMacOsVersions','id':'release-host','attributes':{'name':PROOF_MACOS_NAME,'version':PROOF_MACOS_BUILD}},
         {'type':'ciMacOsVersions','id':'old-host','attributes':{'name':'macOS Golden Gate 27.2.1','version':'26B131'}},
         {'type':'ciMacOsVersions','id':'beta-host','attributes':{'name':'macOS Golden Gate 27.4 beta','version':'26D5036g'}}]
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
 def test_stable_catalog_rejects_withdrawn_beta_and_changed_release(self):
  c=Mock();c.list.return_value=stable_catalog()
  self.assertEqual(verify_latest_stable_host(c,OBSERVATION),PROOF_MACOS_BUILD)
  c.list.assert_called_once_with(PROOF_MACOS_CATALOG)
  for rows in ([],stable_catalog()[1:],stable_catalog()+[{'type':'ciMacOsVersions','id':'new','attributes':{'name':'macOS Golden Gate 27.4','version':'26D98'}}]):
   c.list.return_value=rows
   with self.assertRaises(ValueError):verify_latest_stable_host(c,OBSERVATION)
  for observation in (dict(OBSERVATION,selection='Latest Beta or Release'),dict(OBSERVATION,build='26D5036g'),dict(OBSERVATION,name='macOS Golden Gate 27.4 beta')):
   with self.assertRaises(ValueError):validate_ui_macos_observation(observation)

 def workflow_response(self):
  attrs={'name':'Marketing Matrix iPad (Private)','lastModifiedDate':'2025-02-03T04:05:00Z'}
  resources={
   'product':('ciProducts',PRODUCT,{'name':'iWatch'}),
   'repository':('scmRepositories',REF,{'ownerName':'Tygann','repositoryName':'iWatch'}),
   'xcodeVersion':('ciXcodeVersions',PINNED_XCODE[0],{'name':PINNED_XCODE[1],'version':PINNED_XCODE[2]}),
   'macOsVersion':('ciMacOsVersions',RUN,{'name':'macOS Golden Gate 27.3.1','version':'26C91'})}
  return {'data':{'id':WORKFLOW,'type':'ciWorkflows','attributes':attrs,'relationships':{k:link(t,i) for k,(t,i,a) in resources.items()}},'included':[{'type':t,'id':i,'attributes':a} for t,i,a in resources.values()]}
 def test_linked_latest_release_alias_requires_exact_resolution_or_stable_alias(self):
  name=OBSERVATION['name'];build=OBSERVATION['build']
  for alias in ('Latest Release',f'Latest Release (Currently {name} ({build}))'):
   for version in (build,'latestRelease','latest-release','latest_release','latestStable','stable','latest'):
    result=self.workflow_response();result['included'][-1]['attributes']={'name':alias,'version':version}
    c=Mock();c.req.return_value=result
    self.assertEqual(ProofWorkflowClient(c,OBSERVATION,expected_null=False).req('GET',PROOF_WORKFLOW_PATH),result)
  for name,version in (('Latest Beta or Release','latest'),('Latest Release','26D5036g'),('Latest Release','26C92'),
      ('Latest Release (Currently macOS Other 27.4 (26D98))','latest'),('Other','stable'),('Latest Release','unrecognized')):
   result=self.workflow_response();result['included'][-1]['attributes']={'name':name,'version':version}
   c=Mock();c.req.return_value=result
   with self.assertRaises(ValueError):ProofWorkflowClient(c,OBSERVATION,expected_null=False).req('GET',PROOF_WORKFLOW_PATH)
  # A bare alias with no protected observation is never enough.
  result=self.workflow_response();result['included'][-1]['attributes']={'name':'Latest Release','version':'latest'}
  c=Mock();c.req.return_value=result
  with self.assertRaises(ValueError):ProofWorkflowClient(c).req('GET',PROOF_WORKFLOW_PATH)
 def test_discovery_fingerprint_prevalidates_and_emits_only_hash(self):
  c=Mock();c.list.return_value=stable_catalog();res=self.workflow_response();c.req.return_value=res
  expected=hashv({'product':PRODUCT,'repository':REF,'attributes':res['data']['attributes'],'xcodeVersion':PINNED_XCODE[0],'macOsVersion':RUN})
  with patch('apple_native_proof.verify_remote_head') as head,patch('apple_native_proof.workflow_snapshot',return_value=REF) as validate:
   d=discover_workflow_fingerprint(c,OBSERVATION);self.assertEqual(d['workflowFingerprint'],expected);self.assertFalse(d['macOSLinkageNull']);self.assertEqual(set(d),{'workflowFingerprint','macOSLinkageNull'})
   self.assertEqual(validate.call_args.args[2]['workflowFingerprint'],expected)
   self.assertIsInstance(validate.call_args.args[0],ProofWorkflowClient);head.assert_called_once_with('iwatch',validate.call_args.args[2])
  res['data']['attributes']['name']='Default'
  with self.assertRaises(ValueError):discover_workflow_fingerprint(c,OBSERVATION)
 def test_proof_relationship_retry_is_exact_and_uses_authoritative_links_only(self):
  current=self.workflow_response();del current['data']['relationships']['macOsVersion']
  explicit=self.workflow_response()
  c=Mock();c.list.return_value=stable_catalog();c.req.side_effect=[current,explicit]
  normalized=ProofWorkflowClient(c).req('GET',PROOF_WORKFLOW_PATH)
  self.assertEqual(normalized,self.workflow_response())
  self.assertNotIn('macOsVersion',current['data']['relationships'])
  self.assertEqual([x.args[:2] for x in c.req.call_args_list],[('GET',PROOF_WORKFLOW_PATH),('GET',PROOF_WORKFLOW_EXPLICIT_PATH)])
 def test_proof_omitted_relation_can_use_unique_explicitly_included_resource(self):
  current=self.workflow_response();del current['data']['relationships']['macOsVersion'];del current['data']['relationships']['repository']
  explicit=copy.deepcopy(current);c=Mock();c.list.return_value=stable_catalog();c.req.side_effect=[current,explicit]
  normalized=ProofWorkflowClient(c).req('GET',PROOF_WORKFLOW_PATH)
  self.assertEqual(normalized,self.workflow_response())
 def test_proof_relation_repair_rejects_changed_or_unverified_data(self):
  for defect in ('name','timestamp','id','conflict','missing','duplicate','wrong-name','wrong-build','wrong-type','explicit-null-no-included','initial-null-conflict','opaque-conflict'):
   current=self.workflow_response();del current['data']['relationships']['macOsVersion'];explicit=self.workflow_response()
   if defect=='name':explicit['data']['attributes']['name']='Other'
   if defect=='timestamp':explicit['data']['attributes']['lastModifiedDate']='changed'
   if defect=='id':explicit['data']['id']=REF
   if defect=='conflict':explicit['data']['relationships']['repository']=link('scmRepositories',RUN)
   if defect=='missing':
    del explicit['data']['relationships']['macOsVersion'];explicit['included']=[i for i in explicit['included'] if i['type']!='ciMacOsVersions']
   if defect=='duplicate':explicit['included'].append(copy.deepcopy(explicit['included'][-1]))
   if defect=='wrong-name':explicit['included'][-1]['attributes']['name']='Other macOS'
   if defect=='wrong-build':explicit['included'][-1]['attributes']['version']='wrong'
   if defect=='wrong-type':explicit['data']['relationships']['macOsVersion']=link('ciProducts',RUN)
   if defect=='explicit-null-no-included':
    explicit['data']['relationships']['macOsVersion']={'data':None};explicit['included']=explicit['included'][:-1]
   if defect=='initial-null-conflict':
    current['data']['relationships']['macOsVersion']={'data':None};explicit['included'][-1]['attributes']['version']='other'
   if defect=='opaque-conflict':
    current['data']['relationships']['macOsVersion']=link('ciMacOsVersions','26C91');current['included']=current['included'][:-1];explicit['included'][-1]['id']='26C92';explicit['data']['relationships']['macOsVersion']=link('ciMacOsVersions','26C92')
   c=Mock();c.list.return_value=stable_catalog();c.req.side_effect=[current,explicit]
   with self.subTest(defect=defect),self.assertRaises(ValueError):ProofWorkflowClient(c).req('GET',PROOF_WORKFLOW_PATH)
   self.assertTrue(all(x.args[0]=='GET' for x in c.req.call_args_list))
 def test_macos_opaque_id_allowed_only_with_exact_authoritative_version(self):
  for opaque in ('26C91','macOS27.3:26C91'):
   current=self.workflow_response()
   current['data']['relationships']['macOsVersion']=link('ciMacOsVersions',opaque)
   current['included'][-1]['id']=opaque
   c=Mock();c.list.return_value=stable_catalog();c.req.return_value=current
   self.assertEqual(relation(ProofWorkflowClient(c).req('GET',PROOF_WORKFLOW_PATH)['data'],'macOsVersion'),opaque)
   c.req.assert_called_once_with('GET',PROOF_WORKFLOW_PATH)
   current['included'][-1]['attributes']['version']='26C92'
   with self.assertRaises(ValueError):ProofWorkflowClient(c).req('GET',PROOF_WORKFLOW_PATH)
 def test_missing_or_unusable_macos_link_requeries_same_exact_workflow(self):
  for unavailable in ({'data':None},{'data':{}},{'data':{'type':'ciMacOsVersions'}},{'data':{'type':'ciMacOsVersions','id':0}},None):
   current=self.workflow_response();current['data']['relationships']['macOsVersion']=unavailable
   current['included']=current['included'][:-1]
   explicit=self.workflow_response();explicit['data']['relationships']['macOsVersion']={'data':None}
   explicit['included'][-1]['id']='26C91'
   c=Mock();c.list.return_value=stable_catalog();c.req.side_effect=[current,explicit]
   out=ProofWorkflowClient(c).req('GET',PROOF_WORKFLOW_PATH)
   self.assertEqual(relation(out['data'],'macOsVersion'),'26C91')
   self.assertEqual([x.args[:2] for x in c.req.call_args_list],[('GET',PROOF_WORKFLOW_PATH),('GET',PROOF_WORKFLOW_EXPLICIT_PATH)])
  current=self.workflow_response();current['included']=current['included'][:-1]
  c=Mock();c.list.return_value=stable_catalog();c.req.side_effect=[current,self.workflow_response()]
  self.assertEqual(ProofWorkflowClient(c).req('GET',PROOF_WORKFLOW_PATH),self.workflow_response())
 def test_proof_adapter_leaves_regular_client_and_unrelated_reads_untouched(self):
  c=Mock();c.list.return_value=stable_catalog();c.req.return_value={'data':{'id':REF}}
  self.assertEqual(ProofWorkflowClient(c).req('GET','/v1/ciBuildRuns/'+REF),{'data':{'id':REF}})
  c.req.assert_called_once_with('GET','/v1/ciBuildRuns/'+REF)
 def test_ui_attestation_is_exact_workflow_minute_and_immutable_api_timestamp(self):
  current=self.workflow_response();current['data']['relationships']['macOsVersion']={'data':None};current['included']=current['included'][:-1]
  c=Mock();c.list.return_value=stable_catalog();c.req.side_effect=[current,copy.deepcopy(current)]
  pc=ProofWorkflowClient(c,OBSERVATION)
  normalized=pc.req('GET',PROOF_WORKFLOW_PATH)
  self.assertIsNone(pc.fingerprint_macos(normalized['data']))
  self.assertEqual(pc.attestation,ATTESTATION)
  # Missing link remains null, not a synthetic provider ID.
  self.assertIsNone(normalized['data']['relationships']['macOsVersion']['data'])
  for change in ('timestamp','minute','workflow','product','valid-link-conflict'):
   new=copy.deepcopy(current)
   if change=='timestamp':new['data']['attributes']['lastModifiedDate']='2025-02-03T04:05:59Z'
   if change=='minute':new['data']['attributes']['lastModifiedDate']='2025-02-03T04:06:00Z'
   if change=='workflow':new['data']['id']=RUN
   if change=='product':new['data']['relationships']['product']=link('ciProducts',RUN)
   if change=='valid-link-conflict':new=self.workflow_response()
   c=Mock();c.list.return_value=stable_catalog();c.req.side_effect=[new,copy.deepcopy(new)]
   recheck=ProofWorkflowClient(c,OBSERVATION,expected_null=True);recheck.attestation=ATTESTATION
   with self.subTest(change=change),self.assertRaises(ValueError):recheck.req('GET',PROOF_WORKFLOW_PATH)
  missing=self.workflow_response();missing['data']['relationships']['macOsVersion']={'data':None};missing['included']=missing['included'][:-1]
  c=Mock();c.list.return_value=stable_catalog();c.req.side_effect=[missing,copy.deepcopy(missing)]
  with self.assertRaises(ValueError):ProofWorkflowClient(c).req('GET',PROOF_WORKFLOW_PATH)
 def test_protected_observation_and_fingerprint_bind_exact_timestamp_without_public_metadata(self):
  for date in ('2025-02-03T04:05:00Z','2025-02-03T04:05:01Z'):
   current=self.workflow_response();current['data']['attributes']['lastModifiedDate']=date
   current['data']['relationships']['macOsVersion']={'data':None};current['included']=current['included'][:-1]
   c=Mock();c.list.return_value=stable_catalog();c.req.side_effect=[current,copy.deepcopy(current)]
   with patch('apple_native_proof.verify_remote_head'),patch('apple_native_proof.workflow_snapshot',return_value=REF):
    result=discover_workflow_fingerprint(c,OBSERVATION)
   self.assertEqual(set(result),{'workflowFingerprint','macOSLinkageNull'})
   self.assertNotIn(date,str(result));self.assertNotIn(str(OBSERVATION),str(result))
   if date.endswith('00Z'):first=result['workflowFingerprint']
   else:self.assertNotEqual(first,result['workflowFingerprint'])
  self.assertEqual(validate_config(dict(CONFIG,macOSLinkageNull=False)),ROW)
  with self.assertRaises(ValueError):validate_config(dict(CONFIG,macOSLinkageNull='false'))
 def test_proof_host_build_required_in_exact_authenticated_receipt(self):
  from apple_post_test import receipt_fields,check_receipt
  record={'requestId':RID,'app':'iwatch','macOSBuild':PROOF_MACOS_BUILD,'proofWorkflowId':WORKFLOW,'proofProductId':PRODUCT};run={'row':ROW,'runId':RUN,'actionId':REF,'buildNumber':190}
  received=receipt_fields(record,run,b'archive')
  self.assertEqual(received['macOSBuild'],'26C91')
  self.assertEqual(check_receipt(received,record,run),received)
  for value in ('26C92',None):
   altered=dict(received,macOSBuild=value)
   with self.assertRaises(ValueError):check_receipt(altered,record,run)
  invalid=dict(record,app='renfo')
  with self.assertRaises(ValueError):receipt_fields(invalid,run,b'archive')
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
  c=Mock();c.list.return_value=stable_catalog(); data={'runId':RUN,'sourceRefId':REF,'actionId':'44444444-4444-4444-8444-444444444444','artifactId':'55555555-5555-4555-8555-555555555555','uiMacOSObservation':OBSERVATION}
  s=io.StringIO()
  with patch('apple_native_proof.discover_workflow_fingerprint',side_effect=RuntimeError('Apple request failed: HTTP 403')) as workflow,patch('apple_native_proof.discover_prior_log',side_effect=ValueError('private body must not escape')) as control,redirect_stdout(s):
   with self.assertRaisesRegex(ValueError,'read-only discovery incomplete'):run_discovery(c,data)
  workflow.assert_called_once_with(c,OBSERVATION);control.assert_called_once_with(c,data)
  self.assertIn('workflow snapshot): Apple HTTP 403',s.getvalue());self.assertIn('prior action and log): unrecognized validation failure',s.getvalue())
  self.assertNotIn('private body',s.getvalue());c.req.assert_not_called()
  with patch('apple_native_proof.discover_workflow_fingerprint',return_value={'workflowFingerprint':'a'*64,'macOSLinkageNull':True}),patch('apple_native_proof.discover_prior_log',return_value={'format':'zip'}):
   self.assertEqual(run_discovery(c,data),{'workflowFingerprint':'a'*64,'macOSLinkageNull':True,'logPolicy':{'format':'zip'}})
  with patch('apple_native_proof.discover_workflow_fingerprint') as workflow,patch('apple_native_proof.discover_prior_log') as control:
   with self.assertRaises(ValueError):run_discovery(c,{'private':'invalid'})
  workflow.assert_not_called();control.assert_not_called()
 def test_workflow_private_config_is_masked_in_public_actions_logs(self):
  p=Path(__file__).resolve().parents[3]/'.github/workflows/marketing-native-post-test-proof.yml';source=p.read_text()
  self.assertIn('RECOVER_FROM_RUN: '+chr(36)+'{{ inputs.recover_from_run }}',source)
  self.assertIn("inputs.recover_from_run != '' && (inputs.discover_log_policy || inputs.execute)",source)
  for name in ('ASC_NATIVE_POST_TEST_DISCOVERY_CONFIG','ASC_NATIVE_POST_TEST_PROOF_CONFIG'):
   self.assertIn('${{ secrets.'+name+' }}',source)
   self.assertNotIn('${{ vars.'+name+' }}',source)
 def test_discovery_ids_are_supplied_only_by_protected_config(self):
  data={'runId':RUN,'sourceRefId':REF,'actionId':'44444444-4444-4444-8444-444444444444','artifactId':'55555555-5555-4555-8555-555555555555','uiMacOSObservation':OBSERVATION}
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
  t=Memory();c=Mock();c.list.return_value=stable_catalog();c.req.return_value={'data':{'id':RUN,'attributes':{'sourceCommit':{'commitSha':ROW['sha']}}}}
  with patch('apple_native_proof.verify_remote_head'),patch('apple_native_proof.workflow_snapshot',return_value=REF):
   started=prepare_run(t,c,CONFIG,RID,'123',True);self.assertEqual(started['runId'],RUN)
   self.assertEqual(prepare_run(t,c,CONFIG,RID,'123',True),started)
   with self.assertRaises(ValueError):prepare_run(t,c,CONFIG,RID,'124',True)
  c.req.assert_called_once();self.assertEqual(c.req.call_args.args[:2],('POST','/v1/ciBuildRuns'))
  self.assertEqual(c.req.call_args.args[2]['data']['relationships']['workflow']['data']['id'],WORKFLOW)
 def test_preflight_no_post_or_objects(self):
  t=Memory();c=Mock();c.list.return_value=stable_catalog()
  with patch('apple_native_proof.verify_remote_head'),patch('apple_native_proof.workflow_snapshot',return_value=REF):self.assertIsNone(prepare_run(t,c,CONFIG,RID,'123',False))
  c.req.assert_not_called();self.assertFalse(t.objects)
  c.list.return_value=stable_catalog()[1:]
  with self.assertRaisesRegex(ValueError,'stable compatible macOS host changed'):prepare_run(t,c,CONFIG,RID,'123',True)
  c.req.assert_not_called();self.assertFalse(t.objects)
 def test_ambiguous_claim_never_reposts(self):
  t=Memory();c=Mock();c.list.return_value=stable_catalog();c.req.side_effect=TimeoutError()
  with patch('apple_native_proof.verify_remote_head'),patch('apple_native_proof.workflow_snapshot',return_value=REF):
   with self.assertRaises(TimeoutError):prepare_run(t,c,CONFIG,RID,'123',True)
   with self.assertRaisesRegex(ValueError,'ambiguous'):prepare_run(t,c,CONFIG,RID,'123',True)
  self.assertEqual(c.req.call_count,1)
 def test_proof_cannot_reuse_an_existing_studio_request(self):
  t=Memory();c=Mock();c.list.return_value=stable_catalog();t.objects[f'/{BUCKET}/studio/requests/{RID}.json']=b'existing'
  with self.assertRaises(ValueError):prepare_run(t,c,CONFIG,RID,'123',True)
  c.req.assert_not_called()
 def test_scoped_proof_write_and_existing_recovery_and_smoke_paths(self):
  from review_batch import request
  for path in (proof_path(RID,'claim'),proof_path(RID,'started'),proof_path(RID,'result'),f'/{BUCKET}/studio/captures/{RID}/recovery-after-123.json',f'/{BUCKET}/studio/smoke/{RID}/result.json'):
   self.assertEqual(request(path,'a'*32,'b'*64,b'x').full_url,'https://'+HOST+path)
  with self.assertRaises(ValueError):proof_path(RID,'arbitrary')
 def test_no_final_result_without_verified_receipt(self):
  t=Memory(); c=Mock();c.list.return_value=stable_catalog();c.req.return_value={'data':{'id':RUN,'attributes':{}}}
  with patch('apple_native_proof.verify_remote_head'),patch('apple_native_proof.workflow_snapshot',return_value=REF),patch('apple_native_proof.wait_post',side_effect=ValueError('no lease')):
   with self.assertRaisesRegex(ValueError,'no lease'):run_proof(t,c,CONFIG,RID,'123',True)
  self.assertNotIn(proof_path(RID,'result'),t.objects)
 def test_recovery_diagnostics_only_expose_fixed_safe_categories(self):
  private='private signed URL or secret'
  self.assertEqual(safe_recovery_reason(ValueError('expected authenticated Apple log member missing')),'expected authenticated Apple log member missing')
  self.assertEqual(safe_recovery_reason(ValueError(private)),'unrecognized validation failure')
  self.assertEqual(safe_recovery_reason(KeyError(private)),'missing or incompatible response field')
  self.assertEqual(safe_recovery_reason(RuntimeError(private)),'unexpected runtime error')
  self.assertNotIn(private,safe_recovery_reason(ValueError(private)))
 def test_existing_proof_recovery_never_prepares_or_posts_or_issues_lease(self):
  t=Memory();c=Mock();marker={'schemaVersion':1,'proofId':RID,'githubRunId':'123','configSha256':hashv(CONFIG)}
  run={'row':ROW,'sourceRefId':REF,'runId':RUN};ready={**run,'actionId':REF,'buildNumber':191}
  t.objects[proof_path(RID,'claim')]=canonical(marker);t.objects[proof_path(RID,'started')]=canonical({'claim':marker,'run':run})
  with patch('apple_native_proof.prepare_run') as prepare,patch('apple_native_proof.wait_post') as wait,patch('apple_native_proof.verify_post_run',return_value=ready) as verify,patch('apple_native_proof.finish_proof',return_value={'status':'verified-native-proof'}) as finish:
   self.assertEqual(recover_proof(t,c,CONFIG,RID,'123'),{'status':'verified-native-proof'})
   prepare.assert_not_called();wait.assert_not_called();c.req.assert_not_called()
   self.assertIsInstance(verify.call_args.args[0],ReadOnlyProofClient)
   self.assertEqual(finish.call_args.args[4:6],('123',ready))
   with self.assertRaises(ValueError):recover_proof(t,c,CONFIG,RID,'124')
  with self.assertRaises(ValueError):ReadOnlyProofClient(c).req('POST','/v1/ciBuildRuns',{})
  c.req.assert_not_called()
 def test_verified_five_native_pngs_finish_proof_only_and_tampering_fails(self):
  from apple_post_test import receipt_fields
  from PIL import Image
  png=io.BytesIO(); Image.new('RGB',(2752,2064),'black').save(png,format='PNG'); pixels=png.getvalue()
  ready={'row':ROW,'sourceRefId':REF,'runId':RUN,'actionId':'44444444-4444-4444-8444-444444444444','buildNumber':190}
  logid='55555555-5555-4555-8555-555555555555';record={'requestId':RID,'app':'iwatch','macOSBuild':PROOF_MACOS_BUILD,'proofWorkflowId':WORKFLOW,'proofProductId':PRODUCT}
  manifest={'schemaVersion':1,'app':'iWatch','source':{'kind':'xcode-cloud-native','result':'passed','runID':RUN},'width':2752,'height':2064,'build':{'baseSHA':ROW['sha'],'device':'iPad Pro 13-inch (M5)','orientation':'landscape','posture':None,'profile':'ipad','osVersion':'27.3','osBuild':'24C64'},'files':{}}
  archive=io.BytesIO()
  with zipfile.ZipFile(archive,'w') as z:
   for name in source_expected('iwatch',ready)-{'capture.json'}:
    z.writestr(name,pixels);manifest['files'][name]={'bytes':len(pixels),'sha256':hashlib.sha256(pixels).hexdigest()}
   z.writestr('capture.json',canonical(manifest))
  body=archive.getvalue();receipt=receipt_fields(record,ready,body)
  for payload,success in ((body,True),(body[:-1]+b'X',False)):
   t=Memory();c=Mock();c.list.return_value=stable_catalog();c.req.return_value={'data':{'id':RUN,'attributes':{}}}
   path=native_path(RID,RUN);t.objects[path]=payload;t.objects[lease_path(RUN)]=canonical({'identity':identity(record,ready),'objectPath':path})
   with patch('apple_native_proof.verify_remote_head'),patch('apple_native_proof.workflow_snapshot',return_value=REF),patch('apple_native_proof.wait_post',return_value=[ready]),patch('apple_native_proof.authenticated_log_receipt',return_value=(receipt,logid)):
    if success:
     final=run_proof(t,c,CONFIG,RID,'123',True);self.assertEqual(final['status'],'verified-native-proof');self.assertEqual(len(final['files']),5)
     self.assertEqual(set(t.objects),{path,lease_path(RUN),proof_path(RID,'claim'),proof_path(RID,'started'),proof_path(RID,'result'),receipt_path(RID,RUN)})
    else:
     with self.assertRaises(ValueError):run_proof(t,c,CONFIG,RID,'123',True)
     self.assertNotIn(proof_path(RID,'result'),t.objects)
if __name__=='__main__':unittest.main()
