import copy,json,os,unittest
from unittest.mock import Mock,patch
from test_capture_config_reference import setup,REC,REQUEST
from test_native_source_refresh import reviewed,NEW
from xcode_capture import canonical,hashv,ROLE_APPEARANCES
from native_matrix_preflight import preflight_path
from capture_hosted import capture_path
from capture_config import config_ref_path,record_config_reference,select_config
from review_batch import BUCKET,request

PATH=f'/{BUCKET}/studio/preflight/current-source.json'
NEXT='44444444-4444-4444-8444-444444444444'

def activation(t,old,rid,sources=None,change=None):
    sources=sources or reviewed(old['config']);cfg=copy.deepcopy(old['config']);refs=copy.deepcopy(old['refs'])
    for app,rows in cfg['apps'].items():
        for r in rows:r['sha']=sources[app]['captureSha']
    if change:change(cfg,refs)
    row={'discoveryId':rid,'configSha256':hashv(cfg),'previousDiscoveryId':old['discoveryId'],'previousConfigSha256':old['configSha256'],'reviewedSources':sources}
    intent={'schemaVersion':1,**{k:v for k,v in row.items() if k!='configSha256'}}
    result={'schemaVersion':1,'discoveryId':rid,'inputSha256':hashv(intent),'configSha256':row['configSha256'],'config':cfg,'refs':refs}
    t.objects[preflight_path(rid)]=canonical(result)
    return row,result

def pointer(t,rows):t.objects[PATH]=canonical({'schemaVersion':1,'activations':rows})
def journal(t,digest):t.objects[capture_path(REQUEST,'started-0.json')]=canonical({'schemaVersion':1,'requestId':REQUEST,'app':'iwatch','configSha256':digest,'runs':[]})

class CurrentSourcePointerTests(unittest.TestCase):
    def test_absent_pointer_preserves_bootstrap_and_legacy(self):
        from capture_config import active_reference
        t,old,legacy,env=setup();self.assertEqual(active_reference(t,env),old)
        self.assertEqual(select_config(t,REC,env),old['config'])
        self.assertIsNone(active_reference(t,{'ASC_CAPTURE_CONFIG':json.dumps(legacy)}))
        self.assertEqual(select_config(t,REC,{'ASC_CAPTURE_CONFIG':json.dumps(legacy)}),legacy)

    def test_valid_chain_selects_latest_and_records_exact_pointer(self):
        from capture_config import active_reference
        t,old,_,env=setup();a,result=activation(t,old,NEW);pointer(t,[a]);self.assertEqual(active_reference(t,env),result)
        b,result2=activation(t,result,NEXT,{app:{'mainSha':str(i+1)*40,'captureSha':str(i+7)*40} for i,app in enumerate(ROLE_APPEARANCES)});pointer(t,[a,b]);self.assertEqual(active_reference(t,env),result2)
        selected=select_config(t,REC,env);self.assertEqual(selected,result2['config']);journal(t,result2['configSha256']);record_config_reference(t,REC,selected,env)
        mark=json.loads(t.objects[config_ref_path(REC)]);self.assertEqual(mark['discoveryId'],NEXT);self.assertEqual(mark['configSha256'],result2['configSha256'])
        # Never modify the owner pointer or old immutable results.
        self.assertEqual(json.loads(t.objects[PATH]),{'schemaVersion':1,'activations':[a,b]})

    def test_historical_and_legacy_recovery_ignore_malformed_current_pointer(self):
        from capture_config import active_reference
        t,old,legacy,env=setup();journal(t,old['configSha256']);record_config_reference(t,REC,old['config'],env)
        t.objects[PATH]=b'bad';env['RECOVER_FROM_RUN']='123';self.assertEqual(select_config(t,REC,env),old['config'])
        del t.objects[config_ref_path(REC)];journal(t,hashv(legacy));self.assertEqual(select_config(t,REC,env),legacy)
        with self.assertRaises(ValueError):active_reference(t,env)

    def test_pointer_changes_between_selection_and_claim_fail_before_record(self):
        t,old,_,env=setup();selected=select_config(t,REC,env);journal(t,old['configSha256']);a,_=activation(t,old,NEW);pointer(t,[a])
        with self.assertRaises(ValueError):record_config_reference(t,REC,selected,env)
        self.assertNotIn(config_ref_path(REC),t.objects)

    def test_malformed_or_noncanonical_or_unanchored_pointer_fails_closed(self):
        from capture_config import active_reference,MAX_ACTIVATIONS
        for bad in ('json','noncanonical','empty','extra','wrongprevious','badinput','oversize','duplicate','missingbootstrap','partialbootstrap','missingresult'):
            with self.subTest(bad=bad):
                t,old,_,env=setup();a,result=activation(t,old,NEW);rows=[a];pointer(t,rows)
                if bad=='json':t.objects[PATH]=b'junk'
                elif bad=='noncanonical':t.objects[PATH]=json.dumps({'schemaVersion':1,'activations':rows},indent=2).encode()
                elif bad=='empty':pointer(t,[])
                elif bad=='extra':a['unrelated']=True;pointer(t,rows)
                elif bad=='wrongprevious':a['previousConfigSha256']='f'*64;pointer(t,rows)
                elif bad=='badinput':result['inputSha256']='f'*64;t.objects[preflight_path(NEW)]=canonical(result)
                elif bad=='oversize':pointer(t,rows*(MAX_ACTIVATIONS+1))
                elif bad=='duplicate':pointer(t,[a,a])
                elif bad=='missingbootstrap':env.pop('ASC_NATIVE_MATRIX_DISCOVERY_ID');env.pop('ASC_NATIVE_MATRIX_CONFIG_SHA256')
                elif bad=='partialbootstrap':env.pop('ASC_NATIVE_MATRIX_CONFIG_SHA256')
                elif bad=='missingresult':del t.objects[preflight_path(NEW)]
                with self.assertRaises((ValueError,KeyError)):active_reference(t,env)
                with self.assertRaises((ValueError,KeyError)):select_config(t,REC,env)

    def test_recomputed_valid_digest_cannot_activate_non_source_policy_changes(self):
        from capture_config import active_reference
        for label,change in [('resource',lambda c,r:c.update(resourceSha256='f'*64)),('fixture',lambda c,r:c['apps']['renfo'][0].update(fixtureSha256='e'*64)),('workflow',lambda c,r:c['apps']['iwatch'][0].update(workflowFingerprint='f'*64)),('log',lambda c,r:c['postTestLogPolicies']['iwatch'].update(format='other')),('ref',lambda c,r:r[0].update(sourceRefId='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')),('wrong source',lambda c,r:c['apps']['iwatch'][0].update(sha='f'*40))]:
            with self.subTest(label=label):
                t,old,_,env=setup();a,_=activation(t,old,NEW,change=change);pointer(t,[a])
                with self.assertRaises(ValueError):active_reference(t,env)

    def test_fixed_pointer_get_only_no_other_paths(self):
        self.assertEqual(request(PATH,'a'*32,'b'*64).method,'GET')
        with self.assertRaises(ValueError):request(PATH,'a'*32,'b'*64,b'body')
        with self.assertRaises(ValueError):request(PATH.replace('current-source','arbitrary-source'),'a'*32,'b'*64)

    def test_refresh_main_uses_active_not_bootstrap_and_cannot_write_pointer(self):
        from native_source_refresh import main
        t,old,_,env=setup();a,res=activation(t,old,NEW);pointer(t,[a]);before=copy.deepcopy(t.objects)
        fake={**env,'GITHUB_REPOSITORY':'Tygann/Portfolio','GITHUB_REF':'refs/heads/main','GITHUB_EVENT_NAME':'workflow_dispatch','REVIEWED_SOURCES':json.dumps(reviewed(res['config'])),'DISCOVERY_ID':NEXT,'MARKETING_R2_WRITER_ACCESS_KEY_ID':'fake','MARKETING_R2_WRITER_SECRET_ACCESS_KEY':'fake'}
        with patch.dict(os.environ,fake,clear=True),patch('native_source_refresh.Transport',return_value=t),patch('native_source_refresh.ReadOnlyClient',return_value=Mock()),patch('native_source_refresh.token_factory',return_value=Mock()),patch('native_source_refresh.refresh') as refresh:
            main();args=refresh.call_args.args;self.assertEqual(args[2:5],(NEW,res['configSha256'],NEXT))
        self.assertEqual(t.objects,before)

if __name__=='__main__':unittest.main()
