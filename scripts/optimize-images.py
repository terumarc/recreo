#!/usr/bin/env python3
"""Responsive copies of the campaign photos in public/works.

For each JPEG/PNG it writes WebP and AVIF copies at 640, 960, 1280 and 1920
px wide (never wider than the original) next to it, as name-640.webp etc., and records them
with a tiny inline placeholder in src/data/image-variants.json, which the
site reads to build srcset. Run it again after adding photos:

    python3 scripts/optimize-images.py
"""
import base64, io, json, pathlib, re
from PIL import Image

ROOT = pathlib.Path(__file__).resolve().parent.parent
PUBLIC = ROOT / "public"
OUT = ROOT / "src" / "data" / "image-variants.json"
WIDTHS = (640, 960, 1280, 1920)

manifest = {}
for src in sorted((PUBLIC / "works").rglob("*")):
    if src.suffix.lower() not in (".jpg", ".jpeg", ".png") or re.search(r"-\d{3,4}$", src.stem):
        continue
    im = Image.open(src)
    im = im.convert("RGB")
    w, h = im.size
    variants = []
    for target in WIDTHS:
        tw = min(target, w)
        if variants and tw == variants[-1][1]:
            break
        dest = src.with_name(f"{src.stem}-{tw}.webp")
        avif = dest.with_suffix(".avif")
        if not avif.exists() or avif.stat().st_mtime < src.stat().st_mtime:
            small = im.resize((tw, round(h * tw / w)), Image.LANCZOS)
            small.save(dest, "WEBP", quality=74, method=6)
            small.save(avif, "AVIF", quality=55)
        variants.append(("/" + dest.relative_to(PUBLIC).as_posix(), tw))
    tiny = im.resize((16, max(1, round(16 * h / w))), Image.LANCZOS)
    buf = io.BytesIO()
    tiny.save(buf, "WEBP", quality=40)
    manifest["/" + src.relative_to(PUBLIC).as_posix()] = {
        "w": w,
        "h": h,
        "srcset": [[p, tw] for p, tw in variants],
        "avif": [[p[:-5] + ".avif", tw] for p, tw in variants],
        "lqip": "data:image/webp;base64," + base64.b64encode(buf.getvalue()).decode(),
    }

OUT.write_text(json.dumps(manifest, indent=1) + "\n")
print(len(manifest), "images ->", OUT.relative_to(ROOT))
