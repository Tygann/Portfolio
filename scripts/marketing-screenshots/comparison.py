#!/usr/bin/env python3
"""Compose already-rendered cards into the shared private review sheet."""
import argparse
import json
from pathlib import Path
from comparison_layout import load_comparison_profile, render_comparison
from render import checked_export_path, plain_png, review_icon

def build_comparison(profile_path,sources,destination):
    p=load_comparison_profile(profile_path)
    expected={s["id"] for s in p["scenes"]}
    if set(sources)!=set(p["inputs"]):
        raise ValueError("Provide exactly one output folder for each configured input device.")
    if destination.exists():
        raise ValueError("Choose a new output image.")
    rows={}
    icon=None
    for key,root in sources.items():
        if root.is_symlink() or (root/"manifest.json").is_symlink():
            raise ValueError("Comparison inputs must not be symbolic links.")
        meta=json.loads((root/"manifest.json").read_text(encoding="utf-8"))
        legacy=p["inputs"][key].get("legacy_device")
        same_app=meta.get("app")==p["app"] or (meta.get("app") is None and legacy and meta.get("device")==legacy)
        if not same_app or meta.get("state") not in {"draft","synthetic-fixtures"}:
            raise ValueError("Only private exports from the matching app can be compared.")
        if meta.get("state")=="synthetic-fixtures":
            raise ValueError("Use actual simulator captures, not placeholder graphics.")
        by_id={s["id"]:s for s in meta["shots"]}
        source_scenes=p["inputs"][key].get("scene_ids",[s["id"] for s in p["scenes"]])
        if not set(source_scenes).issubset(expected) or not set(source_scenes).issubset(by_id):
            raise ValueError(f"Missing configured scenes for {key}.")
        if len(by_id)!=len(meta["shots"]):
            raise ValueError("A source manifest has duplicate scenes.")
        if icon is None and "review_icon" in meta:
            icon=review_icon(root,meta)
        rows[key]=[]
        for scene_id in source_scenes:
            f=checked_export_path(root,by_id[scene_id]["store"],"app-store")
            rows[key].append(plain_png(f,(p["inputs"][key]["width"],p["inputs"][key]["height"])))
    sheet,_=render_comparison(rows,p,icon)
    destination.parent.mkdir(parents=True,exist_ok=True)
    sheet.save(destination,format="JPEG",quality=93,subsampling=0,optimize=True)
    return sheet.size
