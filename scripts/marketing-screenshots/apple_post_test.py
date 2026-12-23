"""Private one-run Apple post-test lease and independently verified receipt.

This module never uploads an app or modifies a workflow. Portfolio owns the scoped
R2 writer; Apple receives only an expiring create-only upload URL in a private lease.
The Apple action's authenticated LOG_BUNDLE establishes the archive digest, not
merely the self-reported receipt in the private object.
"""
import base64
import hashlib
import hmac
import io
import json
import re
import shutil
import stat
import tempfile
import time
import zipfile
from datetime import datetime,timezone
from pathlib import Path,PurePosixPath
from urllib.parse import quote,urlencode,urlparse,parse_qs
from PIL import Image
from fixture_transport import HOST,BUCKET
from xcode_capture import (UUID,SHA,ROLE_APPEARANCES,DEVICES,APPS,REPOS,require,
                           canonical,relation,singleton,config_rows,normalize,hashv,verified_run_data)
from studio import build_profiles,validate_capture,PrivateStudio

HEX = re.compile(r"[a-f0-9]{64}")
KEY = re.compile(r"[a-zA-Z0-9]{32}")
SECRET = re.compile(r"[a-zA-Z0-9]{64}")
MARKER = b"STUDIO_NATIVE_RECEIPT_V1 "
# Apple's authenticated post-script log adds a UTC nanosecond timestamp + TAB.
# Do not accept arbitrary prefixes or substring markers.
APPLE_LOG_PREFIX = re.compile(rb"^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\.[0-9]{9}Z\t(?=STUDIO_NATIVE_RECEIPT_V1 )")
LEASE_SECONDS = 7200
MAX_ARCHIVE = 256*1024*1024
MAX_LOG = 128*1024*1024
MAX_LOG_MEMBER = 16*1024*1024

def identity(record,run):
    r=run["row"]
    require(record["app"] in APPS and (r["role"],r["appearance"]) in ROLE_APPEARANCES[record["app"]],"unexpected capture profile")
    fields={"schemaVersion":1,"requestId":record["requestId"],"app":record["app"],"runId":run["runId"],
            "actionId":run["actionId"],"workflowId":r["workflowId"],"productId":r["productId"],
            "sourceCommit":r["sha"],"role":r["role"],"appearance":r["appearance"],"buildNumber":run["buildNumber"]}
    require(all(isinstance(fields[k],str) and UUID.fullmatch(fields[k]) for k in
                ("requestId","runId","actionId","workflowId","productId")) and
            SHA.fullmatch(fields["sourceCommit"]) and type(fields["buildNumber"]) is int and fields["buildNumber"]>0,
            "bad capture receipt identity")
    if "fixtureSha256" in r:
        require(HEX.fullmatch(r["fixtureSha256"]),"invalid pinned fixture")
        fields["fixtureSha256"]=r["fixtureSha256"]
    if r.get("postTestHost") is not None:
        from stable_host import validate_host
        require("macOSBuild" not in record,"proof and production host identities cannot mix")
        fields["macOSBuild"]=validate_host(r)["build"]
        require(("fixtureSha256" in fields)==(record["app"] in ("iwatch","renfo")),"native fixture identity mismatch")
    if "macOSBuild" in record:
        require(isinstance(record["macOSBuild"],str) and re.fullmatch(r"[0-9]{2}[A-Z][0-9]{2,4}",record["macOSBuild"]) and record["app"]=="iwatch" and r["role"]=="ipad" and r["appearance"]=="dark"
                and record.get("proofWorkflowId")==r["workflowId"] and record.get("proofProductId")==r["productId"],
                "host build receipt field allowed only for one iWatch iPad proof")
        fields["macOSBuild"]=record["macOSBuild"]
    return fields

def native_path(rid,runid):
    require(UUID.fullmatch(rid) and UUID.fullmatch(runid),"invalid private capture object identity")
    return f"/{BUCKET}/studio/captures/{rid.lower()}/apple-native/{runid.lower()}.zip"

def lease_path(runid):
    require(UUID.fullmatch(runid),"invalid Apple lease identity")
    return f"/{BUCKET}/studio/leases/{runid.lower()}.json"

def receipt_path(rid,runid):
    require(UUID.fullmatch(rid) and UUID.fullmatch(runid),"invalid capture receipt identity")
    return f"/{BUCKET}/studio/captures/{rid.lower()}/receipts/{runid.lower()}.json"

def presign_put(path,key,secret,when=None,expires=LEASE_SECONDS):
    """AWS SigV4 exact-key PUT, conditional create, fixed content type; no network.
    Sign both conditional and content-type headers; changing them invalidates capability.
    """
    require(re.fullmatch(rf"/{BUCKET}/studio/captures/[a-f0-9]{{8}}(?:-[a-f0-9]{{4}}){{3}}-[a-f0-9]{{12}}/apple-native/[a-f0-9]{{8}}(?:-[a-f0-9]{{4}}){{3}}-[a-f0-9]{{12}}\.zip",path)
            and KEY.fullmatch(key) and SECRET.fullmatch(secret) and type(expires) is int and 0<expires<=LEASE_SECONDS,
            "unsafe presigned capture scope or expiration")
    now=(when or datetime.now(timezone.utc)).astimezone(timezone.utc)
    stamp=now.strftime("%Y%m%dT%H%M%SZ");date=now.strftime("%Y%m%d")
    scope=f"{date}/auto/s3/aws4_request";heads="content-type;host;if-none-match"
    params={"X-Amz-Algorithm":"AWS4-HMAC-SHA256","X-Amz-Content-Sha256":"UNSIGNED-PAYLOAD",
            "X-Amz-Credential":f"{key}/{scope}","X-Amz-Date":stamp,"X-Amz-Expires":str(expires),"X-Amz-SignedHeaders":heads}
    query="&".join(quote(k,safe="-_.~")+"="+quote(v,safe="-_.~") for k,v in sorted(params.items()))
    headers=f"content-type:application/zip\nhost:{HOST}\nif-none-match:*\n"
    canon="\n".join(("PUT",path,query,headers,heads,"UNSIGNED-PAYLOAD"))
    to_sign="\n".join(("AWS4-HMAC-SHA256",stamp,scope,hashlib.sha256(canon.encode()).hexdigest()))
    sigkey=("AWS4"+secret).encode()
    for part in (date,"auto","s3","aws4_request"):sigkey=hmac.digest(sigkey,part.encode(),"sha256")
    sig=hmac.new(sigkey,to_sign.encode(),"sha256").hexdigest()
    return f"https://{HOST}{path}?{query}&X-Amz-Signature={sig}",{"Content-Type":"application/zip","If-None-Match":"*"}

def ensure_lease(t,record,run,now=None):
    expected=identity(record,run);key=lease_path(run["runId"]);path=native_path(record["requestId"],run["runId"])
    now=now or datetime.now(timezone.utc)
    old=t.read(key,16384,optional=True)
    if old is not None:
        lease=json.loads(old);require(lease["identity"]==expected and lease["objectPath"]==path,"immutable Apple lease identity mismatch")
        expiry=datetime.fromisoformat(lease["expiresAt"].replace("Z","+00:00"))
        require(now<expiry or t.read(path,MAX_ARCHIVE,optional=True) is not None,"Apple lease expired before upload; do not redispatch")
        return lease
    from datetime import timedelta
    url,headers=presign_put(path,t.key,t.secret,when=now)
    lease={"schemaVersion":1,"identity":expected,"objectPath":path,"uploadUrl":url,"headers":headers,
           "expiresAt":(now+timedelta(seconds=LEASE_SECONDS)).isoformat().replace("+00:00","Z")}
    # URL is bearer capability. Never print it; write only through existing verified private transport.
    t.exact(key,canonical(lease))
    return lease

def receipt_fields(record,run,archive):
    require(0<len(archive)<=MAX_ARCHIVE,"native archive outside transfer bound")
    return {**identity(record,run),"archiveBytes":len(archive),"archiveSha256":hashlib.sha256(archive).hexdigest()}

def encode_receipt(receipt):
    return MARKER+base64.urlsafe_b64encode(canonical(receipt)).rstrip(b"=")

def check_receipt(receipt,record,run):
    expected=identity(record,run)
    require(isinstance(receipt,dict) and set(receipt)==set(expected)|{"archiveBytes","archiveSha256"} and
            all(receipt[k]==v for k,v in expected.items()) and
            type(receipt["archiveBytes"]) is int and 0<receipt["archiveBytes"]<=MAX_ARCHIVE and
            isinstance(receipt["archiveSha256"],str) and HEX.fullmatch(receipt["archiveSha256"]),"Apple log receipt identity mismatch")
    return receipt

def parse_receipts(logs,record,run):
    receipts={}
    for raw in logs:
        require(len(raw)<=MAX_LOG_MEMBER,"Apple action log exceeds marker bound")
        for line in raw.splitlines():
            line=line.strip()
            line=APPLE_LOG_PREFIX.sub(b"",line,count=1)
            if not line.startswith(MARKER):continue
            token=line[len(MARKER):]
            require(0<len(token)<=4096 and re.fullmatch(rb"[A-Za-z0-9_-]+",token),"invalid Apple receipt marker")
            try:data=base64.urlsafe_b64decode(token+b"="*((-len(token))%4));receipt=json.loads(data)
            except Exception:raise ValueError("invalid Apple receipt encoding") from None
            require(canonical(receipt)==data,"noncanonical Apple receipt")
            receipt=check_receipt(receipt,record,run)
            receipts[data]=receipt
    # Multiple mirrored logs may repeat an identical marker; conflicts are never accepted.
    return singleton(list(receipts.values()),"missing or conflicting authenticated Apple receipt")

def verify_archive(receipt,archive):
    require(len(archive)==receipt["archiveBytes"] and hmac.compare_digest(hashlib.sha256(archive).hexdigest(),receipt["archiveSha256"]),
            "native upload differs from authenticated Apple log receipt")

def signing_key(secret):
    require(SECRET.fullmatch(secret),"invalid private writer credential")
    return hmac.digest(secret.encode(),b"Screenshot Studio verified Apple native receipt v1","sha256")

def sign_verified_receipt(receipt,secret,proof=None):
    # Sign only after API/run/action verification + log and archive digest comparison.
    payload={"receipt":dict(receipt),"proof":dict(proof or {})}
    return {"schemaVersion":1,**payload,"hmacSha256":hmac.new(signing_key(secret),canonical(payload),"sha256").hexdigest()}

def verify_signed_receipt(signed,secret):
    require(signed.get("schemaVersion")==1 and isinstance(signed.get("receipt"),dict) and isinstance(signed.get("proof"),dict) and
            hmac.compare_digest(signed.get("hmacSha256",""),hmac.new(signing_key(secret),canonical({"receipt":signed["receipt"],"proof":signed["proof"]}),"sha256").hexdigest()),
            "invalid Portfolio capture receipt signature")
    return signed["receipt"]

def _safe_member(entry,seen,total,bound):
    p=PurePosixPath(entry.filename);mode=stat.S_IFMT(entry.external_attr>>16)
    require(not p.is_absolute() and ".." not in p.parts and "\\" not in entry.filename and
            p.as_posix()!="." and mode in (0,stat.S_IFDIR,stat.S_IFREG) and p.as_posix().casefold() not in seen,
            "unsafe archive member")
    seen.add(p.as_posix().casefold());total+=entry.file_size
    require(total<=bound and len(seen)<=10000,"archive exceeds private extraction bounds")
    return p,total

def expand_log_policy(policy,*,product,build,scheme,device):
    """Resolve exact Apple per-build log member names; no globs or path attributes."""
    from string import Formatter
    values={'product':product,'build':build,'scheme':scheme,'device':device}
    members=[]
    for template in policy['members']:
        require(isinstance(template,str) and 0<len(template)<=256,"invalid log member template")
        parts=list(Formatter().parse(template));fields=[f for _,f,_,_ in parts if f is not None]
        require(not fields or sorted(fields)==sorted(values),"unexpected log member fields")
        require(all(not spec and not conversion for _,field,spec,conversion in parts if field is not None),"unexpected member format")
        path=template.format(**values)
        p=PurePosixPath(path)
        require(re.fullmatch(r"[A-Za-z0-9 ()_./-]{1,256}",path) and not p.is_absolute() and '..' not in p.parts and p.as_posix()==path,"unsafe exact log member")
        members.append(path)
    return {**policy,'members':members}

def log_texts(data,policy):
    require(len(data)<=MAX_LOG,"Apple log artifact exceeds bound")
    if policy["format"]=="text":
        require(len(data)<=MAX_LOG_MEMBER and policy.get("members",[])==[],"invalid direct log policy")
        return [data]
    require(policy["format"]=="zip" and isinstance(policy.get("members"),list) and len(policy["members"])>0,
            "verified Apple log format and exact member names required")
    want=set(policy["members"]);seen=set();total=0;found={}
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        for entry in z.infolist():
            p,total=_safe_member(entry,seen,total,MAX_LOG)
            if p.as_posix() in want:
                require(not entry.is_dir() and entry.file_size<=MAX_LOG_MEMBER,"Apple receipt log member invalid")
                found[p.as_posix()]=z.read(entry)
    require(set(found)==want,"expected authenticated Apple log member missing")
    return list(found.values())

def unpack_native(data,dest,expected):
    require(len(data)<=MAX_ARCHIVE and not dest.exists(),"native archive invalid or extraction exists")
    dest.mkdir(mode=0o700);seen=set();found=set();total=0
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        for entry in z.infolist():
            p,total=_safe_member(entry,seen,total,MAX_ARCHIVE)
            rel=p.as_posix()
            if entry.is_dir():
                require(any(x.startswith(rel+"/") for x in expected),"unexpected native archive directory")
                continue
            require(rel in expected and 0<entry.file_size<=(1024*1024 if rel=="capture.json" else 40*1024*1024),"unexpected native archive file")
            out=dest.joinpath(*p.parts);out.parent.mkdir(exist_ok=True)
            with z.open(entry) as source,out.open("xb") as target:shutil.copyfileobj(source,target)
            found.add(rel)
    require(found==expected,"native archive scene inventory incomplete")

def verify_post_run(client,run,require_complete=False):
    """Authenticate Apple run/action before issuing lease and again before accepting receipt.
    A RESULT_BUNDLE count is irrelevant for direct post-test export.
    """
    r=run["row"];rid=run["runId"]
    require(UUID.fullmatch(rid),"invalid native Apple run")
    data=verified_run_data(client,run)
    if data is None:return None
    a=data["attributes"]
    completed=a.get("completionStatus") is not None
    if completed:require(a["completionStatus"]=="SUCCEEDED" and a.get("finishedDate"),"Apple native run did not succeed")
    if require_complete and not completed:return None
    require(not client.list(f"/v1/ciBuildRuns/{rid}/builds"),"unexpected App Store build association")
    actions=client.list(f"/v1/ciBuildRuns/{rid}/actions")
    if not actions and not completed:return None
    action=singleton(actions,"unexpected capture actions");attrs=action["attributes"]
    require(attrs["actionType"]=="TEST" and attrs["isRequiredToPass"] is True and UUID.fullmatch(action["id"]),"not required Apple test action")
    if completed:require(attrs["completionStatus"]=="SUCCEEDED","Apple native test action did not pass")
    else:require(attrs.get("completionStatus") in (None,"SUCCEEDED"),"Apple test action failed")
    require(type(a["number"]) is int and a["number"]>0,"invalid Apple build number")
    require(not run.get("actionId") or run["actionId"]==action["id"],"Apple action identity changed")
    return {**run,"actionId":action["id"],"buildNumber":a["number"]}

def wait_post(client,t,record,runs,sleep=time.sleep,attempts=120):
    """Issue each lease as soon as its real TEST action arrives; wait on Linux."""
    for _ in range(attempts):
        ready=[]
        for run in runs:
            finished=verify_post_run(client,run,require_complete=True)
            if finished is not None:
                require(t.read(lease_path(run["runId"]),16384,optional=True) is not None,"Apple test completed before lease was issued")
                ready.append(finished);continue
            running=verify_post_run(client,run)
            if running is not None:ensure_lease(t,record,running)
        if len(ready)==len(runs):return ready
        sleep(30)
    raise TimeoutError("Apple native post-test capture still pending; resume same run journal")

def source_expected(app,run):
    r=run["row"];cfgs=build_profiles(app)[0];role=r["role"]
    ids=[s["id"] for s in cfgs["iphone" if app=="iwatch" and role.startswith("duo-") else role]["shots"]]
    modes=("dark","light") if r["appearance"]=="both" else (r["appearance"],)
    return {"capture.json"}|{f"{mode}/{scene}.png" for mode in modes for scene in ids}

def policy_for(config,app):
    return config.get("postTestLogPolicies",{}).get(app) or config["postTestLogPolicy"]

def validate_post_policy(config,app):
    options=config.get("postTestApps",[])
    require(isinstance(options,list) and len(options)==len(set(options)) and set(options)<=set(APPS),"invalid post-test app allowlist")
    if app not in options:return False
    policy=policy_for(config,app)
    require(policy["format"] in ("zip","text") and isinstance(policy.get("members"),list)
            and (bool(policy["members"]) if policy["format"]=="zip" else not policy["members"]),
            "exact authenticated Apple log format/member selection required")
    template=policy["fileNameTemplate"]
    from string import Formatter
    require(isinstance(template,str) and "test-without-building" in template and
            sorted(f for _,f,_,_ in Formatter().parse(template) if f is not None)==["build","device","product","scheme"] and
            all(not spec and not conversion for _,field,spec,conversion in Formatter().parse(template) if field is not None),
            "verified Apple log filename template required")
    require(isinstance(config.get("artifactHosts"),list) and bool(config["artifactHosts"]),"verified Apple artifact host required")
    return True

def authenticated_log_receipt(client,config,record,run,work):
    """Retrieve only a uniquely named test-without-building LOG_BUNDLE.
    Exact fileName template and archive member paths must come from read-only verified Apple artifact evidence.
    """
    product=client.req("GET",f"/v1/ciProducts/{run['row']['productId']}")["data"]
    require(product["id"]==run["row"]["productId"] and product["attributes"]["productType"]=="APP" and
            product["attributes"]["name"]==REPOS[record["app"]],"Apple log product mismatch")
    policy=policy_for(config,record["app"])
    template=policy["fileNameTemplate"]
    require(isinstance(template,str) and "test-without-building" in template,"exact native post-test log template missing")
    expected=template.format(product=product["attributes"]["name"],build=run["buildNumber"],
                             scheme=run["row"]["scheme"],device=DEVICES[run["row"]["role"]][0])
    artifacts=client.list(f"/v1/ciBuildActions/{run['actionId']}/artifacts")
    artifact=singleton([a for a in artifacts if a["attributes"].get("fileType")=="LOG_BUNDLE" and a["attributes"].get("fileName")==expected],"no unique authenticated native test log artifact")
    a=client.req("GET",f"/v1/ciArtifacts/{artifact['id']}")["data"]["attributes"]
    require(a["fileType"]=="LOG_BUNDLE" and a["fileName"]==expected and a["fileSize"]==artifact["attributes"]["fileSize"]
            and type(a["fileSize"]) is int and 0<a["fileSize"]<=MAX_LOG,"unexpected Apple log artifact identity or size")
    path=work/"apple-log"
    client.download(a["downloadUrl"],path,a["fileSize"],set(config["artifactHosts"]))
    policy=expand_log_policy(policy,product=product["attributes"]["name"],build=run["buildNumber"],scheme=run["row"]["scheme"],device=DEVICES[run["row"]["role"]][0])
    return parse_receipts(log_texts(path.read_bytes(),policy),record,run),artifact["id"]

def receive_all(client,t,config,record,runs,workspace):
    """Linux receipt import: no xcrun, raw result or macOS runner needed."""
    app=record["app"];PrivateStudio(workspace)
    require(sorted((r["row"]["role"],r["row"]["appearance"]) for r in runs)==sorted(ROLE_APPEARANCES[app])
            and all(r["row"] in config_rows(config,app) for r in runs),"incomplete or changed native receipt matrix")
    output=workspace/"captures"/app;require(not output.exists(),"never overwrite native captures")
    verified=[]
    for run in runs:
        v=verify_post_run(client,run,require_complete=True);require(v is not None,"Apple test still pending");require(v==run,"Apple ready run identity changed");verified.append(v)
    with tempfile.TemporaryDirectory(dir=workspace,prefix=".apple-native-") as td:
        tmp=Path(td)
        for index,run in enumerate(verified):
            work=tmp/f"run-{index}";work.mkdir()
            lease=json.loads(t.read(lease_path(run["runId"]),16384))
            require(lease["identity"]==identity(record,run) and lease["objectPath"]==native_path(record["requestId"],run["runId"]),"private Apple lease identity mismatch")
            receipt,log_id=authenticated_log_receipt(client,config,record,run,work)
            require(UUID.fullmatch(log_id),"invalid authenticated Apple log artifact ID")
            archive=t.read(lease["objectPath"],receipt["archiveBytes"])
            verify_archive(receipt,archive)
            native=work/"native";unpack_native(archive,native,source_expected(app,run))
            # Every source image must be a real PNG of exact native geometry, not only a matching SHA.
            for image in native.rglob("*.png"):
                with Image.open(image) as png:
                    require(png.format=="PNG" and png.size==DEVICES[run["row"]["role"]][3],"native image dimensions or format mismatch")
                    png.verify()
            # Direct post-test exporter uses app-owned verified native source schema; normalize validates files and origin.
            m=normalize(app,{**run,"artifactId":log_id},native)
            m["source"].update(transport="apple-post-test",logArtifactId=log_id,nativeArchiveSha256=receipt["archiveSha256"])
            (native/"capture.json").write_bytes(canonical(m))
            # Record only authenticated data; source paths/lease credentials are omitted.
            t.exact(receipt_path(record["requestId"],run["runId"]),canonical(sign_verified_receipt(receipt,t.secret,{"logArtifactId":log_id})))
            target=tmp/"combined"/run["row"]["role"]
            if not target.exists():
                target.parent.mkdir(exist_ok=True);shutil.move(native,target)
            else:
                old=json.loads((target/"capture.json").read_text())
                require(old["build"]==m["build"] and not set(old["files"])&set(m["files"]),"appearance source mismatch")
                for mode in ("dark","light"):
                    if (native/mode).is_dir():shutil.move(native/mode,target/mode)
                old["files"].update(m["files"]);mode=run["row"]["appearance"]
                old["source"]["appearanceRuns"]={("light" if mode=="dark" else "dark"):dict(old["source"]),mode:m["source"]}
                (target/"capture.json").write_bytes(canonical(old))
        for role,cfg in build_profiles(app)[0].items():
            light=validate_capture(tmp/"combined"/role,cfg,role);require(role!="iphone" or light,"phone light captures missing")
        output.parent.mkdir(exist_ok=True);(tmp/"combined").rename(output)
    return output

def verify_all_receipts(t,record,runs):
    """Final Linux renderer trusts only the Portfolio-signed accepted Apple receipts."""
    for run in runs:
        signed=json.loads(t.read(receipt_path(record["requestId"],run["runId"]),16384))
        require(UUID.fullmatch(signed.get("proof",{}).get("logArtifactId","")),"missing authenticated Apple log proof")
        check_receipt(verify_signed_receipt(signed,t.secret),record,run)
