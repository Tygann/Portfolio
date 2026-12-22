"""Approved batch -> editable App Store version using Apple's App Asset Library API.
Default command is local validation. No submission, build or release endpoints exist.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import time
from urllib.parse import urlparse, urlencode
from urllib.request import Request, build_opener, HTTPRedirectHandler
from urllib.error import HTTPError
from PIL import Image

GROUPS = {"iphone": ("iPhone 18 Pro", {(1206, 2622)}),
          "duo": ("iPhone Duo", {(1398, 2034), (2853, 2007)}),
          "ipad": ("iPad Pro 13-inch M5", {(2752, 2064)})}
API = "https://api.appstoreconnect.apple.com"
EDITABLE = {"PREPARE_FOR_SUBMISSION"}
LIVE = {"READY_FOR_DISTRIBUTION", "READY_FOR_SALE"}
APPS = {"iwatch", "homestead", "renfo"}
HEX = re.compile(r"[a-f0-9]{64}")

def require(ok, reason):
    if not ok:
        raise ValueError(reason)

def one(seq, reason):
    require(len(seq) == 1, reason)
    return seq[0]

def digest(data):
    return hashlib.sha256(data).hexdigest()

def load_batch(root, manifest_path, expected_sha, batch_id, app):
    raw = manifest_path.read_bytes()
    require(digest(raw) == expected_sha, "manifest hash mismatch")
    m = json.loads(raw)
    require(m["schemaVersion"] == 1 and m["app"] == app and app in APPS
            and m["batchId"] == batch_id and bool(HEX.fullmatch(batch_id)), "batch identity mismatch")
    by_group = {k: [] for k in GROUPS}
    seen = set()
    for f in m["files"]:
        if f["kind"] != "store":
            continue
        g = f["gallery"]
        require(g in GROUPS, "unrecognized gallery")
        p = Path(f["path"])
        order = f["order"]
        require(type(order) is int and 1 <= order <= 5 and len(p.parts) == 3
                and p.parts[:2] == ("App Store", GROUPS[g][0])
                and p.name.startswith(f"{order:02d}") and p.suffix == ".png"
                and not p.is_absolute() and ".." not in p.parts and p not in seen, "unexpected store path or order")
        seen.add(p)
        path = (root / p).resolve()
        require(path.is_relative_to(root.resolve()), "file escapes batch")
        blob = path.read_bytes()
        require(len(blob) == f["bytes"] and digest(blob) == f["sha256"], "approved file mismatch")
        from io import BytesIO
        with Image.open(BytesIO(blob)) as im:
            require(im.format == "PNG" and im.size in GROUPS[g][1] and im.mode == "RGB", "invalid native PNG or alpha")
            size = im.size
            im.verify()
        by_group[g].append(dict(order=order, name=p.name, blob=blob, size=size, sha=f["sha256"]))
    for g, files in by_group.items():
        files.sort(key=lambda f: f["order"])
        require([f["order"] for f in files] == list(range(1, 6)), f"{g}: expected 5 ordered files")
    require({f["size"] for f in by_group["duo"]} == GROUPS["duo"][1], "Duo must mix native folded/unfolded")
    return by_group

class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        raise ValueError("unexpected redirect")

class APIClient:
    def __init__(self, token):
        require(bool(token), "missing ASC_JWT")
        self.token = token
        self.opener = build_opener(NoRedirect())
    def _read(self, req):
        try:
            with self.opener.open(req, timeout=60) as response:
                return response.read()
        except HTTPError as e:
            # URLs may include signed credentials; never log them.
            raise RuntimeError(f"Apple request failed: HTTP {e.code}") from None
    def req(self, method, path, body=None):
        require(path.startswith("/v1/") and not path.startswith("//"), "invalid API path")
        if method != "GET":
            allowed = {
                "POST": {"appStoreVersions", "appAssetLibraryImages", "appAssetLibraryPlacements",
                         "appAssetLibraryPlacementOrderingRequests"},
                "PATCH": {"appAssetLibraryImages"}, "DELETE": {"appAssetLibraryPlacements"}}
            require(path.split("/")[2] in allowed.get(method, set()), "mutation not permitted")
        headers = {"Authorization": "Bearer " + self.token}
        if body is not None:
            headers["Content-Type"] = "application/json"
        raw = self._read(Request(API + path, data=json.dumps(body).encode() if body is not None else None,
                                 method=method, headers=headers))
        return json.loads(raw) if raw else {}
    def list(self, path):
        out = []
        seen = set()
        while path:
            require(path not in seen, "pagination cycle")
            seen.add(path)
            result = self.req("GET", path)
            out.extend(result["data"])
            nxt = result.get("links", {}).get("next")
            require(not nxt or nxt.startswith(API + "/v1/"), "invalid pagination host")
            path = nxt[len(API):] if nxt else None
        return out
    def upload(self, operation, blob):
        u = urlparse(operation["url"])
        require(u.scheme == "https" and u.hostname and
                (u.hostname.endswith(".blobstore.apple.com") or u.hostname == "blobstore.apple.com")
                and not u.username and not u.password and u.port in (None, 443)
                and operation["method"] == "PUT", "unverified asset upload destination")
        headers = {h["name"]: h["value"] for h in operation["requestHeaders"]}
        require(not any(k.lower() in {"authorization", "cookie", "host"} for k in headers), "unexpected upload headers")
        self._read(Request(operation["url"], data=blob, headers=headers, method="PUT"))

def obj(t, id=None, attrs=None, rel=None):
    d = {"type": t}
    if id is not None: d["id"] = id
    if attrs is not None: d["attributes"] = attrs
    if rel is not None: d["relationships"] = rel
    return {"data": d}

def link(t, id):
    return obj(t, id)

def refs(client, files):
    a = one(client.list("/v1/appAssetLibraryRefData"), "missing reference catalog")["attributes"]
    feature = one([x for x in a["features"] if x["featureId"] == "APP_STORE_VERSIONS"], "feature missing")
    limits = one([p["groupLimits"] for p in feature["placementPolicies"] if p["placementType"] == "APP_SCREENSHOT"], "placement missing")
    pt = one([p for p in a["placementTypes"] if p["placementTypeId"] == "APP_SCREENSHOT"
             and "APP_SCREENSHOTS_AND_PREVIEWS" in p["acceptsAssetCategories"]], "screenshot type missing")
    specs = {s["specId"]: s for s in a["imageSpecs"]}
    known = {g["placementProfileGroupId"]:g for g in a["placementProfileGroups"]}
    group_map = {}
    for group, images in files.items():
        candidates = []
        for mapping in pt["specMappings"]:
            key = mapping["placementGroupId"]
            if key not in known: continue
            # only device family matches; exact dimensions determine the unique placement group incl. Duo
            platform = known[key]["platform"]
            if platform != ("IPAD_APP_STORE" if group == "ipad" else "IPHONE_APP_STORE"): continue
            matches = []
            for f in images:
                ids = []
                for i in mapping["specs"]:
                    s = specs.get(i, {})
                    d = s.get("dimensions", {})
                    w,h = f["size"]
                    if (d.get("minWidth"),d.get("maxWidth"),d.get("minHeight"),d.get("maxHeight")) == (w,w,h,h) and ".png" in s.get("fileExtensions",[]) and len(f["blob"]) <= s.get("maxFileSize",0):
                        ids.append(i)
                if not ids: break
                matches.append(ids)
            if len(matches) == 5:
                candidates.append((key,matches))
        key, matches = one(candidates, f"{group}: ambiguous or unavailable placement group")
        cap = one([l["maxCount"] for l in limits if key in l["groupIds"]], "unknown placement limit")
        require(cap >= 5, "insufficient capacity")
        group_map[group] = (key,matches,cap)
    require(len({v[0] for v in group_map.values()}) == 3, "device groups overlap")
    return group_map

def target(client, app_id, bundle_id, locale, create_version=None):
    app = client.req("GET", "/v1/apps/" + app_id)["data"]
    require(app["attributes"]["bundleId"] == bundle_id, "app identity mismatch")
    versions = client.list(f"/v1/apps/{app_id}/appStoreVersions?" + urlencode({"filter[platform]":"IOS"}))
    edit = [v for v in versions if v["attributes"]["appStoreState"] in EDITABLE]
    if edit:
        require(not create_version, "another editable draft exists")
        v = one(edit, "multiple editable versions")
    else:
        require(create_version and versions and all(v["attributes"]["appStoreState"] in LIVE for v in versions),
                "no editable version; locked state or explicit new version required")
        require(re.fullmatch(r"\d+(?:\.\d+){1,2}", create_version) is not None, "invalid new version")
        version_tuple = lambda v: tuple(int(x) for x in v.split("."))
        require(all(version_tuple(create_version)>version_tuple(v["attributes"]["versionString"]) for v in versions),"new version must increase")
        return None, None, None
    return v["id"], locale_id(client,v,locale), v["attributes"]["versionString"]

def locale_id(client,v,locale):
    require(v["attributes"]["appStoreState"] in EDITABLE,"version not editable")
    loc = one([x for x in client.list(f"/v1/appStoreVersions/{v['id']}/appStoreVersionLocalizations") if x["attributes"]["locale"] == locale], "localization unavailable")
    return loc["id"]

def placements(client, loc, group):
    return client.list(f"/v1/appStoreVersionLocalizations/{loc}/placements?" + urlencode(
        {"filter[placementType]":"APP_SCREENSHOT","filter[placementGroup]":group,"sort":"placementGroupPosition","include":"image"}))

def image_id(p):
    return p["relationships"]["image"]["data"]["id"]

def prep_image(client, lib, f, spec_ids, batch, sleeper=time.sleep):
    label = f"studio:{batch}:{f['sha']}"
    im = client.req("POST","/v1/appAssetLibraryImages",obj("appAssetLibraryImages",attrs={
        "fileName":f["name"],"fileSize":len(f["blob"]),"category":"APP_SCREENSHOTS_AND_PREVIEWS","referenceName":label},rel={"assetLibrary":link("appAssetLibraries",lib)}))["data"]
    ops = sorted(im["attributes"]["uploadOperations"],key=lambda o:o["offset"])
    pos=0
    for o in ops:
        require(o["offset"]==pos and o["length"]>0,"invalid upload slice")
        pos += o["length"]
    require(pos==len(f["blob"]), "incomplete upload operations")
    for o in ops:
        client.upload(o,f["blob"][o["offset"]:o["offset"]+o["length"]])
    iid=im["id"]
    client.req("PATCH",f"/v1/appAssetLibraryImages/{iid}",obj("appAssetLibraryImages",iid,{"uploaded":True}))
    for _ in range(60):
        a=client.req("GET",f"/v1/appAssetLibraryImages/{iid}")["data"]["attributes"]
        if a["state"] in {"PREPARE_FOR_SUBMISSION","APPROVED"}:
            require(a["specId"] in spec_ids and a["fileSize"]==len(f["blob"])
                    and (a["imageAsset"]["width"],a["imageAsset"]["height"])==tuple(f["size"]), "processed image mismatch")
            return iid
        require(a["state"] in {"AWAITING_UPLOAD","UPLOAD_COMPLETE"},"image processing failed")
        sleeper(2)
    raise TimeoutError("image processing not confirmed")

def stage(client, files, app_id, bundle_id, locale, batch, apply=False, new_version=None, approved_plan=None):
    map_ = refs(client,files)
    vid,loc,version_string=target(client,app_id,bundle_id,locale,new_version)
    orig={g:placements(client,loc,v[0]) if loc else [] for g,v in map_.items()}
    # New library assets are always freshly reserved; all five must fit beside
    # existing placements. Do not reserve/upload first or assume deduplication.
    def capacity_check(groups):
        for g,v in map_.items():
            require(len(groups[g])+len(files[g])<=v[2],
                    "not enough room to preserve old placements; manual review required")
    capacity_check(orig)
    plan={"appId":app_id,"bundleId":bundle_id,"locale":locale,"batchId":batch,
          "versionId":vid,"localeId":loc,"versionString":version_string,"proposedVersion":new_version if not vid else None,
          "groups":{g:v[0] for g,v in map_.items()},
          "capacity":{g:v[2] for g,v in map_.items()},
          "existingPlacements":{g:[{"id":p["id"],"imageId":image_id(p)} for p in orig[g]] for g in map_},
          "status":"planned"}
    if not apply:return plan
    require(approved_plan == plan,"App Store target or placement plan changed; new action required")
    # Only a previously planned new draft can be created. Never adopt a
    # draft that appeared in the meantime, even if its version string matches.
    if not vid:
        v=client.req("POST","/v1/appStoreVersions",obj("appStoreVersions",attrs={"platform":"IOS","versionString":new_version},rel={"app":link("apps",app_id)}))["data"]
        require(v["attributes"]["versionString"]==new_version,"created draft version mismatch")
        vid,loc=v["id"],locale_id(client,v,locale)
        orig={g:placements(client,loc,v[0]) for g,v in map_.items()}
        capacity_check(orig)
    lib=client.req("GET",f"/v1/apps/{app_id}/assetLibrary")["data"]["id"]
    new={g:[prep_image(client,lib,f,s,batch) for f,s in zip(files[g],v[1])] for g,v in map_.items()}
    for g in map_:
        require(len(set(new[g]))==len(files[g]),"duplicate asset placements")
    # all new images have processed before changing any placements.
    def assert_editable():
        require(client.req("GET",f"/v1/appStoreVersions/{vid}")["data"]["attributes"]["appStoreState"] in EDITABLE,"version locked")
    selected={}
    for g,(group,_,cap) in map_.items():
        assert_editable()
        existing=placements(client,loc,group)
        require([p["id"] for p in existing]==[p["id"] for p in orig[g]],"placements changed during processing")
        ids=[]
        for iid in new[g]:
            matching=[p for p in existing if image_id(p)==iid]
            if matching: ids.append(one(matching,"duplicate placements")["id"]); continue
            p=client.req("POST","/v1/appAssetLibraryPlacements",obj("appAssetLibraryPlacements",attrs={"placementType":"APP_SCREENSHOT","placementGroup":group},rel={"image":link("appAssetLibraryImages",iid),"appStoreVersionLocalization":link("appStoreVersionLocalizations",loc)}))["data"]
            ids.append(p["id"])
        selected[g]=ids
    # All groups' new placements present before removing old placements.
    for g,(group,_,_) in map_.items():
        assert_editable()
        current=placements(client,loc,group)
        require({p["id"] for p in current}=={p["id"] for p in orig[g]}|set(selected[g]),"placement concurrency detected")
        require(all(p["attributes"]["state"]=="PARENT_PREPARE_FOR_SUBMISSION" for p in current if p["id"] in selected[g]),"new placement not ready")
    for g,(group,_,_) in map_.items():
        assert_editable()
        ids=selected[g]
        for old in orig[g]:
            if old["id"] not in ids:
                client.req("DELETE",f"/v1/appAssetLibraryPlacements/{old['id']}")
        client.req("POST","/v1/appAssetLibraryPlacementOrderingRequests",obj("appAssetLibraryPlacementOrderingRequests",attrs={"placementGroup":group},rel={"orderedPlacements":{"data":[{"type":"appAssetLibraryPlacements","id":i} for i in ids]},"appStoreVersionLocalization":link("appStoreVersionLocalizations",loc)}))
        require([p["id"] for p in placements(client,loc,group)]==ids,"placement order not verified")
    return {"status":"staged_not_submitted","versionId":vid,"localeId":loc,"placements":selected}

def main():
    p=argparse.ArgumentParser()
    p.add_argument("--root",type=Path,required=True);p.add_argument("--manifest",type=Path,required=True)
    for name in ("manifest-sha","batch-id","app"):p.add_argument("--"+name,required=True)
    p.add_argument("--app-id");p.add_argument("--bundle-id");p.add_argument("--locale",default="en-US")
    p.add_argument("--new-version");p.add_argument("--apply",action="store_true")
    p.add_argument("--approved-plan",type=Path,help="Saved read-only plan bound to the approved delivery")
    p.add_argument("--approved-manifest-sha",help="Separate authenticated approval for exact manifest")
    args=p.parse_args()
    files=load_batch(args.root,args.manifest,args.manifest_sha,args.batch_id,args.app)
    if not args.app_id:
        require(not args.apply,"app id required")
        print(json.dumps({"status":"validated","groups":{k:len(v) for k,v in files.items()}}));return
    require(args.app_id.isdigit() and args.bundle_id,"verified app id and bundle id required")
    require(not args.apply or args.approved_manifest_sha==args.manifest_sha,"explicit exact batch approval required")
    require(not args.apply or args.approved_plan,"saved exact plan required")
    plan=json.loads(args.approved_plan.read_text()) if args.approved_plan else None
    print(json.dumps(stage(APIClient(os.environ.get("ASC_JWT")),files,args.app_id,args.bundle_id,args.locale,args.batch_id,args.apply,args.new_version,plan)))
if __name__=="__main__": main()
