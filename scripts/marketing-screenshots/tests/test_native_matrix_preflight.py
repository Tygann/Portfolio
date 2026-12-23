import copy, json, unittest
from pathlib import Path
from unittest.mock import Mock,patch
from test_xcode_capture import Fake,U
from test_post_matrix import config
from xcode_capture import ROLE_APPEARANCES,hashv,link
from review_batch import request,BUCKET

RID='11111111-1111-4111-8111-111111111111'
POLICY={'format':'zip','fileNameTemplate':'{product} Build {build} Logs for {scheme} test-without-building on {device} (default runtime).zip','members':['{product} Build {build} Logs for {scheme} test-without-building on {device} (default runtime)/ci_post_xcodebuild.log']}

def sample():
    data={'schemaVersion':1,'discoveryId':RID,'candidateConfig':{'schemaVersion':1,'apps':{},'postTestApps':list(ROLE_APPEARANCES),'artifactHosts':['cvws.icloud-content.com'],'resourceSha256':'1'*64},'uiObservations':[],'priorRuns':{}}
    counter=1
    for app,profiles in ROLE_APPEARANCES.items():
        rows=[]
        for role,appearance in profiles:
            row=copy.deepcopy(config().config['apps']['iwatch'][0]);row.update(role=role,appearance=appearance,workflowId=U(counter),productId=U(500))
            row.pop('postTestHost')
            if app=='homestead':row.pop('fixtureSha256')
            rows.append(row);counter+=1
            data['uiObservations'].append({'workflowId':row['workflowId'],'productId':row['productId'],'selection':'Latest Release','name':'macOS Golden Gate 27.3.1','build':'26C91','uiModifiedMinuteUTC':'2026-12-22T00:00Z'})
        data['candidateConfig']['apps'][app]=rows
        data['priorRuns'][app]={'row':copy.deepcopy(rows[0]),'runId':U(counter+600),'actionId':U(counter+800),'sourceRefId':U(502)}
    return data

class NativePreflightTests(unittest.TestCase):
    def test_readonly_client_rejects_post_before_request(self):
        from native_matrix_preflight import ReadOnlyClient
        c=object.__new__(ReadOnlyClient)
        with patch('xcode_capture.CloudClient.req') as request:
            with self.assertRaises(ValueError):c.req('POST','/v1/ciBuildRuns',{})
            request.assert_not_called()
    def test_private_create_only_result_scope_and_schema(self):
        from native_matrix_preflight import run,preflight_path
        data=sample();t=Mock();c=Mock();t.read.return_value=None
        def discover(client,app,row,ui):
            row=copy.deepcopy(row);row['postTestHost']={**ui,'apiLastModifiedDate':'2026-12-22T00:00:00Z','apiLinkage':'macOS27'};return row,U(502)
        with patch('native_matrix_preflight.discover_row',side_effect=discover),patch('native_matrix_preflight.discover_log',return_value=POLICY):
            result=run(c,t,data,RID)
        p=preflight_path(RID);t.exact.assert_called_once()
        self.assertEqual(t.exact.call_args.args[0],p)
        self.assertEqual(json.loads(t.exact.call_args.args[1]),result)
        self.assertEqual(result['configSha256'],hashv(result['config']))
        self.assertEqual(len(result['refs']),13)
        self.assertEqual(set(result['config']['postTestLogPolicies']),set(ROLE_APPEARANCES))
        self.assertEqual(request(p,'a'*32,'b'*64,b'x').headers['If-none-match'],'*')
        with self.assertRaises(ValueError):request(f'/{BUCKET}/studio/preflight/{RID}/arbitrary.json','a'*32,'b'*64,b'x')
    def test_failure_does_not_write_partial_config(self):
        from native_matrix_preflight import run
        data=sample();t=Mock();t.read.return_value=None
        with patch('native_matrix_preflight.discover_log',side_effect=ValueError('private log detail')),patch('native_matrix_preflight.discover_row') as rows:
            with self.assertRaises(ValueError):run(Mock(),t,data,RID)
            rows.assert_not_called();t.exact.assert_not_called()
        data['candidateConfig']['unrelatedSecret']='not permitted'
        with patch('native_matrix_preflight.discover_log') as logs:
            with self.assertRaises(ValueError):run(Mock(),t,data,RID)
            logs.assert_not_called();t.exact.assert_not_called()
        del data['candidateConfig']['unrelatedSecret']
        data['uiObservations'].pop()
        with patch('native_matrix_preflight.discover_log') as logs:
            with self.assertRaises(ValueError):run(Mock(),t,data,RID)
            logs.assert_not_called();t.exact.assert_not_called()
    def test_workflow_no_execute_and_only_protected_env(self):
        path=Path(__file__).resolve().parents[3]/'.github/workflows/marketing-native-matrix-preflight.yml'
        body=path.read_text()
        self.assertIn("github.ref == 'refs/heads/main'",body)
        self.assertIn('environment: marketing-fixtures',body)
        self.assertIn('secrets.ASC_CAPTURE_PRIVATE_KEY',body)
        self.assertIn('secrets.ASC_NATIVE_MATRIX_DISCOVERY_CONFIG',body)
        self.assertNotIn('execute:',body);self.assertNotIn('upload-artifact',body)
        self.assertNotIn('ASC_MARKETING_PRIVATE_KEY',body)

    def test_exact_historical_log_inventory_no_text_read(self):
        from native_matrix_preflight import discover_log,LOG_TEMPLATE
        import io,zipfile
        data=sample();old=data['priorRuns']['iwatch'];row=old['row']
        name=LOG_TEMPLATE.format(product='iWatch',build=189,scheme=row['scheme'],device='iPhone 18 Pro')
        def archive(extra=False):
            b=io.BytesIO()
            with zipfile.ZipFile(b,'w') as z:
                for member in ('ci_pre_xcodebuild.log','xcodebuild-test-without-building.log','ci_post_xcodebuild.log'):
                    z.writestr(name[:-4]+'/'+member,'private log contents')
                if extra:z.writestr('unexpected.log','should be refused')
            return b.getvalue()
        for invalid in (False,True):
            payload=archive(invalid);c=Mock()
            attrs={'fileType':'LOG_BUNDLE','fileName':name,'fileSize':len(payload),'downloadUrl':'https://cvws.icloud-content.com/private'}
            c.req.side_effect=[{'data':{'id':row['productId'],'attributes':{'name':'iWatch','productType':'APP'}}},{'data':{'attributes':attrs}}]
            c.list.return_value=[{'id':U(900),'attributes':attrs}]
            c.download.side_effect=lambda url,path,size,hosts:path.write_bytes(payload)
            with patch('native_matrix_preflight.verify_post_run',return_value=dict(old,buildNumber=189)),patch('native_matrix_preflight.resolve_prior_ref',return_value=old),patch('zipfile.ZipFile.read',side_effect=AssertionError('log text must not be read')):
                if invalid:
                    with self.assertRaises(ValueError):discover_log(c,'iwatch',old,data['candidateConfig']['apps']['iwatch'])
                else:self.assertEqual(discover_log(c,'iwatch',old,data['candidateConfig']['apps']['iwatch']),POLICY)

    def test_source_ref_is_derived_from_authenticated_run_and_repository(self):
        from native_matrix_preflight import resolve_prior_ref
        old=sample()['priorRuns']['iwatch'];row=old['row'];known=old.pop('sourceRefId')
        c=Mock()
        c.req.side_effect=[{'data':{'id':old['runId'],'relationships':{'workflow':link('ciWorkflows',row['workflowId']),'product':link('ciProducts',row['productId']),'sourceBranchOrTag':link('scmGitReferences',known)}}},
            {'data':{'id':row['workflowId'],'relationships':{'product':link('ciProducts',row['productId']),'repository':link('scmRepositories',U(501))}}},
            {'data':{'attributes':{'ownerName':'Tygann','repositoryName':'iWatch'}}}]
        c.list.return_value=[{'id':known,'attributes':{'canonicalName':'refs/heads/'+row['branch'],'isDeleted':False}}]
        self.assertEqual(resolve_prior_ref(c,'iwatch',old)['sourceRefId'],known)

if __name__=='__main__':unittest.main()
