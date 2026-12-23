"""Resolve immutable native matrix config using existing private R2 transport."""
import json,re
from review_batch import BUCKET
from xcode_capture import canonical,hashv,require,config_rows,ROLE_APPEARANCES,UUID
from runner_state import request_identity

HEX=re.compile(r'[a-f0-9]{64}')
DISCOVERY=re.compile(r'[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}')
MAX_RESULT=65536

def result_record(t,rid,digest):
    require(isinstance(rid,str) and DISCOVERY.fullmatch(rid) and isinstance(digest,str) and HEX.fullmatch(digest),'invalid protected matrix reference')
    raw=t.read(f'/{BUCKET}/studio/preflight/{rid}/result.json',MAX_RESULT)
    require(0<len(raw)<=MAX_RESULT,'invalid native matrix preflight result size')
    value=json.loads(raw)
    require(isinstance(value,dict) and set(value)=={'schemaVersion','discoveryId','inputSha256','configSha256','config','refs'}
        and type(value['schemaVersion']) is int and value['schemaVersion']==1 and value['discoveryId']==rid
        and HEX.fullmatch(value['inputSha256']) and value['configSha256']==digest
        and canonical(value)==raw and hashv(value['config'])==digest,'native preflight result identity or digest mismatch')
    cfg=value['config']
    require(isinstance(cfg,dict) and set(cfg)=={'schemaVersion','apps','postTestApps','postTestLogPolicies','artifactHosts','resourceSha256'}
        and set(cfg['apps'])==set(ROLE_APPEARANCES) and set(cfg['postTestApps'])==set(ROLE_APPEARANCES)
        and len(cfg['postTestApps'])==3 and set(cfg['postTestLogPolicies'])==set(ROLE_APPEARANCES)
        and cfg['artifactHosts']==['cvws.icloud-content.com'] and HEX.fullmatch(cfg['resourceSha256']),
        'native preflight config schema mismatch')
    expected=set()
    for app in ROLE_APPEARANCES:
        for row in config_rows(cfg,app):expected.add((app,row['role'],row['appearance']))
    refs=value['refs']
    require(isinstance(refs,list) and len(refs)==13 and all(isinstance(r,dict) and set(r)=={'app','role','appearance','sourceRefId'}
        and isinstance(r['sourceRefId'],str) and UUID.fullmatch(r['sourceRefId']) for r in refs)
        and {(r['app'],r['role'],r['appearance']) for r in refs}==expected,'native preflight source ref matrix mismatch')
    return value

def result_config(t,rid,digest):
    return result_record(t,rid,digest)['config']

def original_config_hash(t,record):
    rid=record['requestId']
    raw=t.read(f'/{BUCKET}/studio/captures/{rid}/started-0.json',65536,optional=True)
    if raw is None:return None
    v=json.loads(raw)
    require(isinstance(v,dict) and set(v)=={'schemaVersion','requestId','app','configSha256','runs'} and
        type(v['schemaVersion']) is int and v['schemaVersion']==1 and v['requestId']==rid and v['app']==record['app'] and
        v['runs']==[] and isinstance(v['configSha256'],str) and HEX.fullmatch(v['configSha256']) and canonical(v)==raw,
        'original capture config journal invalid')
    return v['configSha256']

def config_ref_path(record):
    require(request_identity(record) and record["action"]=="capture","invalid capture reference request")
    return f"/{BUCKET}/studio/captures/{record['requestId']}/config-ref.json"

def record_config_reference(t,record,config,env):
    rid=env.get("ASC_NATIVE_MATRIX_DISCOVERY_ID","");digest=env.get("ASC_NATIVE_MATRIX_CONFIG_SHA256","")
    require(bool(rid)==bool(digest),"both protected matrix reference fields are required")
    if not rid:return
    require(DISCOVERY.fullmatch(rid) and HEX.fullmatch(digest) and hashv(config)==digest and original_config_hash(t,record)==digest,
        "capture config reference does not match new immutable journal")
    value={"schemaVersion":1,"requestId":record["requestId"],"app":record["app"],"discoveryId":rid,"configSha256":digest}
    t.exact(config_ref_path(record),canonical(value))

def historical_reference(t,record,original):
    raw=t.read(config_ref_path(record),65536,optional=True)
    if raw is None:return None
    v=json.loads(raw)
    require(isinstance(v,dict) and set(v)=={"schemaVersion","requestId","app","discoveryId","configSha256"} and
        type(v["schemaVersion"]) is int and v["schemaVersion"]==1 and v["requestId"]==record["requestId"] and
        v["app"]==record["app"] and original is not None and v["configSha256"]==original and
        isinstance(v["discoveryId"],str) and DISCOVERY.fullmatch(v["discoveryId"]) and canonical(v)==raw,
        "immutable native config reference differs from capture journal")
    return v

def select_config(t,record,env):
    require(request_identity(record) and record['action']=='capture','native configuration requires exact owner capture request')
    rid=env.get('ASC_NATIVE_MATRIX_DISCOVERY_ID','');digest=env.get('ASC_NATIVE_MATRIX_CONFIG_SHA256','')
    require(bool(rid)==bool(digest),'both protected matrix reference fields are required')
    if rid:
        require(DISCOVERY.fullmatch(rid) and HEX.fullmatch(digest),'invalid protected matrix reference')
    original=original_config_hash(t,record)
    require(not env.get('RECOVER_FROM_RUN') or original is not None,'recovery lacks original config journal')
    historical=historical_reference(t,record,original)
    if historical is not None:
        return result_config(t,historical["discoveryId"],historical["configSha256"])
    # Preserve existing legacy config exactly. Never use it for a brand-new
    # native-reference request, or switch transport after a journal was written.
    if original is not None:
        if rid and original==digest:return result_config(t,rid,digest)
        legacy=json.loads(env['ASC_CAPTURE_CONFIG'])
        require(hashv(legacy)==original,'original capture configuration is no longer available')
        return legacy
    if rid:
        return result_config(t,rid,digest)
    return json.loads(env['ASC_CAPTURE_CONFIG'])
