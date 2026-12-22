"""Shared three-gallery contract for private listing comparisons."""
from copy import deepcopy

GALLERY_ORDER=("iphone","duo","ipad")
DEVICES={
    "iphone":{"name":"iPhone 18 Pro","mode":"Portrait · Black","symbol":"iphone.gen3"},
    "duo":{"name":"iPhone Duo","mode":"Folded & Unfolded · Night Sky","symbol":"iphone.duo"},
    "ipad":{"name":"iPad Pro 13-inch (M5)","mode":"Landscape · Space Black","symbol":"ipad.gen2"},
}

def bind_listing_galleries(profile, galleries):
    """Bind app-specific scenes, outputs and caps to the shared device rows."""
    if set(galleries)!=set(GALLERY_ORDER):
        raise ValueError("A full listing comparison needs iPhone, Duo, and iPad galleries.")
    if set(galleries["duo"]["sources"])!={"duo-outer","duo-inner"}:
        raise ValueError("The single Duo gallery must include folded and unfolded captures.")
    shared=deepcopy(profile)
    shared["galleries"]=[{**deepcopy(galleries[key]),**DEVICES[key]} for key in GALLERY_ORDER]
    return shared
