"""Composition of one native landscape marketing card."""
from PIL import Image, ImageDraw, ImageOps
from render import LZ, draw_store_headline, store_background, store_font

def landscape_card(raw,p,shot,bezel):
    # New wide cards have a single light headline above the physically complete bezel.
    w,h=raw.size
    if w<=h:
        raise ValueError("Native landscape input required.")
    t=p["theme"]
    out=store_background(raw.size,p)
    d=ImageDraw.Draw(out)
    headline=shot["headline"]
    for size in range(round(h*.071),round(h*.040)-1,-1):
        f=store_font(p,size)
        if f.getlength(headline)<=w*.89:
            break
    else:
        raise ValueError("Approved headline does not fit landscape.")
    spec,frame,clip=bezel
    device=Image.new("RGBA",frame.size)
    device.paste(raw,tuple(spec["screen_box"][:2]),clip)
    device.alpha_composite(frame)
    fitted=ImageOps.contain(device,(round(w*.92),round(h*.805)),LZ)
    frame_y=round(h*.164)
    alpha=fitted.getchannel("A")
    draw_store_headline(d,w,[headline],f,t["ink"],legacy_y=h*.045,
                        device_top=frame_y+alpha.getbbox()[1] if t.get("headline_layout")=="center-above-device" else None)
    out.paste(fitted,((w-fitted.width)//2,frame_y),alpha)
    return out
