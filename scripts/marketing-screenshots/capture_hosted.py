"""Three-stage hosted native capture: Linux dispatch/wait, macOS import, Linux render."""
import os
import json
from pathlib import Path
import re
import tempfile
from datetime import datetime, timezone
from urllib.request import build_opener
from urllib.error import HTTPError
from types import SimpleNamespace
from review_batch import request, NoRedirect, BUCKET, upload_verified, localfile, MAX_BYTES
from runner_state import load_request, claim, finish, result_path
from xcode_capture import (CloudClient, token_factory, config_rows, plan, start, wait_all,
                           import_all, match_run, require, hashv, canonical, ROLE_APPEARANCES, unpack_result)
from studio import DEVICES, build_profiles, validate_capture, run as render
from package_review import package
import hashlib
import zipfile
import stat
from pathlib import PurePosixPath
import shutil

def sha(data):return hashlib.sha256(data).hexdigest()

def capture_path(rid,rel):
    require(re.fullmatch(r"[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}",rid),"invalid capture request")
    require(re.fullmatch(r"(?:started-[0-5]\.json|ready\.json|recovery\.json|native/manifest\.json|native/(?:iphone|duo-outer|duo-inner|ipad)/(?:capture\.json|(?:dark|light)/[a-z-]+\.png))",rel),"invalid capture journal path")
    return f"/{BUCKET}/studio/captures/{rid}/{rel}"

class Transport:
    def __init__(self,key,secret):
        self.key=key;self.secret=secret;self.opener=build_opener(NoRedirect())
    def read(self,path,limit,optional=False):
        try:
            with self.opener.open(request(path,self.key,self.secret),timeout=120) as r:data=r.read(limit+1)
        except HTTPError as e:
            if optional and e.code==404:return None
            raise
        require(len(data)<=limit,"private object exceeded expected size")
        return data
    def create(self,path,data):
        try:
            with self.opener.open(request(path,self.key,self.secret,data),timeout=120) as r:r.read(1024)
        except HTTPError as e:
            if e.code==412:return False
            raise
        require(self.read(path,len(data))==data,"private write verification failed")
        return True
    def exact(self,path,data):
        if not self.create(path,data):
            require(self.read(path,len(data))==data,"immutable object differs")

def context():
    require(os.environ.get("GITHUB_REPOSITORY")=="Tygann/Portfolio" and os.environ.get("GITHUB_REF")=="refs/heads/main"
            and os.environ.get("GITHUB_EVENT_NAME")=="workflow_dispatch","capture only runs in Portfolio main dispatch")
    transport=Transport(os.environ["MARKETING_R2_WRITER_ACCESS_KEY_ID"],os.environ["MARKETING_R2_WRITER_SECRET_ACCESS_KEY"])
    rid=os.environ["REQUEST_ID"];record=load_request(transport.read,rid)
    require(record["action"]=="capture","not an owner capture request")
    config=json.loads(os.environ["ASC_CAPTURE_CONFIG"])
    config_rows(config,record["app"])
    return transport,record,config,os.environ["GITHUB_RUN_ID"]

def envelope(record,config,runs):
    return {"schemaVersion":1,"requestId":record["requestId"],"app":record["app"],"configSha256":hashv(config),"runs":runs}

def parse_journal(data,record,config,complete=True):
    j=json.loads(data)
    runs=j["runs"]
    require(j==envelope(record,config,runs),"capture journal binding mismatch")
    rows=config_rows(config,record["app"])
    require(all(r["row"] in rows for r in runs) and len({r["runId"] for r in runs})==len(runs),"unexpected or duplicate run identity")
    if complete:require(sorted((r["row"]["role"],r["row"]["appearance"]) for r in runs)==sorted(ROLE_APPEARANCES[record["app"]]),"incomplete capture matrix")
    return runs

def owner_claimed(t,record,runid):
    data=json.loads(t.read(result_path(record["requestId"],"claim"),16384))
    require(data["runId"]==runid and data["status"]=="running" and data["requestId"]==record["requestId"],"another hosted run owns capture")
    require(t.read(result_path(record["requestId"],"terminal"),16384,optional=True) is None,"capture already terminal")

def recovery_evidence(t,record,config,runid,original):
    require(record["action"]=="capture" and re.fullmatch(r"[0-9]{1,30}",original or "") and
            re.fullmatch(r"[0-9]{1,30}",runid or "") and original!=runid,"invalid capture recovery identity")
    rid=record["requestId"]
    owner_claimed(t,record,original)
    claim_raw=t.read(result_path(rid,"claim"),16384)
    claim_data=json.loads(claim_raw)
    require(claim_data.get("schemaVersion")==1 and claim_data.get("app")==record["app"] and claim_data.get("action")=="capture",
            "original claim identity mismatch")
    started_raw=t.read(capture_path(rid,f"started-{len(ROLE_APPEARANCES[record['app']])}.json"),65536,optional=True)
    ready_raw=t.read(capture_path(rid,"ready.json"),65536,optional=True)
    require(started_raw is not None and ready_raw is not None,"recovery needs complete original started and ready journals")
    started=parse_journal(started_raw,record,config)
    ready=parse_journal(ready_raw,record,config)
    require(len(started)==len(ready) and all(all(r.get(k)==v for k,v in x.items())
                for x,r in zip(started,ready)),"ready journal does not match original Apple run identities")
    marker={"schemaVersion":1,"requestId":rid,"app":record["app"],"originalRunId":original,"recoveryRunId":runid,
            "claimSha256":sha(claim_raw),"startedSha256":sha(started_raw),"readySha256":sha(ready_raw)}
    return marker,started,ready

def recover(t,record,config,runid,original,client):
    marker,started,ready=recovery_evidence(t,record,config,runid,original)
    # Only authenticated GET operations; the original Apple runs must already
    # be successful and the exact action/artifact identity must still match.
    require([match_run(client,r) for r in started]==ready,"original Apple artifacts no longer match the ready journal")
    path=capture_path(record["requestId"],"recovery.json")
    if not t.create(path,canonical(marker)):
        require(t.read(path,16384)==canonical(marker),"another recovery run owns capture")
    print("Existing Apple matrix verified; no Apple capture started.")

def recovery_owner(t,record,config,runid,original):
    marker,_,_=recovery_evidence(t,record,config,runid,original)
    require(t.read(capture_path(record["requestId"],"recovery.json"),16384,optional=True)==canonical(marker),
            "recovery marker missing or differs")
    return original

def dispatch(t,record,config,runid,execute,client):
    app=record["app"];rid=record["requestId"]
    if not execute:
        plan(client,config,app)
        print("Verified test-only capture plan. No Apple run started.")
        return
    existing=t.read(result_path(rid,"claim"),16384,optional=True)
    if existing is None:
        require(claim(t.create,record,runid),"capture request concurrently claimed")
        def save(runs):t.exact(capture_path(rid,f"started-{len(runs)}.json"),canonical(envelope(record,config,runs)))
        save([])
        runs=start(client,config,app,save)
    else:
        owner_claimed(t,record,runid)
        # Only resume a complete dispatch journal. A partial/ambiguous Apple POST requires operator reconciliation.
        last=t.read(capture_path(rid,f"started-{len(ROLE_APPEARANCES[app])}.json"),65536,optional=True)
        require(last is not None,"partial dispatch journal; inspect existing Apple runs before taking any action")
        runs=parse_journal(last,record,config)
    ready=wait_all(client,runs)
    t.exact(capture_path(rid,"ready.json"),canonical(envelope(record,config,ready)))
    print("Apple matrix passed. Native artifact import pending.")

def expected_native(app):
    cfgs=build_profiles(app)[0];out=set()
    roles={r:set() for r in DEVICES}
    for role,appearance in ROLE_APPEARANCES[app]:roles[role].update(("dark","light") if appearance=="both" else (appearance,))
    for role,cfg in cfgs.items():
        out.add(f"{role}/capture.json")
        for a in roles[role]:
            out.update(f"{role}/{a}/{shot['id']}.png" for shot in cfg["shots"])
    return out

def upload_native(t,rid,app,root):
    files=[]
    for rel in sorted(expected_native(app)):
        f=localfile(root,rel);n=f.stat().st_size
        require(0<n<=MAX_BYTES,"native export exceeded size")
        body=f.read_bytes();t.exact(capture_path(rid,"native/"+rel),body)
        files.append({"path":rel,"bytes":n,"sha256":sha(body)})
    marker={"schemaVersion":1,"requestId":rid,"app":app,"files":files}
    t.exact(capture_path(rid,"native/manifest.json"),canonical(marker))

def download_native(t,rid,app,root):
    m=json.loads(t.read(capture_path(rid,"native/manifest.json"),65536))
    require(m["schemaVersion"]==1 and m["requestId"]==rid and m["app"]==app,"native manifest identity mismatch")
    files=m["files"]
    require(len(files)==len(expected_native(app)) and {f["path"] for f in files}==expected_native(app),"native manifest inventory differs")
    for f in files:
        require(type(f["bytes"]) is int and 0<f["bytes"]<=MAX_BYTES and re.fullmatch(r"[a-f0-9]{64}",f["sha256"]),"native manifest digest unsupported")
        b=t.read(capture_path(rid,"native/"+f["path"]),f["bytes"])
        require(len(b)==f["bytes"] and sha(b)==f["sha256"],"native transport hash mismatch")
        dest=root/f["path"];dest.parent.mkdir(parents=True,exist_ok=True);dest.write_bytes(b)
    for role,cfg in build_profiles(app)[0].items():
        light=validate_capture(root/role,cfg,role)
        require(role!="iphone" or light,"website light captures incomplete")

def resource_bundle(t,config,workspace):
    # Generated and fingerprinted once from existing authorized frame/font/icon cache.
    digest=config["resourceSha256"];require(re.fullmatch(r"[a-f0-9]{64}",digest),"private resources not configured")
    data=t.read(f"/{BUCKET}/studio/resources/{digest}.zip",MAX_BYTES);require(sha(data)==digest,"resource bundle checksum mismatch")
    zpath=workspace/"resources.zip";zpath.write_bytes(data)
    dest=workspace/"resources";dest.mkdir()
    with zipfile.ZipFile(zpath) as z:
        seen=set();total=0
        for entry in z.infolist():
            p=PurePosixPath(entry.filename);mode=stat.S_IFMT(entry.external_attr>>16)
            require(not entry.is_dir() and mode in (0,stat.S_IFREG) and not p.is_absolute() and ".." not in p.parts and "\\" not in entry.filename
                    and p.as_posix().casefold() not in seen and
                    (p.as_posix()=="InterVariable.ttf" or (len(p.parts)==2 and p.parts[0] in ("Device Symbols","bezels","icons") and p.suffix in (".png",".json"))),
                    "unsafe private studio resource")
            seen.add(p.as_posix().casefold());total+=entry.file_size;require(total<=MAX_BYTES and len(seen)<=100,"resource bundle too large")
            out=dest.joinpath(*p.parts);out.parent.mkdir(exist_ok=True)
            with z.open(entry) as inp,out.open("xb") as file:shutil.copyfileobj(inp,file)

def main():
    os.umask(0o077)
    t,record,config,runid=context()
    mode=os.environ["CAPTURE_PHASE"];rid=record["requestId"];app=record["app"]
    original=os.environ.get("RECOVER_FROM_RUN","")
    if original:
        require(os.environ.get("EXECUTE")=="true","explicit capture recovery required")
        if mode=="dispatch":
            recover(t,record,config,runid,original,CloudClient(token_factory()));return
    if mode=="dispatch":
        dispatch(t,record,config,runid,os.environ.get("EXECUTE")=="true",CloudClient(token_factory()));return
    require(os.environ.get("EXECUTE")=="true","explicit authenticated capture request required")
    owner=recovery_owner(t,record,config,runid,original) if original else runid
    if not original:owner_claimed(t,record,runid)
    with tempfile.TemporaryDirectory(prefix="private-capture-",dir=os.environ.get("RUNNER_TEMP")) as td:
        ws=Path(td)
        if mode=="import":
            ready=parse_journal(t.read(capture_path(rid,"ready.json"),65536),record,config)
            native=import_all(CloudClient(token_factory()),config,app,ready,ws)
            upload_native(t,rid,app,native)
            print("Validated native files transferred privately; render pending.")
        elif mode=="render":
            download_native(t,rid,app,ws/"captures"/app)
            resource_bundle(t,config,ws)
            render(SimpleNamespace(workspace=ws,app=app,name="review"))
            out=ws/"review"
            created=datetime.now(timezone.utc).isoformat().replace("+00:00","Z")
            manifest=package(ws/"output"/"review",out,app,created,ws/"resources"/"InterVariable.ttf")
            upload_verified(out,manifest,t.key,t.secret)
            require(finish(t.create,record,owner,"complete",recovery_run_id=runid if original else None),"capture completion could not be recorded")
            print("Fresh native capture rendered and private review batch committed; no publishing or submission.")
        else:raise ValueError("unknown capture phase")

if __name__=="__main__":main()
