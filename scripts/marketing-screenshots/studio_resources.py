"""Resolve fonts and symbols from explicitly configured private artwork."""
from pathlib import Path
from os import environ
def resource(relative):
    if "MARKETING_STUDIO_RESOURCES" not in environ:
        raise ValueError("Set the private resource cache through studio.py.")
    root=Path(environ["MARKETING_STUDIO_RESOURCES"]).resolve(strict=True)
    result=root/relative
    # All requested resource names are hard-coded renderer inputs.
    if result.is_symlink() or not result.resolve().is_relative_to(root):
        raise ValueError("Unsafe resource cache path.")
    return result
