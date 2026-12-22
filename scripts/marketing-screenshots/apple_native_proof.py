"""One manually approved iWatch iPad-only Apple-native transfer proof. No delivery."""
import hashlib,io,json,os,re,tempfile,zipfile
from pathlib import Path
from urllib.error import URLError
from PIL import Image
from capture_hosted import Transport
from review_batch import BUCKET
from fixture_transport import HOST
from xcode_capture import (UUID,SHA,CloudClient,token_factory,verify_remote_head,workflow_snapshot,obj,link,
                           require,canonical,hashv,normalize,DEVICES,relation)
from apple_post_test import (validate_post_policy,wait_post,identity,lease_path,native_path,
    authenticated_log_receipt,verify_archive,unpack_native,source_expected,sign_verified_receipt,receipt_path,
    verify_post_run,MAX_LOG,MAX_LOG_MEMBER,_safe_member)
from studio import build_profiles,validate_capture,PrivateStudio

WORKFLOW='3faac9ff-07fb-42c7-a96e-f71f10c27034'
PRODUCT='591B1BB7-A9BA-4254-B950-065D4D7BB10C'
BRANCH='arc/iwatch-native-matrix'
SCHEME='iWatch-MarketingCapture'
PROOF_UUID=re.compile(r'[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}')

def proof_path(rid,kind):
    require(PROOF_UUID.fullmatch(rid or '') and kind in {'claim','started','result'},'invalid proof scope')
    return f'/{BUCKET}/studio/native-proof/{rid}/{kind}.json'

def validate_config(config):
    require(isinstance(config,dict) and set(config)=={'schemaVersion','row','artifactHosts','postTestApps','postTestLogPolicy'} and config['schemaVersion']==1,'invalid standalone proof configuration')
    row=config['row']
    expected={'role':'ipad','appearance':'dark','workflowId':WORKFLOW,'productId':PRODUCT,'branch':BRANCH,'scheme':SCHEME}
    require(isinstance(row,dict) and set(row)==set(expected)|{'sha','workflowFingerprint'} and all(row.get(k)==v for k,v in expected.items())
            and SHA.fullmatch(row['sha']) and re.fullmatch(r'[a-f0-9]{64}',row['workflowFingerprint']),'only the exact configured iWatch iPad test-only workflow is permitted')
    require(config['artifactHosts']==['cvws.icloud-content.com'] and config['postTestApps']==['iwatch'] and validate_post_policy(config,'iwatch'),'exact Apple log policy required')
    policy=config['postTestLogPolicy'];template=policy['fileNameTemplate']
    require(policy['format']=='zip' and template.endswith('.zip') and policy['members']==[template[:-4]+'/ci_post_xcodebuild.log'],'proof must bind to exact generated post-script log member')
    return row

def prepare_run(t,client,config,rid,runid,execute):
    row=validate_config(config);claim=proof_path(rid,'claim');started=proof_path(rid,'started')
    require(re.fullmatch(r'[0-9]{1,30}',runid or ''),'invalid hosted proof owner')
    require(t.read(f'/{BUCKET}/studio/requests/{rid}.json',65536,optional=True) is None and
            t.read(f'/{BUCKET}/studio/results/{rid}/claim.json',16384,optional=True) is None,'proof ID overlaps existing Studio request')
    marker={'schemaVersion':1,'proofId':rid,'githubRunId':runid,'configSha256':hashv(config)}
    previous=t.read(claim,16384,optional=True)
    if previous is not None:
        require(execute and previous==canonical(marker),'another proof owner or config')
        raw=t.read(started,65536,optional=True);require(raw is not None,'ambiguous Apple start; inspect existing run; do not repost')
        saved=json.loads(raw);require(saved['claim']==marker and saved['run']['row']==row and UUID.fullmatch(saved['run']['runId']) and UUID.fullmatch(saved['run']['sourceRefId']), 'proof journal mismatch')
        return saved['run']
    verify_remote_head('iwatch',row);ref=workflow_snapshot(client,'iwatch',row)
    require(UUID.fullmatch(ref),'invalid source ref')
    if not execute:return None
    # Claim before POST. A crash/timeout before the returned run ID is journaled is ambiguous, never retried.
    require(t.create(claim,canonical(marker)),'another proof owner')
    verify_remote_head('iwatch',row);require(workflow_snapshot(client,'iwatch',row)==ref,'workflow or branch changed')
    data=client.req('POST','/v1/ciBuildRuns',obj('ciBuildRuns',attrs={},rel={
        'workflow':link('ciWorkflows',row['workflowId']),'sourceBranchOrTag':link('scmGitReferences',ref)}))['data']
    require(UUID.fullmatch(data['id']),'Apple start did not return an ID')
    run={'row':row,'sourceRefId':ref,'runId':data['id']}
    t.exact(started,canonical({'claim':marker,'run':run}))
    sha=(data['attributes'].get('sourceCommit') or {}).get('commitSha')
    require(not sha or sha==row['sha'],'Apple started different commit; do not retry')
    return run

def run_proof(t,client,config,rid,runid,execute):
    run=prepare_run(t,client,config,rid,runid,execute)
    if run is None:return None
    record={'requestId':rid,'app':'iwatch'}
    ready=wait_post(client,t,record,[run]);require(len(ready)==1,'expected exactly one completed native iPad action')
    run=ready[0];expected=identity(record,run)
    lease=json.loads(t.read(lease_path(run['runId']),16384))
    require(lease['identity']==expected and lease['objectPath']==native_path(rid,run['runId']),'private Apple proof lease mismatch')
    with tempfile.TemporaryDirectory(prefix='apple-native-proof-',dir=os.environ.get('RUNNER_TEMP')) as td:
        root=Path(td);PrivateStudio(root)
        receipt,log_id=authenticated_log_receipt(client,config,record,run,root)
        require(UUID.fullmatch(log_id),'invalid Apple proof log artifact ID')
        archive=t.read(lease['objectPath'],receipt['archiveBytes']);verify_archive(receipt,archive)
        native=root/'native';unpack_native(archive,native,source_expected('iwatch',run))
        for image in native.rglob('*.png'):
            with Image.open(image) as png:
                require(png.format=='PNG' and png.size==DEVICES['ipad'][3],'iPad proof native PNG geometry mismatch');png.verify()
        m=normalize('iwatch',{**run,'artifactId':log_id},native)
        validate_capture(native,build_profiles('iwatch')[0]['ipad'],'ipad')
        require(len(m['files'])==5,'exactly five iPad proof scenes required')
        signed=sign_verified_receipt(receipt,t.secret,{'logArtifactId':log_id})
        t.exact(receipt_path(rid,run['runId']),canonical(signed))
        summary={'schemaVersion':1,'proofId':rid,'githubRunId':runid,'configSha256':hashv(config),'status':'verified-native-proof','identity':expected,'logArtifactId':log_id,'nativeArchiveSha256':receipt['archiveSha256'],'files':m['files']}
        t.exact(proof_path(rid,'result'),canonical(summary));return summary

def describe_prior_log(name,data):
    require(isinstance(name,str) and len(name)<=256 and re.fullmatch(r"[A-Za-z0-9 ()_.-]+",name) and "test-without-building" in name and 0<len(data)<=MAX_LOG,"invalid prior Apple log metadata")
    template=name
    for literal,field in ((SCHEME,'scheme'),('iPad Pro 13-inch (M5)','device'),('189','build'),('iWatch','product')):
        require(template.count(literal)==1,"log template is not one exact occurrence per identity")
        template=template.replace(literal,'{'+field+'}')
    if zipfile.is_zipfile(io.BytesIO(data)):
        seen=set();total=0;members=[]
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            for item in z.infolist():
                p,total=_safe_member(item,seen,total,MAX_LOG)
                require(re.fullmatch(r"[A-Za-z0-9 ()_./-]{1,256}",p.as_posix()) and len(seen)<=100,"unexpected log archive metadata")
                if not item.is_dir():
                    require(item.file_size<=MAX_LOG_MEMBER,"oversized prior log member");members.append(p.as_posix())
        require(bool(members),"empty prior log archive")
        require(name.endswith('.zip') and set(members)=={name[:-4]+'/ci_pre_xcodebuild.log',name[:-4]+'/xcodebuild-test-without-building.log'},'prior Apple log members do not match exact test action root')
        return {'fileNameTemplate':template,'format':'zip','members':[template[:-4]+'/ci_post_xcodebuild.log']}
    require(len(data)<=MAX_LOG_MEMBER,"oversized direct prior log")
    data.decode('utf-8') # Verify text format but never return any content.
    return {'fileNameTemplate':template,'format':'text','members':[]}

def validate_discovery_config(data):
    require(isinstance(data,dict) and set(data)=={"runId","sourceRefId","actionId","artifactId"} and all(isinstance(v,str) and UUID.fullmatch(v) for v in data.values()),"invalid private prior log identity")
    return data

# Public Actions logs contain only fixed labels, never exception payloads, URLs,
# private environment values, attributes, IDs or signed artifact URLs.
_DISCOVERY_VALIDATION_REASONS=frozenset({
    'wrong Apple proof workflow','workflow/product mismatch','wrong source repository',
    'not dedicated manually triggered test-only workflow','unexpected workflow post-actions',
    'workflow must allow only the exact manual branch','workflow does not select the verified Xcode version',
    'missing verified Xcode version catalog','selected Xcode name or build has changed',
    'expected exactly one action','not exact required iOS test-only scheme','expected one exact destination',
    'test action destination mismatch','device is missing from pinned Xcode catalog',
    'pinned runtime is unavailable for selected device','workflow changed since manual no-post-actions verification',
    'source branch unavailable','invalid private prior log identity','prior Apple proof identity changed',
    'prior authenticated log artifact missing','prior log artifact identity mismatch',
    'invalid prior Apple log metadata','log template is not one exact occurrence per identity',
    'unexpected log archive metadata','oversized prior log member','empty prior log archive',
    'prior Apple log members do not match exact test action root','oversized direct prior log',
    'Apple run identity mismatch','completed Apple run missing identity proof',
    'Apple run does not match pinned request','Apple native run did not succeed',
    'unexpected App Store build association','not required Apple test action',
    'Apple native test action did not pass','invalid Apple build number','Apple action identity changed',
    'Private artifact download failed',
})

def safe_discovery_reason(exc):
    if isinstance(exc, RuntimeError):
        # APIClient strips the real URL and response body before raising.
        http=re.fullmatch(r'Apple request failed: HTTP ([1-5][0-9]{2})',str(exc))
        if http:return 'Apple HTTP '+http.group(1)
        if str(exc) in _DISCOVERY_VALIDATION_REASONS:return str(exc)
        return 'unexpected runtime error'
    if isinstance(exc, TimeoutError):return 'network timeout'
    if isinstance(exc, URLError):return 'network or TLS error'
    if isinstance(exc, json.JSONDecodeError):return 'invalid JSON response'
    if isinstance(exc, (KeyError,TypeError,IndexError,AttributeError)):return 'missing or incompatible response field'
    if isinstance(exc, ValueError):
        return str(exc) if str(exc) in _DISCOVERY_VALIDATION_REASONS else 'unrecognized validation failure'
    if isinstance(exc, OSError):return 'private read or network I/O failed'
    return 'unexpected read-only discovery failure'

def run_discovery(client,data):
    ids=validate_discovery_config(data)
    # Current workflow GET and historical run/artifact GETs are independent
    # authenticated reads. A failure in one cannot suppress the diagnostic
    # control or permit execution, and partial policy is never emitted.
    result={}
    for key,label,operation in (
        ('workflowFingerprint','workflow snapshot',lambda:discover_workflow_fingerprint(client)),
        ('logPolicy','prior action and log',lambda:discover_prior_log(client,ids))):
        try:result[key]=operation()
        except Exception as exc:print('Read-only failure ('+label+'): '+safe_discovery_reason(exc),flush=True)
    require(set(result)=={'workflowFingerprint','logPolicy'},'read-only discovery incomplete')
    return result

def discover_workflow_fingerprint(client):
    print('Read-only stage: authenticate current workflow snapshot',flush=True)
    w=client.req('GET',f'/v1/ciWorkflows/{WORKFLOW}?include=repository,product,xcodeVersion,macOsVersion')['data']
    print('Read-only stage: verify current workflow identity',flush=True)
    attrs=w['attributes'];require(w['id']==WORKFLOW and relation(w,'product')==PRODUCT and attrs.get('name')=='Marketing Matrix iPad (Private)','wrong Apple proof workflow')
    print('Read-only stage: fingerprint workflow settings without exposing them',flush=True)
    fp=hashv({'product':PRODUCT,'repository':relation(w,'repository'),'attributes':attrs,'xcodeVersion':relation(w,'xcodeVersion'),'macOsVersion':relation(w,'macOsVersion')})
    # Reuse the regular strict verifier for exact manual branch, test-only action,
    # destination, no release and selected Xcode/runtime. Re-read, don't trust first GET.
    row={'role':'ipad','appearance':'dark','workflowId':WORKFLOW,'productId':PRODUCT,'branch':BRANCH,'scheme':SCHEME,'sha':'771e30ee202f62bd8397f298ec078120bcb7abe1','workflowFingerprint':fp}
    print('Read-only stage: verify exact current test-only workflow fingerprint',flush=True)
    workflow_snapshot(client,'iwatch',row)
    print('Read-only current workflow fingerprint verified: '+fp,flush=True)
    return fp

def discover_prior_log(client,discovery):
    print('Read-only stage: validate protected prior identity shape',flush=True)
    ids=validate_discovery_config(discovery)
    # This exact, already completed and user-authorized iPad action is read only.
    row={'role':'ipad','appearance':'dark','workflowId':WORKFLOW,'productId':PRODUCT,'branch':BRANCH,'scheme':SCHEME,
         'sha':'20ee26419f37cb1d0edf1a91d00d4fb6d487c091','workflowFingerprint':'8cc88742180491bda7d52746b92ea70b9463110f4c051bd099091cbd8f18fd63'}
    old={'row':row,**{k:ids[k] for k in ('runId','sourceRefId','actionId')}}
    print('Read-only stage: verify prior completed Apple run and action',flush=True)
    verified=verify_post_run(client,old,require_complete=True)
    require(verified is not None and verified['buildNumber']==189,"prior Apple proof identity changed")
    prior_log=ids['artifactId']
    print('Read-only stage: verify exact prior log artifact metadata',flush=True)
    matches=[a for a in client.list(f"/v1/ciBuildActions/{old['actionId']}/artifacts") if a['id']==prior_log]
    require(len(matches)==1,"prior authenticated log artifact missing")
    meta=matches[0]['attributes'];a=client.req('GET',f'/v1/ciArtifacts/{prior_log}')['data']['attributes']
    require(meta['fileType']==a['fileType']=='LOG_BUNDLE' and meta['fileName']==a['fileName'] and
            type(a['fileSize']) is int and 0<a['fileSize']==meta['fileSize']<=MAX_LOG,"prior log artifact identity mismatch")
    with tempfile.TemporaryDirectory(prefix='prior-apple-log-meta-',dir=os.environ.get('RUNNER_TEMP')) as td:
        print('Read-only stage: fetch exact log artifact privately',flush=True)
        path=Path(td)/'log';client.download(a['downloadUrl'],path,a['fileSize'],{'cvws.icloud-content.com'})
        print('Read-only stage: inspect archive member metadata (not log contents)',flush=True)
        return describe_prior_log(a['fileName'],path.read_bytes())

def main():
    os.umask(0o077)
    require(os.environ.get('GITHUB_REPOSITORY')=='Tygann/Portfolio' and os.environ.get('GITHUB_REF')=='refs/heads/main' and os.environ.get('GITHUB_EVENT_NAME')=='workflow_dispatch','proof only runs from Portfolio main manual dispatch')
    client=CloudClient(token_factory())
    execute=os.environ.get('EXECUTE')=='true'
    if os.environ.get('DISCOVER_LOG_POLICY')=='true':
        require(not execute,'read-only log policy discovery cannot start a proof')
        result=run_discovery(client,json.loads(os.environ['ASC_NATIVE_POST_TEST_DISCOVERY_CONFIG']))
        print(json.dumps(result,sort_keys=True));return
    t=Transport(os.environ['MARKETING_R2_WRITER_ACCESS_KEY_ID'],os.environ['MARKETING_R2_WRITER_SECRET_ACCESS_KEY'])
    config=json.loads(os.environ['ASC_NATIVE_POST_TEST_PROOF_CONFIG'])
    result=run_proof(t,client,config,os.environ['PROOF_ID'],os.environ['GITHUB_RUN_ID'],execute)
    print('Verified one iWatch iPad native proof; no batch or delivery.' if result else 'Verified one iWatch iPad proof plan; no Apple start.')

if __name__=='__main__':
    try:main()
    except Exception:raise SystemExit('Native proof failed; inspect immutable proof journal; no automatic retry.') from None
