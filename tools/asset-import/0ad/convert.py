"""Extract the pinned 0 A.D. Collada biped, clips and actor parts, then bake in Blender."""

import argparse
import hashlib
import json
import subprocess
import tempfile
import xml.etree.ElementTree as ET
from pathlib import Path

import numpy as np
from PIL import Image

import modern

HERE = Path(__file__).resolve().parent
OUT = HERE.parents[2] / "assets/packs/0ad"
CLIPS = {
    "rome": ["swordsman/idle_ready_shield_01", "swordsman/walk_ready_shield",
             "swordsman/attack_melee_shield_01", "death_a"],
    "athens": ["hoplite/idle_ready_01", "hoplite/walk_ready", "hoplite/attack_melee_01", "death_a"],
}
CLIPS["carthage"] = CLIPS["athens"]
CLIPS["medieval"] = CLIPS["rome"]
CLIPS["egyptian"] = ["swordsman/idle_ready_shield_02", "swordsman/walk_ready_shield",
                     "swordsman/attack_melee_shield_02", "death_a"]
CLIPS["hittite"] = ["spearman/idle_ready_shield", "spearman/walk_ready_shield",
                    "spearman/attack_melee_01", "death_a"]
CLIPS["han"] = CLIPS["rome"]
CLIPS["han_archer"] = ["archer/idle_ready", "archer/walk_ready", "archer/attack_ranged_hip", "death_a"]

for role in ("modern_light", "modern_heavy"):
    # The action clip uses the idle lower body with an authored arm pose.
    CLIPS[role] = ["crossbowman/idle_ready_01", "swordsman/walk_ready_2h",
                   "crossbowman/idle_ready_01", "death_a"]

# Actor selections. Each row is a rig socket, DAE path, skin path and triangle
# budget at the two decimated levels. Optional suffixes select child sockets.
KITS = {
    "rome": [
        ("body", "skeletal/new/m_armor_tunic_short", "skeletal/rome/chainmail_02_01.png", 240, 144),
        ("head", "props/new/dude_head", "props/head/hele_a.dds", 40, 16),
        ("helmet", "props/helmet/hele_attic_a", "props/helmet/hele_attic_01_bronze.png", 52, 12),
        ("shield", "props/shield/scutum_01_f", "props/shield/scutum_rome_09.png", 40, 8),
        ("weapon_R", "props/weapons/gladius_03", "props/prop_weap.dds", 28, 20),
        ("shield/boss", "props/shield/props/scutum_boss_b", "props/shield/scutum_rome_boss_01_iron.png", 16, 0),
    ],
    "athens": [
        ("body", "skeletal/new/m_armor_tunic_short", "skeletal/hele/cuirass_01_01.png", 240, 144),
        ("head", "props/new/head_beard_small", "props/head/hele_e.dds", 40, 16),
        ("helmet", "props/helmet/hele_corinthian_a", "props/helmet/hele_corinthian_01_type_a_bronze.png", 52, 12),
        ("shield_arm", "props/shield/aspis_01_front", "props/shield/aspis_athen_12.png", 44, 12),
        ("weapon_R", "props/spear_hoplite", "props/prop_weap.dds", 24, 16),
        ("helmet/crest", "props/helmet/props/hele_crest_a", "props/helmet/crest_01_bronze.png", 24, 0),
        ("helmet/crest", "props/helmet/props/hele_crest_hair_a", "props/helmet/old/hele_a3.dds", 28, 16),
    ],
    "carthage": [
        ("body", "skeletal/new/m_armor_tunic_long", "skeletal/cart/scale_01_01.png", 240, 144),
        ("head", "props/new/head_beard_small", "props/head/pers_face_a.png", 40, 16),
        ("helmet", "props/helmet/cart_helmet_a", "props/helmet/cart_helmet_01_bronze.png", 72, 16),
        ("shield_arm", "props/shield/aspis_01_front", "props/shield/aspis_cart_07.png", 44, 12),
        ("weapon_R", "props/spear_hoplite", "props/prop_weap.dds", 24, 16),
    ],
    "medieval": [
        ("body", "skeletal/new/m_tunic_long", "skeletal/norse/elite/chainmail1a.png", 240, 144),
        ("head", "props/new/dude_head", "props/head/celt_a.dds", 40, 16),
        ("helmet", "props/helmet/norse_helmet_a", "props/helmet/norse_helmet.png", 52, 16),
        ("shield", "props/shield/shield_norse_round_e", "props/shields/iron_swirl_04_white.png", 44, 16),
        ("weapon_R", "props/weap_norse_sword", "props/norse_sword.png", 40, 36),
        ("coif", "props/helmet/byza_coif_open_face", "props/helmet/chainmail.png", 40, 12),
    ],
    "egyptian": [
        ("body", "skeletal/new/m_tunic_short", "skeletal/egyptian_axemanrg.png", 260, 160),
        ("head", "props/new/dude_head", "props/head/egyptian_01.png", 40, 16),
        ("helmet", "props/helmets/egyptian_helmet_a", "props/helmet/egyptian_helmet_a.png", 45, 16),
        ("shield", "props/shields/egyptian_shield_b", "props/shield/egyptian_shield_b4.png", 22, 14),
        ("weapon_R", "props/weapons/egyptian_khopesh", "bronze_age_materials.png", 40, 24),
    ],
    "hittite": [
        ("body", "skeletal/new/m_dress_sleeves", "skeletal/pers/padded_01_07.png", 260, 160),
        ("head", "props/new/head_longhair", "props/head/hele_a.dds", 46, 20),
        ("helmet", "props/helmets/boar_tusk_helmet_02", "props/helmet/bronze_conical_01.png", 52, 24),
        ("shield", "props/shields/hitites_shield_01", "props/shield/hitites_rect_01_01.png", 24, 14),
        ("weapon_R", "props/spear_hoplite", "props/prop_weap.dds", 24, 16),
    ],
    "han": [
        ("body", "skeletal/new/m_armor_pants_tunic_long", "skeletal/han/lamellar_02_lacquered_01.png", 260, 160),
        ("head", "props/new/dude_head", "props/head/han_a.png", 40, 16),
        ("helmet", "props/helmet/han_heavy_helmet_b", "props/helmets/han_heavy_helmet_b.png", 82, 28),
        ("shield", "props/shield/han_02", "props/shield/han_03.dds", 52, 22),
        ("weapon_R", "props/weapons/sword/weap_han_sword_a", "props/prop_weap.dds", 48, 40),
    ],
    "han_archer": [
        ("body", "skeletal/new/m_tunic_long", "skeletal/han/lamellar_01_lacquered_03.png", 260, 160),
        ("head", "props/new/dude_head", "props/head/han_d.png", 40, 16),
        ("helmet", "props/helmet/han_ricehat", "props/helmets/han_ricehat.png", 46, 20),
        ("weapon_bow", "props/weapons/bow/weap_han_bow", "structural/rome_ballista.png", 68, 36),
        ("sheath_L", "props/quivers/han_quiver_hip", "props/maur_props_1.png", 30, 12),
    ],
    "modern_light": [
        ("body", "skeletal/new/m_pants", None, 264, 154),
        ("head", "props/new/dude_head", "props/head/african_01.dds", 42, 18),
    ],
    "modern_heavy": [
        ("body", "skeletal/new/m_armor_pants", None, 264, 154),
        ("head", "props/new/dude_head", "props/head/hele_a.dds", 42, 18),
    ],
}
# 4 px gutters. Roman shield gets the full height of two cells.
TILES = [(0, 0, 256, 256), (256, 256, 128, 128), (256, 0, 256, 256),
         (512, 0, 256, 512), (0, 256, 256, 256), (384, 256, 128, 128), (256, 384, 256, 128)]
SCALE = 0.42


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def fetch(folder, manifest_path):
    manifest = json.loads((OUT / manifest_path).read_text())
    repo = manifest["repository"].removeprefix("https://github.com/")
    files = {}
    for path, expected in manifest["sha256"].items():
        if Path(path).is_absolute() or ".." in Path(path).parts:
            raise ValueError(f"Invalid source path: {path}")
        dest = folder / path
        if not dest.exists():
            dest.parent.mkdir(parents=True, exist_ok=True)
            url = f"https://raw.githubusercontent.com/{repo}/{manifest['revision']}/{manifest['root']}{path}"
            with tempfile.TemporaryDirectory(dir=dest.parent) as scratch:
                candidate = Path(scratch) / "download"
                subprocess.run(["curl", "--fail", "--retry", "2", "--silent", "--show-error",
                                "--max-time", "60", url, "-o", candidate], check=True)
                if sha(candidate) != expected:
                    raise ValueError(f"Source hash mismatch for {path}")
                candidate.replace(dest)
        if sha(dest) != expected:
            raise ValueError(f"Source hash mismatch for {path}")
        if path != manifest.get("license", "LICENSE.txt"):
            files[path] = dest
    return files


def collada(path):
    root = ET.parse(path)
    for el in root.iter():
        el.tag = el.tag.split("}")[-1]
    assert root.findtext("asset/up_axis") == "Z_UP"
    return root


def values(el, dtype=float):
    return np.fromstring(el.text, dtype=dtype, sep=" ")


def matrix(node):
    # Some older Aristeia props mix parent inverse matrices and TRS.
    # Compose in Collada document order, including scales below the root.
    result = np.eye(4)
    for el in node:
        transform = np.eye(4)
        if el.tag == "matrix":
            transform = values(el).reshape(4, 4)
        elif el.tag == "translate":
            transform[:3, 3] = values(el)
        elif el.tag == "scale":
            transform = np.diag([*values(el), 1])
        elif el.tag == "rotate":
            x, y, z, degrees = values(el)
            angle = np.deg2rad(degrees)
            axis = np.array([[0, -z, y], [z, 0, -x], [-y, x, 0]])
            transform[:3, :3] += np.sin(angle) * axis + (1 - np.cos(angle)) * (axis @ axis)
        else:
            continue
        result = result @ transform
    return result


def motion(path, loop, armature="Biped"):
    # Animations are sampled local joint matrices, no IK solver required.
    root = collada(path)
    tracks = {}
    for channel in root.findall(".//animation/channel/.."):
        name, kind = channel.find("channel").get("target").split("/")
        if kind != "transform":
            continue
        times, transforms = (values(a) for a in channel.findall("source/float_array"))
        keys = np.linspace(0, len(times) - 1, 8, endpoint=not loop).round().astype(int)
        tracks[name] = transforms.reshape(-1, 4, 4)[keys]

    pose = {}

    def visit(node, parent):
        local = tracks.get(node.get("id"), matrix(node))
        pose[node.get("name")] = parent @ local
        for child in node.findall("node"):
            visit(child, pose[node.get("name")])

    visit(root.find(f".//visual_scene/node[@name='{armature}']"), np.broadcast_to(np.eye(4), (8, 4, 4)))
    return pose


def geometry(root):
    mesh = root.find("library_geometries/geometry/mesh")
    src = {s.get("id"): values(s.find("float_array")) for s in mesh.findall("source")}
    polygons = mesh.find("triangles")
    if polygons is None:
        polygons = mesh.find("polylist")
    stride = 1 + max(int(i.get("offset")) for i in polygons.findall("input"))
    data = values(polygons.find("p"), int).reshape(-1, stride)
    if polygons.tag == "polylist":
        # Split the convex Egyptian prop quads without losing corner UVs.
        counts = values(polygons.find("vcount"), int)
        assert np.all((counts == 3) | (counts == 4)) and sum(counts) == len(data)
        starts = np.cumsum(counts) - counts
        data = data[[i for start, n in zip(starts, counts)
                     for j in range(1, n - 1) for i in (start, start + j, start + j + 1)]]
    uv = polygons.find("input[@semantic='TEXCOORD']")
    corners = src[uv.get("source")[1:]].reshape(-1, 2)[data[:, int(uv.get("offset"))]]
    pos = src[mesh.find("vertices/input[@semantic='POSITION']").get("source")[1:]].reshape(-1, 3)
    faces = data[:, int(polygons.find("input[@semantic='VERTEX']").get("offset"))].reshape(-1, 3)
    return np.column_stack((pos, np.ones(len(pos)))), faces, corners


def inverse_bind(skin):
    joints = skin.find("source/Name_array").text.split()
    inverse = values(skin.find("source/float_array")).reshape(-1, 4, 4)
    return dict(zip(joints, inverse, strict=True))


def skin_body(root, pos, rig):
    skin = root.find(".//skin")
    joints = inverse_bind(skin)
    weights = values(skin.findall("source/float_array")[1])
    inverse = np.stack(list(joints.values())) @ values(skin.find("bind_shape_matrix")).reshape(4, 4)
    bind = np.stack([rig[j] for j in joints], axis=1) @ inverse
    # Expand only once, offline. Preserve all source influences including small ones.
    influences = np.zeros((len(pos), len(joints)))
    ids, weight_index = values(skin.find("vertex_weights/v"), int).reshape(-1, 2).T
    counts = values(skin.find("vertex_weights/vcount"), int)
    influences[np.repeat(np.arange(len(pos)), counts), ids] = weights[weight_index]
    influences /= influences.sum(axis=1, keepdims=True)
    return np.einsum("vj,fjxy,vy->fvx", influences, bind, pos, optimize=True)


def archer_prop(files, root, pos, rig):
    # The Han prop has its own four-joint armature. The clip and mesh
    # use different aliases in the 0 A.D. bow and Han skeleton definitions.
    ready, active = [motion(files[f"animation/mechanical/weap_bow_{phase}.dae"], True, "Bow_Armature")
                     for phase in ("ready", "attack")]
    aliases = {"string": "Bow_String", "base": "Bow_Root",
               "topBranch": "Bow_Branch_Top", "botBranch": "Bow_Branch_Bot"}
    local = {key: np.concatenate([ready[joint], ready[joint], active[joint], ready[joint]])
             for key, joint in aliases.items()}
    return skin_body(root, pos, {key: rig["prop-weapon_bow"] @ pose for key, pose in local.items()})


def settle(frames):
    """Release a carried prop whose hand motion would take it through the floor."""
    depth = frames[24:, :, 1].min(axis=1)
    if depth.min() > -0.10:
        return
    start = 24 + int(np.argmax(depth < -0.01))
    origin = frames[start].mean(axis=0)
    local = frames[start] - origin
    _, spread, axes = np.linalg.svd(local, full_matrices=False)
    up = np.array([0., 1., 0.])
    # Rest broad props on their large face and narrow props along their
    # length. Retain the original heading and rigid shape for all frames.
    normal = axes[2] if spread[0] < 5 * spread[1] else up - axes[0] * axes[0, 1]
    if np.linalg.norm(normal) < 1e-7:
        normal = axes[2]
    normal = normal / np.linalg.norm(normal) * (1 if normal[1] >= 0 else -1)
    axis = np.cross(normal, up)
    if np.linalg.norm(axis) < 1e-7:
        return
    x, y, z = axis / np.linalg.norm(axis)
    skew = np.array([[0, -z, y], [z, 0, -x], [-y, x, 0]])
    for idx in range(start, len(frames)):
        angle = np.arccos(np.clip(normal[1], 0, 1)) * min(1., (idx - start) / 2)
        transform = np.eye(3) + np.sin(angle) * skew + (1 - np.cos(angle)) * (skew @ skew)
        frames[idx] = local @ transform.T + origin
        frames[idx, :, 1] -= frames[idx, :, 1].min()


def extract(files, name, work):
    clips = [motion(files[f"animation/biped/infantry/{clip}.dae"], idx < 3)
             for idx, clip in enumerate(CLIPS[name])]
    rig = {key: np.concatenate([clip[key] for clip in clips])
           for key in set.intersection(*(set(clip) for clip in clips))}
    modern_kit = name.startswith("modern_")
    heavy = name == "modern_heavy"
    if modern_kit:
        modern.gesture(rig, SCALE, heavy)
    parts = {}
    atlas = Image.new("RGBA", (768, 512))
    attachments = {}
    for idx, (socket, path, texture, mid, far) in enumerate(KITS[name]):
        root = collada(files[f"meshes/{path}.dae"])
        pos, faces, uv = geometry(root)
        skinned = root.find(".//skin") is not None
        if socket == "weapon_bow":
            frames = archer_prop(files, root, pos, rig)
        elif skinned:
            frames = skin_body(root, pos, rig)
        else:
            node = root.find(".//visual_scene/node/instance_geometry/..")
            parent = attachments[socket] if "/" in socket else rig["prop-" + socket]
            transform = parent @ matrix(node)
            for prop in node.findall("node"):
                attachments[socket + "/" + prop.get("name")[5:]] = transform @ matrix(prop)
            frames = (transform @ pos.T).transpose(0, 2, 1)
        # 0 A.D. uses a shared scene scale regardless of old Collada exporter units.
        # Preserve right-handed winding, change Z-up, -Y forward to +Y up, +Z forward.
        frames = frames[:, :, [0, 2, 1]] * np.array([SCALE, SCALE, -SCALE])
        assert np.isfinite(frames).all()
        x, y, w, h = TILES[idx]
        if texture is None:
            image, uv = modern.fatigues(pos[:, :3] * SCALE, faces, uv, heavy)
            inverse = inverse_bind(root.find(".//skin"))
        else:
            image = Image.open(files[f"textures/skins/{texture}"]).convert("RGBA")
        if not socket.startswith(("body", "shield", "helmet")):
            image.putalpha(255)
        # Alpha is a player-color mask, not coverage. Premultiplied RGBA
        # resampling turns the brightest, fully team-tinted texels black.
        image = Image.merge("RGBA", [ch.resize((w - 8, h - 8), Image.Resampling.LANCZOS)
                                     for ch in image.split()])
        tile = np.pad(np.asarray(image), ((4, 4), (4, 4), (0, 0)), mode="edge")
        atlas.paste(Image.fromarray(tile), (x, y))
        uv[:, 1] = 1 - uv[:, 1]
        uv = (np.clip(uv, 0, 1) * [w - 8, h - 8] + [x + 4, y + 4]) / atlas.size
        parts[str(idx)] = (frames, faces, uv, [len(faces), mid, far], skinned)
    if modern_kit:
        modern.uniform(parts, atlas, rig, inverse, SCALE, heavy)
    # Keep the lower sole in contact and move the whole actor as a unit.
    floor = parts["0"][0][:, :, 1].min(axis=1)
    for frames, *_ in parts.values():
        frames[:, :, 1] -= floor[:, None]
    for idx, (socket, *_) in enumerate(KITS[name]):
        if socket in ("weapon_bow", "weapon_R", "shield_arm", "sheath_L"):
            settle(parts[str(idx)][0])
    atlas.save(work / f"{name}.png")
    np.savez(work / f"{name}.npz", **{f"{k}_{i}": v for k, row in parts.items() for i, v in enumerate(row)})


if __name__ == "__main__":
    args = argparse.ArgumentParser()
    args.add_argument("cache", type=Path)
    folder = args.parse_args().cache
    files = fetch(folder, "sources.json")
    for pack in ("millennium", "aristeia"):
        mod = fetch(folder / pack, f"{pack}/sources.json")
        if files.keys() & mod.keys():
            raise ValueError(f"Ambiguous asset path in {pack}")
        files.update(mod)
    with tempfile.TemporaryDirectory() as tmp:
        for model in KITS:
            extract(files, model, Path(tmp))
        subprocess.run(["blender", "--background", "--factory-startup", "--threads", "1",
                        "--python-exit-code", "1", "--python", HERE / "bake.py", "--", tmp, OUT], check=True)
