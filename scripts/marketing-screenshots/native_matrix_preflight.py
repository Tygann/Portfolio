"""Protected, read-only Apple discovery of a complete native capture matrix.

No Apple mutations, capture, rendering, or delivery. Exact private R2 result only;
never print credentials, request values, provider exception payloads, or artifact URLs.
"""
import copy,io,json,os,re,tempfile,zipfile
from pathlib import Path
from urllib.parse import urlencode
from xcode_capture import (CloudClient,token_factory,config_rows,hashv,relation,require,
    workflow_snapshot,verify_remote_head,canonical,UUID,SHA,ROLE_APPEARANCES,REPOS,DEVICES,singleton)
from stable_host import host_resource,validate_host
from capture_hosted import capture_transport,Transport
from apple_post_test import verify_post_run,_safe_member,MAX_LOG,MAX_LOG_MEMBER
from review_batch import BUCKET

DISCOVERY_ID=re.compile(r'[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}')
MAX_RESULT=64*1024
LOG_TEMPLATE='{product} Build {build} Logs for {scheme} test-without-building on {device} (default runtime).zip'
OBSERVATION_FIELDS={'workflowId','productId','selection','name','build','uiModifiedMinuteUTC'}

class ReadOnlyClient(CloudClient):
    def req(self,method,path,body=None):
        require(method=='GET' and body is None,'native discovery cannot mutate Apple')
        return super().req(method,path)

def preflight_path(rid):
    require(isinstance(rid,str) and DISCOVERY_ID.fullmatch(rid),'unique discovery UUID required')
    return f'/{BUCKET}/studio/preflight/{rid}/result.json'

def discover_row(client,app,row,ui):
    require(ui['workflowId']==row['workflowId'] and ui['productId']==row['productId'],'UI workflow identity mismatch')
    path=f"/v1/ciWorkflows/{row['workflowId']}?include=repository,product,xcodeVersion,macOsVersion"
    response=client.req('GET',path);w=response['data']
    require(w['id']==row['workflowId'] and relation(w,'product')==row['productId'],'API workflow identity mismatch')
    selector=w['attributes']['lastModifiedDate']
    linked,res=host_resource(response)
    if linked is None or res is None:
        explicit=client.req('GET',f"/v1/ciWorkflows/{row['workflowId']}?"+urlencode({'include':'repository,product,xcodeVersion,macOsVersion','fields[ciWorkflows]':'name,lastModifiedDate,product,repository,xcodeVersion,macOsVersion'}))
        ew=explicit['data']
        require(ew['id']==w['id'] and all(ew['attributes'].get(k)==w['attributes'].get(k) for k in ('lastModifiedDate','name')),'workflow changed during discovery')
        nl,nr=host_resource(explicit)
        require(linked is None or nl is None or linked==nl,'conflicting macOS linkage')
        require(res is None or nr is None or res==nr,'conflicting macOS resource')
        linked=linked or nl
    row=copy.deepcopy(row);row['postTestHost']={**ui,'apiLastModifiedDate':selector,'apiLinkage':linked}
    validate_host(row)
    row['workflowFingerprint']=hashv({'product':row['productId'],'repository':relation(w,'repository'),
        'attributes':w['attributes'],'xcodeVersion':relation(w,'xcodeVersion'),'macOsVersion':linked})
    verify_remote_head(app,row)
    return row,workflow_snapshot(client,app,row)

def resolve_prior_ref(client,app,run):
    row=run["row"]
    data=client.req("GET",f"/v1/ciBuildRuns/{run['runId']}?include=workflow,product,sourceBranchOrTag")["data"]
    require(data["id"]==run["runId"] and relation(data,"workflow")==row["workflowId"] and relation(data,"product")==row["productId"],"historical run relationship mismatch")
    ref=relation(data,"sourceBranchOrTag")
    require(UUID.fullmatch(ref) and run.get("sourceRefId",ref)==ref,"historical ref identity mismatch")
    w=client.req("GET",f"/v1/ciWorkflows/{row['workflowId']}?include=repository,product")["data"]
    require(w["id"]==row["workflowId"] and relation(w,"product")==row["productId"],"historical repository relationship mismatch")
    repo=relation(w,"repository")
    attrs=client.req("GET",f"/v1/scmRepositories/{repo}")["data"]["attributes"]
    require(attrs["ownerName"]=="Tygann" and attrs["repositoryName"]==REPOS[app],"historical repository mismatch")
    singleton([v for v in client.list(f"/v1/scmRepositories/{repo}/gitReferences")
        if v["id"]==ref and v["attributes"].get("canonicalName")=="refs/heads/"+row["branch"] and v["attributes"].get("isDeleted") is False],"historical canonical source ref missing")
    return {**run,"sourceRefId":ref}

def discover_log(client,app,run,current_rows):
    require(isinstance(run,dict) and set(run)-{"sourceRefId"}=={"row","runId","actionId"},"exact historical run identity required")
    row=run['row']
    require(isinstance(row,dict) and SHA.fullmatch(row['sha']) and
        all(isinstance(x,str) and UUID.fullmatch(x) for x in (row['workflowId'],row['productId'],run['runId'],run['actionId'])) and
        any(all(row[k]==r[k] for k in ('workflowId','productId','role','appearance','scheme','branch')) for r in current_rows),
        'historical Apple profile identity mismatch')
    run=resolve_prior_ref(client,app,run)
    actual=verify_post_run(client,run,require_complete=True);require(actual is not None,'historical run incomplete')
    p=client.req('GET',f"/v1/ciProducts/{row['productId']}")['data']
    require(p['id']==row['productId'] and p['attributes'].get('name')==REPOS[app] and p['attributes'].get('productType')=='APP','historical log product mismatch')
    name=LOG_TEMPLATE.format(product=REPOS[app],build=actual['buildNumber'],scheme=row['scheme'],device=DEVICES[row['role']][0])
    artifact=singleton([x for x in client.list(f"/v1/ciBuildActions/{run['actionId']}/artifacts")
                        if x['attributes'].get('fileType')=='LOG_BUNDLE' and x['attributes'].get('fileName')==name],
                       'no exact historical test log')
    require(UUID.fullmatch(artifact['id']),'invalid historical log artifact identity')
    attrs=client.req('GET',f"/v1/ciArtifacts/{artifact['id']}")['data']['attributes']
    require(attrs['fileType']=='LOG_BUNDLE' and attrs['fileName']==name and type(attrs['fileSize']) is int
            and 0<attrs['fileSize']==artifact['attributes']['fileSize']<=MAX_LOG,'historical log artifact metadata changed')
    # Only archive directory metadata is read. Do not extract or log text.
    with tempfile.TemporaryDirectory(prefix='private-historical-test-log-',dir=os.environ.get('RUNNER_TEMP')) as td:
        path=Path(td)/'log';client.download(attrs['downloadUrl'],path,attrs['fileSize'],{'cvws.icloud-content.com'})
        data=path.read_bytes();require(zipfile.is_zipfile(io.BytesIO(data)),'historical log not ZIP')
        seen=set();total=0;members=set()
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            for item in z.infolist():
                member,total=_safe_member(item,seen,total,MAX_LOG)
                require(re.fullmatch(r'[A-Za-z0-9 ()_./-]{1,256}',member.as_posix()) and len(seen)<=100,'unsafe historical log inventory')
                if not item.is_dir():
                    require(item.file_size<=MAX_LOG_MEMBER,'oversized historical log member');members.add(member.as_posix())
        root=name[:-4]
        want={root+'/ci_pre_xcodebuild.log',root+'/xcodebuild-test-without-building.log'}
        require(members in (want,want|{root+'/ci_post_xcodebuild.log'}),'unexpected historical log layout')
    return {'format':'zip','fileNameTemplate':LOG_TEMPLATE,'members':[LOG_TEMPLATE[:-4]+'/ci_post_xcodebuild.log']}

def run(client,t,data,rid):
    p=preflight_path(rid)
    require(isinstance(data,dict) and set(data)=={'schemaVersion','discoveryId','candidateConfig','uiObservations','priorRuns'}
            and type(data['schemaVersion']) is int and data['schemaVersion']==1 and data['discoveryId']==rid,'discovery input identity mismatch')
    config=copy.deepcopy(data['candidateConfig']);ui=data['uiObservations'];old=data['priorRuns']
    require(isinstance(config,dict) and set(config)-{"postTestLogPolicy","postTestLogPolicies"}=={"schemaVersion","apps","postTestApps","artifactHosts","resourceSha256"},"unexpected protected configuration fields")
    require(set(config['apps'])==set(ROLE_APPEARANCES) and set(config['postTestApps'])==set(ROLE_APPEARANCES) and
            len(config['postTestApps'])==3 and config['artifactHosts']==['cvws.icloud-content.com'] and
            re.fullmatch(r'[a-f0-9]{64}',config['resourceSha256']) and set(old)==set(ROLE_APPEARANCES),
            'complete protected app configuration required')
    require(isinstance(ui,list) and len(ui)==13 and all(isinstance(x,dict) and set(x)==OBSERVATION_FIELDS for x in ui)
            and len({x['workflowId'] for x in ui})==13,'exact 13 current UI observations required')
    obs={x['workflowId']:x for x in ui};jobs=[]
    for app in ROLE_APPEARANCES:
        rows=config_rows(config,app)
        for i,row in enumerate(rows):
            require(set(row)-{"fixtureSha256","postTestHost"}=={"role","appearance","workflowId","productId","branch","sha","scheme","workflowFingerprint"},"unexpected protected profile fields")
            jobs.append((app,i,row))
    require(len(jobs)==13 and {r['workflowId'] for _,_,r in jobs}==set(obs),'current UI/config workflows differ')
    require(t.read(f'/{BUCKET}/studio/requests/{rid}.json',65536,optional=True) is None and
            t.read(f'/{BUCKET}/studio/results/{rid}/claim.json',16384,optional=True) is None and
            t.read(p,MAX_RESULT,optional=True) is None,'discovery id overlaps known request or existing result')
    # Only the independent historical evidence can set the receipt log policy.
    config.pop('postTestLogPolicy',None)
    config['postTestLogPolicies']={}
    for app in ROLE_APPEARANCES:
        config['postTestLogPolicies'][app]=discover_log(client,app,old[app],config['apps'][app])
        print('Verified historical test log metadata:',app,flush=True)
    refs=[]
    for app,i,row in jobs:
        updated,ref=discover_row(client,app,row,obs[row['workflowId']])
        config['apps'][app][i]=updated
        refs.append({'app':app,'role':row['role'],'appearance':row['appearance'],'sourceRefId':ref})
        print('Verified current test-only profile:',app,row['role'],row['appearance'],flush=True)
    for app in ROLE_APPEARANCES:require(capture_transport(config,app)=='post-test','incomplete verified post-test matrix')
    result={'schemaVersion':1,'discoveryId':rid,'inputSha256':hashv(data),'configSha256':hashv(config),'config':config,'refs':refs}
    raw=canonical(result);require(len(raw)<=MAX_RESULT,'discovery result exceeds bound')
    t.exact(p,raw)
    print('All 13 read-only profiles verified; private result stored. No Apple builds started.',flush=True)
    return result

def main():
    os.umask(0o077)
    require(os.environ.get('GITHUB_REPOSITORY')=='Tygann/Portfolio' and os.environ.get('GITHUB_REF')=='refs/heads/main'
            and os.environ.get('GITHUB_EVENT_NAME')=='workflow_dispatch','native discovery only in exact Portfolio main manual workflow')
    raw=os.environ['ASC_NATIVE_MATRIX_DISCOVERY_CONFIG'].encode();require(len(raw)<=MAX_RESULT,'protected discovery input too large')
    data=json.loads(raw)
    t=Transport(os.environ['MARKETING_R2_WRITER_ACCESS_KEY_ID'],os.environ['MARKETING_R2_WRITER_SECRET_ACCESS_KEY'])
    run(ReadOnlyClient(token_factory()),t,data,os.environ['DISCOVERY_ID'])

if __name__=='__main__':
    try:main()
    except Exception as exc:
        print('Private read-only native discovery stopped:',type(exc).__name__,flush=True)
        raise SystemExit(65) from None
