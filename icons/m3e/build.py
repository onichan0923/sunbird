"""Render the M3E pack with Python 3 and Pillow (FreeType). See README.md."""
import base64
import hashlib
import io
import json
import sys
from functools import lru_cache
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent
SOURCE = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT
REVISION = "10ecc14790612ca8fd164e3f4ffe9c16fc50d5b7"
SIZE = 96
# Three samples per output pixel for the small diagonals and corner badges.
D = SIZE * 3


def checked(name, sha):
    blob = (SOURCE / name).read_bytes()
    assert hashlib.sha256(blob).hexdigest() == sha, name
    return blob


FONT = checked("symbols.ttf", "7e74e36533ccee12c2b81e75bfcf3ccf123d3bb7e7e46d65d94445f23db0c97c")
TABLE = checked("symbols.codepoints", "a7404d9e5a1b63f496cf05ace45d386075886b5a7f123fba9f29527cb6006fde")
POINTS = dict(line.split() for line in TABLE.decode().splitlines() if line.strip())


@lru_cache(None)
def face(side, filled, weight):
    f = ImageFont.truetype(io.BytesIO(FONT), side, layout_engine=ImageFont.Layout.BASIC)
    f.set_variation_by_axes([filled, 0, 24, weight])
    return f


def glyph(name, side, weight=480):
    f = face(side, int(name.endswith("*")), weight)
    text = chr(int(POINTS[name.rstrip("*")], 16))
    assert f.getlength(text) == side, name
    pad = side // 10
    mask = Image.new("L", (side + 2 * pad,) * 2)
    ImageDraw.Draw(mask).text((pad, side + pad), text, font=f, fill=255, anchor="ls")
    x, y, r, b = mask.getbbox()
    inset = max(0, min(pad, x, y, mask.width-r, mask.height-b) - side // 30)
    mask = mask.crop((inset, inset, mask.width-inset, mask.height-inset))
    return mask.resize((side, side), Image.Resampling.LANCZOS)


def stroke(d, points, width, color):
    d.line(points, fill=color, width=width)
    r = width // 2
    for x, y in points:
        d.ellipse((x-r, y-r, x+r, y+r), fill=color)


def symbol(spec):
    base, _, badge = spec.partition("+")
    if base in ("diagonal", "boxed_diagonal"):
        mask = Image.new("L", (D, D))
        d = ImageDraw.Draw(mask)
        if base == "boxed_diagonal":
            d.rounded_rectangle((28, 28, 260, 260), 52, outline=255, width=23)
            stroke(d, [(117, 193), (171, 95)], 24, 255)
        else:
            stroke(d, [(91, 245), (197, 43)], 26, 255)
        return mask
    mask = glyph(base.rstrip("!/"), D, 670 if base.endswith("!") else 480)
    if base.endswith("/"):
        d = ImageDraw.Draw(mask)
        for width, color in [(53, 0), (25, 255)]:
            stroke(d, [(40, 40), (248, 248)], width, color)
    if badge:
        # Offset the base towards the top left. Separate the badge with a
        # knockout so the client can tint both pieces using one colour.
        mask = mask.resize((252, 252), Image.Resampling.LANCZOS).crop((-4, -4, D-4, D-4))
        small = glyph(badge + "*", 136, 630)
        pad = Image.new("L", (D, D))
        pad.paste(small, (151, 151))
        ImageDraw.Draw(mask).ellipse((151, 151, 287, 287), fill=0)
        mask = ImageChops.lighter(mask, pad)
    return mask


def counter(mask):
    # Mana draws two colours for circle icons. Keep the interior mark on
    # the second layer exactly aligned with the cutout in the first one.
    silhouette = mask.point(lambda v: 255 if v > 127 else 0)
    ImageDraw.floodfill(silhouette, (0, 0), 255)
    return ImageChops.invert(silhouette)


def url(mask, inner=False):
    # Indexed PNG with a 4-bit alpha ramp. A neutral fallback remains visible
    # when a host view omits its tint.
    rgb = [255, 255, 255] if inner else [121, 117, 127]
    mask = mask.resize((SIZE, SIZE), Image.Resampling.LANCZOS)
    box = mask.point(lambda v: 255 if v > 16 else 0).getbbox()
    assert box and min(box) > 0 and max(box) < SIZE, box
    png = mask.point(lambda v: round(v / 17))
    png.putpalette(rgb * 16)
    data = io.BytesIO()
    png.save(data, format="PNG", bits=4, optimize=True, transparency=bytes(range(0, 256, 17)))
    result = "data:image/png;base64," + base64.b64encode(data.getvalue()).decode()
    assert len(result) <= 128 * 1024
    return result


def build():
    icons = {}
    layers = {"circle_" + key for key in "check error information minus play plus question x".split()}
    for line in (ROOT / "map.txt").read_text().splitlines():
        if not line.strip() or line.startswith("#"):
            continue
        spec, *names = line.split()
        try:
            mask = symbol(spec)
            data = url(mask)
        except Exception as e:
            raise ValueError(spec) from e
        for name in names:
            key = name if name.startswith("rn_") else "ic_mana_" + name
            assert key not in icons, key
            icons[key] = data
            if name in layers:
                icons[key + "__secondary"] = url(counter(mask), True)
    manifest = {
        "name": "M3E Rounded",
        "author": "onichan0923",
        "version": "1.0.0",
        "description": "圓潤的 Material Symbols 圖標，支援火鳥原生取色。保留品牌標誌和表情圖案。",
        "source": "https://github.com/google/material-design-icons/tree/" + REVISION,
        "attribution": "Based on Google Material Symbols Rounded. Rendered, resized and adapted with custom badges, cutouts and status variants.",
        "license": (ROOT / "LICENSE.txt").read_text(),
        "icons": dict(sorted(icons.items())),
    }
    output = ROOT / "manifest.json"
    output.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n")
    print(len(icons), "keys,", len(set(icons.values())), "distinct layers,", output.stat().st_size, "bytes")


if __name__ == "__main__":
    build()
