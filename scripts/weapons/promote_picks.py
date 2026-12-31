"""Copy the guns and sounds picked on the review page, and the guns' optics, into the game.

Reads review/picks.json and the final 1K bake in review/assets/models/final/
(made by scripts/blender/make_review_guns.py, see its README), then writes:

  public/assets/weapons/gt_wpn_<gun>.glb      one model per gun
  public/assets/weapons/gt_opt_<optic>.glb    each optic a gun uses
  public/assets/audio/weapons/<gun>/          the picked cases, steam, bolt and so on (the shots there stay:
                                              scripts/audio/make_gun_shots.py makes them)
  public/assets/weapons/weapons.json          what the game loads for each gun

Run from the repo root:  python scripts/weapons/promote_picks.py [--dry-run]
"""

from __future__ import annotations

import argparse
import json
import shutil
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "audio"))
from source_list import write_part  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
PICKS = ROOT / "review" / "picks.json"
FINAL_MODELS = ROOT / "review" / "assets" / "models" / "final"
REVIEW_SOUNDS = ROOT / "review" / "assets" / "sounds"
OUT_WEAPONS = ROOT / "public" / "assets" / "weapons"
OUT_SOUNDS = ROOT / "public" / "assets" / "audio" / "weapons"

GUNS = [
    "forge", "wren", "anvil", "viper", "kestrel", "hornet", "lancer",
    "hush", "breach", "arc", "tally", "pike", "grinder",
]

# The optic a gun ships with and its magnification; the others aim with their irons.
OPTICS = {"viper": ("holo", 1), "forge": ("dot", 1), "tally": ("2x", 2), "pike": ("3x", 3), "kestrel": ("8x", 8)}

# Old review sets still have shots; the game's own are made by scripts/audio/make_gun_shots.py.
SKIP_SOUND_PREFIXES = ("far_", "shot_", "tail", "pump")
KEPT_SOUNDS = ("shot_1.wav", "shot_2.wav", "shot_3.wav", "tail.wav", "pump.wav", "reload.json", "info.json")
# The Breach's pump comes from there too: the recording of the review set, and the one in the game.
PUMP_SOURCES = ("Freesound 755495 by TotallyPhilip (CC0)", "Freesound 159710 by anthonychan0 (CC0)")


def fail(message: str) -> None:
    print(f"error: {message}", file=sys.stderr)
    sys.exit(1)


def with_own_pump(sources: list[str]) -> list[str]:
    old, own = PUMP_SOURCES
    return sorted({own if s == old else s for s in sources} | {own}, key=lambda s: int(s.split()[1]))


def sound_files(folder: Path) -> list[Path]:
    return sorted(
        f for f in folder.iterdir()
        if f.is_file() and not f.name.startswith(SKIP_SOUND_PREFIXES)
    )


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--dry-run", action="store_true", help="list what would be copied")
    args = parser.parse_args()

    picks = json.loads(PICKS.read_text(encoding="utf-8"))["guns"]
    missing = [g for g in GUNS if g not in picks]
    if missing:
        fail(f"no pick for {', '.join(missing)}")

    copies: list[tuple[Path, Path]] = []
    weapons: dict[str, dict] = {}
    optics_used: set[str] = set()

    for gun in GUNS:
        pick = picks[gun]
        model = FINAL_MODELS / f"gt_wpn_{gun}.glb"
        if not model.exists():
            fail(f"{model.relative_to(ROOT)} is missing; run the final bake first")
        copies.append((model, OUT_WEAPONS / model.name))

        optic, magnification = OPTICS.get(gun, (None, None))
        if optic:
            optics_used.add(optic)

        sound_dir = REVIEW_SOUNDS / gun / pick["sound"]
        info_path = sound_dir / "info.json"
        if not info_path.exists():
            fail(f"{info_path.relative_to(ROOT)} is missing")
        own_info = OUT_SOUNDS / gun / "info.json"
        info = json.loads((own_info if own_info.exists() else info_path).read_text(encoding="utf-8"))
        files = sound_files(sound_dir)
        for f in files:
            copies.append((f, OUT_SOUNDS / gun / f.name))

        weapons[gun] = {
            "model": f"/assets/weapons/gt_wpn_{gun}.glb",
            "optic": f"/assets/weapons/gt_opt_{optic}.glb" if optic else None,
            "opticMagnification": magnification,
            "sound": {
                "dir": f"/assets/audio/weapons/{gun}/",
                "name": info.get("name"),
                "review": f"{gun}/{pick['sound']}",
            },
            "review": {"model": pick["model"], "sound": pick["sound"]},
        }

    for optic in sorted(optics_used):
        source = FINAL_MODELS / f"gt_opt_{optic}.glb"
        if not source.exists():
            fail(f"{source.relative_to(ROOT)} is missing; run the final bake first")
        copies.append((source, OUT_WEAPONS / source.name))

    total = sum(src.stat().st_size for src, _ in copies)
    for src, dst in copies:
        print(f"{src.relative_to(ROOT)} -> {dst.relative_to(ROOT)}")
    print(f"{len(copies)} files, {total / 1e6:.1f} MB")
    if args.dry_run:
        return

    # Start from clean folders so a changed pick leaves no stale files behind,
    # but keep what other scripts wrote: the shots and their text in info.json, and reload.json.
    kept: dict[Path, bytes] = {}
    for folder in [OUT_SOUNDS / g for g in GUNS]:
        if folder.exists():
            for name in KEPT_SOUNDS:
                if (folder / name).exists():
                    kept[folder / name] = (folder / name).read_bytes()
            shutil.rmtree(folder)
    for path, data in kept.items():
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
    for old in OUT_WEAPONS.glob("gt_*.glb"):
        old.unlink()
    for src, dst in copies:
        dst.parent.mkdir(parents=True, exist_ok=True)
        # Cases and links are the same four files for all guns (scripts/audio/make_hit_sounds.py).
        if not src.name.startswith(("casing_", "link_")):
            shutil.copy2(src, dst)
        # When cases and steam are heard is not the sounds' business there (src/game/scene/runtime/gun-leavings.ts).
        if dst.name == "info.json" and REVIEW_SOUNDS in src.parents:
            info = json.loads(dst.read_text(encoding="utf-8"))
            if dst in kept:
                info = {**json.loads(kept[dst]), "extras": info.get("extras")}
            if "pump" in (info.get("extras") or {}):
                info["extras"]["sources"] = with_own_pump(info["extras"].get("sources", []))
            for key in ("casings", "links", "casingCascade", "casingDelayMs", "hissMinShots", "hissLongShots"):
                (info.get("extras") or {}).pop(key, None)
            dst.write_text(json.dumps(info, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    manifest = OUT_WEAPONS / "weapons.json"
    manifest.write_text(json.dumps(weapons, indent=2) + "\n", encoding="utf-8")
    print(f"wrote {manifest.relative_to(ROOT)}")
    write_sound_sources(picks)


def write_sound_sources(picks: dict) -> None:
    """List the Freesound recordings the cases, steam, bolts and so on are cut from."""
    lines = [
        "Listed by `scripts/weapons/promote_picks.py`, made by `scripts/audio/make_gun_extras.py` from the Freesound",
        "recordings below. Every one is CC0 1.0 (checked on each sound page), so no attribution is required; it is",
        "recorded anyway.",
        "",
        "| Gun | Recordings |",
        "| --- | --- |",
    ]
    for gun in GUNS:
        pick = picks[gun]
        info = json.loads((REVIEW_SOUNDS / gun / pick["sound"] / "info.json").read_text(encoding="utf-8"))
        sources = list((info.get("extras") or {}).get("sources", []))
        if "pump" in (info.get("extras") or {}):
            sources = with_own_pump(sources)
        ids = sorted({s for s in sources}, key=lambda s: int(s.split()[1]) if s.split()[1].isdigit() else 0)
        links = []
        for s in ids:
            parts = s.split()
            if len(parts) >= 4 and parts[0] == "Freesound" and parts[1].isdigit():
                links.append(f"[{parts[1]}](https://freesound.org/s/{parts[1]}/) {parts[3]}")
            else:
                links.append(s)
        lines.append(f"| {gun} | {', '.join(links)} |")
    write_part("Cases, belt links, steam, bolts, pump and cylinder", lines)


if __name__ == "__main__":
    main()
