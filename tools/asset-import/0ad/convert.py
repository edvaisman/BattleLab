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

HERE = Path(__file__).resolve().parent
OUT = HERE.parents[2] / "assets/packs/0ad"
CLIPS = {
    "rome": ["swordsman/idle_ready_shield_01", "swordsman/walk_ready_shield",
             "swordsman/attack_melee_shield_01", "death_a"],
    "athens": ["hoplite/idle_ready_01", "hoplite/walk_ready", "hoplite/attack_melee_01", "death_a"],
}
CLIPS["carthage"] = CLIPS["athens"]
CLIPS["medieval"] = CLIPS["rome"]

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
    el = node.find("matrix")
    return values(el).reshape(4, 4) if el is not None else np.eye(4)


def motion(path, loop):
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

    visit(root.find(".//visual_scene/node[@name='Biped']"), np.broadcast_to(np.eye(4), (8, 4, 4)))
    return pose


def geometry(root):
    mesh = root.find("library_geometries/geometry/mesh")
    src = {s.get("id"): values(s.find("float_array")) for s in mesh.findall("source")}
    polygons = mesh.find("triangles")
    if polygons is None:
        polygons = mesh.find("polylist")
        assert np.all(values(polygons.find("vcount")) == 3)
    stride = 1 + max(int(i.get("offset")) for i in polygons.findall("input"))
    data = values(polygons.find("p"), int).reshape(-1, stride)
    uv = polygons.find("input[@semantic='TEXCOORD']")
    corners = src[uv.get("source")[1:]].reshape(-1, 2)[data[:, int(uv.get("offset"))]]
    pos = src[mesh.find("vertices/input[@semantic='POSITION']").get("source")[1:]].reshape(-1, 3)
    faces = data[:, int(polygons.find("input[@semantic='VERTEX']").get("offset"))].reshape(-1, 3)
    return np.column_stack((pos, np.ones(len(pos)))), faces, corners


def skin_body(root, pos, rig):
    skin = root.find(".//skin")
    joints = skin.find("source/Name_array").text.split()
    inverse, weights = (values(a) for a in skin.findall("source/float_array"))
    inverse = inverse.reshape(-1, 4, 4) @ values(skin.find("bind_shape_matrix")).reshape(4, 4)
    bind = np.stack([rig[j] for j in joints], axis=1) @ inverse
    # Expand only once, offline. Preserve all source influences including small ones.
    influences = np.zeros((len(pos), len(joints)))
    ids, weight_index = values(skin.find("vertex_weights/v"), int).reshape(-1, 2).T
    counts = values(skin.find("vertex_weights/vcount"), int)
    influences[np.repeat(np.arange(len(pos)), counts), ids] = weights[weight_index]
    influences /= influences.sum(axis=1, keepdims=True)
    return np.einsum("vj,fjxy,vy->fvx", influences, bind, pos, optimize=True)


def extract(files, name, work):
    clips = [motion(files[f"animation/biped/infantry/{clip}.dae"], idx < 3)
             for idx, clip in enumerate(CLIPS[name])]
    rig = {key: np.concatenate([clip[key] for clip in clips])
           for key in set.intersection(*(set(clip) for clip in clips))}
    parts = {}
    atlas = Image.new("RGBA", (768, 512))
    attachments = {}
    for idx, (socket, path, texture, mid, far) in enumerate(KITS[name]):
        root = collada(files[f"meshes/{path}.dae"])
        pos, faces, uv = geometry(root)
        skinned = root.find(".//skin") is not None
        if skinned:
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
        image = Image.open(files[f"textures/skins/{texture}"]).convert("RGBA")
        if not socket.startswith(("body", "shield", "helmet")):
            image.putalpha(255)
        image = image.resize((w - 8, h - 8), Image.Resampling.LANCZOS)
        tile = np.pad(np.asarray(image), ((4, 4), (4, 4), (0, 0)), mode="edge")
        atlas.paste(Image.fromarray(tile), (x, y))
        uv[:, 1] = 1 - uv[:, 1]
        uv = (np.clip(uv, 0, 1) * [w - 8, h - 8] + [x + 4, y + 4]) / atlas.size
        parts[str(idx)] = (frames, faces, uv, [len(faces), mid, far], skinned)
    # Keep the lower sole in contact and move the whole actor as a unit.
    floor = parts["0"][0][:, :, 1].min(axis=1)
    for frames, *_ in parts.values():
        frames[:, :, 1] -= floor[:, None]
    atlas.save(work / f"{name}.png")
    np.savez(work / f"{name}.npz", **{f"{k}_{i}": v for k, row in parts.items() for i, v in enumerate(row)})


if __name__ == "__main__":
    args = argparse.ArgumentParser()
    args.add_argument("cache", type=Path)
    folder = args.parse_args().cache
    files = fetch(folder, "sources.json")
    mod = fetch(folder / "millennium", "millennium/sources.json")
    if files.keys() & mod.keys():
        raise ValueError("Ambiguous asset path")
    files.update(mod)
    with tempfile.TemporaryDirectory() as tmp:
        for model in KITS:
            extract(files, model, Path(tmp))
        subprocess.run(["blender", "--background", "--factory-startup", "--threads", "1",
                        "--python-exit-code", "1", "--python", HERE / "bake.py", "--", tmp, OUT], check=True)
