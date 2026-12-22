"""App-neutral comparison sheet: one header, device panels, and scene captions."""
import json
import re
from math import exp, sqrt
from pathlib import Path
from PIL import Image, ImageColor, ImageDraw, ImageFilter, ImageFont, ImageOps
from render import LZ
from studio_resources import resource

W=4400
M=110
G=34
CELL=(W-2*M-4*G)//5
BG="#101722"
INK="#F4F8FF"
ACCENT="#C0D3E8"
TITLE="Marketing Screenshot Comparison"
SUBTITLE="APP STORE  •  4 DISPLAYS  /  5 SCREENS"
TITLE_Y=54
SUBTITLE_Y=164
GRID_TOP=350
SCENE_LABEL_Y=284
CAPTION_GRID_TOP=292
CAPTION_DIVIDER_GAP=15
CAPTION_GAP=31
CAPTION_RULE="#2A3749"
CAPTION_INK="#B6C8DD"
CAPTION_HEIGHT=38
GLASS_BOUNDS=(M,35,W-M-1,232)
HEADER_INSET=64
CORNER_RATIO=.44
GALLERY_PANEL="#16202F"
GALLERY_HEADER="#1F2D40"
PANEL_SIDE=28
PANEL_FOOT=24
RAIL_DIAMETER=96
RAIL_WIDTH=RAIL_DIAMETER+20
GLASS_EDGE="#232E40"
RAIL_ICONS={"iphone-18-pro":"iphone.gen3","duo-mixed":"iphone.duo","ipad-pro":"ipad.gen2"}


def sheet_font(size,weight=700):
    face=ImageFont.truetype(resource("InterVariable.ttf"),size,layout_engine=ImageFont.Layout.BASIC)
    axes=face.get_variation_axes()
    if [a["name"] for a in axes]!=[b"Optical size",b"Weight"]:
        raise ValueError("Expected pinned Inter typeface for the comparison sheet.")
    optical=max(axes[0]["minimum"],min(axes[0]["maximum"],size/2.6))
    face.set_variation_by_axes([optical,weight])
    return face

def centered_device_line(draw,label,face,mid):
    letters="".join(c for c in label if c.isalnum() or c.isspace())
    return centered_line(draw,letters or label,face,mid)

def centered_mode_line(draw,face,mid):
    # Center the body of the letters; "p", "g" and "y" may descend naturally.
    return centered_line(draw,"Hn",face,mid)

def header_metrics(title=TITLE,subtitle=SUBTITLE):
    title_top=sheet_font(86,700).getbbox(title,anchor="la")[1]+TITLE_Y
    subtitle_bottom=sheet_font(39,650).getbbox(subtitle,anchor="la")[3]+SUBTITLE_Y
    return title_top,subtitle_bottom

def centered_line(draw,label,face,mid):
    _,top,_,bottom=draw.textbbox((0,0),label,font=face,anchor="la")
    return round(mid-(top+bottom)/2)

def rounded_review_icon(icon,side):
    size=side*4
    half=size/2
    mask=Image.new("L",(size,size),0)
    d=ImageDraw.Draw(mask)
    for y in range(size):
        extent=half*sqrt(sqrt(max(0,1-(abs(y+.5-half)/half)**4)))
        d.line((round(half-extent),y,round(half+extent)-1,y),fill=255)
    mask=mask.resize((side,side),LZ)
    tile=ImageOps.fit(icon.convert("RGBA"),(side,side),LZ)
    from PIL import ImageChops
    tile.putalpha(ImageChops.multiply(tile.getchannel("A"),mask))
    return tile

def gallery_radius(height):
    return round(height*CORNER_RATIO)

def header_icon_y(side):
    _,top,_,bottom=GLASS_BOUNDS
    return round((top+bottom-side)/2)

def glass_surface(w,h,radius,border=True,base=None,edge=GLASS_EDGE):
    channels=ImageColor.getrgb(base) if base else (23,31,45)
    lift=(3,5,7) if base else (5,8,12)
    field=Image.new("RGB",(128,36))
    pixels=[]
    for y in range(field.height):
        v=y/(field.height-1)
        for x in range(field.width):
            u=x/(field.width-1)
            glow=exp(-((u-.12)/.45)**2-((v-.06)/1.1)**2)
            pixels.append(tuple(round(c+delta*glow) for c,delta in zip(channels,lift)))
    field.putdata(pixels)
    pane=field.resize((w,h),Image.Resampling.BICUBIC)
    mask=Image.new("L",(w,h))
    ImageDraw.Draw(mask).rounded_rectangle((0,0,w-1,h-1),radius=radius,fill=255)
    if not border:
        return pane,mask
    inside=Image.new("L",(w,h))
    ImageDraw.Draw(inside).rounded_rectangle((2,2,w-3,h-3),radius=radius-2,fill=255)
    from PIL import ImageChops
    rim=ImageChops.subtract(mask,inside)
    pane.paste(edge,(0,0,w,h),rim)
    return pane,mask

def glass_header_layer(canvas,base=GALLERY_HEADER,edge=GLASS_EDGE):
    left,top,right,bottom=GLASS_BOUNDS
    right+=canvas.width-W
    w,h=right-left+1,bottom-top+1
    radius=gallery_radius(h)
    # A rounded dark surface with modest contrast,
    # low-contrast edge, and a small diffuse shadow rather than a shiny bevel.
    sw,sh=w+64,h+66
    shadow=Image.new("L",(sw,sh))
    ImageDraw.Draw(shadow).rounded_rectangle((32,32,w+31,h+31),radius=radius,fill=35)
    canvas.paste((0,4,12),(left-32,top-23),shadow.filter(ImageFilter.GaussianBlur(14)))
    pane,mask=glass_surface(w,h,radius,base=base,edge=edge)
    canvas.paste(pane,(left,top),mask)

def device_symbol(key,side=60,symbol=None):
    directory=resource("Device Symbols")
    name=symbol or RAIL_ICONS[key]
    if not re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9._-]*",name):
        raise ValueError("Invalid device symbol name.")
    with Image.open(directory/(name+".png")) as asset:
        return asset.convert("RGBA").resize((side,side),LZ)

def device_glyph(key,symbol=None):
    icon=device_symbol(key,68,symbol)
    bounds=icon.getchannel("A").point(lambda a:255 if a>=16 else 0).getbbox()
    return icon.crop(bounds)

def draw_device_rail(canvas,nodes,inset=0,show_badges=True,symbols=None):
    draw=ImageDraw.Draw(canvas)
    radius=RAIL_DIAMETER//2
    x=M+inset+radius
    for key,cy,fill in nodes:
        symbol=(symbols or {}).get(key)
        if show_badges:
            draw.ellipse((M+inset,cy-radius,M+inset+RAIL_DIAMETER,cy+radius),fill=fill)
            icon=device_symbol(key,symbol=symbol)
            position=(x-30,cy-30)
        else:
            icon=device_glyph(key,symbol)
            position=(M+inset,cy-icon.height//2)
        canvas.paste(icon,position,icon.getchannel("A"))


def require_same_five_scenes(spec):
    """Full-gallery rule; old proofs intentionally remain available for parity."""
    ordered=[item["id"] for item in spec["scenes"]]
    common=set(ordered)
    if len(ordered)!=5 or len(common)!=5:
        raise ValueError("A full comparison requires the same five unique scenes.")
    for gallery in spec["galleries"]:
        scenes=gallery.get("scene_ids",ordered)
        if len(scenes)!=5 or set(scenes)!=common:
            raise ValueError(f"{gallery.get('id','Gallery')} must show the same five unique scenes.")
def load_comparison_profile(path):
    spec=json.loads(path.read_text(encoding="utf-8"))
    if spec.get("require_same_five_scenes"): require_same_five_scenes(spec)
    if "metric_subtitle" not in spec: spec["metric_subtitle"]=spec["subtitle"]
    return spec


def comparison_cell(spec,count,maximum=CELL):
    page_width=spec.get("canvas_width",W)
    if not isinstance(page_width,int) or not 2450<=page_width<=W:
        raise ValueError("Comparison template width must be 2450–4400 pixels.")
    if (page_width,count,maximum)==(W,5,CELL):
        return CELL  # Exact guide used by the approved five-shot sheet.
    return min(maximum,(page_width-2*M-2*PANEL_SIDE-(count-1)*(G-PANEL_SIDE//2))//count)


def render_comparison(rows,spec,icon=None):
    if spec.get("require_same_five_scenes"): require_same_five_scenes(spec)
    """All apps use the same header, panels and artwork placement."""
    scenes=spec["scenes"]
    count=len(scenes)
    if not 1<=count<=10 or len({row["id"] for row in scenes})!=count:
        raise ValueError("Choose one to ten unique comparison scenes.")
    galleries={g["id"]:g for g in spec["galleries"]}
    if not galleries or len(galleries)!=len(spec["galleries"]):
        raise ValueError("The comparison needs unique gallery IDs.")
    scene_ids=[row["id"] for row in scenes]
    pictures={}
    for key,g in galleries.items():
        ids=g.get("scene_ids",scene_ids)
        if not ids or len(set(ids))!=len(ids) or not set(ids).issubset(scene_ids):
            raise ValueError("Each gallery needs unique configured scene IDs.")
        if len(g["sources"])!=len(ids) or len(g["caps"])!=len(ids):
            raise ValueError("Each scene needs an ordered gallery source and height.")
        cell=comparison_cell(spec,len(ids),g.get("max_card_width",CELL))
        pictures[key]=[]
        for scene_id,source,cap in zip(ids,g["sources"],g["caps"]):
            if source not in rows: raise ValueError(f"Missing gallery source {source}.")
            source_ids=spec["inputs"][source].get("scene_ids",scene_ids)
            if len(rows[source])!=len(source_ids) or scene_id not in source_ids:
                raise ValueError(f"Incorrect scene list for {source}.")
            raw=rows[source][source_ids.index(scene_id)].convert("RGB")
            # Preserve the verified two-pass sizing and the mixed-device layout.
            initial_cap=spec["inputs"][source]["height_cap"]
            img=ImageOps.contain(raw,(cell,initial_cap),LZ)
            img=ImageOps.contain(img,(cell,initial_cap),LZ)
            if cap!=initial_cap:
                img=ImageOps.contain(img,(cell,cap),LZ)
            pictures[key].append(img)
    return draw_comparison(pictures,galleries,spec,icon,device_rail=True,gallery_panels=True,gallery_captions=True)


def draw_comparison(pictures,galleries,spec,icon,device_rail,gallery_panels,gallery_captions):
    colors=spec["colors"]
    count=len(spec["scenes"])
    cell=comparison_cell(spec,count)
    canonical=list(pictures)
    shift=RAIL_WIDTH if device_rail else 0
    page_w=spec.get("canvas_width",W)
    if not 2450<=page_w<=W:
        raise ValueError("Comparison template width must be 2450–4400 pixels.")
    column_start=M+PANEL_SIDE if gallery_panels else M
    column_gap=G-PANEL_SIDE//2 if gallery_panels else G
    if (page_w,count)!=(W,5):
        column_start=(page_w-(count*cell+(count-1)*column_gap))//2
    panel_left=M+PANEL_SIDE
    lookup=galleries.__getitem__
    symbols={key: lookup(key).get("symbol") for key in canonical}
    heights={key:max(image.height for image in row) for key,row in pictures.items()}
    top=CAPTION_GRID_TOP if gallery_captions else GRID_TOP
    bar_span=RAIL_DIAMETER if device_rail else 80
    extra=bar_span-80
    caption_space=(CAPTION_GAP+CAPTION_HEIGHT) if gallery_captions else 0
    pad=142+extra+caption_space
    out=Image.new("RGB",(page_w,top+len(canonical)*pad+sum(heights.values())+62),colors["background"])
    glass_header_layer(out,colors["gallery_header"],colors["edge"])
    d=ImageDraw.Draw(out)
    d.text((M+HEADER_INSET,TITLE_Y),spec["title"],font=sheet_font(86,700),fill=colors["ink"],anchor="la")
    d.text((M+HEADER_INSET,SUBTITLE_Y),spec["subtitle"],font=sheet_font(39,650),fill=colors["accent"],anchor="la")
    header_top,header_bottom=header_metrics(spec["title"],spec["metric_subtitle"])
    name_right=page_w-M-HEADER_INSET
    if icon is not None:
        side=header_bottom-header_top
        tile=rounded_review_icon(icon,side)
        out.paste(tile,(name_right-side,header_icon_y(side)),tile.getchannel("A"))
        name_right-=side+34
    brand=sheet_font(64,700)
    d.text((name_right,centered_line(d,spec["app"],brand,header_icon_y(header_bottom-header_top)+(header_bottom-header_top)/2)),
           spec["app"],font=brand,fill=colors["ink"],anchor="ra")
    labels=[scene["label"] for scene in spec["scenes"]]
    labels_by_id={scene["id"]:scene["label"] for scene in spec["scenes"]}
    if not gallery_captions:
        for col,label in enumerate(labels):
            x=column_start+col*(cell+column_gap)+cell/2
            d.text((x,SCENE_LABEL_Y),label,font=sheet_font(38,700),fill=colors["ink"],anchor="mt")
    boxes=[]
    nodes=[]
    glyph_width=max((device_glyph(key,symbols[key]).width for key in canonical if symbols[key]),default=0) if device_rail and gallery_panels else 0
    y=top
    for key in canonical:
        item=lookup(key)
        row_labels=[labels_by_id[scene_id] for scene_id in item["scene_ids"]] if "scene_ids" in item else labels
        row_count=len(row_labels)
        row_cell=comparison_cell(spec,row_count,item.get("max_card_width",CELL))
        row_start=column_start if (page_w,row_count,row_cell)==(W,5,CELL) else (page_w-(row_count*row_cell+(row_count-1)*column_gap))//2
        landscape=item.get("landscape",False)
        barBG=colors["gallery_header"] if gallery_panels else "#233248" if landscape else "#1B2738"
        radius=gallery_radius(bar_span+1)
        if gallery_panels:
            body_bottom=y+97+extra+heights[key]+PANEL_FOOT+caption_space
            left,right=M,page_w-M-1
            d.rounded_rectangle((left,y,right,body_bottom),radius=radius,fill=colors["panel"])
            # Fill the top band to the same edges; its lower transition is flat.
            d.rounded_rectangle((left,y,right,y+bar_span),radius=radius,fill=barBG)
            d.rectangle((left,y+radius,right,y+bar_span),fill=barBG)
        else:
            d.rounded_rectangle((M+shift,y,page_w-M,y+bar_span),radius=radius,fill=barBG)
        center_y=y+bar_span//2
        if device_rail and symbols[key]:
            nodes.append((key,center_y,colors["panel"] if gallery_panels else barBG))
        name_x=panel_left+glyph_width+24 if device_rail and gallery_panels else M+shift+32
        for x,label,face,fill,anchor in (
            (name_x,item["name"],sheet_font(43,700),colors["ink"],"la"),
            (page_w-M-32,item["mode"],sheet_font(36,600),colors["accent"],"ra"),
        ):
            text_y=centered_mode_line(d,face,center_y) if anchor=="ra" else centered_device_line(d,label,face,center_y)
            d.text((x,text_y),label,font=face,fill=fill,anchor=anchor)
        for col,image in enumerate(pictures[key]):
            first=row_start+col*(row_cell+column_gap)
            x=first+(row_cell-image.width)//2
            t=y+97+extra+(heights[key]-image.height)//2
            out.paste(image,(x,t))
            boxes.append((x,t,image.width,image.height))
        if gallery_captions:
            artwork_bottom=y+97+extra+heights[key]
            rule_y=artwork_bottom+CAPTION_DIVIDER_GAP
            d.line((left,rule_y,right,rule_y),fill=colors["rule"],width=2)
            caption_font=sheet_font(33,540)
            caption_y=centered_mode_line(d,caption_font,(rule_y+2+body_bottom)/2)
            for col,label in enumerate(row_labels):
                x=row_start+col*(row_cell+column_gap)+row_cell/2
                d.text((x,caption_y),label,font=caption_font,fill=colors["caption"],anchor="ma")
        y+=pad+heights[key]
    if device_rail:
        draw_device_rail(out,nodes,inset=PANEL_SIDE if gallery_panels else 0,show_badges=not gallery_panels,symbols=symbols)
    return out,boxes
