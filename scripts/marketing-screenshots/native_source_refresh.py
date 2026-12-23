"""Read-only Apple source refresh from the immutable, verified native matrix.

Only the source SHA changes. No Apple POST or active protected pointer write.
The result is a single immutable private preflight record for later review.
"""
import copy,json,os,re,subprocess,tempfile
from capture_config import result_record,MAX_RESULT
from capture_hosted import Transport,capture_transport
from native_matrix_preflight import ReadOnlyClient,preflight_path
from review_batch import BUCKET
from xcode_capture import REPOS,ROLE_APPEARANCES,SHA,canonical,config_rows,hashv,require,token_factory,workflow_snapshot


def git_read(args):
    # Exact fixed public repo and refs only; never use a GitHub credential.
    env={k:os.environ[k] for k in ('PATH','HOME','HTTPS_PROXY','HTTP_PROXY','NO_PROXY','SSL_CERT_FILE','SSL_CERT_DIR') if k in os.environ}
    env.update(GIT_TERMINAL_PROMPT='0',GIT_CONFIG_NOSYSTEM='1',GIT_CONFIG_GLOBAL=os.devnull)
    return subprocess.check_output(['git','-c','credential.helper=','-c','protocol.file.allow=never',*args],
                                   text=True,timeout=180,stderr=subprocess.DEVNULL,
                                   env=env).strip()


def verify_reviewed_sources(app,branch,previous_sha,sources,git=git_read):
    """Check exact fetched main/capture refs and ancestry, then remote refs again."""
    main,head=sources['mainSha'],sources['captureSha']
    require(app in REPOS and all(isinstance(x,str) and SHA.fullmatch(x) for x in (main,head,previous_sha)),
            'exact reviewed source commits required')
    require(isinstance(branch,str) and re.fullmatch(r'[a-zA-Z0-9][a-zA-Z0-9_/-]{1,120}',branch) and '..' not in branch and branch!='main','exact dedicated native capture branch required')
    url='https://github.com/Tygann/'+REPOS[app]+'.git'
    with tempfile.TemporaryDirectory(prefix='private-source-refresh-',dir=os.environ.get('RUNNER_TEMP')) as td:
        git(['init','--bare',td]); prefix=['-C',td]
        git(prefix+['fetch','--no-tags','--filter=blob:none','--no-write-fetch-head',url,
                    'refs/heads/main:refs/refresh/main','refs/heads/'+branch+':refs/refresh/capture'])
        require(git(prefix+['rev-parse','refs/refresh/main'])==main and
                git(prefix+['rev-parse','refs/refresh/capture'])==head,'reviewed main or capture branch moved')
        git(prefix+['merge-base','--is-ancestor',main,head]);git(prefix+['merge-base','--is-ancestor',previous_sha,head])
        require(git(['ls-remote','--exit-code',url,'refs/heads/main']).split()==[main,'refs/heads/main'] and
                git(['ls-remote','--exit-code',url,'refs/heads/'+branch]).split()==[head,'refs/heads/'+branch],
                'reviewed remote branch advanced during verification')


def refresh(client,t,old_id,old_digest,new_id,sources):
    path=preflight_path(new_id)
    require(old_id!=new_id,'source refresh requires fresh discovery identity')
    old=result_record(t,old_id,old_digest);cfg=copy.deepcopy(old['config'])
    require(isinstance(sources,dict) and set(sources)==set(ROLE_APPEARANCES) and
            all(isinstance(v,dict) and set(v)=={'mainSha','captureSha'} and
                all(isinstance(s,str) and SHA.fullmatch(s) for s in v.values()) for v in sources.values()),
            'exact reviewed main and capture source for every app required')
    require(any(sources[app]['captureSha']!=cfg['apps'][app][0]['sha'] for app in ROLE_APPEARANCES),'no source changes to refresh')
    require(t.read(f'/{BUCKET}/studio/requests/{new_id}.json',65536,optional=True) is None and
            t.read(f'/{BUCKET}/studio/results/{new_id}/claim.json',16384,optional=True) is None and
            t.read(path,MAX_RESULT,optional=True) is None,'discovery id overlaps known request or existing result')
    refs={(r['app'],r['role'],r['appearance']):r['sourceRefId'] for r in old['refs']}
    prior={}
    for app in ROLE_APPEARANCES:
        rows=config_rows(cfg,app)
        require(capture_transport(cfg,app)=='post-test' and len({r['branch'] for r in rows})==1,'verified native branch matrix required')
        prior[app]=(rows[0]['branch'],rows[0]['sha'])
        verify_reviewed_sources(app,*prior[app],sources[app])
        for r in rows:r['sha']=sources[app]['captureSha']
    for app in ROLE_APPEARANCES:
        for r in config_rows(cfg,app):
            require(workflow_snapshot(client,app,r)==refs[(app,r['role'],r['appearance'])], 'workflow/source ref identity changed')
            print('Verified unchanged test-only profile:',app,r['role'],r['appearance'],flush=True)
    for app in ROLE_APPEARANCES:verify_reviewed_sources(app,*prior[app],sources[app])
    intent={'schemaVersion':1,'discoveryId':new_id,'previousDiscoveryId':old_id,'previousConfigSha256':old_digest,'reviewedSources':sources}
    result={'schemaVersion':1,'discoveryId':new_id,'inputSha256':hashv(intent),'configSha256':hashv(cfg),'config':cfg,'refs':old['refs']}
    raw=canonical(result);require(len(raw)<=MAX_RESULT,'source refresh result exceeds bound')
    t.exact(path,raw)
    print('All 13 unchanged workflows and reviewed source refs verified; private result stored. No Apple builds started.',flush=True)
    return result


def main():
    os.umask(0o077)
    require((os.environ.get('GITHUB_REPOSITORY'),os.environ.get('GITHUB_REF'),os.environ.get('GITHUB_EVENT_NAME'))==
            ('Tygann/Portfolio','refs/heads/main','workflow_dispatch'),'source refresh only from exact Portfolio main manual workflow')
    raw=os.environ['REVIEWED_SOURCES'].encode();require(len(raw)<=4096,'reviewed source input too large')
    t=Transport(os.environ['MARKETING_R2_WRITER_ACCESS_KEY_ID'],os.environ['MARKETING_R2_WRITER_SECRET_ACCESS_KEY'])
    refresh(ReadOnlyClient(token_factory()),t,os.environ['ASC_NATIVE_MATRIX_DISCOVERY_ID'],os.environ['ASC_NATIVE_MATRIX_CONFIG_SHA256'],os.environ['DISCOVERY_ID'],json.loads(raw))

if __name__=='__main__':
    try:main()
    except Exception as exc:
        print('Private read-only source refresh stopped:',type(exc).__name__,flush=True)
        raise SystemExit(65) from None
