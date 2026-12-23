import copy, json, os, unittest
from pathlib import Path
from unittest.mock import Mock, patch
from test_capture_config_reference import setup
from test_xcode_capture import U
from xcode_capture import ROLE_APPEARANCES, canonical, hashv
from native_matrix_preflight import ReadOnlyClient, preflight_path
from review_batch import BUCKET

NEW='33333333-3333-4333-8333-333333333333'

def reviewed(cfg):
    return {app:{'mainSha':str(i+1)*40,'captureSha':str(i+4)*40} for i,app in enumerate(ROLE_APPEARANCES)}

class NativeSourceRefreshTests(unittest.TestCase):
    def test_only_exact_source_sha_changes_and_existing_result_stays_immutable(self):
        from native_source_refresh import refresh
        t,old,_,env=setup();initial=copy.deepcopy(t.objects);sources=reviewed(old['config'])
        with patch('native_source_refresh.verify_reviewed_sources') as verify,patch('native_source_refresh.workflow_snapshot',return_value=U(502)) as snap:
            result=refresh(Mock(),t,old['discoveryId'],old['configSha256'],NEW,sources)
        self.assertEqual(snap.call_count,13);self.assertEqual(verify.call_count,6)
        cfg=copy.deepcopy(old['config'])
        for app,rows in cfg['apps'].items():
            for row in rows:row['sha']=sources[app]['captureSha']
        self.assertEqual(result['config'],cfg);self.assertEqual(result['refs'],old['refs'])
        self.assertEqual(result['configSha256'],hashv(cfg));self.assertNotEqual(result['configSha256'],old['configSha256'])
        self.assertEqual(set(t.objects)-set(initial),{preflight_path(NEW)})
        self.assertTrue(all(t.objects[k]==v for k,v in initial.items()))
        self.assertEqual(t.objects[preflight_path(NEW)],canonical(result))
        from capture_config import result_config
        self.assertEqual(result_config(t,NEW,result['configSha256']),cfg)

    def test_source_or_workflow_or_ref_drift_no_write(self):
        from native_source_refresh import refresh
        for kind in ('head','workflow','ref','late-head'):
            with self.subTest(kind=kind):
                t,old,_,_=setup();initial=copy.deepcopy(t.objects)
                with patch('native_source_refresh.verify_reviewed_sources') as verify,patch('native_source_refresh.workflow_snapshot',return_value=U(502)) as snap:
                    if kind=='head':verify.side_effect=ValueError('bad head')
                    elif kind=='workflow':snap.side_effect=ValueError('fingerprint changed')
                    elif kind=='ref':snap.return_value=U(503)
                    else:verify.side_effect=[None]*5+[ValueError('head changed during preflight')]
                    with self.assertRaises(ValueError):refresh(Mock(),t,old['discoveryId'],old['configSha256'],NEW,reviewed(old['config']))
                self.assertEqual(t.objects,initial)

    def test_bad_inputs_and_collision_stop_before_apple_calls(self):
        from native_source_refresh import refresh
        for kind in ('noop','missing','bad-sha','extra','same-id','existing-object','wrong-digest'):
            with self.subTest(kind=kind):
                t,old,_,_=setup();sources=reviewed(old['config']);rid=NEW;digest=old['configSha256']
                if kind=='noop':
                    for app in sources:sources[app]['captureSha']=old['config']['apps'][app][0]['sha']
                elif kind=='missing':del sources['renfo']
                elif kind=='bad-sha':sources['iwatch']['mainSha']='main'
                elif kind=='extra':sources['iwatch']['branch']='other'
                elif kind=='same-id':rid=old['discoveryId']
                elif kind=='existing-object':t.objects[preflight_path(NEW)]=b'prior'
                elif kind=='wrong-digest':digest='f'*64
                before=copy.deepcopy(t.objects)
                with patch('native_source_refresh.workflow_snapshot') as snap,patch('native_source_refresh.verify_reviewed_sources') as verify:
                    with self.assertRaises((ValueError,KeyError)):refresh(Mock(),t,old['discoveryId'],digest,rid,sources)
                    snap.assert_not_called();verify.assert_not_called()
                self.assertEqual(t.objects,before)

    def test_git_exact_refs_and_both_ancestors(self):
        from native_source_refresh import verify_reviewed_sources
        t,old,_,_=setup();row=old['config']['apps']['iwatch'][0];s=reviewed(old['config'])['iwatch']
        run=Mock();run.side_effect=['', '', s['mainSha'],s['captureSha'],'','',s['mainSha']+'\trefs/heads/main',s['captureSha']+'\trefs/heads/'+row['branch']]
        verify_reviewed_sources('iwatch',row['branch'],row['sha'],s,git=run)
        args=[x.args[0] for x in run.call_args_list]
        self.assertEqual([a[-2:] for a in args if 'merge-base' in a],[[s['mainSha'],s['captureSha']],[row['sha'],s['captureSha']]])
        for idx in (2,3,4,5,6,7):
            vals=['', '', s['mainSha'],s['captureSha'],'','',s['mainSha']+'\trefs/heads/main',s['captureSha']+'\trefs/heads/'+row['branch']];vals[idx]=ValueError('moved or not ancestor') if idx in (4,5) else 'f'*40
            git=Mock(side_effect=vals)
            with self.assertRaises(ValueError):verify_reviewed_sources('iwatch',row['branch'],row['sha'],s,git=git)

    def test_git_child_does_not_inherit_protected_credentials(self):
        from native_source_refresh import git_read
        with patch.dict(os.environ,{'ASC_PRIVATE_KEY':'fake-secret','MARKETING_R2_WRITER_SECRET_ACCESS_KEY':'fake-secret','GITHUB_TOKEN':'fake-secret','GIT_CONFIG_COUNT':'1'},clear=False),patch('native_source_refresh.subprocess.check_output',return_value='ok') as call:
            self.assertEqual(git_read(['ls-remote','https://github.com/Tygann/iWatch.git','refs/heads/main']),'ok')
        env=call.call_args.kwargs['env']
        for k in ('ASC_PRIVATE_KEY','MARKETING_R2_WRITER_SECRET_ACCESS_KEY','GITHUB_TOKEN','GIT_CONFIG_COUNT'):self.assertNotIn(k,env)
        self.assertEqual(env['GIT_TERMINAL_PROMPT'],'0')
        self.assertEqual(env['GIT_CONFIG_GLOBAL'],os.devnull)

    def test_workflow_mode_is_manual_main_only_read_only(self):
        body=(Path(__file__).resolve().parents[3]/'.github/workflows/marketing-native-matrix-preflight.yml').read_text()
        self.assertIn('source-refresh',body);self.assertIn('ASC_NATIVE_MATRIX_DISCOVERY_ID: ${{ vars.ASC_NATIVE_MATRIX_DISCOVERY_ID }}',body)
        self.assertIn('ASC_NATIVE_MATRIX_CONFIG_SHA256: ${{ vars.ASC_NATIVE_MATRIX_CONFIG_SHA256 }}',body)
        self.assertIn("github.ref == 'refs/heads/main'",body);self.assertNotIn('execute:',body)
        self.assertNotIn('ASC_MARKETING_PRIVATE_KEY',body);self.assertNotIn('upload-artifact',body)

if __name__=='__main__':unittest.main()
