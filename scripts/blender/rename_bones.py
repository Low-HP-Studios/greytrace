"""Rename a character armature's bones to the Mixamo-compatible names Greytrace uses.

Run inside Blender 4.x.

  From the Text Editor: open this file, select the armature (or leave a single
  armature in the scene), press Run Script. It renames in place and prints a report.

  From a terminal:
    blender character.blend --background --python scripts/blender/rename_bones.py -- \
        --armature Armature --save
    Options (after the bare `--`):
      --armature NAME   armature object to rename (default: active, else the only one)
      --dry-run         print what would change, rename nothing
      --map FILE.json   extra {"source_name": "MixamoName"} pairs, applied first
      --save            save the .blend after renaming (background mode only)

Supported source rigs:
  - MPFB2 "Game engine" skeleton (Unreal-style names: pelvis, spine_01, upperarm_l ...)
  - AdvancedSkeleton rigs (Root_M, Hip_L, Shoulder_R ...), e.g. the NoEdge male base
  - Rigify deform bones (DEF-spine, DEF-upper_arm.L ...), e.g. the NoEdge .blend
  - Character Creator rigs (CC_Base_Hip, CC_Base_L_Upperarm ...), e.g. SWAT Soldier
    (for these two, run clean_rig.py instead: it also strips control and twist bones)
  - Rigs already using Mixamo names, with or without the "mixamorig:" prefix
Anything else: pass --map, or the report lists the bones it could not map.

Renaming through bone.name also renames the matching vertex groups on meshes that
use the armature, so body and clothing stay skinned.
"""

import json
import re
import sys

import bpy

# Target names, no prefix. The game strips "mixamorig:" anyway, and plain names
# survive glTF export without the colon.
REQUIRED = [
    "Hips", "Spine", "Spine1", "Spine2", "Neck", "Head",
    "LeftShoulder", "LeftArm", "LeftForeArm", "LeftHand",
    "RightShoulder", "RightArm", "RightForeArm", "RightHand",
    "LeftUpLeg", "LeftLeg", "LeftFoot", "LeftToeBase",
    "RightUpLeg", "RightLeg", "RightFoot", "RightToeBase",
]

FINGERS = {"thumb": "Thumb", "index": "Index", "middle": "Middle", "ring": "Ring", "pinky": "Pinky"}


def _game_engine_map():
    """Unreal-style names used by MPFB2's game engine skeleton -> Mixamo names."""
    m = {
        "pelvis": "Hips",
        "spine_01": "Spine",
        "spine_02": "Spine1",
        "spine_03": "Spine2",
        "neck_01": "Neck",
        "head": "Head",
    }
    for side, full in (("l", "Left"), ("r", "Right")):
        m.update({
            f"clavicle_{side}": f"{full}Shoulder",
            f"upperarm_{side}": f"{full}Arm",
            f"lowerarm_{side}": f"{full}ForeArm",
            f"hand_{side}": f"{full}Hand",
            f"thigh_{side}": f"{full}UpLeg",
            f"calf_{side}": f"{full}Leg",
            f"foot_{side}": f"{full}Foot",
            f"ball_{side}": f"{full}ToeBase",
        })
        for src, dst in FINGERS.items():
            for i in (1, 2, 3):
                m[f"{src}_0{i}_{side}"] = f"{full}Hand{dst}{i}"
    return m


def _advanced_skeleton_map():
    """AdvancedSkeleton (Maya) names, used by rigs like the NoEdge character.

    Best guess from AdvancedSkeleton's defaults; confirm with --dry-run, since spine
    counts vary per rig. Prefer the pack's Unreal-skeleton version when it has one.
    """
    m = {
        "root_m": "Hips",
        "spine1_m": "Spine",
        "spine2_m": "Spine1",
        "chest_m": "Spine2",
        "neck_m": "Neck",
        "head_m": "Head",
    }
    for side, full in (("l", "Left"), ("r", "Right")):
        m.update({
            f"scapula_{side}": f"{full}Shoulder",
            f"shoulder_{side}": f"{full}Arm",
            f"elbow_{side}": f"{full}ForeArm",
            f"wrist_{side}": f"{full}Hand",
            f"hip_{side}": f"{full}UpLeg",
            f"knee_{side}": f"{full}Leg",
            f"ankle_{side}": f"{full}Foot",
            f"toes_{side}": f"{full}ToeBase",
        })
        for src, dst in FINGERS.items():
            for i in (1, 2, 3):
                m[f"{src}finger{i}_{side}"] = f"{full}Hand{dst}{i}"
    return m


def _rigify_map():
    """Blender Rigify deform bones (DEF-spine, DEF-upper_arm.L ...), e.g. the NoEdge .blend.

    Only the first segment of each chain maps; DEF-upper_arm.L.001 and other twist
    segments, spine.005 and face bones are merged into their parent by clean_rig.py.
    """
    m = {
        "spine": "Hips",
        "spine.001": "Spine",
        "spine.002": "Spine1",
        "spine.003": "Spine2",
        "spine.004": "Neck",
        "spine.006": "Head",
    }
    for side, full in (("l", "Left"), ("r", "Right")):
        m.update({
            f"shoulder_{side}": f"{full}Shoulder",
            f"upper_arm_{side}": f"{full}Arm",
            f"forearm_{side}": f"{full}ForeArm",
            f"hand_{side}": f"{full}Hand",
            f"thigh_{side}": f"{full}UpLeg",
            f"shin_{side}": f"{full}Leg",
            f"foot_{side}": f"{full}Foot",
            f"toe_{side}": f"{full}ToeBase",
        })
        for src, dst in FINGERS.items():
            for i in (1, 2, 3):
                key = f"thumb.0{i}_{side}" if src == "thumb" else f"f_{src}.0{i}_{side}"
                m[key] = f"{full}Hand{dst}{i}"
    return m


def _character_creator_map():
    """Reallusion Character Creator rigs (CC_Base_Hip, CC_Base_L_Upperarm ...), e.g. SWAT Soldier.

    Keys are what _key() makes of them: "CC_Base_L_Upperarm" -> "upperarm_l".
    Pelvis, Waist twist, NeckTwist02, twist and share bones merge into parents (clean_rig.py).
    """
    m = {
        "hip": "Hips",
        "waist": "Spine",
        "spine01": "Spine1",
        "spine02": "Spine2",
        "necktwist01": "Neck",
        "head": "Head",
    }
    for side, full in (("l", "Left"), ("r", "Right")):
        m.update({
            f"clavicle_{side}": f"{full}Shoulder",
            f"upperarm_{side}": f"{full}Arm",
            f"forearm_{side}": f"{full}ForeArm",
            f"hand_{side}": f"{full}Hand",
            f"thigh_{side}": f"{full}UpLeg",
            f"calf_{side}": f"{full}Leg",
            f"foot_{side}": f"{full}Foot",
            f"toebase_{side}": f"{full}ToeBase",
        })
        for src, dst in {**FINGERS, "mid": "Middle"}.items():
            if src == "middle":
                continue
            for i in (1, 2, 3):
                m[f"{src}{i}_{side}"] = f"{full}Hand{dst}{i}"
    return m


MAPS = {
    "default": {**_advanced_skeleton_map(), **_game_engine_map()},
    "rigify": _rigify_map(),
    "cc": _character_creator_map(),
}
GAME_ENGINE_MAP = MAPS["default"]


def detect_flavor(bone_names):
    """Which naming scheme a rig uses: "rigify", "cc" (Character Creator) or "default"."""
    names = list(bone_names)
    if any(n.startswith("DEF-") for n in names):
        return "rigify"
    if any(n.startswith("CC_Base_") for n in names):
        return "cc"
    return "default"


def _key(name):
    """Normalize a bone name for lookup: drop prefixes, unify side suffixes, lowercase."""
    name = re.sub(r"^(mixamorig[:_]|DEF-|ORG-|MCH-)", "", name)
    cc = re.match(r"^CC_Base_(?:([LR])_)?(.+)$", name)
    if cc:  # CC_Base_L_Upperarm -> Upperarm_l
        name = cc.group(2) + (f"_{cc.group(1).lower()}" if cc.group(1) else "")
    name = re.sub(r"[.\-_ ]?([LR])$", lambda m: "_" + m.group(1).lower(), name)
    return name.lower()


def resolve_target(name, extra_map, flavor="default"):
    if name in extra_map:
        return extra_map[name]
    stripped = re.sub(r"^mixamorig[:_]", "", name)
    if stripped != name and stripped and stripped[0].isupper():
        return stripped  # already Mixamo, just drop the prefix
    if name in REQUIRED or re.fullmatch(r"(Left|Right)Hand(Thumb|Index|Middle|Ring|Pinky)[1-4]", name):
        return name  # already correct
    if flavor == "rigify" and not name.startswith("DEF-"):
        return None  # ORG-/MCH-/control bones share names with DEF- bones; only DEF- deform
    return MAPS[flavor].get(_key(name))


def find_armature(name):
    if name:
        obj = bpy.data.objects.get(name)
        if not obj or obj.type != "ARMATURE":
            raise SystemExit(f"[rename_bones] No armature object named {name!r}")
        return obj
    active = bpy.context.view_layer.objects.active if bpy.context.view_layer else None
    if active and active.type == "ARMATURE":
        return active
    armatures = [o for o in bpy.data.objects if o.type == "ARMATURE"]
    if len(armatures) == 1:
        return armatures[0]
    raise SystemExit(
        f"[rename_bones] Found {len(armatures)} armatures. Select one or pass --armature NAME."
    )


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    opts = {"armature": None, "dry_run": False, "map": None, "save": False}
    i = 0
    while i < len(argv):
        arg = argv[i]
        if arg == "--armature":
            opts["armature"] = argv[i + 1]
            i += 1
        elif arg == "--map":
            opts["map"] = argv[i + 1]
            i += 1
        elif arg == "--dry-run":
            opts["dry_run"] = True
        elif arg == "--save":
            opts["save"] = True
        else:
            raise SystemExit(f"[rename_bones] Unknown option {arg!r}")
        i += 1
    return opts


def rename_armature(arm, extra_map=None, dry_run=False):
    """Rename arm's bones in place and print a report. Returns the missing required bones.

    Other scripts (make_mpfb_base.py) import this; main() is the command-line wrapper.
    """
    extra_map = extra_map or {}
    # Edit-mode changes live in edit_bones until you leave edit mode; rename in object mode.
    active = bpy.context.view_layer.objects.active if bpy.context.view_layer else None
    if active and active.mode != "OBJECT":
        bpy.ops.object.mode_set(mode="OBJECT")
    bones = arm.data.bones
    flavor = detect_flavor(b.name for b in bones)
    plan = []
    unmapped = []
    for bone in bones:
        target = resolve_target(bone.name, extra_map, flavor)
        if target is None:
            unmapped.append(bone.name)
        elif target != bone.name:
            plan.append((bone.name, target))

    # Two bones must never land on the same name.
    targets = [t for _, t in plan] + [b.name for b in bones if b.name not in dict(plan)]
    dupes = sorted({t for t in targets if targets.count(t) > 1})
    if dupes:
        raise SystemExit(f"[rename_bones] These names would collide: {', '.join(dupes)}. Fix the map.")

    print(f"[rename_bones] Armature: {arm.name} ({len(bones)} bones)")
    for src, dst in plan:
        print(f"  {src:28s} -> {dst}")

    if not dry_run:
        # Rename to temporary names first so swaps (a -> b, b -> a) can't clash.
        for i, (src, _) in enumerate(plan):
            bones[src].name = f"__gt_tmp_{i}"
        for i, (_, dst) in enumerate(plan):
            bones[f"__gt_tmp_{i}"].name = dst

    final_names = {dst for _, dst in plan} | {b.name for b in bones}
    missing = [n for n in REQUIRED if n not in final_names]

    print(f"[rename_bones] {'Would rename' if dry_run else 'Renamed'} {len(plan)} bones.")
    if unmapped:
        print(f"[rename_bones] Left as is ({len(unmapped)}): {', '.join(unmapped)}")
        print("  Twist, root and face bones can stay. Add a --map entry for anything the game needs.")
    if missing:
        print(f"[rename_bones] MISSING required bones: {', '.join(missing)}")
        print("  Animations will not drive these. Add them to a --map file and run again.")
    else:
        print("[rename_bones] All required bones present.")
    return missing


def main():
    opts = parse_args()
    extra_map = {}
    if opts["map"]:
        with open(opts["map"], encoding="utf-8") as f:
            extra_map = json.load(f)

    arm = find_armature(opts["armature"])
    missing = rename_armature(arm, extra_map, opts["dry_run"])

    if opts["save"] and not opts["dry_run"] and bpy.app.background:
        bpy.ops.wm.save_mainfile()
        print(f"[rename_bones] Saved {bpy.data.filepath}")

    if missing and bpy.app.background:
        sys.exit(1)


if __name__ == "__main__":
    main()
