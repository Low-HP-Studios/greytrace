"""Makes the files a phone loads instead of the full ones: the same models with
pictures of half the width and height, the loose pictures of the outfits,
the finishes and the Play page at half size too, and every sound packed without loss (FLAC, a third of the bytes).

    python scripts/phone/make-phone-set.py            makes what is missing or out of date
    python scripts/phone/make-phone-set.py --all      makes everything again
    python scripts/phone/make-phone-set.py --check    only says what is out of date

Needs Pillow with WebP and soundfile. Run it after a gun, a knife, an optic, a body, an outfit's
picture, a picture of the Play page, a finish map or a sound was made again; `pnpm test phone-files` says when.

It writes public/assets/phone/<the path under public/assets>, a sound with .flac at its end, and the list
src/game/phone/phone-set.json with a checksum of every source. The game asks for
a phone file only if it is on that list (src/game/phone/phone-files.ts).
In a model only the pictures change: meshes, names, sockets, materials and
sampling stay as they are. A model without pictures (hair, outfits, far bodies)
has no phone file: there is nothing to make smaller. Clips are never opened.
"""
import hashlib
import io
import json
import struct
import sys
from pathlib import Path

import soundfile
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
ASSETS = ROOT / "public" / "assets"
OUT = ASSETS / "phone"
LIST = ROOT / "src" / "game" / "phone" / "phone-set.json"
WEBP = "EXT_texture_webp"

# What the game shows. By name, so nothing else (and no clip) is ever read.
MODELS = [
    "models/character/base/gt_m_body_noedge.glb",
    "models/character/base/gt_f_body_swat.glb",
    "weapons/gt_wpn_*.glb",
    "weapons/gt_opt_*.glb",
    "weapons/*/gt_wpn_*.glb",
    "weapons/melee/gt_melee_*.glb",
]
PICTURES = [
    "models/character/outfits/*.webp",
    "weapons/finishes/gt_fin_*.webp",
    "menu/hero-*.webp",
]
SOUNDS = [
    "audio/**/*.wav",
    "audio/**/*.ogg",
]
# In the folder of the phone files, but not made here (the picture behind the layout editor).
NOT_OURS = {OUT / "editor-range.webp"}
# Numbers per pixel, not a picture: kept exactly.
LOSSLESS = "weapons/finishes/"
QUALITY = 88
# Only looked at, and large.
PAGE_QUALITY = ("menu/", 78)
# A knife is on the graphics card twice in the menu, for its page and for play, and small in both: its relief and its
# roughness are a quarter of the width, or the Character page of a phone goes over its limit (scripts/phone/limits.cjs).
QUARTER = ("weapons/melee/", ("_normal", "_orm"))


def find(patterns):
    for pattern in patterns:
        found = sorted(ASSETS.glob(pattern))
        if not found:
            raise SystemExit(f"Nothing under public/assets matches {pattern}")
        yield from found


def half(data, lossless=False, part=2, quality=QUALITY):
    picture = Image.open(io.BytesIO(data))
    picture = picture.convert("RGBA" if picture.mode in ("RGBA", "LA", "P") else "RGB")
    # A box takes the mean of four pixels, which is what a map of distances wants; the others stay sharper with Lanczos.
    small = picture.resize((picture.width // part, picture.height // part), Image.BOX if lossless else Image.LANCZOS)
    out = io.BytesIO()
    small.save(out, "WEBP", method=6, **({"lossless": True} if lossless else {"quality": quality}))
    return out.getvalue()


def packed_sound(data):
    """The same sound sample for sample; what has more than 16 bits is rounded to them."""
    samples, rate = soundfile.read(io.BytesIO(data), dtype="int16", always_2d=True)
    out = io.BytesIO()
    soundfile.write(out, samples, rate, "PCM_16", format="FLAC", compression_level=1.0)
    return out.getvalue()


def make(name, data):
    if name.endswith((".wav", ".ogg")):
        return packed_sound(data)
    return small_model(data, name) if name.endswith(".glb") else half(data, name.startswith(LOSSLESS), quality=PAGE_QUALITY[1] if name.startswith(PAGE_QUALITY[0]) else QUALITY)


def target_of(name):
    return OUT / (name[:-4] + ".flac" if name.endswith((".wav", ".ogg")) else name)


def pad(data, with_byte=b"\0"):
    return data + with_byte * (-len(data) % 4)


def small_model(data, name):
    """The GLB with half-size pictures; None if it holds none."""
    length = struct.unpack_from("<I", data, 12)[0]
    model = json.loads(data[20:20 + length])
    buffer = data[20 + length + 8:]
    images = model.get("images", [])
    if not images:
        return None
    by_view = {image["bufferView"]: image for image in images}
    out = bytearray()
    for index, view in enumerate(model["bufferViews"]):
        start = view.get("byteOffset", 0)
        part = buffer[start:start + view["byteLength"]]
        if index in by_view:
            quarter = name.startswith(QUARTER[0]) and by_view[index].get("name", "").endswith(QUARTER[1])
            part = half(part, part=4 if quarter else 2)
            by_view[index]["mimeType"] = "image/webp"
        view["byteOffset"] = len(out)
        view["byteLength"] = len(part)
        out += pad(part)
    model["buffers"][0]["byteLength"] = len(out)
    # As the format wants it: a WebP picture is named by the extension.
    for texture in model["textures"]:
        if "source" in texture:
            texture.setdefault("extensions", {})[WEBP] = {"source": texture.pop("source")}
    for key in ("extensionsUsed", "extensionsRequired"):
        model[key] = sorted({*model.get(key, []), WEBP})
    text = pad(json.dumps(model, separators=(",", ":"), ensure_ascii=False).encode(), b" ")
    return (
        struct.pack("<III", 0x46546C67, 2, 28 + len(text) + len(out))
        + struct.pack("<II", len(text), 0x4E4F534A) + text
        + struct.pack("<II", len(out), 0x004E4942) + bytes(out)
    )


def main():
    check, everything = "--check" in sys.argv, "--all" in sys.argv
    known = json.loads(LIST.read_text("utf8")) if LIST.exists() else {}
    made, targets, stale, before, after = {}, set(), [], 0, 0
    for source in [*find(MODELS), *find(PICTURES), *find(SOUNDS)]:
        name = source.relative_to(ASSETS).as_posix()
        data = source.read_bytes()
        checksum = hashlib.sha256(data).hexdigest()[:10]
        target = target_of(name)
        made[name] = checksum
        targets.add(target)
        if everything or known.get(name) != checksum or not target.exists():
            stale.append(name)
            if not check:
                small = make(name, data)
                if small is None:
                    raise SystemExit(f"{name} holds no pictures")
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes(small)
                print(f"{name:58} {len(data) / 1e6:5.2f} -> {len(small) / 1e6:5.2f} MB")
        if target.exists():
            before += len(data)
            after += target.stat().st_size
    old = [path for path in OUT.rglob("*") if path.is_file() and path not in targets | NOT_OURS]
    if check:
        print("\n".join([*stale, *(f"no longer needed: phone/{path.relative_to(OUT).as_posix()}" for path in old)]) or "Up to date.")
        raise SystemExit(1 if stale or old else 0)
    for path in old:
        path.unlink()
    LIST.write_text(json.dumps(made, indent=2) + "\n", "utf8", newline="\n")
    print(f"{len(made)} files, {before / 1e6:.1f} -> {after / 1e6:.1f} MB")


main()
