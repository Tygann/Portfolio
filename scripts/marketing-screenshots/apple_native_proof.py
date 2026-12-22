"""One manually approved iWatch iPad-only Apple-native transfer proof. No delivery."""
import copy,hashlib,io,json,os,re,tempfile,zipfile
from pathlib import Path
from datetime import datetime,timezone
from urllib.error import HTTPError,URLError
from urllib.parse import urlencode
from PIL import Image
from capture_hosted import Transport
from review_batch import BUCKET
from fixture_transport import HOST
from xcode_capture import (UUID,SHA,CloudClient,token_factory,verify_remote_head,workflow_snapshot,obj,link,
                           require,canonical,hashv,normalize,DEVICES,relation,PINNED_XCODE)
from apple_post_test import (validate_post_policy,wait_post,identity,lease_path,native_path,
    authenticated_log_receipt,verify_archive,unpack_native,source_expected,sign_verified_receipt,receipt_path,
    verify_post_run,MAX_LOG,MAX_LOG_MEMBER,_safe_member)
from studio import build_profiles,validate_capture,PrivateStudio

WORKFLOW='3faac9ff-07fb-42c7-a96e-f71f10c27034'
PRODUCT='591B1BB7-A9BA-4254-B950-065D4D7BB10C'
BRANCH='arc/iwatch-native-matrix'
SCHEME='iWatch-MarketingCapture'
PROOF_SOURCE='5b52d575c49640fb2d5a5cc907c4d491eaacef87'
PROOF_MACOS_NAME='macOS Golden Gate 27.3.1'
PROOF_MACOS_BUILD='26C91'
PROOF_MACOS_CATALOG=f'/v1/ciXcodeVersions/{PINNED_XCODE[0]}/macOsVersions?limit=200'
STABLE_HOST_BUILD=re.compile(r'[0-9]{2}[A-Z][0-9]{2,4}')
STABLE_HOST_NAME=re.compile(r'macOS [A-Za-z][A-Za-z ]* ([0-9]+(?:\.[0-9]+){0,2})')
PROOF_UUID=re.compile(r'[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}')

# Apple sometimes omits relationship linkage in its default workflow response.
# Only this one approved workflow may recover missing linkage using the explicitly
# requested relationship data. Never substitute a previously cached catalog ID.
PROOF_RELATIONS={'product':'ciProducts','repository':'scmRepositories','xcodeVersion':'ciXcodeVersions','macOsVersion':'ciMacOsVersions'}
PROOF_WORKFLOW_PATH=f'/v1/ciWorkflows/{WORKFLOW}?include=repository,product,xcodeVersion,macOsVersion'
PROOF_WORKFLOW_EXPLICIT_PATH=f'/v1/ciWorkflows/{WORKFLOW}?'+urlencode({
    'include':'repository,product,xcodeVersion,macOsVersion',
    'fields[ciWorkflows]':'name,lastModifiedDate,product,repository,xcodeVersion,macOsVersion',
})

def proof_resource_id(key,value):
    # Apple's macOS IDs are opaque (the API documentation uses build-string IDs).
    # Exact selected name/build and matching included resource are checked below.
    return isinstance(value,str) and bool(re.fullmatch(r'[A-Za-z0-9_.:-]{1,128}',value) if key=='macOsVersion' else UUID.fullmatch(value))

def proof_linkage(response,key):
    w=response['data'];rels=w['relationships'];raw=rels.get(key,{})
    if key=='macOsVersion' and not isinstance(raw,dict):
        print('Proof macOS linkage: missing relationship object',flush=True);return None
    require(isinstance(raw,dict),'invalid proof relationship '+key)
    if 'data' not in raw:return None
    data=raw['data']
    if key=='macOsVersion':
        if not isinstance(data,dict):
            print('Proof macOS linkage: null or missing data object',flush=True);return None
        # An explicitly different relationship type is a conflict, not omission.
        require(data.get('type') in (None,PROOF_RELATIONS[key]),'invalid proof relationship '+key)
        if data.get('type') is None or not proof_resource_id(key,data.get('id')):
            print('Proof macOS linkage: unusable opaque identifier',flush=True);return None
    require(isinstance(data,dict) and data.get('type')==PROOF_RELATIONS[key] and proof_resource_id(key,data.get('id')),
            'invalid proof relationship '+key)
    return data['id']

def proof_included(response,key,expected=None):
    matches=[v for v in response.get('included',[]) if v.get('type')==PROOF_RELATIONS[key]]
    require(len(matches)==1,'missing or ambiguous proof included '+key)
    v=matches[0]
    require(proof_resource_id(key,v.get('id')) and (expected is None or v['id']==expected),
            'wrong proof included '+key)
    return v

def validate_ui_macos_observation(v):
    # Observation is provided only via protected configuration. Never embed the
    # observed timestamp or account-specific information in source or logs.
    require(isinstance(v,dict) and set(v)=={'workflowId','productId','uiModifiedMinuteUTC','name','build','selection'},
            'invalid proof macOS observation')
    require(v['workflowId']==WORKFLOW and v['productId']==PRODUCT and v['selection']=='Latest Release' and isinstance(v['name'],str) and STABLE_HOST_NAME.fullmatch(v['name']) and isinstance(v['build'],str) and STABLE_HOST_BUILD.fullmatch(v['build'])
            and isinstance(v['uiModifiedMinuteUTC'],str) and re.fullmatch(r'[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}Z',v['uiModifiedMinuteUTC']),
            'invalid proof macOS observation')
    try:datetime.strptime(v['uiModifiedMinuteUTC'],'%Y-%m-%dT%H:%MZ')
    except ValueError:raise ValueError('invalid proof macOS observation') from None
    return v

def verify_latest_stable_host(client,observation):
    v=validate_ui_macos_observation(observation)
    available=client.list(PROOF_MACOS_CATALOG)
    releases=[]
    for entry in available:
        require(entry.get('type')=='ciMacOsVersions','invalid compatible macOS catalog')
        attrs=entry.get('attributes',{});name=attrs.get('name');build=attrs.get('version')
        match=STABLE_HOST_NAME.fullmatch(name) if isinstance(name,str) else None
        if match and isinstance(build,str) and STABLE_HOST_BUILD.fullmatch(build):
            version=tuple(map(int,match.group(1).split('.')))
            releases.append((version+(0,)*(3-len(version)),name,build))
    require(releases,'no stable compatible macOS host')
    newest=max(x[0] for x in releases)
    selected={(name,build) for ver,name,build in releases if ver==newest}
    require(selected=={(v['name'],v['build'])},'stable compatible macOS host changed')
    print('Verified supported stable macOS host for exact Xcode selection',flush=True)
    return v['build']

def make_ui_macos_attestation(w,value,observation):
    v=validate_ui_macos_observation(observation)
    require(w['id']==v['workflowId'] and relation(w,'product')==v['productId'] and w['attributes'].get('name')=='Marketing Matrix iPad (Private)',
            'wrong Apple proof workflow')
    date=w['attributes']['lastModifiedDate']
    require(isinstance(date,str),'invalid proof macOS timestamp')
    try:stamp=datetime.fromisoformat(date.replace('Z','+00:00'))
    except ValueError:raise ValueError('invalid proof macOS timestamp') from None
    require(stamp.tzinfo is not None and stamp.astimezone(timezone.utc).strftime('%Y-%m-%dT%H:%MZ')==v['uiModifiedMinuteUTC'],
            'API modification minute differs from authenticated UI')
    require(value is None or proof_resource_id('macOsVersion',value),'invalid proof macOS observation')
    # This exact timestamp and linkage never enter stdout. The full authenticated
    # workflow fingerprint includes them and is sealed in the proof config.
    return {**v,'apiLastModifiedDate':date,'apiLinkage':value}

def verify_selected_macos_resource(mac,observation):
    name,version=mac.get('name'),mac.get('version')
    if observation is None:
        require((name,version)==(PROOF_MACOS_NAME,PROOF_MACOS_BUILD),'selected macOS name or build has changed')
        return
    v=validate_ui_macos_observation(observation)
    # A current linked resource can describe the provider's stable alias itself,
    # rather than the resolved host. Require the exact native stable label,
    # reject beta/unknown labels or contradictory concrete builds, and keep the
    # real linked ID in the fingerprint. The separate compatible host catalog
    # is checked before dispatch and the actual host is enforced by the receipt.
    exact=(name,version)==(v['name'],v['build'])
    alias_name=name in ('Latest Release',f"Latest Release (Currently {v['name']} ({v['build']}))")
    alias_version=isinstance(version,str) and re.fullmatch(r'[A-Za-z _-]{1,40}',version) and re.sub(r'[ _-]','',version.lower()) in {'latestrelease','lateststable','stable','latest'}
    print('Proof macOS linked resource name: '+('resolved' if name==v['name'] else 'stable alias' if alias_name else 'other'),flush=True)
    print('Proof macOS linked resource version: '+('resolved' if version==v['build'] else 'stable alias' if alias_version else 'other'),flush=True)
    require(exact or (alias_name and (version==v['build'] or alias_version)),'selected macOS name or build has changed')

def proof_relationship_response(client,ui_observation=None):
    original=client.req('GET',PROOF_WORKFLOW_PATH)
    w=original['data'];attrs=w['attributes']
    require(w['id']==WORKFLOW and w.get('type')=='ciWorkflows' and attrs.get('name')=='Marketing Matrix iPad (Private)',
            'wrong Apple proof workflow')
    known={key:proof_linkage(original,key) for key in PROOF_RELATIONS}
    for key,value in known.items():
        print('Proof relationship '+key+': '+('linked' if value is not None else 'omitted'),flush=True)
    mac_matches=[v for v in original.get('included',[]) if v.get('type')==PROOF_RELATIONS['macOsVersion']]
    if None in known.values() or not mac_matches:
        explicit=client.req('GET',PROOF_WORKFLOW_EXPLICIT_PATH)
        ew=explicit['data'];ea=ew['attributes']
        require(ew['id']==WORKFLOW and ew.get('type')=='ciWorkflows' and ea.get('name')==attrs.get('name') and
                isinstance(attrs.get('lastModifiedDate'),str) and ea.get('lastModifiedDate')==attrs['lastModifiedDate'],
                'workflow changed during explicit relationship read')
        # The explicitly included data is tied to this single workflow by
        # Apple's documented include fields; a duplicate or mismatch is rejected.
        result=copy.deepcopy(original)
        for key in PROOF_RELATIONS:
            current=known[key];explicit_link=proof_linkage(explicit,key)
            original_matches=[v for v in original.get('included',[]) if v.get('type')==PROOF_RELATIONS[key]]
            explicit_matches=[v for v in explicit.get('included',[]) if v.get('type')==PROOF_RELATIONS[key]]
            if key=='macOsVersion' and ui_observation is not None and current is None and explicit_link is None and not original_matches and not explicit_matches:
                # Exact workflow and timestamp already verified across both API reads.
                # Keep the provider's null/omitted relationship, never invent one.
                make_ui_macos_attestation(result['data'],None,ui_observation)
                print('Proof macOS API absence cross-checked against authenticated UI selection',flush=True)
                continue
            er=proof_included(explicit,key,explicit_link)
            require(current is None or current==er['id'],'proof relationship conflict '+key)
            require(not original_matches or (len(original_matches)==1 and original_matches[0]['id']==er['id']),
                    'proof relationship conflict '+key)
            result['data']['relationships'][key]=link(PROOF_RELATIONS[key],er['id'])
            if original_matches:
                # Compare the settings that are later verified; provider access
                # timestamps on repository resources may legitimately change.
                fields={'product':('name','productType'),'repository':('ownerName','repositoryName'),
                        'xcodeVersion':('name','version','testDestinations'),'macOsVersion':('name','version')}[key]
                before=original_matches[0]['attributes'];after=er['attributes']
                require(all(before.get(k)==after.get(k) for k in fields),'proof relationship conflict '+key)
            else:result.setdefault('included',[]).append(er)
    else:result=original
    refs={key:proof_linkage(result,key) for key in PROOF_RELATIONS}
    require(refs['product']==PRODUCT and refs['xcodeVersion']==PINNED_XCODE[0],'proof product or Xcode changed')
    repo=proof_included(result,'repository',refs['repository'])['attributes']
    require(repo.get('ownerName')=='Tygann' and repo.get('repositoryName')=='iWatch','wrong source repository')
    xc=proof_included(result,'xcodeVersion',refs['xcodeVersion'])['attributes']
    require((xc.get('name'),xc.get('version'))==PINNED_XCODE[1:],'selected Xcode name or build has changed')
    if refs['macOsVersion'] is None:
        require(ui_observation is not None,'missing or ambiguous proof included macOsVersion')
        make_ui_macos_attestation(result['data'],None,ui_observation)
    else:
        mac=proof_included(result,'macOsVersion',refs['macOsVersion'])['attributes']
        verify_selected_macos_resource(mac,ui_observation)
    return result

class ProofWorkflowClient:
    def __init__(self,client,ui_observation=None,expected_null=None):
        self.client=client
        self.ui_observation=validate_ui_macos_observation(ui_observation) if ui_observation is not None else None
        self.attestation=None
        self.expected_null=expected_null
    def req(self,method,path,body=None):
        if method=='GET' and path==PROOF_WORKFLOW_PATH:
            result=proof_relationship_response(self.client,self.ui_observation)
            if self.ui_observation is not None:
                fresh=make_ui_macos_attestation(result['data'],proof_linkage(result,'macOsVersion'),self.ui_observation)
                require(self.attestation is None or fresh==self.attestation,'proof macOS attestation changed')
                require(self.expected_null is None or (fresh['apiLinkage'] is None)==self.expected_null,'proof macOS attestation changed')
                self.attestation=fresh
            return result
        return self.client.req(method,path) if body is None else self.client.req(method,path,body)
    def list(self,path):return self.client.list(path)
    def fingerprint_macos(self,w):
        require(self.attestation is not None,'invalid proof macOS observation')
        value=proof_linkage({'data':w},'macOsVersion')
        require(make_ui_macos_attestation(w,value,self.ui_observation)==self.attestation,'proof macOS attestation changed')
        return value

def proof_path(rid,kind):
    require(PROOF_UUID.fullmatch(rid or '') and kind in {'claim','started','result'},'invalid proof scope')
    return f'/{BUCKET}/studio/native-proof/{rid}/{kind}.json'

def validate_config(config):
    require(isinstance(config,dict) and set(config)=={'schemaVersion','row','artifactHosts','postTestApps','postTestLogPolicy','macOSObservation','macOSLinkageNull'} and config['schemaVersion']==1,'invalid standalone proof configuration')
    row=config['row']
    expected={'role':'ipad','appearance':'dark','workflowId':WORKFLOW,'productId':PRODUCT,'branch':BRANCH,'scheme':SCHEME}
    require(isinstance(row,dict) and set(row)==set(expected)|{'sha','workflowFingerprint'} and all(row.get(k)==v for k,v in expected.items())
            and row['sha']==PROOF_SOURCE and re.fullmatch(r'[a-f0-9]{64}',row['workflowFingerprint']),'only the exact configured iWatch iPad test-only workflow is permitted')
    require(config['artifactHosts']==['cvws.icloud-content.com'] and config['postTestApps']==['iwatch'] and validate_post_policy(config,'iwatch'),'exact Apple log policy required')
    validate_ui_macos_observation(config['macOSObservation'])
    require(type(config['macOSLinkageNull']) is bool,'invalid proof macOS observation')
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
    verify_latest_stable_host(client,config['macOSObservation'])
    pc=ProofWorkflowClient(client,config['macOSObservation'],expected_null=config['macOSLinkageNull'])
    verify_remote_head('iwatch',row);ref=workflow_snapshot(pc,'iwatch',row,proof_macos_identity=pc.fingerprint_macos)
    require(UUID.fullmatch(ref),'invalid source ref')
    if not execute:return None
    # Claim before POST. A crash/timeout before the returned run ID is journaled is ambiguous, never retried.
    require(t.create(claim,canonical(marker)),'another proof owner')
    verify_latest_stable_host(client,config['macOSObservation'])
    verify_remote_head('iwatch',row);require(workflow_snapshot(pc,'iwatch',row,proof_macos_identity=pc.fingerprint_macos)==ref,'workflow or branch changed')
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
    record={'requestId':rid,'app':'iwatch','macOSBuild':config['macOSObservation']['build'],'proofWorkflowId':run['row']['workflowId'],'proofProductId':run['row']['productId']}
    ready=wait_post(client,t,record,[run]);require(len(ready)==1,'expected exactly one completed native iPad action')
    return finish_proof(t,client,config,rid,runid,ready[0])

class ReadOnlyProofClient:
    def __init__(self,client):self.client=client
    def req(self,method,path,body=None):
        require(method=='GET' and body is None,'proof recovery forbids Apple mutations')
        return self.client.req(method,path)
    def list(self,path):return self.client.list(path)
    def download(self,*args):return self.client.download(*args)

def recover_proof(t,client,config,rid,original_runid):
    print('Proof recovery stage: validate protected configuration',flush=True)
    row=validate_config(config)
    require(re.fullmatch(r'[0-9]{1,30}',original_runid or ''),'invalid original proof owner')
    marker={'schemaVersion':1,'proofId':rid,'githubRunId':original_runid,'configSha256':hashv(config)}
    print('Proof recovery stage: read immutable original claim',flush=True)
    require(t.read(proof_path(rid,'claim'),16384)==canonical(marker),'original proof owner or configuration mismatch')
    print('Proof recovery stage: read immutable original start journal',flush=True)
    saved=json.loads(t.read(proof_path(rid,'started'),65536))
    require(set(saved)=={'claim','run'} and saved['claim']==marker,'original proof journal mismatch')
    run=saved['run']
    require(set(run)=={'row','runId','sourceRefId'} and run['row']==row and UUID.fullmatch(run['runId']) and UUID.fullmatch(run['sourceRefId']),'original proof run mismatch')
    require(t.read(f'/{BUCKET}/studio/requests/{rid}.json',65536,optional=True) is None and t.read(f'/{BUCKET}/studio/results/{rid}/claim.json',16384,optional=True) is None,'proof ID overlaps existing Studio request')
    print('Proof recovery stage: authenticate existing completed Apple action',flush=True)
    pc=ReadOnlyProofClient(client)
    ready=verify_post_run(pc,run,require_complete=True)
    require(ready is not None,'original proof Apple action incomplete')
    return finish_proof(t,pc,config,rid,original_runid,ready)

def finish_proof(t,client,config,rid,runid,run):
    record={'requestId':rid,'app':'iwatch','macOSBuild':config['macOSObservation']['build'],'proofWorkflowId':run['row']['workflowId'],'proofProductId':run['row']['productId']}
    print('Proof collection stage: verify existing run-bound lease',flush=True)
    expected=identity(record,run)
    lease=json.loads(t.read(lease_path(run['runId']),16384))
    require(lease['identity']==expected and lease['objectPath']==native_path(rid,run['runId']),'private Apple proof lease mismatch')
    with tempfile.TemporaryDirectory(prefix='apple-native-proof-',dir=os.environ.get('RUNNER_TEMP')) as td:
        root=Path(td);PrivateStudio(root)
        print('Proof collection stage: authenticate exact Apple log receipt',flush=True)
        receipt,log_id=authenticated_log_receipt(client,config,record,run,root)
        require(UUID.fullmatch(log_id),'invalid Apple proof log artifact ID')
        print('Proof collection stage: verify private archive digest',flush=True)
        archive=t.read(lease['objectPath'],receipt['archiveBytes']);verify_archive(receipt,archive)
        print('Proof collection stage: inspect exact native PNG inventory',flush=True)
        native=root/'native';unpack_native(archive,native,source_expected('iwatch',run))
        for image in native.rglob('*.png'):
            with Image.open(image) as png:
                require(png.format=='PNG' and png.size==DEVICES['ipad'][3],'iPad proof native PNG geometry mismatch');png.verify()
        print('Proof collection stage: normalize native manifest',flush=True)
        m=normalize('iwatch',{**run,'artifactId':log_id},native)
        validate_capture(native,build_profiles('iwatch')[0]['ipad'],'ipad')
        require(len(m['files'])==5,'exactly five iPad proof scenes required')
        print('Proof collection stage: save signed private receipt and result',flush=True)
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
    require(isinstance(data,dict) and set(data)=={"runId","sourceRefId","actionId","artifactId","uiMacOSObservation"} and all(isinstance(data[k],str) and UUID.fullmatch(data[k]) for k in ('runId','sourceRefId','actionId','artifactId')),"invalid private prior log identity")
    validate_ui_macos_observation(data['uiMacOSObservation'])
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
    'Private artifact download failed','workflow changed during explicit relationship read',
    'invalid compatible macOS catalog','no stable compatible macOS host','stable compatible macOS host changed','invalid proof macOS observation','invalid proof macOS timestamp','API modification minute differs from authenticated UI','proof macOS attestation changed',
    'remote branch does not match pinned verified commit',
    'proof product or Xcode changed','selected macOS name or build has changed',
    *(prefix+key for prefix in ('invalid proof relationship ','missing or ambiguous proof included ','wrong proof included ','proof relationship conflict ') for key in PROOF_RELATIONS),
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
        ('workflowFingerprint','workflow snapshot',lambda:discover_workflow_fingerprint(client,ids['uiMacOSObservation'])),
        ('logPolicy','prior action and log',lambda:discover_prior_log(client,ids))):
        try:
            value=operation()
            if key=='workflowFingerprint':result.update(value)
            else:result[key]=value
        except Exception as exc:print('Read-only failure ('+label+'): '+safe_discovery_reason(exc),flush=True)
    require(set(result)=={'workflowFingerprint','macOSLinkageNull','logPolicy'},'read-only discovery incomplete')
    return result

def discover_workflow_fingerprint(client,observation):
    print('Read-only stage: authenticate current workflow snapshot',flush=True)
    verify_latest_stable_host(client,observation)
    proof_client=ProofWorkflowClient(client,observation)
    w=proof_client.req('GET',PROOF_WORKFLOW_PATH)['data']
    print('Read-only stage: verify current workflow identity',flush=True)
    attrs=w['attributes'];require(w['id']==WORKFLOW and relation(w,'product')==PRODUCT and attrs.get('name')=='Marketing Matrix iPad (Private)','wrong Apple proof workflow')
    print('Read-only stage: fingerprint workflow settings without exposing them',flush=True)
    fp=hashv({'product':PRODUCT,'repository':relation(w,'repository'),'attributes':attrs,'xcodeVersion':relation(w,'xcodeVersion'),'macOsVersion':proof_client.fingerprint_macos(w)})
    # Reuse the regular strict verifier for exact manual branch, test-only action,
    # destination, no release and selected Xcode/runtime. Re-read, don't trust first GET.
    row={'role':'ipad','appearance':'dark','workflowId':WORKFLOW,'productId':PRODUCT,'branch':BRANCH,'scheme':SCHEME,'sha':PROOF_SOURCE,'workflowFingerprint':fp}
    print('Read-only stage: verify exact approved capture branch source',flush=True)
    verify_remote_head('iwatch',row)
    print('Read-only stage: verify exact current test-only workflow fingerprint',flush=True)
    workflow_snapshot(proof_client,'iwatch',row,proof_macos_identity=proof_client.fingerprint_macos)
    print('Read-only current workflow fingerprint verified: '+fp,flush=True)
    return {'workflowFingerprint':fp,'macOSLinkageNull':proof_client.attestation['apiLinkage'] is None}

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

_RECOVERY_VALIDATION_REASONS=frozenset({
    'invalid original proof owner','original proof owner or configuration mismatch','original proof journal mismatch',
    'original proof run mismatch','original proof Apple action incomplete','proof recovery forbids Apple mutations',
    'proof recovery cannot start an Apple build','private Apple proof lease mismatch','invalid Apple proof log artifact ID',
    'Apple log product mismatch','exact native post-test log template missing','no unique authenticated native test log artifact',
    'unexpected Apple log artifact identity or size','expected authenticated Apple log member missing','invalid log member template',
    'unexpected log member fields','unexpected member format','unsafe exact log member','verified Apple log format and exact member names required',
    'Apple log artifact exceeds bound','Apple receipt log member invalid','private object exceeded expected size',
    'native archive invalid or extraction exists','native archive scene inventory incomplete','unexpected native archive file',
    'iPad proof native PNG geometry mismatch','exporter identity mismatch','non-cloud capture','exporter provenance mismatch',
    'native dimensions/runtime mismatch','exported scene set incomplete','exported image digest mismatch',
    'Capture device, orientation/posture and native dimensions must match.','exactly five iPad proof scenes required',
    'Apple log receipt identity mismatch','Apple action log exceeds marker bound','invalid Apple receipt marker','invalid Apple receipt encoding','noncanonical Apple receipt','missing or conflicting authenticated Apple receipt','native upload differs from authenticated Apple log receipt','unsafe archive member','archive exceeds private extraction bounds','unexpected native archive directory','immutable object differs','private write verification failed','Apple native run did not succeed','Apple native test action did not pass',
    'unexpected App Store build association','unexpected capture actions','not required Apple test action','invalid Apple build number',
    'Apple action identity changed','invalid native Apple run'})
def safe_recovery_reason(exc):
    if isinstance(exc,HTTPError) and exc.code in {400,401,403,404,409,412,429,500,502,503,504}:return 'HTTP '+str(exc.code)
    if isinstance(exc,ValueError) and str(exc) in _RECOVERY_VALIDATION_REASONS:return str(exc)
    return safe_discovery_reason(exc)

def main():
    os.umask(0o077)
    require(os.environ.get('GITHUB_REPOSITORY')=='Tygann/Portfolio' and os.environ.get('GITHUB_REF')=='refs/heads/main' and os.environ.get('GITHUB_EVENT_NAME')=='workflow_dispatch','proof only runs from Portfolio main manual dispatch')
    client=CloudClient(token_factory())
    execute=os.environ.get('EXECUTE')=='true'
    if os.environ.get('DISCOVER_LOG_POLICY')=='true':
        require(not execute and not os.environ.get('RECOVER_FROM_RUN'),'read-only log policy discovery cannot start or recover a proof')
        result=run_discovery(client,json.loads(os.environ['ASC_NATIVE_POST_TEST_DISCOVERY_CONFIG']))
        print(json.dumps(result,sort_keys=True));return
    t=Transport(os.environ['MARKETING_R2_WRITER_ACCESS_KEY_ID'],os.environ['MARKETING_R2_WRITER_SECRET_ACCESS_KEY'])
    config=json.loads(os.environ['ASC_NATIVE_POST_TEST_PROOF_CONFIG'])
    recover=os.environ.get('RECOVER_FROM_RUN','')
    if recover:
        require(not execute,'proof recovery cannot start an Apple build')
        result=recover_proof(t,client,config,os.environ['PROOF_ID'],recover)
    else:
        result=run_proof(t,client,config,os.environ['PROOF_ID'],os.environ['GITHUB_RUN_ID'],execute)
    print('Verified one iWatch iPad native proof; no batch or delivery.' if result else 'Verified one iWatch iPad proof plan; no Apple start.')

if __name__=='__main__':
    try:main()
    except Exception as exc:
        print('Proof failure category: '+safe_recovery_reason(exc),flush=True)
        raise SystemExit('Native proof failed; inspect immutable proof journal; no automatic retry.') from None
