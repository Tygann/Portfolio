"""Local-only, private marketing screenshot renders from verified native captures."""
import argparse
import hashlib
import json
import os
import re
import stat
from pathlib import Path
from types import SimpleNamespace
from PIL import __version__, features
from comparison import build_comparison
from comparison_layout import load_comparison_profile, require_same_five_scenes
from render import generate,load_bezel,profile,SLUG

HERE=Path(__file__).resolve().parent
REPO=HERE.parents[1]
APPS=("iwatch","homestead","renfo")
DEVICES={
    "iphone":("iPhone 18 Pro","portrait",None,(1206,2622)),
    "duo-outer":("iPhone Duo","portrait","closed",(1398,2034)),
    "duo-inner":("iPhone Duo","landscape","open",(2853,2007)),
    "ipad":("iPad Pro 13-inch (M5)","landscape",None,(2752,2064))
}
ENGINE={"freetype2":"2.13.3","webp":"1.5.0","libjpeg_turbo":"3.1.1","zlib_ng":"2.2.4"}

class PrivateStudio:
    """Reject repository roots, traversal, ordinary public-readable roots and symlinks."""
    def __init__(self,root,repo=REPO):
        root=Path(root)
        if not root.is_absolute() or root.is_symlink():
            raise ValueError("Use an absolute private workspace directory, not a symbolic link.")
        self.root=root.resolve(strict=True)
        repo=Path(repo).resolve(strict=True)
        if self.root.is_relative_to(repo) or repo.is_relative_to(self.root):
            raise ValueError("The private workspace must be outside the repository and may not contain it.")
        if any((candidate/".git").exists() for candidate in (self.root,*self.root.parents)):
            raise ValueError("The studio workspace may not live inside any Git checkout.")
        s=self.root.stat()
        if not self.root.is_dir() or s.st_uid!=os.getuid() or stat.S_IMODE(s.st_mode)&0o077:
            raise ValueError("The private workspace must be owned by you with directory permissions 0700.")

    def inside(self,path,exists=True):
        rel=Path(path)
        if rel.is_absolute() or ".." in rel.parts:
            raise ValueError("Use a contained relative path under the private workspace.")
        out=self.root
        for part in rel.parts:
            out=out/part
            if out.is_symlink():
                raise ValueError("Private workspace paths may not traverse symbolic links.")
        if not out.resolve().is_relative_to(self.root):
            raise ValueError("Private workspace path escaped its root.")
        if exists and not out.exists():
            raise ValueError(f"Private workspace item does not exist: {rel}.")
        return out

    def output(self,name):
        if not SLUG.fullmatch(name):
            raise ValueError("Choose one simple new lowercase output name.")
        out=self.inside(Path("output")/name,exists=False)
        if out.exists():
            raise ValueError("Choose a new output name; prior drafts will not be overwritten.")
        out.parent.mkdir(mode=0o700,exist_ok=True)
        return out

def configure(studio):
    if __version__!="11.3.0" or any(features.version(k)!=v for k,v in ENGINE.items()):
        raise ValueError("Install the pinned rendering runtime; codecs and fonts affect visual parity.")
    resources=studio.inside("resources")
    if not resources.is_dir():
        raise ValueError("Missing private resource cache.")
    for rel in ("InterVariable.ttf","Device Symbols/iphone.gen3.png","Device Symbols/iphone.duo.png","Device Symbols/ipad.gen2.png"):
        studio.inside(Path("resources")/rel)
    os.environ["MARKETING_STUDIO_RESOURCES"]=str(resources)

def build_profiles(app):
    if app not in APPS:
        raise ValueError("Unsupported app.")
    base=HERE/"profiles"
    configs={k:profile(base/f"{app}-{k}.json") for k in DEVICES}
    comp=load_comparison_profile(base/f"{app}-comparison.json")
    require_same_five_scenes(comp)
    for gallery in comp["galleries"]:
        for key,scene in zip(gallery["sources"],gallery["scene_ids"]):
            if key not in configs or scene not in {item["id"] for item in configs[key]["shots"]}:
                raise ValueError(f"Scene {scene} has no native input for {key}.")
    return configs,comp

def digest(path):
    untrusted=path.read_bytes()
    return len(untrusted),hashlib.sha256(untrusted).hexdigest()

def validate_capture(captures,config,surface):
    p=captures/"capture.json"
    if captures.is_symlink() or p.is_symlink() or not p.is_file() or p.stat().st_size>1024*1024:
        raise ValueError("Missing or unsafe native capture.json.")
    data=json.loads(p.read_text(encoding="utf-8"))
    if type(data.get("schemaVersion")) is not int or data["schemaVersion"]!=1 or data.get("app")!=config["app"]:
        raise ValueError("Expected a schemaVersion 1 native capture for the requested app.")
    model,orientation,posture,size=DEVICES[surface]
    b=data["build"]
    if (b.get("device"),b.get("orientation"),b.get("posture"),tuple(data.get("dimensions",())))!=(model,orientation,posture,size):
        raise ValueError("Capture device, orientation/posture and native dimensions must match.")
    if not re.fullmatch(r"[0-9a-f]{40}",b.get("baseSHA","")) or not all(isinstance(b.get(k),str) and b[k].strip() for k in ("osVersion","osBuild","profile")):
        raise ValueError("Capture is missing app commit, runner profile or OS build provenance.")
    source=data.get("source") or {}
    if source.get("kind") not in {"mac-native","xcode-cloud-native"} or source.get("result")!="passed" or not source.get("evidence"):
        raise ValueError("A verified native Mac or Apple-hosted capture result is required.")
    if source["kind"]=="xcode-cloud-native" and not source.get("runID"):
        raise ValueError("Apple run identifier is required for an Xcode Cloud capture.")
    ids=[s["id"] for s in config["shots"]]
    light=(captures/"light").exists()
    for mode in (("dark","light") if light else ("dark",)):
        path=captures/mode
        if path.is_symlink() or not path.is_dir():
            raise ValueError("Capture appearance directory is missing or unsafe.")
        for shot in ids:
            rel=f"{mode}/{shot}.png"
            f=captures/rel
            if f.is_symlink() or not f.is_file() or f.stat().st_size>40*1024*1024:
                raise ValueError(f"Missing or unsafe native capture: {rel}")
            evidence=data["files"].get(rel,{})
            if digest(f)!=(evidence.get("bytes"),evidence.get("sha256")):
                raise ValueError(f"Native capture checksum differs: {rel}")
    return light

def run(args):
    os.umask(0o077)
    studio=PrivateStudio(args.workspace)
    configure(studio)
    configs,layout=build_profiles(args.app)
    source={}
    for key in DEVICES:
        captures=studio.inside(Path("captures")/args.app/key)
        sidecar=studio.inside(Path("resources/bezels")/f"{key}.json")
        cfg=configs[key]
        cfg["_review_icon_file"]=studio.inside(Path("resources/icons")/f"{args.app}.png")
        light=validate_capture(captures,cfg,key)
        # Validate the explicit native frame and cryptographic digest of the official file
        # before creating any output directories. Its artwork never enters the repository.
        bezel=json.loads(sidecar.read_text(encoding="utf-8"))
        asset=bezel.get("asset","")
        if not asset or Path(asset).name!=asset:
            raise ValueError("A bezel asset name must not contain a path.")
        studio.inside(sidecar.parent.relative_to(studio.root)/asset)
        if not re.fullmatch(r"[0-9a-f]{64}",bezel.get("asset_sha256","")):
            raise ValueError("Expected a fingerprinted official bezel resource.")
        load_bezel(sidecar,cfg["pixel_size"])
        source[key]=(cfg,captures,sidecar,light)
    out=studio.output(args.name)
    import tempfile
    with tempfile.TemporaryDirectory(dir=out.parent,prefix=".private-marketing-") as temp:
        draft=Path(temp)/"draft";draft.mkdir(mode=0o700)
        for key,(cfg,captures,sidecar,light) in source.items():
            generate(cfg,SimpleNamespace(out=draft/key,captures=captures,xcresult_attachments=None,same_appearance=not light,store_style="branded",bezel_spec=sidecar,fixtures=False))
        build_comparison(HERE/"profiles"/f"{args.app}-comparison.json",{k:draft/k for k in source},draft/"marketing-comparison.jpg")
        draft.rename(out)
    print(out)

if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--workspace",required=True,type=Path,help="Owner-only external data directory.")
    p.add_argument("--app",required=True,choices=APPS)
    p.add_argument("--name",required=True,help="New draft output folder name.")
    try:run(p.parse_args())
    except (ValueError,OSError,KeyError,TypeError) as exc:p.exit(1,f"Private render stopped: {exc}\n")
