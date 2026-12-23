"""Test-only Xcode Cloud capture dispatch, polling, and private macOS result import."""
import argparse
import hashlib
import json
import os
import re
import shutil
import stat
import subprocess
import tempfile
import time
import zipfile
from pathlib import Path, PurePosixPath
from urllib.parse import urlparse, urlencode
from urllib.request import Request
from appstore_delivery import APIClient, API, obj, link
from studio import DEVICES, APPS, build_profiles, validate_capture, PrivateStudio

SHA = re.compile(r"[0-9a-f]{40}")
UUID = re.compile(r"[a-fA-F0-9]{8}(?:-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}")
ROLE_APPEARANCES = {
    "iwatch": [("iphone", "both")] + [(r, "dark") for r in DEVICES if r != "iphone"],
    "homestead": [("iphone", "both")] + [(r, "dark") for r in DEVICES if r != "iphone"],
    "renfo": [("iphone", "dark"), ("iphone", "light")] + [(r, "dark") for r in DEVICES if r != "iphone"],
}
REPOS = {"iwatch": "iWatch", "homestead": "Homestead", "renfo": "Renfo"}
DEVICE_IDS = {
    "iphone": {"iPhone-18-Pro"},
    "duo-outer": {"iPhone-Duo"}, "duo-inner": {"iPhone-Duo"},
    "ipad": {"iPad-Pro-13-inch-M5-12GB", "iPad-Pro-13-inch-M5-16GB"},
}
RUNTIME = "com.apple.CoreSimulator.SimRuntime.iOS-27-3"
# Verified from current Apple workflow response and included Xcode version catalog.
PINNED_XCODE = ("d94822c8-360c-4faa-aecc-d9d7be27a6f0", "Xcode 27.3", "27C47")
RUNTIME_NAME = "iOS 27.3"
DEFAULT_RUNTIME_NAME = "Latest from Selected Xcode (iOS 27.3)"
MAX_ARTIFACT = 1024 * 1024 * 1024

def require(value, message):
    if not value: raise ValueError(message)

def singleton(values, msg):
    require(len(values) == 1, msg)
    return values[0]

def canonical(v):
    return json.dumps(v, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode()

def hashv(v):
    return hashlib.sha256(canonical(v)).hexdigest()

def relation(resource, key):
    return resource["relationships"][key]["data"]["id"]

class CloudClient(APIClient):
    """The sole write path is starting an allowlisted CI workflow."""
    def __init__(self, token_factory):
        self.token_factory = token_factory
        super().__init__(token_factory())
    def req(self, method, path, body=None):
        require(path.startswith("/v1/") and not path.startswith("//"), "invalid API path")
        self.token = self.token_factory()
        if method == "GET":
            return super().req(method,path,body)
        require(method == "POST" and path == "/v1/ciBuildRuns", "Xcode Cloud only allows start-build mutation")
        raw=self._read(Request(API+path,data=canonical(body),method="POST",
                               headers={"Authorization":"Bearer "+self.token,"Content-Type":"application/json"}))
        return json.loads(raw)
    def download(self,url,path,size,hosts):
        u=urlparse(url)
        require(u.scheme=="https" and u.hostname in hosts and not u.username and not u.password
                and u.port in (None,443) and not u.fragment, "unverified signed artifact destination")
        require(type(size) is int and 0<size<=MAX_ARTIFACT,"unexpected artifact size")
        # Never send Apple's bearer token to the signed artifact destination or allow redirects.
        try:
            with self.opener.open(Request(url),timeout=120) as response, path.open("xb") as out:
                left=size
                while left:
                    data=response.read(min(left,1024*1024)); require(data,"truncated artifact")
                    out.write(data);left-=len(data)
                require(not response.read(1),"artifact exceeded Apple size")
        except Exception:
            path.unlink(missing_ok=True)
            raise RuntimeError("Private artifact download failed") from None

def config_rows(config, app):
    require(config.get("schemaVersion")==1 and app in APPS, "configuration or app invalid")
    rows=config["apps"][app]
    require(sorted((r["role"],r["appearance"]) for r in rows)==sorted(ROLE_APPEARANCES[app]),
            "missing, duplicate or unexpected capture profiles")
    require(len({r["workflowId"] for r in rows})==len(rows),
            "Each role/appearance needs its own fixed test-only workflow; never edit a workflow mid-run")
    for r in rows:
        require(UUID.fullmatch(r["workflowId"]) and UUID.fullmatch(r["productId"]), "explicit verified workflow/product IDs required")
        require(SHA.fullmatch(r["sha"]) and re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9_/-]{1,120}",r["branch"]) and ".." not in r["branch"],
                "pinned source commit and branch required")
        require(r.get("workflowFingerprint") and re.fullmatch(r"[0-9a-f]{64}",r["workflowFingerprint"]),
                "verified complete workflow fingerprint required")
        if app=="renfo":
            require(re.fullmatch(r"[0-9a-f]{64}",r["fixtureSha256"]),"verified Renfo fixture hash required")
    require(len({r["sha"] for r in rows})==1,"all profiles must capture the same app commit")
    return rows

def workflow_snapshot(client, app, row, *, proof_macos_identity=None):
    # Ordinary capture retains the provider relationship requirement. The separately
    # reviewed one-device proof may supply its independently verified UI/API attestation.
    if proof_macos_identity is not None:
        require(app=="iwatch" and row.get("role")=="ipad" and row.get("branch")=="arc/iwatch-native-matrix"
                and row.get("appearance")=="dark" and row.get("scheme")=="iWatch-MarketingCapture",
                "host attestation is scoped only to the one iWatch iPad proof")
    response=client.req("GET",f"/v1/ciWorkflows/{row['workflowId']}?include=repository,product,xcodeVersion,macOsVersion")
    w=response["data"]
    require(w["id"]==row["workflowId"] and relation(w,"product")==row["productId"],"workflow/product mismatch")
    rid=relation(w,"repository")
    repo=client.req("GET",f"/v1/scmRepositories/{rid}")["data"]["attributes"]
    require(repo["ownerName"]=="Tygann" and repo["repositoryName"]==REPOS[app],"wrong source repository")
    a=w["attributes"]
    require(a["isEnabled"] is True and all(a.get(k) is None for k in
            ("branchStartCondition","tagStartCondition","pullRequestStartCondition","scheduledStartCondition")),
            "not dedicated manually triggered test-only workflow")
    require(not a.get("postActions"),"unexpected workflow post-actions")
    manual=a.get("manualBranchStartCondition") or {}
    source=manual.get("source") or {}
    require(source.get("isAllMatch") is False and source.get("patterns")==[{"pattern":row["branch"],"isPrefix":False}]
            and a.get("manualTagStartCondition") is None and a.get("manualPullRequestStartCondition") is None,
            "workflow must allow only the exact manual branch")
    require(relation(w,"xcodeVersion")==PINNED_XCODE[0],"workflow does not select the verified Xcode version")
    xcode=singleton([x for x in response.get("included",[]) if x.get("type")=="ciXcodeVersions" and x.get("id")==PINNED_XCODE[0]],"missing verified Xcode version catalog")
    xc=xcode["attributes"]
    require((xc.get("name"),xc.get("version"))==PINNED_XCODE[1:],"selected Xcode name or build has changed")
    action=singleton(a["actions"],"expected exactly one action")
    require(action["actionType"]=="TEST" and action["platform"]=="IOS" and
            action["isRequiredToPass"] is True and action.get("buildDistributionAudience") is None and
            action.get("scheme")==row["scheme"],"not exact required iOS test-only scheme")
    tc=action["testConfiguration"]
    dest=singleton(tc["testDestinations"],"expected one exact destination")
    runtime=(dest.get("runtimeIdentifier"),dest.get("runtimeName"))
    require(dest["kind"]=="SIMULATOR" and runtime in {(RUNTIME,RUNTIME_NAME),("default",DEFAULT_RUNTIME_NAME)} and
            dest["deviceTypeIdentifier"] in {"com.apple.CoreSimulator.SimDeviceType."+x for x in DEVICE_IDS[row["role"]]},
            "test action destination mismatch")
    catalog=singleton([d for d in xc.get("testDestinations",[]) if d.get("kind")=="SIMULATOR" and
                       d.get("deviceTypeIdentifier")==dest["deviceTypeIdentifier"]],"device is missing from pinned Xcode catalog")
    require(any((r.get("runtimeIdentifier"),r.get("runtimeName"))==(RUNTIME,RUNTIME_NAME)
                for r in catalog.get("availableRuntimes",[])),"pinned runtime is unavailable for selected device")
    # Fingerprint the exact action and all non-sensitive workflow settings; no raw environment values logged.
    if row.get("postTestHost") is not None:
        require(proof_macos_identity is None,"production and proof host policies cannot be mixed")
        from stable_host import verify_host
        macos=verify_host(client,row,response)
    else:macos=relation(w,"macOsVersion") if proof_macos_identity is None else proof_macos_identity(w)
    snap_hash=hashv({"product":row["productId"],"repository":rid,"attributes":a,"xcodeVersion":relation(w,"xcodeVersion"),"macOsVersion":macos})
    require(snap_hash==row["workflowFingerprint"],"workflow changed since manual no-post-actions verification")
    refs=client.list(f"/v1/scmRepositories/{rid}/gitReferences")
    ref=singleton([x for x in refs if x["attributes"]["canonicalName"]=="refs/heads/"+row["branch"] and
                   x["attributes"]["isDeleted"] is False],"source branch unavailable")
    return ref["id"]

def verify_remote_head(app,row):
    # This is a public app repository; never clone arbitrary input URL or use a repo token.
    url=f"https://github.com/Tygann/{REPOS[app]}.git"
    out=subprocess.check_output(["git","ls-remote","--exit-code",url,"refs/heads/"+row["branch"]],text=True,timeout=30)
    require(out.strip().split()==[row["sha"],"refs/heads/"+row["branch"]],"remote branch does not match pinned verified commit")

def plan(client,config,app,verify_head=verify_remote_head):
    rows=config_rows(config,app)
    refs=[]
    for row in rows:
        verify_head(app,row)
        refs.append(workflow_snapshot(client,app,row))
    return [{"row":r,"sourceRefId":ref} for r,ref in zip(rows,refs)]

def start(client,config,app,save,verify_head=verify_remote_head):
    # Preflight the entire matrix before issuing the first POST. Journal each successful ID immediately.
    prepared=plan(client,config,app,verify_head)
    runs=[]
    for item in prepared:
        row=item["row"]
        verify_head(app,row)
        require(workflow_snapshot(client,app,row)==item["sourceRefId"],"workflow or branch changed")
        data=client.req("POST","/v1/ciBuildRuns",obj("ciBuildRuns",attrs={},rel={
            "workflow":link("ciWorkflows",row["workflowId"]),
            "sourceBranchOrTag":link("scmGitReferences",item["sourceRefId"])}))["data"]
        require(UUID.fullmatch(data["id"]),"Apple did not return a run identifier")
        runs.append({"row":row,"sourceRefId":item["sourceRefId"],"runId":data["id"]})
        save(runs)
        commit=(data["attributes"].get("sourceCommit") or {}).get("commitSha")
        require(not commit or commit==row["sha"],"Apple started a different commit; do not retry automatically")
        # Apple may return an empty sourceCommit in the queued POST response.
        # Persist the returned run ID first, then authenticate nonempty commit on GET before using artifacts.
    return runs

def test_result_artifact(artifacts,product,scheme,build_number,role):
    """Apple also labels crash log, build-for-testing and aggregate bundles RESULT_BUNDLE."""
    require(product in REPOS.values() and role in DEVICES and isinstance(scheme,str) and
            type(build_number) is int and build_number>0,"invalid tested build identity")
    filename=f"{product} Build {build_number} XCResult for {scheme} test-without-building on {DEVICES[role][0]} (default runtime).xcresult.zip"
    result=singleton([a for a in artifacts if a["attributes"].get("fileType")=="RESULT_BUNDLE" and
                      a["attributes"].get("fileName")==filename],"no unique native test-without-building XCResult artifact")
    require(UUID.fullmatch(result["id"]) and type(result["attributes"].get("fileSize")) is int
            and 0<result["attributes"]["fileSize"]<=MAX_ARTIFACT,"invalid native test artifact")
    return result

def verified_run_data(client,run):
    """Check all available identity fields and wait on missing fields only while pending."""
    r=run["row"];runid=run["runId"]
    require(UUID.fullmatch(runid),"invalid run ID")
    data=client.req("GET",f"/v1/ciBuildRuns/{runid}?include=workflow,product,sourceBranchOrTag")["data"]
    a=data["attributes"];pending=a.get("completionStatus") is None
    require(data["id"]==runid,"Apple run identity mismatch")
    def linked(name):
        return ((data.get("relationships",{}).get(name) or {}).get("data") or {}).get("id")
    actual=(linked("workflow"),linked("product"),linked("sourceBranchOrTag"),
            (a.get("sourceCommit") or {}).get("commitSha"),a.get("isPullRequestBuild"),a.get("startReason"))
    expected=(r["workflowId"],r["productId"],run["sourceRefId"],r["sha"],False,"MANUAL")
    missing=False
    for observed,wanted in zip(actual,expected):
        if observed is None or observed=="":
            require(pending,"completed Apple run missing identity proof")
            missing=True
        else:
            require(type(observed) is type(wanted) and observed==wanted,"Apple run does not match pinned request")
    # Do not hide a nonempty mismatch merely because another identity field is missing.
    return None if missing else data

def match_run(client,run,wait=False):
    r=run["row"];runid=run["runId"]
    data=verified_run_data(client,run)
    if data is None:return None
    a=data["attributes"]
    if a.get("completionStatus") is None:return None
    require(a["completionStatus"]=="SUCCEEDED" and a.get("finishedDate"),"capture build did not succeed")
    require(not client.list(f"/v1/ciBuildRuns/{runid}/builds"),"unexpected App Store Connect build association")
    action=singleton(client.list(f"/v1/ciBuildRuns/{runid}/actions"),"capture run contained unexpected actions")
    aa=action["attributes"]
    require(aa["actionType"]=="TEST" and aa["completionStatus"]=="SUCCEEDED" and aa["isRequiredToPass"] is True,"test action did not pass")
    product=client.req("GET",f"/v1/ciProducts/{r['productId']}")["data"]
    require(product["id"]==r["productId"] and product["attributes"]["productType"]=="APP","invalid Apple product identity")
    artifacts=client.list(f"/v1/ciBuildActions/{action['id']}/artifacts")
    result=test_result_artifact(artifacts,product["attributes"]["name"],r["scheme"],a["number"],r["role"])
    return {**run,"actionId":action["id"],"artifactId":result["id"],"artifactName":result["attributes"]["fileName"],
            "artifactBytes":result["attributes"]["fileSize"],"buildNumber":a["number"]}

def wait_all(client,runs,sleep=time.sleep,attempts=120):
    # Linux job waits on Apple; avoids holding a hosted macOS runner while simulators queue.
    for _ in range(attempts):
        results=[match_run(client,r) for r in runs]
        if all(results):return results
        sleep(30)
    raise TimeoutError("Apple capture is pending; resume polling existing run identifiers, do not dispatch again")

def unpack_result(zip_path,dest):
    require(not dest.exists(),"extract to a new private directory")
    dest.mkdir(mode=0o700)
    with zipfile.ZipFile(zip_path) as z:
        names=set();total=0
        for entry in z.infolist():
            p=PurePosixPath(entry.filename)
            mode=(entry.external_attr>>16)&0xffff
            typ=stat.S_IFMT(mode)
            require(not p.is_absolute() and ".." not in p.parts and "\\" not in entry.filename and
                    typ in {0,stat.S_IFREG,stat.S_IFDIR} and p.as_posix().casefold() not in names,
                    "unsafe archive member")
            names.add(p.as_posix().casefold());total+=entry.file_size
            require(total<=MAX_ARTIFACT and len(names)<=100000,"archive exceeds private extraction bounds")
            target=dest.joinpath(*p.parts)
            if entry.is_dir():target.mkdir(parents=True,exist_ok=True);continue
            target.parent.mkdir(parents=True,exist_ok=True)
            with z.open(entry) as inp,target.open("xb") as out:shutil.copyfileobj(inp,out)
    candidates=[p for p in dest.rglob("*.xcresult") if p.is_dir()]
    return singleton(candidates,"expected one unpacked XCResult bundle")

def source_checkout(app,row,dest):
    # Public verified app source, immutable commit only; Xcode test artifacts stay outside checkout.
    url=f"https://github.com/Tygann/{REPOS[app]}.git"
    subprocess.run(["git","init",str(dest)],check=True,stdout=subprocess.DEVNULL)
    subprocess.run(["git","-C",str(dest),"fetch","--depth=1",url,row["sha"]],check=True)
    subprocess.run(["git","-C",str(dest),"checkout","--detach","FETCH_HEAD"],check=True)
    require(subprocess.check_output(["git","-C",str(dest),"rev-parse","HEAD"],text=True).strip()==row["sha"],"checkout hash mismatch")

def exporter(app,record,checkout,result,dest,origin):
    r=record["row"];role=r["role"];appearance=r["appearance"]
    if app=="iwatch":
        return ["python3",str(checkout/"scripts/marketing/full_ipad_result.py"),str(result),str(dest),"--base-sha",r["sha"],"--origin",str(origin),"--profile",role]
    if app=="homestead":
        profile={"iphone":"iphone-18-pro","ipad":"ipad-13-m5"}.get(role,role)
        return ["python3",str(checkout/"ci_scripts/marketing_capture.py"),"export",str(result),str(dest),
                "--sha",r["sha"],"--origin","xcode-cloud-native","--cloud-build-id",record["runId"],"--profile",profile,"--appearance",appearance]
    return ["python3",str(checkout/"ios/scripts/marketing-capture/evidence.py"),role,str(result),str(dest),
            "--base-sha",r["sha"],"--fixture-sha",r["fixtureSha256"],"--verified-apple-action",record["actionId"],"--appearance",appearance]

def normalize(app,record,dest):
    m=json.loads((dest/"capture.json").read_text());r=record["row"];role=r["role"]
    require(m["schemaVersion"]==1 and m["app"]==REPOS[app] and m["build"]["baseSHA"]==r["sha"],"exporter identity mismatch")
    source=m["source"];require(source["kind"]=="xcode-cloud-native","non-cloud capture")
    expected_id=record["actionId"] if app=="renfo" else record["runId"]
    require(source.get("runID",source.get("appleBuildId",source.get("verifiedRunID")))==expected_id,"exporter provenance mismatch")
    dims=m.get("dimensions",[m.get("width"),m.get("height")])
    require(tuple(dims)==DEVICES[role][3] and m["build"]["osVersion"]=="27.3" and m["build"]["osBuild"]=="24C64","native dimensions/runtime mismatch")
    m["dimensions"]=dims
    source.update(kind="xcode-cloud-native",result="passed",evidence=f"Apple action {record['actionId']} / artifact {record['artifactId']}",runID=record["runId"],actionID=record["actionId"],artifactID=record["artifactId"])
    cfg=build_profiles(app)[0][role]
    expected={f"{a}/{s['id']}.png" for a in (["dark","light"] if r["appearance"]=="both" else [r["appearance"]]) for s in cfg["shots"]}
    # Verified iWatch app exporter intentionally captures all five dark scenes on each
    # Duo posture. Keep only the exact two/three scenes the shared comparison selects.
    source_expected=expected
    if app=="iwatch" and role.startswith("duo-"):
        source_expected={f"dark/{s['id']}.png" for s in build_profiles(app)[0]["iphone"]["shots"]}
        posture={"duo-outer":"folded","duo-inner":"unfolded"}[role]
        require(m["build"]["posture"]==posture,"iWatch exporter posture mismatch")
        m["build"]["posture"]=DEVICES[role][2]
    require(set(m["files"])==source_expected,"exported scene set incomplete")
    for relative in source_expected:
        f=dest/relative
        require(f.is_file() and not f.is_symlink() and f.stat().st_size==m["files"][relative]["bytes"] and
                hashlib.sha256(f.read_bytes()).hexdigest()==m["files"][relative]["sha256"],"exported image digest mismatch")
        if relative not in expected:
            f.unlink();del m["files"][relative]
    (dest/"capture.json").write_bytes(canonical(m))
    return m

def import_all(client,config,app,runs,workspace):
    require(os.uname().sysname=="Darwin","native XCResult import requires an existing hosted macOS extraction runner")
    PrivateStudio(workspace)
    require(sorted((r["row"]["role"],r["row"]["appearance"]) for r in runs)==sorted(ROLE_APPEARANCES[app]),"run set incomplete")
    configrows=config_rows(config,app)
    require(all(r["row"] in configrows for r in runs),"run configuration mismatch")
    output=workspace/"captures"/app;require(not output.exists(),"never overwrite captures")
    records=[match_run(client,r) for r in runs];require(all(records),"Apple capture still pending")
    for original,verified in zip(runs,records):
        require(all(original[k]==verified[k] for k in ("actionId","artifactId","artifactName","artifactBytes","buildNumber") if k in original),
                "ready artifact identity changed after journal")
    with tempfile.TemporaryDirectory(dir=workspace,prefix=".native-") as td:
        temp=Path(td)
        source_checkout(app,records[0]["row"],temp/"source")
        for n,record in enumerate(records):
            r=record["row"];work=temp/f"run-{n}";work.mkdir()
            a=client.req("GET",f"/v1/ciArtifacts/{record['artifactId']}")["data"]["attributes"]
            require(a["fileType"]=="RESULT_BUNDLE" and a["fileName"]==record["artifactName"] and a["fileSize"]==record["artifactBytes"],"unexpected artifact type, name or size")
            # Download host must be observed in authenticated Apple read and approved in config.
            client.download(a["downloadUrl"],work/"result.zip",a["fileSize"],set(config["artifactHosts"]))
            result=unpack_result(work/"result.zip",work/"unpacked")
            origin={"kind":"xcode-cloud-native","result":"passed","runID":record["runId"],
                    "evidenceURL":f"https://appstoreconnect.apple.com/apps/{r['productId']}/xcode-cloud/builds/{record['runId']}",
                    "buildNumber":str(record["buildNumber"])}
            (work/"origin.json").write_bytes(canonical(origin))
            subprocess.run(exporter(app,record,temp/"source",result,work/"validated",work/"origin.json"),check=True)
            m=normalize(app,record,work/"validated")
            target=temp/"combined"/r["role"]
            if not target.exists():target.parent.mkdir(exist_ok=True);shutil.move(work/"validated",target)
            else:
                old=json.loads((target/"capture.json").read_text());require(old["build"]==m["build"] and not set(old["files"])&set(m["files"]),"appearance source mismatch")
                for mode in ("dark","light"):
                    if (work/"validated"/mode).is_dir():shutil.move(work/"validated"/mode,target/mode)
                old["files"].update(m["files"]);old["source"]["appearanceRuns"]={("light" if r["appearance"]=="dark" else "dark"):dict(old["source"]),r["appearance"]:m["source"]};(target/"capture.json").write_bytes(canonical(old))
            shutil.rmtree(work)
        for role in DEVICES:
            cfg=build_profiles(app)[0][role]
            light=validate_capture(temp/"combined"/role,cfg,role)
            require(role!="iphone" or light,"missing native light website screenshots")
        output.parent.mkdir(exist_ok=True);(temp/"combined").rename(output)
    return output

def token_factory():
    # Reuse protected runner credentials; mint a 15-minute token each API call.
    # Never print or forward the key, JWT, or signed artifact URL.
    import jwt
    key=os.environ["ASC_PRIVATE_KEY"]
    kid=os.environ["ASC_KEY_ID"];issuer=os.environ["ASC_ISSUER_ID"]
    def mint():
        now=int(time.time())
        return jwt.encode({"iss":issuer,"iat":now,"exp":now+900,"aud":"appstoreconnect-v1"},key,
                          algorithm="ES256",headers={"kid":kid,"typ":"JWT"})
    return mint

def cli():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("mode",choices=("plan","start","wait","import"))
    p.add_argument("--app",required=True,choices=APPS);p.add_argument("--config",required=True,type=Path)
    p.add_argument("--workspace",required=True,type=Path)
    p.add_argument("--execute-capture",action="store_true")
    args=p.parse_args()
    os.umask(0o077)
    PrivateStudio(args.workspace)
    config=json.loads(args.config.read_text())
    client=CloudClient(token_factory())
    journal=args.workspace/"capture-runs.json"
    def save(runs):
        # Keep only ordinary Apple run IDs and pinned public configuration, not signed download URLs.
        temp=journal.with_suffix(".tmp")
        temp.write_bytes(canonical({"schemaVersion":1,"app":args.app,"configSha256":hashv(config),"runs":runs}))
        temp.replace(journal)
    if args.mode=="plan":
        planned=plan(client,config,args.app)
        print(json.dumps({"status":"planned","count":len(planned)}));return
    if args.mode=="start":
        require(args.execute_capture,"explicit owner-authorized capture execution required")
        require(not journal.exists(),"journal exists; inspect/resume the existing runs")
        # Marker precedes first dispatch; if an ambiguous network failure occurs do not re-dispatch.
        save([])
        start(client,config,args.app,save);print('Capture started; awaiting native tests.');return
    j=json.loads(journal.read_text())
    require(j["schemaVersion"]==1 and j["app"]==args.app and j["configSha256"]==hashv(config),"capture journal mismatch")
    runs=j["runs"]
    require(sorted((r["row"]["role"],r["row"]["appearance"]) for r in runs)==sorted(ROLE_APPEARANCES[args.app])
            and all(r["row"] in config_rows(config,args.app) for r in runs),"incomplete or unverified capture matrix")
    if args.mode=="wait":
        results=wait_all(client,runs);save(results);print("Apple test-only matrix passed; native artifact extraction pending.")
    else:
        import_all(client,config,args.app,runs,args.workspace)
        print("Native capture import verified; render and package still required.")

if __name__=="__main__": cli()
