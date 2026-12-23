import copy,json,unittest,os
from unittest.mock import patch
from pathlib import Path
from test_capture_hosted import Memory
from test_xcode_capture import Fake,U
from test_native_matrix_preflight import sample,POLICY,RID
from xcode_capture import canonical,hashv,ROLE_APPEARANCES
from review_batch import BUCKET
from capture_hosted import capture_path

REQUEST='22222222-2222-4222-8222-222222222222'
REC={'schemaVersion':1,'requestId':REQUEST,'app':'iwatch','action':'capture','status':'queued'}

def setup():
    data=sample();config=data['candidateConfig'];rows=[r for app,x in config['apps'].items() for r in x];ui={o['workflowId']:o for o in data['uiObservations']}
    for r in rows:r['postTestHost']={**ui[r['workflowId']],'apiLastModifiedDate':'2026-12-22T00:00:00Z','apiLinkage':'macOS27'}
    config['postTestLogPolicies']={app:POLICY for app in ROLE_APPEARANCES}
    refs=[{'app':app,'role':r['role'],'appearance':r['appearance'],'sourceRefId':U(502)} for app,rows in config['apps'].items() for r in rows]
    result={'schemaVersion':1,'discoveryId':RID,'inputSha256':'b'*64,'configSha256':hashv(config),'config':config,'refs':refs}
    legacy=Fake().config;t=Memory()
    t.objects[f'/{BUCKET}/studio/preflight/{RID}/result.json']=canonical(result)
    env={'ASC_CAPTURE_CONFIG':json.dumps(legacy),'ASC_NATIVE_MATRIX_DISCOVERY_ID':RID,'ASC_NATIVE_MATRIX_CONFIG_SHA256':result['configSha256']}
    return t,result,legacy,env

class ConfigReferenceTests(unittest.TestCase):
    def test_new_native_selection_and_legacy_default(self):
        from capture_config import select_config
        t,result,legacy,env=setup()
        self.assertEqual(select_config(t,REC,env),result['config'])
        self.assertEqual(select_config(t,REC,{'ASC_CAPTURE_CONFIG':json.dumps(legacy)}),legacy)
    def test_explicit_invalid_reference_never_falls_back(self):
        from capture_config import select_config
        for case in ('missing_id','missing_digest','wrong_digest','missing_object','tamper','wrong_refs'):
            t,result,legacy,env=setup();path=f'/{BUCKET}/studio/preflight/{RID}/result.json'
            if case=='missing_id':env.pop('ASC_NATIVE_MATRIX_DISCOVERY_ID')
            elif case=='missing_digest':env.pop('ASC_NATIVE_MATRIX_CONFIG_SHA256')
            elif case=='wrong_digest':env['ASC_NATIVE_MATRIX_CONFIG_SHA256']='f'*64
            elif case=='missing_object':del t.objects[path]
            elif case=='tamper':result['config']['resourceSha256']='0'*64;t.objects[path]=canonical(result)
            else:result['refs'].pop();t.objects[path]=canonical(result)
            with self.subTest(case=case),self.assertRaises((ValueError,KeyError)):select_config(t,REC,env)
    def test_existing_immutable_legacy_owner_preserved_and_native_digest_bound(self):
        from capture_config import select_config
        t,result,legacy,env=setup();path=capture_path(REQUEST,'started-0.json')
        def journal(digest):return canonical({'schemaVersion':1,'requestId':REQUEST,'app':'iwatch','configSha256':digest,'runs':[]})
        t.objects[path]=journal(hashv(legacy));env['RECOVER_FROM_RUN']='111'
        self.assertEqual(select_config(t,REC,env),legacy)
        t.objects[path]=journal(result['configSha256']);self.assertEqual(select_config(t,REC,env),result['config'])
        t.objects[path]=journal('c'*64)
        with self.assertRaises(ValueError):select_config(t,REC,env)
        del t.objects[path]
        with self.assertRaises(ValueError):select_config(t,REC,env)
    def test_workflow_reference_inputs_in_all_capture_phases(self):
        source=(Path(__file__).resolve().parents[3]/'.github/workflows/screenshot-studio.yml').read_text()
        self.assertEqual(source.count('ASC_NATIVE_MATRIX_DISCOVERY_ID: ${{ vars.ASC_NATIVE_MATRIX_DISCOVERY_ID }}'),4)
        self.assertEqual(source.count('ASC_NATIVE_MATRIX_CONFIG_SHA256: ${{ vars.ASC_NATIVE_MATRIX_CONFIG_SHA256 }}'),4)
        self.assertEqual(source.count('ASC_CAPTURE_CONFIG: ${{ vars.ASC_CAPTURE_CONFIG }}'),4)
        self.assertIn('CAPTURE_PHASE: transport',source)

    def test_native_ref_remains_pinned_when_protected_current_reference_advances(self):
        from capture_config import select_config,record_config_reference,config_ref_path
        t,result,legacy,env=setup()
        t.objects[capture_path(REQUEST,'started-0.json')]=canonical({'schemaVersion':1,'requestId':REQUEST,'app':'iwatch','configSha256':result['configSha256'],'runs':[]})
        record_config_reference(t,REC,result['config'],env)
        self.assertIn(config_ref_path(REC),t.objects)
        env['ASC_NATIVE_MATRIX_DISCOVERY_ID']='33333333-3333-4333-8333-333333333333'
        env['ASC_NATIVE_MATRIX_CONFIG_SHA256']='f'*64
        env['RECOVER_FROM_RUN']='111'
        self.assertEqual(select_config(t,REC,env),result['config'])
        bad=json.loads(t.objects[config_ref_path(REC)]);bad['configSha256']='a'*64;t.objects[config_ref_path(REC)]=canonical(bad)
        with self.assertRaises(ValueError):select_config(t,REC,env)

    def test_ref_marker_is_allowed_exact_path_only(self):
        from capture_config import config_ref_path
        from review_batch import request
        self.assertEqual(request(config_ref_path(REC),'a'*32,'b'*64,b'test').headers['If-none-match'],'*')
        with self.assertRaises(ValueError):request(f'/{BUCKET}/studio/captures/{REQUEST}/config-anything.json','a'*32,'b'*64,b'test')

    def test_dispatch_pins_config_reference_before_first_apple_start(self):
        from capture_hosted import dispatch
        from capture_config import config_ref_path
        t,result,legacy,env=setup();cfg=result['config'];rows=cfg['apps']['iwatch']
        runs=[{'row':r,'sourceRefId':U(502),'runId':U(100+i)} for i,r in enumerate(rows)]
        def start(client,config,app,save):
            marker=json.loads(t.objects[config_ref_path(REC)])
            self.assertEqual(marker['configSha256'],result['configSha256'])
            self.assertEqual(marker['discoveryId'],RID)
            self.assertEqual(json.loads(t.objects[capture_path(REQUEST,'started-0.json')])['configSha256'],result['configSha256'])
            save(runs);return runs
        with patch.dict(os.environ,env,clear=False),patch('capture_hosted.start',side_effect=start) as s,patch('capture_hosted.wait_post',return_value=runs):
            dispatch(t,REC,cfg,'123',True,Fake())
            s.assert_called_once()

if __name__=='__main__':unittest.main()
