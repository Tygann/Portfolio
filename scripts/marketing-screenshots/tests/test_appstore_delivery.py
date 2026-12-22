import hashlib,json,tempfile,unittest
from pathlib import Path
from unittest.mock import patch
from PIL import Image
from appstore_delivery import *

class Fake:
    def __init__(self, nold=5):
        self.state="PREPARE_FOR_SUBMISSION";self.calls=[];self.positions={};self.version_id="v";self.locale_id="locale";self.version="1.0"
        self.catalog={"features":[{"featureId":"APP_STORE_VERSIONS","placementPolicies":[{"placementType":"APP_SCREENSHOT","groupLimits":[{"groupIds":list(GROUPS),"maxCount":10}]}]}],"placementProfileGroups":[],"imageSpecs":[],"placementTypes":[{"placementTypeId":"APP_SCREENSHOT","acceptsAssetCategories":["APP_SCREENSHOTS_AND_PREVIEWS"],"specMappings":[]}]}
        for g,(_,dims) in GROUPS.items():
            self.catalog["placementProfileGroups"].append({"placementProfileGroupId":g,"platform":"IPAD_APP_STORE" if g=="ipad" else "IPHONE_APP_STORE"})
            ids=[]
            for i,(w,h) in enumerate(dims):
                sid=f"{g}-{i}";ids.append(sid)
                self.catalog["imageSpecs"].append({"specId":sid,"dimensions":{"minWidth":w,"maxWidth":w,"minHeight":h,"maxHeight":h},"fileExtensions":[".png"],"maxFileSize":9999999})
            self.catalog["placementTypes"][0]["specMappings"].append({"placementGroupId":g,"specs":ids})
            self.positions[g]=[self.placement(f"{g}-old-{i}",f"{g}-oldasset-{i}") for i in range(nold)]
    def placement(self,p,i):return {"id":p,"relationships":{"image":{"data":{"id":i}}},"attributes":{"state":"PARENT_PREPARE_FOR_SUBMISSION"}}
    def list(self,path):
        if path=="/v1/appAssetLibraryRefData":return [{"attributes":self.catalog}]
        if "appStoreVersions?" in path:return [{"id":self.version_id,"attributes":{"appStoreState":self.state,"versionString":self.version}}]
        if "appStoreVersionLocalizations" in path and "/placements?" not in path:return [{"id":self.locale_id,"attributes":{"locale":"en-US"}}]
        if "/placements?" in path:
            from urllib.parse import parse_qs,urlparse
            g=parse_qs(urlparse(path).query)["filter[placementGroup]"][0]
            return list(self.positions[g])
        raise AssertionError(path)
    def req(self,m,p,b=None):
        self.calls.append((m,p))
        if m=="GET":
            if p=="/v1/apps/1":return {"data":{"attributes":{"bundleId":"test.app"}}}
            if p=="/v1/apps/1/assetLibrary":return {"data":{"id":"lib"}}
            if p=="/v1/appStoreVersions/"+self.version_id:return {"data":{"attributes":{"appStoreState":self.state}}}
        if m=="POST" and p=="/v1/appStoreVersions":
            self.version_id="new";self.state="PREPARE_FOR_SUBMISSION";self.version=b["data"]["attributes"]["versionString"]
            return {"data":{"id":self.version_id,"attributes":{"appStoreState":self.state,"versionString":self.version}}}
        if m=="POST" and p.endswith("appAssetLibraryPlacements"):
            g=b["data"]["attributes"]["placementGroup"];i=b["data"]["relationships"]["image"]["data"]["id"];r=self.placement("p-"+i,i);self.positions[g].append(r);return {"data":r}
        if m=="DELETE":
            pid=p.split("/")[-1]
            for g in self.positions:self.positions[g]=[x for x in self.positions[g] if x["id"]!=pid]
            return {}
        if m=="POST" and p.endswith("OrderingRequests"):
            g=b["data"]["attributes"]["placementGroup"];ids=[d["id"] for d in b["data"]["relationships"]["orderedPlacements"]["data"]];lookup={x["id"]:x for x in self.positions[g]};self.positions[g]=[lookup[i] for i in ids];return {"data":{"id":"order"}}
        raise AssertionError((m,p))

def fixture():
    return {g:[{"size":list(dims)[i%len(dims)],"blob":b"abc","sha":str(i),"name":f"{g}-{i}.png"} for i in range(5)] for g,(_,dims) in GROUPS.items()}

class StageTests(unittest.TestCase):
    def test_plan_no_mutations(self):
        c=Fake();result=stage(c,fixture(),"1","test.app","en-US","batch")
        self.assertEqual(result["status"],"planned");self.assertTrue(all(m=="GET" for m,p in c.calls))
    def test_locked_and_wrong_identity(self):
        c=Fake();c.state="WAITING_FOR_REVIEW"
        with self.assertRaises(ValueError):stage(c,fixture(),"1","test.app","en-US","batch",True,"1.1")
        self.assertTrue(all(m=="GET" for m,p in c.calls))
        with self.assertRaises(ValueError):stage(c,fixture(),"1","other.app","en-US","batch")
    def test_catalog_ambiguous(self):
        c=Fake();p=c.catalog["placementTypes"][0]["specMappings"][0].copy();p["placementGroupId"]="other";c.catalog["placementTypes"][0]["specMappings"].append(p);c.catalog["placementProfileGroups"].append({"placementProfileGroupId":"other","platform":"IPHONE_APP_STORE"})
        with self.assertRaises(ValueError):stage(c,fixture(),"1","test.app","en-US","batch",True)
        self.assertFalse(c.calls)
    def test_new_placements_all_before_delete_and_verified_order(self):
        c=Fake();files=fixture()
        with patch("appstore_delivery.prep_image",side_effect=lambda c,l,f,s,b:f["name"]):
            r=stage(c,files,"1","test.app","en-US","batch",True,approved_plan=stage(c,files,"1","test.app","en-US","batch"))
        self.assertEqual(r["status"],"staged_not_submitted")
        mut=[(m,p) for m,p in c.calls if m!="GET"]
        self.assertEqual(sum(1 for m,p in mut[:15] if m=="POST" and p.endswith("Placements")),15)
        for g in GROUPS:self.assertEqual([image_id(p) for p in c.positions[g]],[f["name"] for f in files[g]])
    def test_old_preserved_if_capacity_or_processing_failure(self):
        c=Fake(nold=6)
        with patch("appstore_delivery.prep_image") as prep:
            with self.assertRaisesRegex(ValueError,"not enough room"):stage(c,fixture(),"1","test.app","en-US","batch")
            prep.assert_not_called()
        self.assertTrue(all(m=="GET" for m,p in c.calls))
        c=Fake()
        plan=stage(c,fixture(),"1","test.app","en-US","batch")
        with patch("appstore_delivery.prep_image",side_effect=TimeoutError("fail")):
            with self.assertRaises(TimeoutError):stage(c,fixture(),"1","test.app","en-US","batch",True,approved_plan=plan)
        self.assertTrue(all(m=="GET" for m,p in c.calls))
    def test_changed_draft_locale_and_placements_block_before_upload(self):
        for change in ("version","version-string","locale","placements","capacity"):
            c=Fake();plan=stage(c,fixture(),"1","test.app","en-US","batch")
            if change=="version":c.version_id="another"
            elif change=="version-string":c.version="1.2"
            elif change=="locale":c.locale_id="another"
            elif change=="placements":c.positions["duo"][0]=c.placement("different","different")
            else:c.positions["ipad"].append(c.placement("additional","additional"))
            with patch("appstore_delivery.prep_image") as prep:
                with self.assertRaises(ValueError):stage(c,fixture(),"1","test.app","en-US","batch",True,approved_plan=plan)
                prep.assert_not_called()
            self.assertTrue(all(m=="GET" for m,p in c.calls))
    def test_new_version_plan_never_adopts_another_created_draft(self):
        c=Fake();c.state="READY_FOR_DISTRIBUTION"
        plan=stage(c,fixture(),"1","test.app","en-US","batch",False,"1.1")
        self.assertEqual(plan["proposedVersion"],"1.1")
        c.state="PREPARE_FOR_SUBMISSION"
        with patch("appstore_delivery.prep_image") as prep:
            with self.assertRaises(ValueError):stage(c,fixture(),"1","test.app","en-US","batch",True,"1.1",approved_plan=plan)
            prep.assert_not_called()
        self.assertTrue(all(m=="GET" for m,p in c.calls))
    def test_created_draft_inherited_placements_check_capacity_before_upload(self):
        c=Fake(nold=6);c.state="READY_FOR_DISTRIBUTION"
        plan=stage(c,fixture(),"1","test.app","en-US","batch",False,"1.1")
        with patch("appstore_delivery.prep_image") as prep:
            with self.assertRaisesRegex(ValueError,"not enough room"):stage(c,fixture(),"1","test.app","en-US","batch",True,"1.1",approved_plan=plan)
            prep.assert_not_called()
        self.assertEqual([x for x in c.calls if x[0]!="GET"],[("POST","/v1/appStoreVersions")])
        c=Fake();c.state="READY_FOR_DISTRIBUTION";plan=stage(c,fixture(),"1","test.app","en-US","batch",False,"1.1")
        with patch("appstore_delivery.prep_image",side_effect=lambda c,l,f,s,b:f["name"]):
            result=stage(c,fixture(),"1","test.app","en-US","batch",True,"1.1",approved_plan=plan)
        self.assertEqual(result["versionId"],"new")
    def test_apply_without_exact_plan_is_rejected(self):
        c=Fake()
        with patch("appstore_delivery.prep_image") as prep:
            with self.assertRaises(ValueError):stage(c,fixture(),"1","test.app","en-US","batch",True)
            prep.assert_not_called()
        self.assertTrue(all(m=="GET" for m,p in c.calls))
    def test_api_disallows_release_and_untrusted_upload(self):
        c=APIClient("dummy")
        with self.assertRaises(ValueError):c.req("POST","/v1/appStoreVersionSubmissions",{})
        with self.assertRaises(ValueError):c.upload({"url":"https://evil.invalid/a","method":"PUT"},b"x")

class BatchTests(unittest.TestCase):
    def test_integrity_and_native_groups(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d);f=[];batch="a"*64
            for g,(dir_,dims) in GROUPS.items():
                base=root/"App Store"/dir_;base.mkdir(parents=True)
                for i in range(5):
                    p=base/f"{i+1:02d}.png"
                    Image.new("RGB",list(dims)[i%len(dims)]).save(p)
                    b=p.read_bytes();f.append({"path":p.relative_to(root).as_posix(),"sha256":digest(b),"bytes":len(b),"kind":"store","gallery":g,"order":i+1})
            manifest=root/"manifest.json";m={"schemaVersion":1,"app":"iwatch","batchId":batch,"files":f}
            raw=json.dumps(m).encode();manifest.write_bytes(raw)
            self.assertEqual(len(load_batch(root,manifest,digest(raw),batch,"iwatch")["duo"]),5)
            with self.assertRaises(ValueError):load_batch(root,manifest,"b"*64,batch,"iwatch")
            (root/f[0]["path"]).write_bytes(b"changed")
            with self.assertRaises(ValueError):load_batch(root,manifest,digest(raw),batch,"iwatch")
if __name__=="__main__":unittest.main()
