#!/usr/bin/env python3
"""Render private marketing drafts from existing app screenshots, or rebuild a review sheet."""
import argparse
import json
import re
import sys
import tempfile
from pathlib import Path

from studio_resources import resource

from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageOps

LZ = Image.Resampling.LANCZOS
SLUG = re.compile(r"[a-z][a-z0-9-]{0,63}\Z")
FILENAME = re.compile(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,254}\Z")


def profile(path):
    obj = json.loads(path.read_text(encoding="utf-8"))
    if "portrait_preset" in obj:
        presets=json.loads(Path(__file__).with_name("card-presets.json").read_text(encoding="utf-8"))
        key=obj["portrait_preset"]
        if key not in presets: raise ValueError("Unknown portrait device preset.")
        geometry=presets[key]
        art=obj.get("portrait_layout",{})
        if set(geometry)&set(art):
            raise ValueError("Device preset geometry may not be overridden by an app profile.")
        obj["portrait_layout"]={**geometry,**art}
    w,h=obj["pixel_size"]
    shots=obj["shots"]
    orientation=obj.get("orientation","portrait")
    if (not all(type(n) is int and 600<=n<=5000 for n in (w,h))
        or orientation not in {"portrait","landscape"}
        or (orientation=="portrait" and h<=w)
        or (orientation=="landscape" and w<=h)):
        raise ValueError("pixel_size must agree with a valid portrait or landscape orientation.")
    if orientation=="landscape" and "portrait_layout" in obj:
        raise ValueError("A landscape profile cannot select portrait geometry.")
    valid_widths = obj["web_widths"]
    if (not isinstance(valid_widths,list) or len(valid_widths)<2 or len(valid_widths)>5
        or sorted(set(valid_widths)) != valid_widths
        or any(type(n) is not int or not 250<=n<=w for n in valid_widths)):
        raise ValueError("web_widths must be 2–5 distinct pixel widths in ascending order.")
    if not 1<=len(shots)<=10:
        raise ValueError("Choose one to ten screenshots.")
    if len({s["id"] for s in shots})!=len(shots) or any(not SLUG.fullmatch(s["id"]) for s in shots):
        raise ValueError("Shot IDs must be distinct lowercase slugs.")
    if "review_icon" in obj:
        name=obj["review_icon"]
        if not FILENAME.fullmatch(name) or not name.endswith(".png"):
            raise ValueError("Review icon must be a local PNG filename.")
        obj["_review_icon_file"]=path.parent/name
    return obj


def plain_png(input_path,size):
    if input_path.is_symlink() or not input_path.is_file():
        raise ValueError(f"Missing or unsafe capture: {input_path.name}.")
    with Image.open(input_path) as im:
        if im.format!="PNG" or im.size!=tuple(size) or getattr(im,"n_frames",1)!=1:
            raise ValueError(f"{input_path.name}: expected one PNG at {size[0]}×{size[1]}; no scaling or cropping.")
        if "A" in im.mode or "transparency" in im.info:
            if im.convert("RGBA").getchannel("A").getextrema()!=(255,255):
                raise ValueError(f"{input_path.name}: unexpected transparency.")
        # Convert samples from an embedded ICC profile when supplied. Keep normalized output
        # in sRGB, and do not preserve metadata, timestamps or other text.
        if "icc_profile" in im.info:
            from io import BytesIO
            from PIL import ImageCms
            src=ImageCms.getOpenProfile(BytesIO(im.info["icc_profile"]))
            copy=ImageCms.profileToProfile(im.convert("RGB"),src,ImageCms.createProfile("sRGB"),outputMode="RGB")
        else:
            copy=im.convert("RGB")
        copy.info.clear()
        return copy


def select_export(directory, p, appearance):
    contract=p["xcresult"]
    manifest=directory/"manifest.json"
    if directory.is_symlink() or manifest.is_symlink() or not manifest.is_file():
        raise ValueError("Choose the xcresulttool attachment export folder containing manifest.json.")
    if manifest.stat().st_size>8*1024*1024:
        raise ValueError("Attachment manifest is too large; export only the capture test.")
    token = r"(?:^|[/.])"+re.escape(contract["test_class"])+r"[/.]"+re.escape(contract["test_method"])+r"(?:\(\))?$"
    rows=[r for r in json.loads(manifest.read_text(encoding="utf-8"))
          if isinstance(r,dict) and re.search(token,r.get("testIdentifier",""))]
    if len(rows)!=1:
        raise ValueError(f"Expected one configured capture test in manifest; found {len(rows)}.")
    stem=contract["prefix"]+"-"+appearance+"-"
    chosen={}
    files=set()
    for item in rows[0]["attachments"]:
        name=item.get("suggestedHumanReadableName","")
        shot=next((s["id"] for s in p["shots"] if re.match(re.escape(stem+s["id"])+r"(?:$|[_.])",name)),None)
        if shot is None:
            continue
        filename=item.get("exportedFileName","")
        if not FILENAME.fullmatch(filename) or (directory/filename).is_symlink():
            raise ValueError(f"Unsafe attachment: {shot}.")
        if shot in chosen or filename in files or item.get("isAssociatedWithFailure") is not False:
            raise ValueError(f"Duplicate or failure-associated screenshot: {shot}.")
        chosen[shot]=directory/filename
        files.add(filename)
    missing={s["id"] for s in p["shots"]}-chosen.keys()
    if missing:
        raise ValueError(f"Missing {appearance} captures: {', '.join(sorted(missing))}.")
    return chosen


FONTDIR = Path("/usr/share/fonts/truetype/dejavu")
def font(n,bold=False):
    filename="DejaVuSans-Bold.ttf" if bold else "DejaVuSans.ttf"
    for f in [str(FONTDIR/filename),
              "/System/Library/Fonts/Supplemental/Arial"+(" Bold" if bold else "")+".ttf",filename]:
        try:
            return ImageFont.truetype(f,n)
        except OSError:
            pass
    return ImageFont.load_default(n)


OFFICIAL_BEZEL_URLS={
    "iPhone 18 Pro":"https://devimages-cdn.apple.com/design/resources/download/Bezel-iPhone-18.dmg",
    "iPhone Duo":"https://devimages-cdn.apple.com/design/resources/download/Bezel-iPhone-Duo.dmg",
    "iPad Pro 13-inch (M5)":"https://devimages-cdn.apple.com/design/resources/download/Bezel-iPad-Pro-%28M5%29.dmg",
}


def load_bezel(spec, pixel_size):
    """Validate a locally cached clean Apple render and its native screenshot coordinates."""
    if spec.is_symlink() or not spec.is_file():
        raise ValueError("Bezel configuration is missing or unsafe.")
    info=json.loads(spec.read_text(encoding="utf-8"))
    if info["model"] not in OFFICIAL_BEZEL_URLS or info["apple_download"]!=OFFICIAL_BEZEL_URLS[info["model"]]:
        raise ValueError("Bezel configuration must identify an allowlisted official Apple source.")
    name=info["asset"]
    # Apple package filenames may contain spaces, parentheses, and a literal inch mark.
    if not isinstance(name,str) or "/" in name or chr(92) in name or chr(0) in name or not name.lower().endswith(".png"):
        raise ValueError("Bezel asset must be a local PNG next to its configuration.")
    file=spec.parent/name
    if file.is_symlink() or not file.is_file():
        raise ValueError("Cached bezel is missing or unsafe.")
    with Image.open(file) as im:
        if im.format!="PNG" or im.mode!="RGBA" or im.size!=tuple(info["canvas"]):
            raise ValueError("Expected Apple's unmodified transparent front-on bezel PNG.")
        frame=im.copy()
    if "asset_sha256" in info:
        from hashlib import sha256
        if sha256(file.read_bytes()).hexdigest()!=info["asset_sha256"]:
            raise ValueError("The cached bezel no longer matches its verified source file.")
    x,y,right,bottom=info["screen_box"]
    if not (0<=x<right<=frame.width and 0<=y<bottom<=frame.height):
        raise ValueError("Bezel screen box extends outside the hardware.")
    if (right-x,bottom-y)!=tuple(pixel_size):
        raise ValueError("Bezel screen box must exactly match the native capture size.")
    alpha=frame.getchannel("A")
    center=((x+right)//2,(y+bottom)//2)
    if alpha.getpixel(center)!=0:
        raise ValueError("The bezel must leave the screenshot opening transparent.")
    binary=alpha.point(lambda a: 0 if a<128 else 255)
    ImageDraw.floodfill(binary,center,128)
    hw=alpha.getbbox()
    if not hw or any(binary.getpixel(pt)==128 for pt in
                     [(0,0),(frame.width-1,0),(0,frame.height-1),(frame.width-1,frame.height-1)]):
        raise ValueError("The bezel must enclose its opening; missing or invalid hardware.")
    # One-pixel overlap behind the screen edge avoids a background seam without drawing
    # over, cropping, or otherwise modifying the hardware itself.
    clip=binary.crop((x,y,right,bottom)).point(lambda a: 255 if a==128 else 0).filter(ImageFilter.MaxFilter(3))
    return (info,frame,clip)


def evidence_device(captures, attachments, model, selected=None):
    """Prevent pairing another same-size simulator (iPhone 17) with the 18 Pro bezel."""
    if captures is not None:
        path=captures/"capture.json"
        if path.is_symlink() or not path.is_file():
            raise ValueError("Device-framed drafts need capture.json naming the actual simulator model.")
        found=json.loads(path.read_text(encoding="utf-8"))["build"]["device"]
    else:
        if not selected:
            raise ValueError("Device-framed drafts need model metadata from the selected XCResult attachments.")
        rows=json.loads((attachments/"manifest.json").read_text(encoding="utf-8"))
        actual={a["exportedFileName"]:a.get("deviceName") for row in rows for a in row.get("attachments",[])
                if a.get("exportedFileName") in selected}
        if actual.keys()!=selected or len(set(actual.values()))!=1:
            raise ValueError("Selected screenshots lack a single verified simulator model.")
        found=next(iter(actual.values()))
    if found!=model:
        raise ValueError(f"Capture device {found!r} does not match the requested {model} bezel.")
    return found


def store_background(size,p):
    from PIL import ImageColor
    w,h=size
    theme=p["theme"]
    bg,glow=map(ImageColor.getrgb,(theme["base"],theme["glow"]))
    if "gradient_stops" in theme:
        stops=theme["gradient_stops"]
        if len(stops)<2 or [a[0] for a in stops]!=sorted(set(a[0] for a in stops)) or stops[0][0]!=0 or stops[-1][0]!=1:
            raise ValueError("Gradient stops must increase from 0 to 1.")
        points=[(position,ImageColor.getrgb(color)) for position,color in stops]
        pixels=[]
        k=0
        for y in range(h):
            position=y/max(1,h-1)
            while k<len(points)-2 and position>points[k+1][0]:k+=1
            left,a=points[k]; right,b=points[k+1]
            pixels.append(tuple(round(x+(z-x)*(position-left)/(right-left)) for x,z in zip(a,b)))
        strip=Image.new("RGB",(1,h))
        strip.putdata(pixels)
        return strip.resize(size,Image.Resampling.NEAREST)
    if theme.get("gradient")=="top-to-bottom":
        strip=Image.new("RGB",(1,h))
        strip.putdata([tuple(round(x+(y-x)*n/max(1,h-1)) for x,y in zip(bg,glow)) for n in range(h)])
        return strip.resize(size,Image.Resampling.NEAREST)
    strip=Image.new("RGB",(1,100),theme["base"])
    strip.putdata([tuple(round(x+(y-x)*max(0,1-abs((n/99)-.68)*1.55)) for x,y in zip(bg,glow)) for n in range(100)])
    return strip.resize(size,Image.Resampling.BICUBIC)

def store_font(p,size):
    if p["theme"].get("headline_font")!="Inter Display Bold":
        return font(size,True)
    face=ImageFont.truetype(resource("InterVariable.ttf"),size,layout_engine=ImageFont.Layout.BASIC)
    axes=face.get_variation_axes()
    if [a["name"] for a in axes]!=[b"Optical size",b"Weight"]:
        raise ValueError("Expected the pinned Inter variable face.")
    face.set_variation_by_axes([axes[0]["maximum"],700])
    return face

def draw_store_headline(draw,width,lines,face,fill,*,legacy_y,line_stride=0,device_top=None):
    y=legacy_y
    if device_top is not None:
        bounds=[draw.textbbox((0,i*line_stride),line,font=face,anchor="mt")
                for i,line in enumerate(lines)]
        y=round((device_top-min(b[1] for b in bounds)-max(b[3] for b in bounds))/2)
    for i,line in enumerate(lines):
        draw.text((width/2,y+i*line_stride),line,font=face,fill=fill,anchor="mt")

def fitted_bezel(raw,bezel,size):
    """Composite a verified capture behind the shared device artwork."""
    info,frame,clip=bezel
    device=Image.new("RGBA",frame.size)
    device.paste(raw,tuple(info["screen_box"][:2]),clip)
    device.alpha_composite(frame)
    return ImageOps.contain(device,size,LZ)


def profiled_portrait_card(raw,p,shot,bezel):
    """Compose a styled marketing card around verified official hardware."""
    if bezel is None:
        raise ValueError("This portrait profile requires the verified official device frame.")
    cfg=p["portrait_layout"]
    w,h=cfg["canvas"]
    if not all(type(x) is int and 600<=x<=5000 for x in (w,h)) or h<=w:
        raise ValueError("Expected a native-sized portrait canvas.")
    out=store_background((w,h),p)
    fit=fitted_bezel(raw,bezel,(round(w*cfg["frame_width"]),round(h*cfg["frame_height"])))
    alpha=fit.getchannel("A")
    limits=alpha.getbbox()
    if not limits:
        raise ValueError("The device frame is empty.")
    device_top=round(h*cfg["device_top"])
    x=(w-fit.width)//2
    y=device_top-limits[1]
    if x+limits[0]<0 or x+limits[2]>w or y+limits[3]>h or device_top<0:
        raise ValueError("The requested device extends outside the card canvas.")
    dx,dy=cfg["shadow_offset"]
    shadow=Image.new("L",(w,h))
    shadow.paste(alpha.point(lambda v:round(v*cfg["shadow_alpha"]/255)),(x+dx,y+dy))
    out.paste((15,20,31),(0,0),shadow.filter(ImageFilter.GaussianBlur(cfg["shadow_blur"])))
    out.paste(fit,(x,y),alpha)
    d=ImageDraw.Draw(out)
    for size in range(round(w*cfg["headline_size"]),round(w*.04)-1,-1):
        face=store_font(p,size)
        lines=[""]
        for word in shot["headline"].split():
            test=(lines[-1]+" "+word).strip()
            if face.getlength(test)<=w*cfg["headline_width"]: lines[-1]=test
            else: lines.append(word)
        if len(lines)<=2 and all(lines) and max(map(face.getlength,lines))<=w*cfg["headline_width"]:
            break
    else: raise ValueError("Headline is too long for the configured portrait card.")
    stride=round(size*1.12)
    bounds=[d.textbbox((0,i*stride),line,font=face,anchor="mt") for i,line in enumerate(lines)]
    first,last=min(b[1] for b in bounds),max(b[3] for b in bounds)
    if cfg.get("center_headline"):
        title_y=round((device_top-first-last)/2)
    else:
        title_y=round(h*cfg["headline_top"])
    if title_y+first<0 or title_y+last+round(h*.012)>=device_top:
        raise ValueError("The headline extends outside its reserved region.")
    draw_store_headline(d,w,lines,face,p["theme"]["ink"],legacy_y=title_y,line_stride=stride)
    return out


def branded(raw,p,shot,bezel=None):
    if "portrait_layout" in p:
        return profiled_portrait_card(raw,p,shot,bezel)
    w,h=raw.size; t=p["theme"]
    out=store_background(raw.size,p)
    d=ImageDraw.Draw(out)
    headline=shot["headline"]
    for size in range(round(w*.082),round(w*.048)-1,-1):
        f=store_font(p,size)
        lines=[""]
        for word in headline.split():
            q=(lines[-1]+" "+word).strip()
            if f.getlength(q)<=w*.87:
                lines[-1]=q
            else:
                lines.append(word)
        if len(lines)<=2 and all(lines) and max(map(f.getlength,lines))<=w*.87:
            break
    else:
        raise ValueError(f"Headline is too long: {shot['id']}.")
    headline_centered=t.get("headline_layout")=="center-above-device"
    if bezel is not None:
        fitted=fitted_bezel(raw,bezel,(round(w*.86),round(h*.72)))
        frame_y=round(h*.232)
        alpha=fitted.getchannel("A")
        draw_store_headline(d,w,lines,f,t["ink"],legacy_y=h*.095,line_stride=size*1.12,
                            device_top=frame_y+alpha.getbbox()[1] if headline_centered else None)
        out.paste(fitted,((w-fitted.width)//2,frame_y),alpha)
        return out
    shot_image=ImageOps.contain(raw,(round(w*.84),round(h*.72)),LZ)
    x=(w-shot_image.width)//2; y=round(h*.232); r=round(shot_image.width*.055)
    draw_store_headline(d,w,lines,f,t["ink"],legacy_y=h*.095,line_stride=size*1.12,
                        device_top=y-5 if headline_centered else None)
    d.rounded_rectangle((x-5,y-5,x+shot_image.width+4,y+shot_image.height+4),r+5,fill="#100A18",outline=t["accent"],width=2)
    mask=Image.new("L",shot_image.size)
    ImageDraw.Draw(mask).rounded_rectangle((0,0,shot_image.width-1,shot_image.height-1),r,fill=255)
    out.paste(shot_image,(x,y),mask)
    return out


def checked_export_path(folder, relative, kind):
    p=Path(relative)
    if len(p.parts)!=2 or p.parts[0]!=kind or not FILENAME.fullmatch(p.name):
        raise ValueError("Unexpected asset path in export manifest.")
    result=folder/p
    if result.is_symlink() or result.parent.is_symlink() or not result.is_file():
        raise ValueError("An expected derived export is missing or unsafe.")
    return result


def review_labels(manifest):
    subtitle = ("LAYOUT TEST ONLY  •  Synthetic placeholders, not app captures"
                if manifest["state"]=="synthetic-fixtures" else None)
    title = "Marketing Screenshot Comparison" if manifest.get("review_icon") else f"{manifest['app']} Marketing Screenshot Comparison"
    return (title, subtitle,
            ["App Store · Dark", "Website · Dark", "Website · Light"])


def review_icon(root, manifest):
    name=manifest.get("review_icon")
    if name is None:
        return None
    if name!="review-icon.png":
        raise ValueError("Unexpected review icon in export manifest.")
    return load_icon(root/name)


def load_icon(path):
    if path.is_symlink() or not path.is_file():
        raise ValueError("Review icon is missing or unsafe.")
    with Image.open(path) as im:
        if im.format!="PNG" or im.width!=im.height or not 48<=im.width<=2048:
            raise ValueError("Review icon must be a square PNG.")
        return im.convert("RGBA")


def review(root, manifest, output):
    shots=manifest["shots"]
    n=len(shots)
    cw,gap,margin=242,26,44
    aspect=manifest["pixel_size"][1]/manifest["pixel_size"][0]
    ch=round(cw*aspect)
    same_appearance=manifest["web_appearance"]=="same-as-store"
    title,subtitle,labels=review_labels(manifest)
    top=190 if subtitle else 162
    site=top+ch+92
    light=site+ch+56
    rows=[(top,labels[0],"store"),(site,"Website · Same Capture" if same_appearance else labels[1],"website_dark")]
    if not same_appearance:
        rows.append((light,labels[2],"website_light"))
    sheet=Image.new("RGB",(2*margin+n*cw+(n-1)*gap,rows[-1][0]+ch+38),"#181422")
    d=ImageDraw.Draw(sheet)
    icon=review_icon(root,manifest)
    title_size=36
    title_room=sheet.width-2*margin-(78 if icon else 0)
    while title_size>12 and font(title_size,True).getlength(title)>title_room:
        title_size-=1
    d.text((margin,27),title,font=font(title_size,True),fill="#FCF7FF")
    if icon:
        side=58
        icon=icon.resize((side,side),LZ)
        clip=Image.new("L",(side,side))
        ImageDraw.Draw(clip).rounded_rectangle((0,0,side-1,side-1),radius=13,fill=255)
        from PIL import ImageChops
        sheet.paste(icon,(sheet.width-margin-side,20),ImageChops.multiply(icon.getchannel("A"),clip))
    if subtitle:
        d.text((margin,78),subtitle,font=font(20),fill="#D9C2FC")
    for i,shot in enumerate(shots):
        x=margin+i*(cw+gap)
        d.text((x+cw//2,128 if subtitle else 100),f"{i+1:02d}  {shot['label']}",font=font(16,True),fill="#FCF7FF",anchor="mt")
    for y,appearance,kind in rows:
        d.text((margin,y-30),appearance,font=font(18,True),fill="#D9C2FC")
        if kind=="website_dark":
            d.line((margin,y-50,sheet.width-margin,y-50),fill="#4C405D",width=2)
        for i,shot in enumerate(shots):
            rel=shot["store"] if kind=="store" else shot[kind][-1]
            imgpath=checked_export_path(root,rel,"app-store" if kind=="store" else "website")
            with Image.open(imgpath) as asset:
                im=ImageOps.contain(asset.convert("RGB"),(cw,ch),LZ)
            x=margin+i*(cw+gap)
            px=x+(cw-im.width)//2; py=y+(ch-im.height)//2
            d.rectangle((px-1,py-1,px+im.width,py+im.height),outline="#4C405D")
            sheet.paste(im,(px,py))
    output.parent.mkdir(parents=True,exist_ok=True)
    with output.open("xb") as fid:
        sheet.save(fid,format="PNG",optimize=True)


def generate(p, args):
    dest=args.out
    if dest.exists():
        raise ValueError("Output already exists. Choose a new location.")
    if args.xcresult_attachments:
        dark = select_export(args.xcresult_attachments,p,"dark")
        light = None if args.same_appearance else select_export(args.xcresult_attachments,p,"light")
    else:
        src=args.captures
        if not args.same_appearance and (not (src/"dark").is_dir() or not (src/"light").is_dir()):
            raise ValueError("Like-for-like needs distinct dark/ and light/ capture folders. For one appearance, explicitly use --same-appearance.")
        dark = {s["id"]: (src/"dark" if (src/"dark").is_dir() else src)/(s["id"]+".png") for s in p["shots"]}
        light = None if args.same_appearance else {s["id"]:src/"light"/(s["id"]+".png") for s in p["shots"]}
    landscape=p.get("orientation")=="landscape"
    if landscape and args.store_style=="branded" and not args.bezel_spec:
        raise ValueError("Branded landscape output requires a verified official device frame.")
    if landscape:
        from landscape_review import landscape_card
        render_card=landscape_card
    else:
        render_card=branded
    bezel=None
    if args.bezel_spec:
        bezel=load_bezel(args.bezel_spec,p["pixel_size"])
        if not args.fixtures:
            evidence_device(args.captures,args.xcresult_attachments,bezel[0]["model"],
                            {path.name for path in [*dark.values(),*(light or {}).values()]})
    dest.parent.mkdir(parents=True,exist_ok=True)
    metadata={"app":p["app"],"state":"synthetic-fixtures" if args.fixtures else "draft",
              "pixel_size":p["pixel_size"],"store_style":args.store_style,
              "web_appearance":"light" if light else "same-as-store","shots":[]}
    if bezel:
        metadata["store_bezel"]={k:bezel[0][k] for k in ("model","apple_download")}
        for field in ("finish","apple_bundle_member","asset_sha256","canvas","screen_box"):
            if field in bezel[0]:
                metadata["store_bezel"][field]=bezel[0][field]
    with tempfile.TemporaryDirectory(prefix=".marketing-render-",dir=dest.parent) as tmp:
        stage=Path(tmp)/"rendered"
        (stage/"app-store").mkdir(parents=True)
        (stage/"website").mkdir()
        if "_review_icon_file" in p:
            load_icon(p["_review_icon_file"]).resize((128,128),LZ).save(stage/"review-icon.png")
            metadata["review_icon"]="review-icon.png"
        for pos,shot in enumerate(p["shots"],1):
            slug=shot["id"]; base=f"{pos:02d}-{slug}"
            raw=plain_png(dark[slug],p["pixel_size"])
            store_result=raw if args.store_style=="plain" else render_card(raw,p,shot,bezel)
            row={"id":slug,"label":shot["label"],"store":f"app-store/{base}.png"}
            store_result.save(stage/row["store"],optimize=True)
            if store_result.size!=raw.size:
                metadata["store_pixel_size"]=list(store_result.size)
            for appearance,source in [("dark",raw),("light",plain_png(light[slug],p["pixel_size"]) if light else None)]:
                if source is None:
                    continue
                row["website_"+appearance]=[]
                for width in p["web_widths"]:
                    target=source if width==source.width else source.resize((width,round(source.height*width/source.width)),LZ)
                    path=f"website/{base}-{appearance}-{width}w.webp"
                    target.save(stage/path,format="WEBP",quality=88,method=4)
                    row["website_"+appearance].append(path)
            metadata["shots"].append(row)
        (stage/"manifest.json").write_text(json.dumps(metadata,indent=2,ensure_ascii=False)+"\n",encoding="utf-8")
        review(stage,metadata,stage/"review.png")
        stage.rename(dest)


def main():
    ap=argparse.ArgumentParser(description=__doc__)
    inp=ap.add_mutually_exclusive_group(required=True)
    inp.add_argument("--captures",type=Path,help="Parent folder containing dark/ and light/ PNGs")
    inp.add_argument("--xcresult-attachments",type=Path)
    inp.add_argument("--review-from",type=Path,help="Rebuild review PNG from already rendered files")
    ap.add_argument("--profile",type=Path)
    ap.add_argument("--out",type=Path,required=True)
    ap.add_argument("--same-appearance",action="store_true",help="Deliberately use the same capture for both channels")
    ap.add_argument("--store-style",choices=["plain","branded"],default="plain")
    ap.add_argument("--bezel-spec",type=Path,help="Local Apple iPhone 18 Pro bezel sidecar for branded drafts")
    ap.add_argument("--fixtures",action="store_true",help="Label review as synthetic fixture inputs")
    args=ap.parse_args()
    try:
        if args.out.exists():
            raise ValueError("Output already exists. Choose a new location.")
        if args.bezel_spec and (args.review_from or args.store_style!="branded"):
            raise ValueError("--bezel-spec is only for fresh branded exports.")
        if args.review_from:
            manifest=json.loads((args.review_from/"manifest.json").read_text(encoding="utf-8"))
            review(args.review_from,manifest,args.out)
        else:
            if not args.profile:
                raise ValueError("--profile is required when rendering from captures.")
            generate(profile(args.profile),args)
    except (OSError,TypeError,KeyError,ValueError,IndexError) as exc:
        print(f"Screenshot export failed: {exc}",file=sys.stderr)
        return 1
    return 0
