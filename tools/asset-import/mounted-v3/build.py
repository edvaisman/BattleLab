#!/usr/bin/env python3
"""Reproducible glTF 2.0 converter for the BattleLab V3 portable mounted pack.

Converts pinned 0 A.D. CC-BY-SA-3.0 Collada horse/rider rigs, meshes, textures
and animations plus original BattleLab fictional unarmed riding garments into
self-contained, rigged glTF 2.0 GLB assets with 3 geometry LOD tiers and a
machine-readable manifest.

Converter code license: MIT (BattleLab repository).
Generated pack outputs in assets/packs/mounted-v3/: CC-BY-SA-3.0.
"""

from __future__ import annotations

import argparse
import hashlib
import io
import json
import platform
import struct
import subprocess
import sys
import tempfile
import xml.etree.ElementTree as ET
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image

import garments
import simplify

HERE = Path(__file__).resolve().parent
REPO_ROOT = HERE.parents[2]
DEFAULT_OUT = REPO_ROOT / "assets/packs/mounted-v3"

SCALE = 0.42  # Metres per 0 A.D. scene unit (matches V2.1 infantry scale)
# Proper rotation Rx(-90 deg) + uniform scale: Z-up, -Y forward -> Y-up, +Z forward
R_CONV = np.array(
    [
        [1.0, 0.0, 0.0, 0.0],
        [0.0, 0.0, 1.0, 0.0],
        [0.0, -1.0, 0.0, 0.0],
        [0.0, 0.0, 0.0, 1.0],
    ],
    dtype=np.float64,
)
M_CONV = np.diag([SCALE, SCALE, SCALE, 1.0]) @ R_CONV
M_CONV_INV = np.linalg.inv(M_CONV)

ATLAS_SIZE = (768, 512)
HAIR_SIZE = (256, 128)
SADDLE_SEAT_OFFSET_Y = 0.025  # Metres from saddle cloth surface (saddle_seat) to rider pelvis center (rider_root)

# Source clip timing specification: (horse_dae, rider_dae, n_keys, duration_sec, loop)
CLIPS_SPEC = {
    "idle": (
        "animation/quadraped/horse_idle_01.dae",
        "animation/biped/rider/cavalry/generic/idle_relax_01.dae",
        31,
        2.00,
        True,
    ),
    "walk": (
        "animation/quadraped/horse_walk.dae",
        "animation/biped/rider/cavalry/generic/walk_relax.dae",
        33,
        1.60,
        True,
    ),
    "trot": (
        "animation/quadraped/horse_trot.dae",
        "animation/biped/rider/cavalry/generic/trot_relax.dae",
        21,
        0.68,
        True,
    ),
    "gallop": (
        "animation/quadraped/horse_gallop.dae",
        "animation/biped/rider/cavalry/generic/gallop_relax.dae",
        21,
        0.52,
        True,
    ),
}

# Variant art selections (fictional, unarmed, non-historical).
VARIANTS = {
    "outrider": {
        "displayName": "Fictional Light Outrider (Unarmed)",
        "primarySource": "meshes/skeletal/horse_lusitano.dae",
        "horseMesh": "meshes/skeletal/horse_lusitano.dae",
        "horseTexture": "textures/skins/skeletal/horse_bay_01.png",
        "hairTexture": "textures/skins/props/horse/hair_black.png",
        "blanketMesh": "meshes/props/horse/blanket_short.dae",
        "blanketTexture": "textures/skins/props/horse/blanket_cloth.png",
        "chestBandMesh": None,
        "chestBandTexture": None,
        "riderBodyMesh": "meshes/skeletal/new/m_pants.dae",
        "riderHeadTexture": "textures/skins/props/head/hele_a.dds",
        "lodBudgets": {
            # (LOD1 target tris, LOD2 target tris) per part
            "horse_body": (720, 360),
            "horse_tack": (175, 115),
            "horse_hair": (110, 56),
            "rider_body": (420, 190),
            "rider_gear": (165, 90),
        },
    },
    "warden": {
        "displayName": "Fictional Cloaked Warden (Unarmed)",
        "primarySource": "meshes/skeletal/new/m_tunic_long.dae",
        "horseMesh": "meshes/skeletal/horse_lusitano.dae",
        "horseTexture": "textures/skins/skeletal/horse_gray.png",
        "hairTexture": "textures/skins/props/horse/hair_gray.png",
        "blanketMesh": "meshes/props/horse/blanket_full_back.dae",
        "blanketTexture": "textures/skins/props/horse/blanket_cloth_01.png",
        "chestBandMesh": "meshes/props/horse/chest_colorband_01.dae",
        "chestBandTexture": "textures/skins/props/horse/peytral_bronze.png",
        "riderBodyMesh": "meshes/skeletal/new/m_tunic_long.dae",
        "riderHeadTexture": "textures/skins/props/head/celt_a.dds",
        "lodBudgets": {
            "horse_body": (720, 360),
            "horse_tack": (295, 175),
            "horse_hair": (110, 56),
            "rider_body": (450, 200),
            "rider_gear": (320, 155),
        },
    },
}

# Anatomical horse leg chains for stance foot-lock IK.
HORSE_LEGS = {
    "hoof_fl": {
        "hoof_bone": "Horse_Hoof_L",
        "chain": ["Horse_upperarm_L", "Horse_Arm_L", "Horse_Forearm_L", "Horse_Hand_L"],
    },
    "hoof_fr": {
        "hoof_bone": "Horse_Hoof_R",
        "chain": ["Horse_upperarm_R", "Horse_Arm_R", "Horse_Forearm_R", "Horse_Hand_R"],
    },
    "hoof_bl": {
        "hoof_bone": "Horse_Hoof_back_L",
        "chain": ["Horse_Thigh_L", "Horse_Leg_L", "Horse_Shin_L", "Horse_Foot_L"],
    },
    "hoof_br": {
        "hoof_bone": "Horse_Hoof_back_R",
        "chain": ["Horse_Thigh_R", "Horse_Leg_R", "Horse_Shin_R", "Horse_Foot_R"],
    },
}

HOOF_ORDER = ("hoof_fl", "hoof_fr", "hoof_bl", "hoof_br")


# ---------------------------------------------------------------------------
# Verification & Source Fetching
# ---------------------------------------------------------------------------


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def sha256_file(path: Path) -> str:
    return sha256_bytes(path.read_bytes())


def verify_and_fetch_sources(cache_dir: Path, manifest_path: Path, offline: bool = False) -> dict[str, Path]:
    """Verify every cached/downloaded source input against sources.json SHA-256 hashes."""
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    repo = manifest["repository"].removeprefix("https://github.com/")
    revision = manifest["revision"]
    root = manifest["root"]
    if len(revision) != 40 or any(c not in "0123456789abcdef" for c in revision):
        raise ValueError(f"Unpinned revision in {manifest_path}: {revision}")

    license_name = manifest.get("license", "LICENSE.txt")
    local_license = manifest_path.parent / license_name
    if not local_license.exists():
        raise FileNotFoundError(f"Missing pack license file: {local_license}")
    if sha256_file(local_license) != manifest["sha256"].get(license_name):
        raise ValueError(f"Pack license checksum mismatch: {local_license}")

    files: dict[str, Path] = {}
    for rel, expected in sorted(manifest["sha256"].items()):
        p = Path(rel)
        if p.is_absolute() or ".." in p.parts:
            raise ValueError(f"Unsafe source path in manifest: {rel}")
        dest = cache_dir / rel
        if not dest.exists():
            if offline:
                raise FileNotFoundError(f"Missing cached input in --offline mode: {dest}")
            dest.parent.mkdir(parents=True, exist_ok=True)
            url = f"https://raw.githubusercontent.com/{repo}/{revision}/{root}{rel}"
            with tempfile.TemporaryDirectory(dir=dest.parent) as scratch:
                cand = Path(scratch) / "download"
                subprocess.run(
                    [
                        "curl",
                        "--fail",
                        "--retry",
                        "2",
                        "--silent",
                        "--show-error",
                        "--max-time",
                        "60",
                        url,
                        "-o",
                        str(cand),
                    ],
                    check=True,
                )
                actual = sha256_file(cand)
                if actual != expected:
                    raise ValueError(
                        f"Downloaded source SHA-256 mismatch for {rel}: expected {expected}, got {actual}"
                    )
                cand.replace(dest)
        actual = sha256_file(dest)
        if actual != expected:
            raise ValueError(
                f"Cached source SHA-256 mismatch for {rel} ({dest}): expected {expected}, got {actual}"
            )
        files[rel] = dest
    return files


# ---------------------------------------------------------------------------
# Math & Quaternion Helpers
# ---------------------------------------------------------------------------


def _normalized(v: np.ndarray) -> np.ndarray:
    n = float(np.linalg.norm(v))
    return v / n if n > 1e-12 else np.zeros_like(v)


def rot_to_quat(R: np.ndarray) -> np.ndarray:
    """Convert proper 3x3 rotation matrix to unit quaternion [x, y, z, w]."""
    # Project onto SO(3) via SVD to remove tiny numerical drift.
    u, _, vt = np.linalg.svd(R)
    R = u @ vt
    if np.linalg.det(R) < 0:
        u[:, -1] *= -1
        R = u @ vt
    tr = float(R[0, 0] + R[1, 1] + R[2, 2])
    if tr > 0.0:
        s = np.sqrt(tr + 1.0) * 2.0
        w = 0.25 * s
        x = (R[2, 1] - R[1, 2]) / s
        y = (R[0, 2] - R[2, 0]) / s
        z = (R[1, 0] - R[0, 1]) / s
    elif R[0, 0] > R[1, 1] and R[0, 0] > R[2, 2]:
        s = np.sqrt(1.0 + R[0, 0] - R[1, 1] - R[2, 2]) * 2.0
        w = (R[2, 1] - R[1, 2]) / s
        x = 0.25 * s
        y = (R[0, 1] + R[1, 0]) / s
        z = (R[0, 2] + R[2, 0]) / s
    elif R[1, 1] > R[2, 2]:
        s = np.sqrt(1.0 + R[1, 1] - R[0, 0] - R[2, 2]) * 2.0
        w = (R[0, 2] - R[2, 0]) / s
        x = (R[0, 1] + R[1, 0]) / s
        y = 0.25 * s
        z = (R[1, 2] + R[2, 1]) / s
    else:
        s = np.sqrt(1.0 + R[2, 2] - R[0, 0] - R[1, 1]) * 2.0
        w = (R[1, 0] - R[0, 1]) / s
        x = (R[0, 2] + R[2, 0]) / s
        y = (R[1, 2] + R[2, 1]) / s
        z = 0.25 * s
    q = np.array([x, y, z, w], dtype=np.float64)
    q /= max(1e-15, float(np.linalg.norm(q)))
    return q


def quat_to_rot(q: np.ndarray) -> np.ndarray:
    x, y, z, w = q
    return np.array(
        [
            [1.0 - 2.0 * (y * y + z * z), 2.0 * (x * y - z * w), 2.0 * (x * z + y * w)],
            [2.0 * (x * y + z * w), 1.0 - 2.0 * (x * x + z * z), 2.0 * (y * z - x * w)],
            [2.0 * (x * z - y * w), 2.0 * (y * z + x * w), 1.0 - 2.0 * (x * x + y * y)],
        ],
        dtype=np.float64,
    )


def quat_slerp(q0: np.ndarray, q1: np.ndarray, alpha: float) -> np.ndarray:
    q0 = q0 / max(1e-15, float(np.linalg.norm(q0)))
    q1 = q1 / max(1e-15, float(np.linalg.norm(q1)))
    dot = float(np.dot(q0, q1))
    if dot < 0.0:
        q1 = -q1
        dot = -dot
    if dot > 0.99995:
        out = q0 + alpha * (q1 - q0)
        return out / max(1e-15, float(np.linalg.norm(out)))
    theta = np.arccos(np.clip(dot, -1.0, 1.0))
    sin_t = np.sin(theta)
    return (np.sin((1.0 - alpha) * theta) / sin_t) * q0 + (np.sin(alpha * theta) / sin_t) * q1


def axis_angle_rot(vec: np.ndarray) -> np.ndarray:
    """Rodrigues exponential map so(3) -> SO(3)."""
    angle = float(np.linalg.norm(vec))
    if angle < 1e-12:
        return np.eye(3, dtype=np.float64)
    x, y, z = vec / angle
    K = np.array([[0.0, -z, y], [z, 0.0, -x], [-y, x, 0.0]], dtype=np.float64)
    return np.eye(3, dtype=np.float64) + np.sin(angle) * K + (1.0 - np.cos(angle)) * (K @ K)


def rot_between(a: np.ndarray, b: np.ndarray) -> np.ndarray:
    """Shortest 3x3 rotation taking direction a to direction b."""
    a, b = _normalized(a), _normalized(b)
    dot = float(np.dot(a, b))
    if dot > 0.999999:
        return np.eye(3, dtype=np.float64)
    if dot < -0.999999:
        ortho = _normalized(np.cross(a, np.eye(3)[int(np.argmin(np.abs(a)))]))
        return 2.0 * np.outer(ortho, ortho) - np.eye(3)
    v = np.cross(a, b)
    K = np.array([[0.0, -v[2], v[1]], [v[2], 0.0, -v[0]], [-v[1], v[0], 0.0]], dtype=np.float64)
    return np.eye(3) + K + (K @ K) / (1.0 + dot)


def mat_to_trs(M: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Decompose 4x4 affine matrix M = T * R * S into (t[3], q_xyzw[4], s[3])."""
    t = M[:3, 3].copy()
    A = M[:3, :3]
    sx = float(np.linalg.norm(A[:, 0]))
    sy = float(np.linalg.norm(A[:, 1]))
    sz = float(np.linalg.norm(A[:, 2]))
    s = np.array([max(sx, 1e-9), max(sy, 1e-9), max(sz, 1e-9)], dtype=np.float64)
    R = A / s[None, :]
    if np.linalg.det(R) < 0:
        s[0] *= -1.0
        R[:, 0] *= -1.0
    q = rot_to_quat(R)
    return t, q, s


def trs_to_mat(t: np.ndarray, q: np.ndarray, s: np.ndarray | None = None) -> np.ndarray:
    M = np.eye(4, dtype=np.float64)
    R = quat_to_rot(q)
    if s is not None:
        R = R * s[None, :]
    M[:3, :3] = R
    M[:3, 3] = t
    return M


def enforce_quat_continuity(qs: np.ndarray) -> np.ndarray:
    out = qs.copy()
    if out[0, 3] < 0:
        out[0] = -out[0]
    for i in range(1, len(out)):
        if float(np.dot(out[i], out[i - 1])) < 0.0:
            out[i] = -out[i]
    return out


# ---------------------------------------------------------------------------
# Collada Parsing
# ---------------------------------------------------------------------------


def parse_dae(path: Path) -> ET.ElementTree:
    root = ET.parse(path)
    for el in root.iter():
        el.tag = el.tag.split("}")[-1]
    assert root.findtext("asset/up_axis") == "Z_UP", f"Unexpected up_axis in {path}"
    return root


def parse_vals(el: ET.Element, dtype=float) -> np.ndarray:
    return np.fromstring(el.text, dtype=dtype, sep=" ")


def parse_node_matrix(node: ET.Element) -> np.ndarray:
    res = np.eye(4, dtype=np.float64)
    for el in node:
        t = np.eye(4, dtype=np.float64)
        if el.tag == "matrix":
            t = parse_vals(el).reshape(4, 4)
        elif el.tag == "translate":
            t[:3, 3] = parse_vals(el)
        elif el.tag == "scale":
            t = np.diag([*parse_vals(el), 1.0])
        elif el.tag == "rotate":
            x, y, z, deg = parse_vals(el)
            t[:3, :3] = axis_angle_rot(np.array([x, y, z]) * np.deg2rad(deg))
        else:
            continue
        res = res @ t
    return res


def load_dae_geometry(path: Path) -> dict[str, Any]:
    """Load Collada mesh + optional skin in glTF metres (Y-up, +Z forward)."""
    root = parse_dae(path)
    mesh = root.find("library_geometries/geometry/mesh")
    src = {s.get("id"): parse_vals(s.find("float_array")) for s in mesh.findall("source")}
    polys = mesh.find("triangles")
    if polys is None:
        polys = mesh.find("polylist")
    stride = 1 + max(int(i.get("offset")) for i in polys.findall("input"))
    data = parse_vals(polys.find("p"), int).reshape(-1, stride)
    if polys.tag == "polylist":
        counts = parse_vals(polys.find("vcount"), int)
        assert np.all((counts == 3) | (counts == 4)) and int(counts.sum()) == len(data)
        starts = np.cumsum(counts) - counts
        idx_list = [
            i
            for start, n in zip(starts, counts)
            for j in range(1, n - 1)
            for i in (start, start + j, start + j + 1)
        ]
        data = data[idx_list]

    uv_in = polys.find("input[@semantic='TEXCOORD']")
    uv_all = src[uv_in.get("source")[1:]].reshape(-1, 2)
    corner_uvs = uv_all[data[:, int(uv_in.get("offset"))]]

    pos_raw = src[mesh.find("vertices/input[@semantic='POSITION']").get("source")[1:]].reshape(-1, 3)
    pos_gltf = (M_CONV @ np.column_stack((pos_raw, np.ones(len(pos_raw)))).T).T[:, :3]
    faces_raw = data[:, int(polys.find("input[@semantic='VERTEX']").get("offset"))].reshape(-1, 3)

    skin_el = root.find(".//skin")
    skin_info = None
    if skin_el is not None:
        joint_names = skin_el.find("source/Name_array").text.split()
        inv_raw = parse_vals(skin_el.find("source/float_array")).reshape(-1, 4, 4)
        bsm = parse_vals(skin_el.find("bind_shape_matrix")).reshape(4, 4)
        ibms_gltf = {
            jname: M_CONV @ (inv_m @ bsm) @ M_CONV_INV
            for jname, inv_m in zip(joint_names, inv_raw, strict=True)
        }
        weights_arr = parse_vals(skin_el.findall("source/float_array")[1])
        v_pairs = parse_vals(skin_el.find("vertex_weights/v"), int).reshape(-1, 2)
        v_counts = parse_vals(skin_el.find("vertex_weights/vcount"), int)
        # Keep top-4 influences per vertex normalized to 1.0 (standard glTF 2.0 JOINTS_0/WEIGHTS_0).
        j_names_per_v = []
        w_per_v = []
        ptr = 0
        for c in v_counts:
            pairs = [(joint_names[int(v_pairs[ptr + k, 0])], float(weights_arr[int(v_pairs[ptr + k, 1])])) for k in range(c)]
            ptr += c
            # Merge duplicates if any and take top 4 deterministically.
            merged: dict[str, float] = {}
            for jn, wv in pairs:
                if wv > 0.0:
                    merged[jn] = merged.get(jn, 0.0) + wv
            top = sorted(merged.items(), key=lambda kv: (-kv[1], kv[0]))[:4]
            total = sum(wv for _, wv in top)
            j_names_per_v.append([jn for jn, _ in top])
            w_per_v.append([wv / total for _, wv in top])
        skin_info = {
            "ibms": ibms_gltf,
            "v_joint_names": j_names_per_v,
            "v_weights": w_per_v,
        }

    # Check static node transform for rigid props like dude_head.
    geo_node = root.find(".//visual_scene/node/instance_geometry/..")
    node_mat_gltf = M_CONV @ parse_node_matrix(geo_node) @ M_CONV_INV if geo_node is not None else np.eye(4)

    return {
        "pos": pos_gltf,
        "faces": faces_raw,
        "corner_uvs": corner_uvs,
        "skin": skin_info,
        "node_mat": node_mat_gltf,
    }


def load_dae_animation(path: Path, armature_name: str, n_keys: int, loop: bool) -> dict[str, Any]:
    """Load Collada joint animation resampled uniformly to n_keys in glTF metres (Y-up, +Z forward)."""
    root = parse_dae(path)
    tracks: dict[str, tuple[np.ndarray, np.ndarray]] = {}
    t_ref = None
    for ch in root.findall(".//animation/channel/.."):
        target = ch.find("channel").get("target")
        if not target.endswith("/transform"):
            continue
        nid = target.split("/")[0]
        arrs = ch.findall("source/float_array")
        ts = parse_vals(arrs[0])
        ms = parse_vals(arrs[1]).reshape(-1, 4, 4)
        if t_ref is None or len(ts) > len(t_ref):
            t_ref = ts
        tracks[nid] = (ts, ms)
    assert t_ref is not None

    dur_src = float(t_ref[-1] - t_ref[0])
    sample_t = np.linspace(float(t_ref[0]), float(t_ref[-1]), n_keys, endpoint=True)

    # Sample local transforms in glTF coordinates cleanly using TRS interpolation.
    parents: dict[str, str | None] = {}
    children: dict[str, list[str]] = {}
    order: list[str] = []
    world_gltf: dict[str, np.ndarray] = {}

    def sample_dae_matrices(ts: np.ndarray, ms: np.ndarray) -> np.ndarray:
        # Convert each source keyframe to glTF local matrix before TRS interpolation.
        m_gltf = M_CONV @ ms @ M_CONV_INV
        if len(ts) == 1:
            return np.broadcast_to(m_gltf[0], (n_keys, 4, 4)).copy()
        t_arr = np.zeros((len(ts), 3), dtype=np.float64)
        q_arr = np.zeros((len(ts), 4), dtype=np.float64)
        s_arr = np.zeros((len(ts), 3), dtype=np.float64)
        for i in range(len(ts)):
            t_arr[i], q_arr[i], s_arr[i] = mat_to_trs(m_gltf[i])
        q_arr = enforce_quat_continuity(q_arr)
        out = np.zeros((n_keys, 4, 4), dtype=np.float64)
        for k, st in enumerate(sample_t):
            if st <= ts[0]:
                out[k] = trs_to_mat(t_arr[0], q_arr[0], s_arr[0])
            elif st >= ts[-1]:
                out[k] = trs_to_mat(t_arr[-1], q_arr[-1], s_arr[-1])
            else:
                hi = int(np.searchsorted(ts, st, side="right"))
                lo = max(0, hi - 1)
                hi = min(len(ts) - 1, hi)
                a = float((st - ts[lo]) / max(1e-12, ts[hi] - ts[lo]))
                tk = (1.0 - a) * t_arr[lo] + a * t_arr[hi]
                qk = quat_slerp(q_arr[lo], q_arr[hi], a)
                sk = (1.0 - a) * s_arr[lo] + a * s_arr[hi]
                out[k] = trs_to_mat(tk, qk, sk)
        if loop:
            out[-1] = out[0].copy()
        return out

    arm_node = root.find(f".//visual_scene/node[@name='{armature_name}']")
    assert arm_node is not None, f"Missing armature {armature_name} in {path}"

    def visit(node: ET.Element, parent_name: str | None, parent_world: np.ndarray) -> None:
        name = node.get("name")
        nid = node.get("id")
        if nid in tracks:
            local = sample_dae_matrices(*tracks[nid])
        else:
            m0 = M_CONV @ parse_node_matrix(node) @ M_CONV_INV
            local = np.broadcast_to(m0, (n_keys, 4, 4)).copy()
        w = parent_world @ local
        parents[name] = parent_name
        children.setdefault(name, [])
        if parent_name is not None:
            children.setdefault(parent_name, []).append(name)
        order.append(name)
        world_gltf[name] = w
        for ch in node.findall("node"):
            visit(ch, name, w)

    visit(arm_node, None, np.broadcast_to(np.eye(4), (n_keys, 4, 4)))
    return {
        "duration_src": dur_src,
        "parents": parents,
        "children": children,
        "order": order,
        "world": world_gltf,
    }


# ---------------------------------------------------------------------------
# Skeleton Tree & FK/IK Utilities
# ---------------------------------------------------------------------------


def build_pruned_tree(
    full_parents: dict[str, str | None],
    full_order: list[str],
    root_name: str,
    required_nodes: set[str],
) -> tuple[list[str], dict[str, str | None]]:
    """Keep root_name, required_nodes, and all ancestors connecting them."""
    keep = {root_name}
    for nm in required_nodes:
        cur: str | None = nm
        while cur is not None:
            keep.add(cur)
            if cur == root_name:
                break
            cur = full_parents.get(cur)
    order = [nm for nm in full_order if nm in keep]
    parents = {nm: (None if nm == root_name else full_parents[nm]) for nm in order}
    return order, parents


def world_to_local_trs(
    world: dict[str, np.ndarray],
    order: list[str],
    parents: dict[str, str | None],
) -> dict[str, tuple[np.ndarray, np.ndarray, np.ndarray]]:
    """Convert per-frame world matrices into local (T, Q, S) arrays for every joint in order."""
    n = len(next(iter(world.values())))
    out: dict[str, tuple[np.ndarray, np.ndarray, np.ndarray]] = {}
    for nm in order:
        pnm = parents[nm]
        if pnm is None:
            loc = world[nm]
        else:
            loc = np.linalg.inv(world[pnm]) @ world[nm]
        ts = np.zeros((n, 3), dtype=np.float64)
        qs = np.zeros((n, 4), dtype=np.float64)
        ss = np.zeros((n, 3), dtype=np.float64)
        for f in range(n):
            ts[f], qs[f], ss[f] = mat_to_trs(loc[f])
        qs = enforce_quat_continuity(qs)
        out[nm] = (ts, qs, ss)
    return out


def eval_fk(
    local_trs: dict[str, tuple[np.ndarray, np.ndarray, np.ndarray]],
    order: list[str],
    parents: dict[str, str | None],
    root_parent_world: np.ndarray | None = None,
) -> dict[str, np.ndarray]:
    """Evaluate exact world matrices for all frames from local (T, Q, S)."""
    n = len(next(iter(local_trs.values()))[0])
    world: dict[str, np.ndarray] = {}
    for nm in order:
        ts, qs, ss = local_trs[nm]
        loc = np.empty((n, 4, 4), dtype=np.float64)
        for f in range(n):
            loc[f] = trs_to_mat(ts[f], qs[f], ss[f])
        pnm = parents[nm]
        if pnm is None:
            world[nm] = (root_parent_world @ loc) if root_parent_world is not None else loc
        else:
            world[nm] = world[pnm] @ loc
    return world


def eval_fk_at_time(
    local_trs: dict[str, tuple[np.ndarray, np.ndarray, np.ndarray]],
    order: list[str],
    parents: dict[str, str | None],
    times: np.ndarray,
    t: float,
    root_parent_mat: np.ndarray | None = None,
) -> dict[str, np.ndarray]:
    """Evaluate exact glTF LINEAR/SLERP world matrices at continuous time t."""
    if t <= times[0]:
        lo = hi = 0
        a = 0.0
    elif t >= times[-1]:
        lo = hi = len(times) - 1
        a = 0.0
    else:
        hi = int(np.searchsorted(times, t, side="right"))
        lo = max(0, hi - 1)
        hi = min(len(times) - 1, hi)
        a = float((t - times[lo]) / max(1e-12, times[hi] - times[lo]))
    world: dict[str, np.ndarray] = {}
    for nm in order:
        ts, qs, ss = local_trs[nm]
        tk = (1.0 - a) * ts[lo] + a * ts[hi]
        qk = quat_slerp(qs[lo], qs[hi], a)
        sk = (1.0 - a) * ss[lo] + a * ss[hi]
        loc = trs_to_mat(tk, qk, sk)
        pnm = parents[nm]
        if pnm is None:
            world[nm] = (root_parent_mat @ loc) if root_parent_mat is not None else loc
        else:
            world[nm] = world[pnm] @ loc
    return world


def skin_vertices_single(
    pos: np.ndarray,
    joints_idx: np.ndarray,
    weights: np.ndarray,
    joint_names: list[str],
    world_mats: dict[str, np.ndarray],
    ibms: dict[str, np.ndarray],
) -> np.ndarray:
    """Compute skinned vertex positions (V, 3) for a single frame."""
    mats = np.stack([world_mats[jn] @ ibms[jn] for jn in joint_names], axis=0)  # (J, 4, 4)
    pos4 = np.column_stack((pos, np.ones(len(pos), dtype=np.float64)))
    out = np.zeros((len(pos), 3), dtype=np.float64)
    for slot in range(4):
        w = weights[:, slot]
        mask = w > 0.0
        if not np.any(mask):
            continue
        m_sel = mats[joints_idx[mask, slot]]  # (K, 4, 4)
        p_sel = pos4[mask]  # (K, 4)
        transformed = np.einsum("kij,kj->ki", m_sel, p_sel)[:, :3]
        out[mask] += transformed * w[mask, None]
    return out


# ---------------------------------------------------------------------------
# Stance Foot-Lock & Ground-Contact IK for Horse
# ---------------------------------------------------------------------------


def _eval_leg_sole(
    local_trs: dict[str, tuple[np.ndarray, np.ndarray, np.ndarray]],
    parents: dict[str, str | None],
    world_base: dict[str, np.ndarray],
    chain: list[str],
    hoof_bone: str,
    sole_local: np.ndarray,
    frame: int,
) -> tuple[dict[str, np.ndarray], np.ndarray]:
    """Evaluate forward kinematics along a single leg chain for one frame."""
    cur_world: dict[str, np.ndarray] = {}
    parent_mat = world_base[parents[chain[0]]][frame]
    for nm in [*chain, hoof_bone]:
        ts, qs, ss = local_trs[nm]
        parent_mat = parent_mat @ trs_to_mat(ts[frame], qs[frame], ss[frame])
        cur_world[nm] = parent_mat
    sole_w = (cur_world[hoof_bone] @ np.array([sole_local[0], sole_local[1], sole_local[2], 1.0]))[:3]
    return cur_world, sole_w


def _solve_leg_ik_frame(
    local_trs: dict[str, tuple[np.ndarray, np.ndarray, np.ndarray]],
    parents: dict[str, str | None],
    world_base: dict[str, np.ndarray],
    chain: list[str],
    hoof_bone: str,
    sole_local: np.ndarray,
    frame: int,
    target_world: np.ndarray,
    level_hoof_rot: np.ndarray | None = None,
    level_weight: float = 0.0,
) -> None:
    """Damped-least-squares local rotation IK pulling sole_world smoothly to target_world."""
    damping = 0.045
    max_step = 0.14  # radians per iteration
    # Slightly favor lower leg joints while sharing smoothly with upper leg.
    joint_weights = np.array([0.55, 0.90, 1.00, 0.85], dtype=np.float64)

    for _ in range(18):
        cur_w, sole_w = _eval_leg_sole(local_trs, parents, world_base, chain, hoof_bone, sole_local, frame)
        err = target_world - sole_w
        if float(np.linalg.norm(err)) < 4e-4:
            break
        # Analytical 3 x (3*len(chain)) Jacobian in local joint axes.
        J = np.zeros((3, 3 * len(chain)), dtype=np.float64)
        for idx, nm in enumerate(chain):
            jm = cur_w[nm]
            origin = jm[:3, 3]
            r = sole_w - origin
            R_w = jm[:3, :3]
            jw = joint_weights[idx]
            for ax in range(3):
                J[:, 3 * idx + ax] = np.cross(R_w[:, ax], r) * jw
        A = J @ J.T + (damping * damping) * np.eye(3)
        delta_w = J.T @ np.linalg.solve(A, err)
        for idx, nm in enumerate(chain):
            dtheta = delta_w[3 * idx : 3 * idx + 3] * joint_weights[idx]
            nrm = float(np.linalg.norm(dtheta))
            if nrm > max_step:
                dtheta *= max_step / nrm
            ts, qs, ss = local_trs[nm]
            R_loc = quat_to_rot(qs[frame]) @ axis_angle_rot(dtheta)
            qs[frame] = rot_to_quat(R_loc)

    # Optionally level the hoof orientation toward flat-on-ground stance orientation
    # so the hoof toe doesn't pitch below Y=0 during planted contact.
    if level_hoof_rot is not None and level_weight > 1e-4:
        cur_w, _ = _eval_leg_sole(local_trs, parents, world_base, chain, hoof_bone, sole_local, frame)
        parent_rot = cur_w[chain[-1]][:3, :3]
        cur_hoof_rot = cur_w[hoof_bone][:3, :3]
        q_cur = rot_to_quat(cur_hoof_rot)
        q_tgt = rot_to_quat(level_hoof_rot)
        q_blend = quat_slerp(q_cur, q_tgt, level_weight)
        R_loc_new = parent_rot.T @ quat_to_rot(q_blend)
        local_trs[hoof_bone][1][frame] = rot_to_quat(R_loc_new)
        # Re-lock sole position after hoof pitch adjustment (4 quick polish iterations).
        for _ in range(6):
            cur_w, sole_w = _eval_leg_sole(local_trs, parents, world_base, chain, hoof_bone, sole_local, frame)
            err = target_world - sole_w
            if float(np.linalg.norm(err)) < 4e-4:
                break
            J = np.zeros((3, 3 * len(chain)), dtype=np.float64)
            for idx, nm in enumerate(chain):
                jm = cur_w[nm]
                r = sole_w - jm[:3, 3]
                R_w = jm[:3, :3]
                jw = joint_weights[idx]
                for ax in range(3):
                    J[:, 3 * idx + ax] = np.cross(R_w[:, ax], r) * jw
            delta_w = J.T @ np.linalg.solve(J @ J.T + (damping * damping) * np.eye(3), err)
            for idx, nm in enumerate(chain):
                dtheta = delta_w[3 * idx : 3 * idx + 3] * joint_weights[idx]
                nrm = float(np.linalg.norm(dtheta))
                if nrm > max_step:
                    dtheta *= max_step / nrm
                R_loc = quat_to_rot(local_trs[nm][1][frame]) @ axis_angle_rot(dtheta)
                local_trs[nm][1][frame] = rot_to_quat(R_loc)


def _cyclic_stance_segments(flags: np.ndarray) -> list[list[int]]:
    """Return contiguous cyclic runs of True indices in flags[:M] (periodic)."""
    M = len(flags)
    if not np.any(flags):
        return []
    if np.all(flags):
        return [list(range(M))]
    # Find first False to avoid splitting a wrapped run.
    start = int(np.argmin(flags))
    runs: list[list[int]] = []
    cur: list[int] = []
    for k in range(M):
        idx = (start + k) % M
        if flags[idx]:
            cur.append(idx)
        elif cur:
            runs.append(cur)
            cur = []
    if cur:
        runs.append(cur)
    return runs


def refine_horse_locomotion(
    clip_name: str,
    local_trs: dict[str, tuple[np.ndarray, np.ndarray, np.ndarray]],
    order: list[str],
    parents: dict[str, str | None],
    duration: float,
    sole_locals: dict[str, np.ndarray],
    idle_hoof_rots: dict[str, np.ndarray],
    horse_mesh_pos: np.ndarray,
    horse_mesh_j: np.ndarray,
    horse_mesh_w: np.ndarray,
    horse_joint_list: list[str],
    horse_ibms: dict[str, np.ndarray],
) -> float:
    """Apply stance foot-lock IK and ground-plane contact calibration to a looped horse gait.

    Returns the measured/calibrated cycle stride in metres.
    """
    n_keys = len(local_trs["Horse_root"][0])
    M = n_keys - 1  # Periodic interval count (frame M == frame 0)
    dt = duration / M

    # 1. Measure raw sole trajectories & lift Horse_root if raw animation dips below Y=0.
    world = eval_fk(local_trs, order, parents)
    raw_soles: dict[str, np.ndarray] = {}
    for leg_key, cfg in HORSE_LEGS.items():
        hb = cfg["hoof_bone"]
        sl = sole_locals[leg_key]
        raw_soles[leg_key] = np.array([(world[hb][f] @ np.array([*sl, 1.0]))[:3] for f in range(n_keys)])

    # Compute raw global lowest hoof Y (median of per-hoof minima) so legs stay in natural IK reach.
    hoof_mins = [float(raw_soles[k][:, 1].min()) for k in HOOF_ORDER]
    base_lift = max(0.0, -float(np.median(hoof_mins)) + 0.008)
    if base_lift > 0.0:
        local_trs["Horse_root"][0][:, 1] += base_lift
        world = eval_fk(local_trs, order, parents)
        for leg_key, cfg in HORSE_LEGS.items():
            hb = cfg["hoof_bone"]
            sl = sole_locals[leg_key]
            raw_soles[leg_key] = np.array([(world[hb][f] @ np.array([*sl, 1.0]))[:3] for f in range(n_keys)])

    # 2. Estimate honest natural gait stride from raw 0 A.D. stance-phase backward hoof velocity.
    stance_thresh = {"walk": 0.032, "trot": 0.035, "gallop": 0.030}[clip_name]
    leg_speeds = []
    leg_runs: dict[str, list[int]] = {}
    for leg_key in HOOF_ORDER:
        p = raw_soles[leg_key][:M]
        ymin = float(p[:, 1].min())
        in_stance = p[:, 1] <= ymin + stance_thresh
        runs = _cyclic_stance_segments(in_stance)
        main_run = max(runs, key=len) if runs else []
        leg_runs[leg_key] = main_run
        if len(main_run) >= 2:
            # Backward Z travel divided by stance elapsed time gives natural forward speed.
            dz_total = float(p[main_run[0], 2] - p[main_run[-1], 2])
            t_span = (len(main_run) - 1) * dt
            if dz_total > 0.05 and t_span > 1e-4:
                leg_speeds.append(dz_total / t_span)

    raw_v = float(np.median(leg_speeds)) if leg_speeds else 1.5
    # Cap stride slightly so no leg over-extends beyond anatomical reach during full stance.
    stride_m = round(raw_v * duration, 3)
    v_gait = stride_m / duration

    # 3. Build smooth stance-locked sole targets per leg and solve DLS IK.
    blend_frames = 2
    y_ground = 0.003  # 3 mm above Y=0 so hoof sole rim vertices never dip underground
    for leg_key, cfg in HORSE_LEGS.items():
        p_raw = raw_soles[leg_key][:M]
        main_run = leg_runs[leg_key]
        if len(main_run) < 2:
            continue
        # Center the constant-velocity sweep around the raw stance mean Z & X.
        mid_pos = 0.5 * (len(main_run) - 1)
        z_center = float(np.mean([p_raw[idx, 2] for idx in main_run]))
        x_center = float(np.mean([p_raw[idx, 0] for idx in main_run]))

        # Compute per-frame stance weight (1 inside stance, smoothstep across 2 frames outside).
        w_stance = np.zeros(M, dtype=np.float64)
        z_locked = np.zeros(M, dtype=np.float64)
        for pos_i, f_idx in enumerate(main_run):
            w_stance[f_idx] = 1.0
            z_locked[f_idx] = z_center - v_gait * (pos_i - mid_pos) * dt

        # Smooth blend before touchdown and after liftoff.
        first_f = main_run[0]
        last_f = main_run[-1]
        z_first = z_locked[first_f]
        z_last = z_locked[last_f]
        for b in range(1, blend_frames + 1):
            u = 1.0 - b / (blend_frames + 1.0)
            s = u * u * (3.0 - 2.0 * u)
            f_pre = (first_f - b) % M
            if w_stance[f_pre] == 0.0:
                w_stance[f_pre] = s * 0.75
                z_locked[f_pre] = z_first + v_gait * b * dt
            f_post = (last_f + b) % M
            if w_stance[f_post] == 0.0:
                w_stance[f_post] = s * 0.75
                z_locked[f_post] = z_last - v_gait * b * dt

        for f in range(M):
            w = float(w_stance[f])
            tgt = p_raw[f].copy()
            # Never allow swing sole below ground either.
            tgt[1] = max(tgt[1], y_ground)
            if w > 0.0:
                ideal = np.array([x_center, y_ground, z_locked[f]], dtype=np.float64)
                tgt = (1.0 - w) * tgt + w * ideal
                tgt[1] = max(tgt[1], y_ground)
            # Only solve IK if target differs noticeably from raw pose.
            if float(np.linalg.norm(tgt - p_raw[f])) > 5e-4 or w > 0.2:
                _solve_leg_ik_frame(
                    local_trs,
                    parents,
                    world,
                    cfg["chain"],
                    cfg["hoof_bone"],
                    sole_locals[leg_key],
                    f,
                    tgt,
                    level_hoof_rot=idle_hoof_rots[leg_key],
                    level_weight=0.75 * w,
                )

        # Enforce exact periodic closure and quaternion hemisphere continuity on leg joints.
        for jn in [*cfg["chain"], cfg["hoof_bone"]]:
            ts, qs, ss = local_trs[jn]
            ts[M] = ts[0].copy()
            qs[M] = qs[0].copy()
            ss[M] = ss[0].copy()
            local_trs[jn] = (ts, enforce_quat_continuity(qs), ss)

    # 4. Final mesh-level ground check at keys AND midpoints: add tiny upward pad if any hoof
    # rim vertex dips below Y = -0.001 m (e.g. during rapid toe-off).
    times = np.linspace(0.0, duration, n_keys)
    sample_ts = np.sort(np.concatenate([times, times[:-1] + 0.5 * dt]))
    worst_dip = 0.0
    for st in sample_ts:
        w_t = eval_fk_at_time(local_trs, order, parents, times, float(st))
        verts = skin_vertices_single(
            horse_mesh_pos, horse_mesh_j, horse_mesh_w, horse_joint_list, w_t, horse_ibms
        )
        ymin = float(verts[:, 1].min())
        if ymin < worst_dip:
            worst_dip = ymin
    if worst_dip < -0.0005:
        local_trs["Horse_root"][0][:, 1] += -worst_dip + 0.0005

    # Guarantee exact loop seam on Horse_root too.
    for jn in order:
        ts, qs, ss = local_trs[jn]
        ts[M] = ts[0].copy()
        qs[M] = qs[0].copy()
        ss[M] = ss[0].copy()
        local_trs[jn] = (ts, enforce_quat_continuity(qs), ss)

    return stride_m


# ---------------------------------------------------------------------------
# Rider Seat Normalization & Unarmed Rein-Holding Arm IK
# ---------------------------------------------------------------------------


def apply_unarmed_rein_ik(
    rider_local: dict[str, tuple[np.ndarray, np.ndarray, np.ndarray]],
    rider_order: list[str],
    rider_parents: dict[str, str | None],
    saddle_world: np.ndarray,
    horse_world: dict[str, np.ndarray],
    saddle_to_rider_root: np.ndarray,
    clip_name: str,
) -> None:
    """Solve 2-bone analytical arm IK so both unarmed rider hands hold the reins naturally."""
    n = len(saddle_world)
    rider_root_w = saddle_world @ saddle_to_rider_root
    r_world = eval_fk(rider_local, rider_order, rider_parents, root_parent_world=rider_root_w)

    # Target rein grip points anchored smoothly between horse neck base and saddle front.
    for side, sign in (("L", 1.0), ("R", -1.0)):
        arm_n = f"rider_arm_{side}"
        fore_n = f"rider_forearm_{side}"
        hand_n = f"rider_hand_{side}"
        parent_arm = rider_parents[arm_n]

        for f in range(n):
            p_arm = r_world[arm_n][f, :3, 3]
            p_fore = r_world[fore_n][f, :3, 3]
            p_hand = r_world[hand_n][f, :3, 3]
            L1 = float(np.linalg.norm(p_fore - p_arm))
            L2 = float(np.linalg.norm(p_hand - p_fore))

            # Anchor rein target smoothly to Horse_Neck_1 and saddle_seat so hands ride with the horse.
            neck_p = horse_world["Horse_Neck"][f, :3, 3]
            sad_p = saddle_world[f, :3, 3]
            forward_bias = 0.45 if clip_name == "gallop" else (0.41 if clip_name == "trot" else 0.38)
            y_bias = 0.16 if clip_name == "gallop" else 0.18
            # Blend smoothly toward rein rear grip [+-0.11, 1.82, 0.53]
            target = np.array(
                [
                    sign * 0.105,
                    0.5 * (sad_p[1] + y_bias + neck_p[1] + 0.36),
                    sad_p[2] + forward_bias,
                ],
                dtype=np.float64,
            )

            vec = target - p_arm
            dist = float(np.clip(np.linalg.norm(vec), abs(L1 - L2) + 0.015, L1 + L2 - 0.015))
            u_dir = _normalized(vec)

            # Natural outward-downward-backward elbow pole.
            pole = np.array([sign * 0.55, -0.78, -0.45], dtype=np.float64)
            bend = _normalized(pole - u_dir * float(np.dot(pole, u_dir)))
            along = (L1 * L1 + dist * dist - L2 * L2) / (2.0 * dist)
            h_elbow = np.sqrt(max(0.0, L1 * L1 - along * along))
            p_elbow = p_arm + u_dir * along + bend * h_elbow
            p_wrist = p_arm + u_dir * dist

            # Update upper arm local rotation.
            R_arm_delta = rot_between(p_fore - p_arm, p_elbow - p_arm)
            R_arm_w_new = R_arm_delta @ r_world[arm_n][f, :3, :3]
            R_parent_w = r_world[parent_arm][f, :3, :3]
            rider_local[arm_n][1][f] = rot_to_quat(R_parent_w.T @ R_arm_w_new)

            # Update forearm local rotation.
            R_fore_old_after_arm = R_arm_delta @ r_world[fore_n][f, :3, :3]
            v_fore_after_arm = R_arm_delta @ (p_hand - p_fore)
            R_fore_delta = rot_between(v_fore_after_arm, p_wrist - p_elbow)
            R_fore_w_new = R_fore_delta @ R_fore_old_after_arm
            rider_local[fore_n][1][f] = rot_to_quat(R_arm_w_new.T @ R_fore_w_new)

            # Keep wrist neutral along forearm axis.
            R_hand_w_new = R_fore_delta @ R_arm_delta @ r_world[hand_n][f, :3, :3]
            rider_local[hand_n][1][f] = rot_to_quat(R_fore_w_new.T @ R_hand_w_new)

        for jn in (arm_n, fore_n, hand_n):
            ts, qs, ss = rider_local[jn]
            rider_local[jn] = (ts, enforce_quat_continuity(qs), ss)


def build_settle_clip(
    walk_horse: dict[str, tuple[np.ndarray, np.ndarray, np.ndarray]],
    walk_rider: dict[str, tuple[np.ndarray, np.ndarray, np.ndarray]],
    idle_horse: dict[str, tuple[np.ndarray, np.ndarray, np.ndarray]],
    idle_rider: dict[str, tuple[np.ndarray, np.ndarray, np.ndarray]],
    horse_order: list[str],
    horse_parents: dict[str, str | None],
    rider_order: list[str],
    rider_parents: dict[str, str | None],
    walk_duration: float,
    walk_stride: float,
    saddle_local_mat: np.ndarray,
    saddle_to_rider_root: np.ndarray,
    sole_locals: dict[str, np.ndarray],
    idle_hoof_rots: dict[str, np.ndarray],
    horse_mesh_pos: np.ndarray,
    horse_mesh_j: np.ndarray,
    horse_mesh_w: np.ndarray,
    horse_joint_list: list[str],
    horse_ibms: dict[str, np.ndarray],
) -> tuple[dict[str, tuple[np.ndarray, np.ndarray, np.ndarray]], dict[str, tuple[np.ndarray, np.ndarray, np.ndarray]], float, float]:
    """Synthesize a non-looped stop/settle clip transitioning smoothly from walk -> idle."""
    n_keys = 19
    duration = 0.90
    times = np.linspace(0.0, duration, n_keys)
    walk_times = np.linspace(0.0, walk_duration, len(walk_horse["Horse_root"][0]))

    def sample_trs(trs_dict, t_arr, t_q):
        if t_q <= t_arr[0]:
            lo = hi = 0
            a = 0.0
        elif t_q >= t_arr[-1]:
            lo = hi = len(t_arr) - 1
            a = 0.0
        else:
            hi = int(np.searchsorted(t_arr, t_q, side="right"))
            lo = max(0, hi - 1)
            hi = min(len(t_arr) - 1, hi)
            a = float((t_q - t_arr[lo]) / max(1e-12, t_arr[hi] - t_arr[lo]))
        out = {}
        for nm, (ts, qs, ss) in trs_dict.items():
            out[nm] = (
                (1.0 - a) * ts[lo] + a * ts[hi],
                quat_slerp(qs[lo], qs[hi], a),
                (1.0 - a) * ss[lo] + a * ss[hi],
            )
        return out

    settle_h = {
        nm: (np.zeros((n_keys, 3)), np.zeros((n_keys, 4)), np.ones((n_keys, 3)))
        for nm in horse_order
    }
    settle_r = {
        nm: (np.zeros((n_keys, 3)), np.zeros((n_keys, 4)), np.ones((n_keys, 3)))
        for nm in rider_order
    }

    # Integrate smoothly decaying walk phase: speed factor (1 - u)^2 -> total travel = walk_v * duration / 3
    decel_travel = round((walk_stride / walk_duration) * duration / 3.0, 3)

    for f, t_cur in enumerate(times):
        u = float(t_cur / duration)
        # Walk phase advances quickly at start and decelerates to rest:
        phase_t = (duration / 3.0) * (1.0 - (1.0 - u) ** 3)
        w_phase = phase_t % walk_duration
        # Smooth quintic blend from walk -> idle over u in [0, 1]
        blend = u * u * u * (10.0 + u * (-15.0 + 6.0 * u))

        wh_f = sample_trs(walk_horse, walk_times, w_phase)
        wr_f = sample_trs(walk_rider, walk_times, w_phase)

        for nm in horse_order:
            tw, qw, sw = wh_f[nm]
            ti, qi, si = idle_horse[nm][0][0], idle_horse[nm][1][0], idle_horse[nm][2][0]
            settle_h[nm][0][f] = (1.0 - blend) * tw + blend * ti
            settle_h[nm][1][f] = quat_slerp(qw, qi, blend)
            settle_h[nm][2][f] = (1.0 - blend) * sw + blend * si

        # Subtle deceleration check on horse neck and rider spine around u ~ 0.45.
        brake_pulse = float(np.sin(np.pi * u) ** 2) * (1.0 - u)
        if "Horse_Neck" in settle_h:
            R_add = axis_angle_rot(np.array([-0.08 * brake_pulse, 0.0, 0.0]))
            settle_h["Horse_Neck"][1][f] = rot_to_quat(quat_to_rot(settle_h["Horse_Neck"][1][f]) @ R_add)

        for nm in rider_order:
            tw, qw, sw = wr_f[nm]
            ti, qi, si = idle_rider[nm][0][0], idle_rider[nm][1][0], idle_rider[nm][2][0]
            settle_r[nm][0][f] = (1.0 - blend) * tw + blend * ti
            settle_r[nm][1][f] = quat_slerp(qw, qi, blend)
            settle_r[nm][2][f] = (1.0 - blend) * sw + blend * si

        # Rider leans slightly back during braking pulse then settles upright into exact idle frame 0.
        if "rider_spine" in settle_r:
            R_lean = axis_angle_rot(np.array([-0.09 * brake_pulse, 0.0, 0.0]))
            settle_r["rider_spine"][1][f] = rot_to_quat(quat_to_rot(settle_r["rider_spine"][1][f]) @ R_lean)

    # Guarantee exact idle pose at final frame.
    for nm in horse_order:
        settle_h[nm][0][-1] = idle_horse[nm][0][0].copy()
        settle_h[nm][1][-1] = idle_horse[nm][1][0].copy()
        settle_h[nm][2][-1] = idle_horse[nm][2][0].copy()
        settle_h[nm] = (settle_h[nm][0], enforce_quat_continuity(settle_h[nm][1]), settle_h[nm][2])
    for nm in rider_order:
        settle_r[nm][0][-1] = idle_rider[nm][0][0].copy()
        settle_r[nm][1][-1] = idle_rider[nm][1][0].copy()
        settle_r[nm][2][-1] = idle_rider[nm][2][0].copy()
        settle_r[nm] = (settle_r[nm][0], enforce_quat_continuity(settle_r[nm][1]), settle_r[nm][2])

    # Ground-contact pass on all 4 hooves during settle (prevent floor penetration during transition).
    world = eval_fk(settle_h, horse_order, horse_parents)
    for f in range(1, n_keys - 1):
        for leg_key, cfg in HORSE_LEGS.items():
            hb = cfg["hoof_bone"]
            sl = sole_locals[leg_key]
            sole_w = (world[hb][f] @ np.array([*sl, 1.0]))[:3]
            if sole_w[1] < 0.003:
                tgt = sole_w.copy()
                tgt[1] = 0.003
                _solve_leg_ik_frame(
                    settle_h,
                    horse_parents,
                    world,
                    cfg["chain"],
                    hb,
                    sl,
                    f,
                    tgt,
                    level_hoof_rot=idle_hoof_rots[leg_key],
                    level_weight=0.6,
                )
    for nm in horse_order:
        settle_h[nm] = (settle_h[nm][0], enforce_quat_continuity(settle_h[nm][1]), settle_h[nm][2])

    # Final mesh floor check across keys & midpoints.
    dt = duration / (n_keys - 1)
    sample_ts = np.sort(np.concatenate([times, times[:-1] + 0.5 * dt]))
    worst_dip = 0.0
    for st in sample_ts:
        w_t = eval_fk_at_time(settle_h, horse_order, horse_parents, times, float(st))
        verts = skin_vertices_single(
            horse_mesh_pos, horse_mesh_j, horse_mesh_w, horse_joint_list, w_t, horse_ibms
        )
        ymin = float(verts[:, 1].min())
        if ymin < worst_dip:
            worst_dip = ymin
    if worst_dip < -0.0005:
        # Smooth bell lift that vanishes at exact endpoints (frame 0 and frame -1 already >= 0).
        env = np.sin(np.pi * np.linspace(0.0, 1.0, n_keys))
        settle_h["Horse_root"][0][:, 1] += (-worst_dip + 0.001) * env

    # Re-apply unarmed rein grip IK on settle frames (f=0..-1) so hands stay on reins continuously.
    world_final = eval_fk(settle_h, horse_order, horse_parents)
    saddle_w = world_final["Horse_Spine_1"] @ saddle_local_mat
    apply_unarmed_rein_ik(
        settle_r, rider_order, rider_parents, saddle_w, world_final, saddle_to_rider_root, "walk"
    )
    # Re-pin exact final frame to idle frame 0.
    for nm in rider_order:
        settle_r[nm][0][-1] = idle_rider[nm][0][0].copy()
        settle_r[nm][1][-1] = idle_rider[nm][1][0].copy()
        settle_r[nm][2][-1] = idle_rider[nm][2][0].copy()
        settle_r[nm] = (settle_r[nm][0], enforce_quat_continuity(settle_r[nm][1]), settle_r[nm][2])

    return settle_h, settle_r, duration, decel_travel


# ---------------------------------------------------------------------------
# Atlas & Mesh Packing
# ---------------------------------------------------------------------------


def _resize_preserve_alpha(im: Image.Image, target_wh: tuple[int, int]) -> Image.Image:
    """Resize RGBA channels independently so low-alpha team-tinted RGB never premultiplies to black."""
    rgba = im.convert("RGBA")
    return Image.merge("RGBA", [ch.resize(target_wh, Image.Resampling.LANCZOS) for ch in rgba.split()])


def _paste_tile(atlas: Image.Image, im: Image.Image, rect: tuple[int, int, int, int], force_opaque: bool) -> None:
    x, y, w, h = rect
    pad = 4
    resized = _resize_preserve_alpha(im, (w - 2 * pad, h - 2 * pad))
    if force_opaque:
        resized.putalpha(255)
    padded = np.pad(np.asarray(resized), ((pad, pad), (pad, pad), (0, 0)), mode="edge")
    atlas.paste(Image.fromarray(padded, mode="RGBA"), (x, y))


def _remap_collada_uv(corner_uvs: np.ndarray, rect: tuple[int, int, int, int], atlas_wh: tuple[int, int]) -> np.ndarray:
    x, y, w, h = rect
    pad = 4.0
    aw, ah = atlas_wh
    uv = np.clip(corner_uvs, 0.0, 1.0).copy()
    uv[:, 1] = 1.0 - uv[:, 1]  # Flip V from Collada bottom-left to glTF top-left
    u = (x + pad + uv[:, 0] * (w - 2 * pad)) / aw
    v = (y + pad + uv[:, 1] * (h - 2 * pad)) / ah
    return np.column_stack((u, v))


def _dedup_mesh_part(
    pos: np.ndarray,
    faces: np.ndarray,
    corner_uvs: np.ndarray,
    joints: np.ndarray,
    weights: np.ndarray,
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Expand corners and deduplicate (vertex_id, uv) seams cleanly; compute smooth normals."""
    flat_v = faces.ravel()
    uv_q = np.round(corner_uvs * 1e5).astype(np.int64)
    keys = np.column_stack((flat_v, uv_q))
    _, first, inv = np.unique(keys, axis=0, return_index=True, return_inverse=True)
    # Sort first indices to preserve deterministic vertex order.
    order = np.argsort(first)
    rank = np.empty_like(order)
    rank[order] = np.arange(len(order))
    first = first[order]
    new_faces = rank[inv.ravel()].reshape(-1, 3)

    v_src = flat_v[first]
    out_pos = pos[v_src].copy()
    out_uv = corner_uvs[first].copy()
    out_j = joints[v_src].copy()
    out_w = weights[v_src].copy()
    out_n = simplify.compute_vertex_normals(out_pos, new_faces)
    return out_pos, out_n, out_uv, new_faces, out_j, out_w


def _merge_parts(
    part_list: list[tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray]],
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    ps, ns, uvs, fs, js, ws = [], [], [], [], [], []
    off = 0
    for p, n, uv, f, j, w in part_list:
        ps.append(p)
        ns.append(n)
        uvs.append(uv)
        fs.append(f + off)
        js.append(j)
        ws.append(w)
        off += len(p)
    return (
        np.vstack(ps),
        np.vstack(ns),
        np.vstack(uvs),
        np.vstack(fs),
        np.vstack(js),
        np.vstack(ws),
    )


def _encode_png_deterministic(img: Image.Image) -> bytes:
    buf = io.BytesIO()
    img.save(buf, format="PNG", compress_level=9, optimize=False)
    return buf.getvalue()


# ---------------------------------------------------------------------------
# Standard glTF 2.0 Rigged GLB Writer
# ---------------------------------------------------------------------------


class RiggedGlbWriter:
    """Deterministic glTF 2.0 writer for rigged multi-LOD characters with embedded PNGs."""

    def __init__(self, copyright_text: str):
        self.blob = bytearray()
        self.doc: dict[str, Any] = {
            "asset": {
                "version": "2.0",
                "generator": "BattleLab mounted-v3 converter 1.0",
                "copyright": copyright_text,
            },
            "scene": 0,
            "scenes": [{"name": "mounted_scene", "nodes": []}],
            "nodes": [],
            "meshes": [],
            "skins": [],
            "materials": [],
            "textures": [],
            "images": [],
            "samplers": [
                {
                    "magFilter": 9729,  # LINEAR
                    "minFilter": 9987,  # LINEAR_MIPMAP_LINEAR
                    "wrapS": 33071,  # CLAMP_TO_EDGE
                    "wrapT": 33071,  # CLAMP_TO_EDGE
                }
            ],
            "animations": [],
            "accessors": [],
            "bufferViews": [],
            "buffers": [],
        }

    def add_buffer_view(self, data: bytes, target: int | None = None) -> int:
        # Ensure 4-byte alignment per glTF 2.0 spec.
        pad = (-len(self.blob)) % 4
        if pad:
            self.blob.extend(bytes(pad))
        bv: dict[str, Any] = {
            "buffer": 0,
            "byteOffset": len(self.blob),
            "byteLength": len(data),
        }
        if target is not None:
            bv["target"] = target
        self.blob.extend(data)
        idx = len(self.doc["bufferViews"])
        self.doc["bufferViews"].append(bv)
        return idx

    def add_accessor(
        self,
        arr: np.ndarray,
        accessor_type: str,
        component_type: int,
        target: int | None = None,
        include_minmax: bool = False,
    ) -> int:
        dtype_map = {5123: "<u2", 5125: "<u4", 5126: "<f4"}
        data = np.asarray(arr, dtype=dtype_map[component_type])
        assert np.isfinite(data).all(), "Non-finite value in glTF accessor"
        bv = self.add_buffer_view(data.tobytes(), target)
        acc: dict[str, Any] = {
            "bufferView": bv,
            "componentType": component_type,
            "count": int(len(data)),
            "type": accessor_type,
        }
        if include_minmax:
            flat = data.reshape(len(data), -1)
            acc["min"] = [float(x) if component_type == 5126 else int(x) for x in flat.min(axis=0)]
            acc["max"] = [float(x) if component_type == 5126 else int(x) for x in flat.max(axis=0)]
        idx = len(self.doc["accessors"])
        self.doc["accessors"].append(acc)
        return idx

    def add_image_texture(self, name: str, png_bytes: bytes) -> int:
        bv = self.add_buffer_view(png_bytes, None)
        img_idx = len(self.doc["images"])
        self.doc["images"].append({"name": name, "mimeType": "image/png", "bufferView": bv})
        tex_idx = len(self.doc["textures"])
        self.doc["textures"].append({"name": name, "sampler": 0, "source": img_idx})
        return tex_idx

    def add_material(self, mat_def: dict[str, Any]) -> int:
        idx = len(self.doc["materials"])
        self.doc["materials"].append(mat_def)
        return idx

    def add_node(self, node_def: dict[str, Any]) -> int:
        idx = len(self.doc["nodes"])
        self.doc["nodes"].append(node_def)
        return idx

    def add_skinned_mesh(
        self,
        name: str,
        pos: np.ndarray,
        normals: np.ndarray,
        uvs: np.ndarray,
        faces: np.ndarray,
        joints: np.ndarray,
        weights: np.ndarray,
        material_idx: int,
    ) -> int:
        assert len(pos) < 65536, f"Vertex count {len(pos)} exceeds uint16 index limit"
        assert faces.max() < len(pos)
        # Ensure strict unit normals & normalized weights before writing float32.
        n_len = np.linalg.norm(normals, axis=1, keepdims=True)
        normals = normals / np.maximum(n_len, 1e-12)
        w_f32 = weights.astype(np.float32)
        w_sum = w_f32.sum(axis=1, keepdims=True)
        w_f32 = w_f32 / np.maximum(w_sum, 1e-12)

        attrs = {
            "POSITION": self.add_accessor(pos, "VEC3", 5126, 34962, include_minmax=True),
            "NORMAL": self.add_accessor(normals, "VEC3", 5126, 34962),
            "TEXCOORD_0": self.add_accessor(uvs, "VEC2", 5126, 34962),
            "JOINTS_0": self.add_accessor(joints, "VEC4", 5123, 34962),
            "WEIGHTS_0": self.add_accessor(w_f32, "VEC4", 5126, 34962),
        }
        indices_acc = self.add_accessor(faces.ravel(), "SCALAR", 5123, 34963)
        mesh_idx = len(self.doc["meshes"])
        self.doc["meshes"].append(
            {
                "name": name,
                "primitives": [{"attributes": attrs, "indices": indices_acc, "material": material_idx}],
            }
        )
        return mesh_idx

    def add_skin(self, name: str, joint_node_ids: list[int], ibms_row_major: list[np.ndarray], skeleton_node: int) -> int:
        # glTF 2.0 stores MAT4 in column-major order (transpose of row-major NumPy 4x4).
        col_major = np.stack([m.T for m in ibms_row_major], axis=0).reshape(len(ibms_row_major), 16)
        ibm_acc = self.add_accessor(col_major, "MAT4", 5126, None)
        idx = len(self.doc["skins"])
        self.doc["skins"].append(
            {
                "name": name,
                "inverseBindMatrices": ibm_acc,
                "joints": joint_node_ids,
                "skeleton": skeleton_node,
            }
        )
        return idx

    def add_animation(
        self,
        name: str,
        times: np.ndarray,
        tracks: list[tuple[int, np.ndarray, np.ndarray, np.ndarray]],
        active_paths: dict[int, set[str]],
    ) -> None:
        t_full_acc = self.add_accessor(times, "SCALAR", 5126, None, include_minmax=True)
        t_pair_acc = self.add_accessor(np.array([times[0], times[-1]], dtype=np.float64), "SCALAR", 5126, None, include_minmax=True)
        samplers = []
        channels = []
        for node_id, ts, qs, ss in tracks:
            paths = active_paths.get(node_id, set())
            if "translation" in paths:
                if float(np.abs(ts - ts[0]).max()) < 1e-5:
                    t_out = self.add_accessor(ts[[0, -1]], "VEC3", 5126, None)
                    samplers.append({"input": t_pair_acc, "interpolation": "LINEAR", "output": t_out})
                else:
                    t_out = self.add_accessor(ts, "VEC3", 5126, None)
                    samplers.append({"input": t_full_acc, "interpolation": "LINEAR", "output": t_out})
                channels.append({"sampler": len(samplers) - 1, "target": {"node": node_id, "path": "translation"}})

            if "rotation" in paths:
                q_norm = qs / np.maximum(np.linalg.norm(qs, axis=1, keepdims=True), 1e-12)
                if float(np.abs(q_norm - q_norm[0]).max()) < 1e-5:
                    q_out = self.add_accessor(q_norm[[0, -1]], "VEC4", 5126, None)
                    samplers.append({"input": t_pair_acc, "interpolation": "LINEAR", "output": q_out})
                else:
                    q_out = self.add_accessor(q_norm, "VEC4", 5126, None)
                    samplers.append({"input": t_full_acc, "interpolation": "LINEAR", "output": q_out})
                channels.append({"sampler": len(samplers) - 1, "target": {"node": node_id, "path": "rotation"}})

            if "scale" in paths:
                if float(np.abs(ss - ss[0]).max()) < 1e-5:
                    s_out = self.add_accessor(ss[[0, -1]], "VEC3", 5126, None)
                    samplers.append({"input": t_pair_acc, "interpolation": "LINEAR", "output": s_out})
                else:
                    s_out = self.add_accessor(ss, "VEC3", 5126, None)
                    samplers.append({"input": t_full_acc, "interpolation": "LINEAR", "output": s_out})
                channels.append({"sampler": len(samplers) - 1, "target": {"node": node_id, "path": "scale"}})

        self.doc["animations"].append({"name": name, "samplers": samplers, "channels": channels})

    def to_glb_bytes(self) -> bytes:
        pad = (-len(self.blob)) % 4
        if pad:
            self.blob.extend(bytes(pad))
        self.doc["buffers"].append({"byteLength": len(self.blob)})
        meta = json.dumps(self.doc, separators=(",", ":")).encode("utf-8")
        meta += b" " * ((-len(meta)) % 4)
        total_len = 12 + 8 + len(meta) + 8 + len(self.blob)
        header = struct.pack("<4s2I", b"glTF", 2, total_len)
        json_hdr = struct.pack("<I4s", len(meta), b"JSON")
        bin_hdr = struct.pack("<I4s", len(self.blob), b"BIN\x00")
        return header + json_hdr + meta + bin_hdr + bytes(self.blob)


# ---------------------------------------------------------------------------
# Motion QA Evaluation (keys + midpoints across every tier)
# ---------------------------------------------------------------------------


def evaluate_clip_motion_qa(
    clip_name: str,
    horse_local: dict[str, tuple[np.ndarray, np.ndarray, np.ndarray]],
    rider_local: dict[str, tuple[np.ndarray, np.ndarray, np.ndarray]],
    horse_order: list[str],
    horse_parents: dict[str, str | None],
    rider_order: list[str],
    rider_parents: dict[str, str | None],
    duration: float,
    loop: bool,
    stride_m: float,
    saddle_local_mat: np.ndarray,
    saddle_to_rider_root: np.ndarray,
    rider_seat_local: np.ndarray,
    sole_locals: dict[str, np.ndarray],
    tier_meshes: dict[str, list[tuple[np.ndarray, np.ndarray, np.ndarray, str]]],
    horse_joint_list: list[str],
    rider_joint_list: list[str],
    horse_ibms: dict[str, np.ndarray],
    rider_ibms: dict[str, np.ndarray],
) -> dict[str, Any]:
    """Evaluate animated transforms at keys AND midpoints for every LOD tier."""
    n_keys = len(horse_local["Horse_root"][0])
    times = np.linspace(0.0, duration, n_keys)
    dt = duration / (n_keys - 1)
    # Sample every keyframe and every midpoint between consecutive keys.
    sample_ts = np.sort(np.concatenate([times, times[:-1] + 0.5 * dt]))

    saddle_positions = []
    rider_seat_positions = []
    hoof_tracks = {k: [] for k in HOOF_ORDER}
    tier_floor_pen = {lod: 0.0 for lod in tier_meshes}

    for st in sample_ts:
        hw = eval_fk_at_time(horse_local, horse_order, horse_parents, times, float(st))
        sad_m = hw["Horse_Spine_1"] @ saddle_local_mat
        rr_m = sad_m @ saddle_to_rider_root
        rw = eval_fk_at_time(rider_local, rider_order, rider_parents, times, float(st), root_parent_mat=rr_m)

        saddle_positions.append(sad_m[:3, 3])
        rseat_w = (rw["rider_hip"] @ np.array([*rider_seat_local, 1.0]))[:3]
        rider_seat_positions.append(rseat_w)
        for hk, cfg in HORSE_LEGS.items():
            sl = sole_locals[hk]
            hoof_tracks[hk].append((hw[cfg["hoof_bone"]] @ np.array([*sl, 1.0]))[:3])

        for lod_name, mesh_parts in tier_meshes.items():
            for m_pos, m_j, m_w, skin_kind in mesh_parts:
                if skin_kind == "horse":
                    sv = skin_vertices_single(m_pos, m_j, m_w, horse_joint_list, hw, horse_ibms)
                else:
                    sv = skin_vertices_single(m_pos, m_j, m_w, rider_joint_list, rw, rider_ibms)
                pen = max(0.0, -float(sv[:, 1].min()))
                if pen > tier_floor_pen[lod_name]:
                    tier_floor_pen[lod_name] = pen

    sad_arr = np.asarray(saddle_positions)
    rseat_arr = np.asarray(rider_seat_positions)
    seat_devs = np.linalg.norm(rseat_arr - sad_arr, axis=1)
    peak_seat_dev = float(seat_devs.max())

    # Loop seam error across reference points (hooves + saddle + rider_seat).
    seam_err = 0.0
    if loop:
        seam_err = max(
            float(np.linalg.norm(sad_arr[0] - sad_arr[-1])),
            float(np.linalg.norm(rseat_arr[0] - rseat_arr[-1])),
            *(float(np.linalg.norm(np.asarray(hoof_tracks[hk])[0] - np.asarray(hoof_tracks[hk])[-1])) for hk in HOOF_ORDER),
        )

    # Planted-hoof drift after compensating for constant forward ground travel (v = stride / duration).
    v_gait = stride_m / duration if (loop and stride_m > 0.0) else 0.0
    peak_drift = 0.0
    hoof_lifts: dict[str, float] = {}
    hoof_z_rom: dict[str, float] = {}
    for hk in HOOF_ORDER:
        tr = np.asarray(hoof_tracks[hk])
        hoof_lifts[hk] = round(float(tr[:, 1].max() - tr[:, 1].min()), 4)
        hoof_z_rom[hk] = round(float(tr[:, 2].max() - tr[:, 2].min()), 4)
        if loop and stride_m > 0.0:
            # Evaluate on periodic samples excluding duplicate endpoint
            tr_p = tr[:-1]
            t_p = sample_ts[:-1]
            ymin = float(tr_p[:, 1].min())
            planted = tr_p[:, 1] <= ymin + 0.012
            runs = _cyclic_stance_segments(planted)
            for run in runs:
                if len(run) < 2:
                    continue
                # World horizontal coordinates with constant forward travel v_gait * elapsed_time:
                xs = np.array([tr_p[idx, 0] for idx in run])
                zs = np.array([tr_p[idx, 2] for idx in run])
                # Handle wrap-around elapsed time cleanly
                el = np.zeros(len(run), dtype=np.float64)
                for k in range(1, len(run)):
                    step_dt = float(t_p[run[k]] - t_p[run[k - 1]])
                    if step_dt < 0:
                        step_dt += duration
                    el[k] = el[k - 1] + step_dt
                world_z = zs + v_gait * el
                drift_x = float(xs.max() - xs.min())
                drift_z = float(world_z.max() - world_z.min())
                peak_drift = max(peak_drift, float(np.hypot(drift_x, drift_z)))
        elif clip_name == "idle":
            drift_xz = np.hypot(tr[:, 0] - tr[0, 0], tr[:, 2] - tr[0, 2]).max()
            peak_drift = max(peak_drift, float(drift_xz))

    return {
        "peakRiderToSeatDeviationMetres": round(peak_seat_dev, 5),
        "peakPlantedHoofDriftMetres": round(peak_drift, 5),
        "maxLoopSeamErrorMetres": round(seam_err, 6),
        "maxFloorPenetrationByTierMetres": {k: round(v, 5) for k, v in tier_floor_pen.items()},
        "hoofLiftMetres": hoof_lifts,
        "hoofStrideSwingZMetres": hoof_z_rom,
    }


# ---------------------------------------------------------------------------
# Main Build Pipeline
# ---------------------------------------------------------------------------


def build_pack(cache_dir: Path, out_dir: Path, sources_path: Path, offline: bool = False) -> dict[str, Any]:
    files = verify_and_fetch_sources(cache_dir, sources_path, offline=offline)
    out_dir.mkdir(parents=True, exist_ok=True)

    # 1. Load shared horse geometry & props to discover exact used joints & IBMs.
    horse_body_raw = load_dae_geometry(files["meshes/skeletal/horse_lusitano.dae"])
    mane_raw = load_dae_geometry(files["meshes/props/horse/hair_mane_01.dae"])
    tail_raw = load_dae_geometry(files["meshes/props/horse/hair_tail_01.dae"])
    rein_raw = load_dae_geometry(files["meshes/props/horse/rein_01.dae"])
    blanket_short_raw = load_dae_geometry(files["meshes/props/horse/blanket_short.dae"])
    blanket_full_raw = load_dae_geometry(files["meshes/props/horse/blanket_full_back.dae"])
    chest_band_raw = load_dae_geometry(files["meshes/props/horse/chest_colorband_01.dae"])
    head_raw = load_dae_geometry(files["meshes/props/new/dude_head.dae"])

    horse_used_joints: set[str] = set()
    for part in (horse_body_raw, mane_raw, tail_raw, rein_raw, blanket_short_raw, blanket_full_raw, chest_band_raw):
        for jlist in part["skin"]["v_joint_names"]:
            horse_used_joints.update(jlist)
    for cfg in HORSE_LEGS.values():
        horse_used_joints.add(cfg["hoof_bone"])
        horse_used_joints.update(cfg["chain"])
    horse_used_joints.update(["Horse_root", "Horse_Spine", "Horse_Spine_1", "Horse_Spine_2", "Horse_Neck"])

    # 2. Load raw animations for horse and rider.
    horse_anims_raw: dict[str, dict[str, Any]] = {}
    rider_anims_raw: dict[str, dict[str, Any]] = {}
    for cname, (hrel, rrel, n_keys, _dur, loop) in CLIPS_SPEC.items():
        horse_anims_raw[cname] = load_dae_animation(files[hrel], "Horse_Armature", n_keys, loop)
        rider_anims_raw[cname] = load_dae_animation(files[rrel], "Biped", n_keys, loop)

    # Build clean pruned anatomical horse tree from idle_01 hierarchy.
    horse_order, horse_parents = build_pruned_tree(
        horse_anims_raw["idle"]["parents"],
        horse_anims_raw["idle"]["order"],
        "Horse_root",
        horse_used_joints,
    )
    horse_joint_map = {jn: i for i, jn in enumerate(horse_order)}
    horse_ibms = {jn: horse_body_raw["skin"]["ibms"][jn] for jn in horse_order}

    # Build clean pruned anatomical rider tree (shared across m_pants and m_tunic_long).
    rider_body_raws = {
        "outrider": load_dae_geometry(files[VARIANTS["outrider"]["riderBodyMesh"]]),
        "warden": load_dae_geometry(files[VARIANTS["warden"]["riderBodyMesh"]]),
    }
    rider_used_raw: set[str] = {"hip", "spine", "spine1", "chest", "neck", "head"}
    for rb in rider_body_raws.values():
        for jlist in rb["skin"]["v_joint_names"]:
            rider_used_raw.update(jlist)
    for side in ("L", "R"):
        rider_used_raw.update([f"shoulder_{side}", f"arm_{side}", f"forearm_{side}", f"hand_{side}", f"thigh_{side}", f"leg_{side}", f"foot_{side}"])

    rider_raw_order, rider_raw_parents = build_pruned_tree(
        rider_anims_raw["idle"]["parents"],
        rider_anims_raw["idle"]["order"],
        "hip",
        rider_used_raw,
    )
    rider_order = ["rider_" + jn for jn in rider_raw_order]
    rider_parents = {
        "rider_" + jn: (None if rider_raw_parents[jn] is None else "rider_" + rider_raw_parents[jn])
        for jn in rider_raw_order
    }
    rider_joint_map = {jn: i for i, jn in enumerate(rider_order)}

    # Compute exact head -> prop-head local transform in glTF space from rider idle frame 0.
    head_to_prop_head = (
        np.linalg.inv(rider_anims_raw["idle"]["world"]["head"][0])
        @ rider_anims_raw["idle"]["world"]["prop-head"][0]
    )

    # Helper to encode top-4 skin arrays for any Collada mesh part.
    def encode_skin(skin_info, j_map, prefix=""):
        n_v = len(skin_info["v_joint_names"])
        j_arr = np.zeros((n_v, 4), dtype=np.uint16)
        w_arr = np.zeros((n_v, 4), dtype=np.float32)
        for vi, (jns, ws) in enumerate(zip(skin_info["v_joint_names"], skin_info["v_weights"])):
            for slot, (jn, wv) in enumerate(zip(jns, ws)):
                j_arr[vi, slot] = j_map[prefix + jn]
                w_arr[vi, slot] = wv
        return j_arr, w_arr

    horse_body_j, horse_body_w = encode_skin(horse_body_raw["skin"], horse_joint_map)

    # 3. Calibrate idle ground floor (Y = 0) and exact sole-contact local offsets on all 4 hooves.
    idle_h_local = world_to_local_trs(horse_anims_raw["idle"]["world"], horse_order, horse_parents)
    idle_h_world = eval_fk(idle_h_local, horse_order, horse_parents)
    idle_verts_0 = skin_vertices_single(
        horse_body_raw["pos"], horse_body_j, horse_body_w, horse_order, {k: v[0] for k, v in idle_h_world.items()}, horse_ibms
    )
    idle_floor_lift = -float(idle_verts_0[:, 1].min())
    idle_h_local["Horse_root"][0][:, 1] += idle_floor_lift
    idle_h_world = eval_fk(idle_h_local, horse_order, horse_parents)
    idle_verts_0 = skin_vertices_single(
        horse_body_raw["pos"], horse_body_j, horse_body_w, horse_order, {k: v[0] for k, v in idle_h_world.items()}, horse_ibms
    )

    # Compute exact sole contact point for each hoof in its hoof bone's local space.
    sole_locals: dict[str, np.ndarray] = {}
    idle_hoof_rots: dict[str, np.ndarray] = {}
    for hk, cfg in HORSE_LEGS.items():
        hb = cfg["hoof_bone"]
        m_hb = idle_h_world[hb][0]
        idle_hoof_rots[hk] = m_hb[:3, :3].copy()
        bp = m_hb[:3, 3]
        # Lowest vertices near this hoof in XZ.
        near = idle_verts_0[np.hypot(idle_verts_0[:, 0] - bp[0], idle_verts_0[:, 2] - bp[2]) < 0.20]
        sole_world = np.array([bp[0], float(near[:, 1].min()), bp[2]], dtype=np.float64)
        sole_locals[hk] = (np.linalg.inv(m_hb) @ np.array([*sole_world, 1.0]))[:3]

    # 4. Calibrate documented saddle_seat <-> rider_root <-> rider_seat transforms!
    # In idle frame 0, place rider pelvis using 0 A.D. prop_rider @ hip, and place saddle_seat
    # directly underneath the rider's pelvis on top of the saddle surface (2.5 cm below hip center).
    prop_rider_idle0 = horse_anims_raw["idle"]["world"]["prop_rider"][0].copy()
    prop_rider_idle0[1, 3] += idle_floor_lift
    rider_hip_idle0_world = prop_rider_idle0 @ rider_anims_raw["idle"]["world"]["hip"][0]
    hip_pos_idle0 = rider_hip_idle0_world[:3, 3]
    saddle_world_pos_idle0 = np.array([0.0, hip_pos_idle0[1] - SADDLE_SEAT_OFFSET_Y, hip_pos_idle0[2]], dtype=np.float64)

    # saddle_seat is rigidly attached to Horse_Spine_1 with upright world orientation in idle frame 0.
    saddle_world_idle0 = np.eye(4, dtype=np.float64)
    saddle_world_idle0[:3, 3] = saddle_world_pos_idle0
    saddle_local_mat = np.linalg.inv(idle_h_world["Horse_Spine_1"][0]) @ saddle_world_idle0
    saddle_t, saddle_q, _ = mat_to_trs(saddle_local_mat)

    # Documented constant transform from saddle_seat -> rider_root: vertical +0.025 m seat-to-pelvis offset.
    saddle_to_rider_root = np.eye(4, dtype=np.float64)
    saddle_to_rider_root[:3, 3] = np.array([0.0, SADDLE_SEAT_OFFSET_Y, 0.0], dtype=np.float64)

    # rider_seat is rigidly attached to rider_hip at the exact bottom seat contact point (coincides
    # with saddle_seat in idle frame 0).
    rider_root_world_idle0 = saddle_world_idle0 @ saddle_to_rider_root
    rider_hip_local_idle0 = np.linalg.inv(rider_root_world_idle0) @ rider_hip_idle0_world
    rider_hip_local_idle0[:3, 3] = np.array([0.0, 0.0, 0.0], dtype=np.float64)
    rider_seat_local = (np.linalg.inv(rider_hip_local_idle0) @ np.array([0.0, -SADDLE_SEAT_OFFSET_Y, 0.0, 1.0]))[:3]

    # Reference mean hip offset relative to prop_rider in idle (for normalizing clip-to-clip offsets).
    idle_hip_rel_mean = rider_anims_raw["idle"]["world"]["hip"][:, :3, 3].mean(axis=0)

    # 5. Refine all 4 base clips (idle, walk, trot, gallop) + synthesize settle!
    horse_clips: dict[str, dict[str, tuple[np.ndarray, np.ndarray, np.ndarray]]] = {}
    rider_clips: dict[str, dict[str, tuple[np.ndarray, np.ndarray, np.ndarray]]] = {}
    clip_meta: dict[str, dict[str, Any]] = {}

    for cname, (hrel, rrel, n_keys, dur, loop) in CLIPS_SPEC.items():
        if cname == "idle":
            h_loc = idle_h_local
            stride_m = 0.0
        else:
            h_loc = world_to_local_trs(horse_anims_raw[cname]["world"], horse_order, horse_parents)
            stride_m = refine_horse_locomotion(
                cname,
                h_loc,
                horse_order,
                horse_parents,
                dur,
                sole_locals,
                idle_hoof_rots,
                horse_body_raw["pos"],
                horse_body_j,
                horse_body_w,
                horse_order,
                horse_ibms,
            )

        h_world = eval_fk(h_loc, horse_order, horse_parents)
        saddle_w = h_world["Horse_Spine_1"] @ saddle_local_mat
        rider_root_w = saddle_w @ saddle_to_rider_root

        # Convert rider clip into rider_root space while normalizing clip-to-clip mean seat jump
        # and preserving natural bounded vertical/fore-aft saddle suspension!
        r_raw_w = rider_anims_raw[cname]["world"]
        r_prefixed_w = {"rider_" + jn: r_raw_w[jn].copy() for jn in rider_raw_order}
        r_loc = world_to_local_trs(r_prefixed_w, rider_order, rider_parents)

        # Express rider_hip relative to rider_root: remove raw 0 A.D. clip-to-clip mean offset shift
        # while retaining organic dynamic riding motion around saddle_seat!
        hip_rel_pos = r_raw_w["hip"][:, :3, 3]
        hip_delta = hip_rel_pos - hip_rel_pos.mean(axis=0)
        # Keep dynamic posting/gallop excursion realistic and bounded (max ~3.5 cm in gallop).
        dyn_scale = {"idle": 1.0, "walk": 1.0, "trot": 0.85, "gallop": 0.65}[cname]
        hip_delta = hip_delta * dyn_scale
        # Compute rider_hip local transform under rider_root using prop_rider orientation diff.
        pr_world_raw = horse_anims_raw[cname]["world"]["prop_rider"]
        for f in range(n_keys):
            # Target world rotation of rider_hip from 0 A.D. prop_rider @ hip
            R_hip_w = (pr_world_raw[f] @ r_raw_w["hip"][f])[:3, :3]
            R_rr_w = rider_root_w[f, :3, :3]
            r_loc["rider_hip"][0][f] = hip_delta[f]
            r_loc["rider_hip"][1][f] = rot_to_quat(R_rr_w.T @ R_hip_w)
            r_loc["rider_hip"][2][f] = np.ones(3, dtype=np.float64)
        if loop:
            for jn in rider_order:
                ts, qs, ss = r_loc[jn]
                ts[-1] = ts[0].copy()
                qs[-1] = qs[0].copy()
                ss[-1] = ss[0].copy()
                r_loc[jn] = (ts, enforce_quat_continuity(qs), ss)
        else:
            r_loc["rider_hip"] = (
                r_loc["rider_hip"][0],
                enforce_quat_continuity(r_loc["rider_hip"][1]),
                r_loc["rider_hip"][2],
            )

        # Apply unarmed 2-bone rein grip IK to both rider arms across all frames!
        apply_unarmed_rein_ik(r_loc, rider_order, rider_parents, saddle_w, h_world, saddle_to_rider_root, cname)
        if loop:
            for jn in rider_order:
                ts, qs, ss = r_loc[jn]
                ts[-1] = ts[0].copy()
                qs[-1] = qs[0].copy()
                ss[-1] = ss[0].copy()
                r_loc[jn] = (ts, enforce_quat_continuity(qs), ss)

        horse_clips[cname] = h_loc
        rider_clips[cname] = r_loc
        clip_meta[cname] = {
            "durationSec": dur,
            "keyframeCount": n_keys,
            "fps": round((n_keys - 1) / dur, 2),
            "loop": loop,
            "seamJoinMethod": "Exact closed cycle: final keyframe duplicates keyframe 0 with canonical hemisphere-aligned quaternions.",
            "strideMetres": stride_m,
            "impliedSpeedMps": round(stride_m / dur, 3) if dur > 0 else 0.0,
            "strideMeasurementMethod": (
                "Static standing pose (zero ground travel)."
                if stride_m == 0.0
                else "Median backward Z travel of planted hooves over cyclic stance phase divided by stance duration, multiplied by cycle duration; stance hooves then locked to constant -stride/duration via DLS leg IK."
            ),
            "sourceHorseClip": hrel,
            "sourceRiderClip": rrel,
        }

    # Build non-looped stop/settle clip.
    settle_h, settle_r, settle_dur, settle_travel = build_settle_clip(
        horse_clips["walk"],
        rider_clips["walk"],
        horse_clips["idle"],
        rider_clips["idle"],
        horse_order,
        horse_parents,
        rider_order,
        rider_parents,
        CLIPS_SPEC["walk"][3],
        clip_meta["walk"]["strideMetres"],
        saddle_local_mat,
        saddle_to_rider_root,
        sole_locals,
        idle_hoof_rots,
        horse_body_raw["pos"],
        horse_body_j,
        horse_body_w,
        horse_order,
        horse_ibms,
    )
    horse_clips["settle"] = settle_h
    rider_clips["settle"] = settle_r
    clip_meta["settle"] = {
        "durationSec": settle_dur,
        "keyframeCount": len(settle_h["Horse_root"][0]),
        "fps": round((len(settle_h["Horse_root"][0]) - 1) / settle_dur, 2),
        "loop": False,
        "seamJoinMethod": "Non-looping transition: starts from walk keyframe 0 and ends on exact idle keyframe 0 pose.",
        "strideMetres": settle_travel,
        "impliedSpeedMps": round(settle_travel / settle_dur, 3),
        "strideMeasurementMethod": "Integral of quadratically decaying walk speed v(t)=v_walk*(1-t/T)^2 over 0.90 s deceleration into exact idle stance.",
        "sourceHorseClip": "animation/quadraped/horse_walk.dae -> animation/quadraped/horse_idle_01.dae (synthesized blend)",
        "sourceRiderClip": "animation/biped/rider/cavalry/generic/walk_relax.dae -> animation/biped/rider/cavalry/generic/idle_relax_01.dae (synthesized blend)",
    }

    # 6. Build each self-contained variant GLB & measure geometry, LOD errors, and motion QA!
    manifest_variants: dict[str, Any] = {}
    for vname, vcfg in VARIANTS.items():
        # Atlas layout (768x512 RGBA; alpha = inverse team color mask, 0 = full team, 255 = untinted).
        atlas = Image.new("RGBA", ATLAS_SIZE, (0, 0, 0, 255))
        tile_horse = (0, 0, 512, 256)
        tile_blanket = (512, 0, 256, 256)
        tile_rider_body = (0, 256, 256, 256)
        tile_rider_head = (256, 256, 128, 128)
        tile_rein = (384, 256, 128, 64)
        tile_chest = (384, 320, 128, 64)

        _paste_tile(atlas, Image.open(files[vcfg["horseTexture"]]), tile_horse, force_opaque=True)
        _paste_tile(atlas, Image.open(files[vcfg["blanketTexture"]]), tile_blanket, force_opaque=False)
        _paste_tile(atlas, Image.open(files[vcfg["riderHeadTexture"]]), tile_rider_head, force_opaque=True)
        _paste_tile(atlas, Image.open(files["textures/skins/props/horse/head_straps.png"]), tile_rein, force_opaque=True)
        if vcfg["chestBandTexture"] is not None:
            _paste_tile(atlas, Image.open(files[vcfg["chestBandTexture"]]), tile_chest, force_opaque=False)

        # Rider body outfit texture (procedural fictional riding cloth with clear team panels).
        rb_raw = rider_body_raws[vname]
        rider_outfit_img, rb_uv_remapped = garments.rider_body_texture(
            rb_raw["pos"], rb_raw["faces"], rb_raw["corner_uvs"], vname
        )
        _paste_tile(atlas, rider_outfit_img, tile_rider_body, force_opaque=False)
        gear_rects = garments.paint_gear_atlas_tiles(atlas, vname)

        # Hair alpha-cutout texture (256x128 RGBA, alphaMode: MASK).
        hair_img = _resize_preserve_alpha(Image.open(files[vcfg["hairTexture"]]), HAIR_SIZE)

        opaque_png = _encode_png_deterministic(atlas)
        hair_png = _encode_png_deterministic(hair_img)

        # Measure team-color mask coverage on the opaque atlas (pixels with alpha < 128).
        atlas_arr = np.asarray(atlas)
        team_mask_pct = round(float((atlas_arr[:, :, 3] < 128).mean() * 100.0), 2)

        # Rider IBMs exact to this variant's rider mesh.
        rider_ibms = {"rider_" + jn: rb_raw["skin"]["ibms"][jn] for jn in rider_raw_order}

        # Assemble LOD0 named parts!
        # Part 1: horse_body
        hb_uv = _remap_collada_uv(horse_body_raw["corner_uvs"], tile_horse, ATLAS_SIZE)
        p_hb = _dedup_mesh_part(horse_body_raw["pos"], horse_body_raw["faces"], hb_uv, horse_body_j, horse_body_w)

        # Part 2: horse_tack (blanket + rein + optional chest band + optional warden cantle roll)
        tack_pieces = []
        blk_raw = blanket_short_raw if vname == "outrider" else blanket_full_raw
        blk_j, blk_w = encode_skin(blk_raw["skin"], horse_joint_map)
        tack_pieces.append(
            _dedup_mesh_part(blk_raw["pos"], blk_raw["faces"], _remap_collada_uv(blk_raw["corner_uvs"], tile_blanket, ATLAS_SIZE), blk_j, blk_w)
        )
        rein_j, rein_w = encode_skin(rein_raw["skin"], horse_joint_map)
        tack_pieces.append(
            _dedup_mesh_part(rein_raw["pos"], rein_raw["faces"], _remap_collada_uv(rein_raw["corner_uvs"], tile_rein, ATLAS_SIZE), rein_j, rein_w)
        )
        if vcfg["chestBandMesh"] is not None:
            cb_j, cb_w = encode_skin(chest_band_raw["skin"], horse_joint_map)
            tack_pieces.append(
                _dedup_mesh_part(
                    chest_band_raw["pos"],
                    chest_band_raw["faces"],
                    _remap_collada_uv(chest_band_raw["corner_uvs"], tile_chest, ATLAS_SIZE),
                    cb_j,
                    cb_w,
                )
            )
        extra_tack = garments.build_horse_extra_tack(vname, horse_joint_map, gear_rects, ATLAS_SIZE)
        if extra_tack is not None:
            et_p, et_uv, et_f, et_j, et_w = extra_tack
            et_n = simplify.compute_vertex_normals(et_p, et_f)
            tack_pieces.append((et_p, et_n, et_uv, et_f, et_j, et_w))
        p_htack = _merge_parts(tack_pieces)

        # Part 3: horse_hair (mane + tail sharing hair_cutout 256x128 UV directly)
        mane_j, mane_w = encode_skin(mane_raw["skin"], horse_joint_map)
        mane_uv = np.clip(mane_raw["corner_uvs"], 0.0, 1.0).copy()
        mane_uv[:, 1] = 1.0 - mane_uv[:, 1]
        tail_j, tail_w = encode_skin(tail_raw["skin"], horse_joint_map)
        tail_uv = np.clip(tail_raw["corner_uvs"], 0.0, 1.0).copy()
        tail_uv[:, 1] = 1.0 - tail_uv[:, 1]
        p_hhair = _merge_parts(
            [
                _dedup_mesh_part(mane_raw["pos"], mane_raw["faces"], mane_uv, mane_j, mane_w),
                _dedup_mesh_part(tail_raw["pos"], tail_raw["faces"], tail_uv, tail_j, tail_w),
            ]
        )

        # Part 4: rider_body (body + head placed cleanly in rider_head bind space!)
        rb_j, rb_w = encode_skin(rb_raw["skin"], rider_joint_map, prefix="rider_")
        rb_uv = _remap_collada_uv(rb_uv_remapped, tile_rider_body, ATLAS_SIZE)
        p_rb_only = _dedup_mesh_part(rb_raw["pos"], rb_raw["faces"], rb_uv, rb_j, rb_w)

        # Transform dude_head from prop-head local coordinates into rider_head bind space!
        head_bind_mat = np.linalg.inv(rider_ibms["rider_head"]) @ head_to_prop_head @ head_raw["node_mat"]
        hd_pos = (head_bind_mat @ np.column_stack((head_raw["pos"], np.ones(len(head_raw["pos"])))).T).T[:, :3]
        hd_j = np.zeros((len(hd_pos), 4), dtype=np.uint16)
        hd_w = np.zeros((len(hd_pos), 4), dtype=np.float32)
        hd_j[:, 0] = rider_joint_map["rider_head"]
        hd_w[:, 0] = 1.0
        hd_uv = _remap_collada_uv(head_raw["corner_uvs"], tile_rider_head, ATLAS_SIZE)
        p_head = _dedup_mesh_part(hd_pos, head_raw["faces"], hd_uv, hd_j, hd_w)
        p_rbody = _merge_parts([p_rb_only, p_head])

        # Part 5: rider_gear (fictional unarmed headwear, scarf/mantle, cloak, packs, cuffs)
        rg_p, rg_uv, rg_f, rg_j, rg_w = garments.build_rider_gear(vname, rider_joint_map, gear_rects, ATLAS_SIZE)
        rg_n = simplify.compute_vertex_normals(rg_p, rg_f)
        p_rgear = (rg_p, rg_n, rg_uv, rg_f, rg_j, rg_w)

        lod0_parts = {
            "horse_body": p_hb,
            "horse_tack": p_htack,
            "horse_hair": p_hhair,
            "rider_body": p_rbody,
            "rider_gear": p_rgear,
        }

        # Build LOD1 and LOD2 via deterministic QEM simplification!
        # Pin bottom hoof vertices on horse_body so hooves never lose ground contact when simplified.
        hb_pin = p_hb[0][:, 1] < 0.075
        lod1_raw: dict[str, Any] = {}
        lod2_raw: dict[str, Any] = {}
        for pname, part in lod0_parts.items():
            pos0, _n0, uv0, f0, j0, w0 = part
            b1, b2 = vcfg["lodBudgets"][pname]
            pin = hb_pin if pname == "horse_body" else None
            s1 = simplify.simplify_part(pos0, uv0, f0, j0, w0, b1, pin_mask=pin)
            s2 = simplify.simplify_part(pos0, uv0, f0, j0, w0, b2, pin_mask=pin)
            if pname == "horse_tack":
                # Small outward normal bias prevents coarse horse_body flank chords from poking through
                # the fitted saddle cloth and chest band at medium and distant tiers.
                s1 = (s1[0] + s1[1] * 0.008, s1[1], s1[2], s1[3], s1[4], s1[5])
                s2 = (s2[0] + s2[1] * 0.018, s2[1], s2[2], s2[3], s2[4], s2[5])
            lod1_raw[pname] = s1
            lod2_raw[pname] = s2

        # Tier primitive packing (decreasing draw primitives: LOD0=5, LOD1=4, LOD2=3).
        # Each entry: (part_name, mesh_tuple, skin_kind, material_idx)
        tiers_spec = {
            "LOD0": [
                ("horse_body", lod0_parts["horse_body"], "horse", 0),
                ("horse_tack", lod0_parts["horse_tack"], "horse", 0),
                ("horse_hair", lod0_parts["horse_hair"], "horse", 1),
                ("rider_body", lod0_parts["rider_body"], "rider", 0),
                ("rider_gear", lod0_parts["rider_gear"], "rider", 0),
            ],
            "LOD1": [
                ("horse_body", lod1_raw["horse_body"], "horse", 0),
                ("horse_tack", lod1_raw["horse_tack"], "horse", 0),
                ("horse_hair", lod1_raw["horse_hair"], "horse", 1),
                ("rider_body", _merge_parts([lod1_raw["rider_body"], lod1_raw["rider_gear"]]), "rider", 0),
            ],
            "LOD2": [
                ("horse_body", _merge_parts([lod2_raw["horse_body"], lod2_raw["horse_tack"]]), "horse", 0),
                ("horse_hair", lod2_raw["horse_hair"], "horse", 1),
                ("rider_body", _merge_parts([lod2_raw["rider_body"], lod2_raw["rider_gear"]]), "rider", 0),
            ],
        }

        # Measure geometric surface error (LOD1 & LOD2 vs LOD0) across 12 representative poses spanning all 5 clips!
        pose_samples = []
        pose_fracs = {
            "idle": (0.0, 0.5),
            "walk": (0.0, 0.35, 0.70),
            "trot": (0.0, 0.35, 0.70),
            "gallop": (0.15, 0.55),
            "settle": (0.35, 0.75),
        }
        for cname, fracs in pose_fracs.items():
            dur = clip_meta[cname]["durationSec"]
            h_loc = horse_clips[cname]
            r_loc = rider_clips[cname]
            n_k = len(h_loc["Horse_root"][0])
            ts_c = np.linspace(0.0, dur, n_k)
            for frac in fracs:
                hw = eval_fk_at_time(h_loc, horse_order, horse_parents, ts_c, frac * dur)
                sad_m = hw["Horse_Spine_1"] @ saddle_local_mat
                rr_m = sad_m @ saddle_to_rider_root
                rw = eval_fk_at_time(r_loc, rider_order, rider_parents, ts_c, frac * dur, root_parent_mat=rr_m)
                pose_samples.append((hw, rw))

        def eval_tier_frames(tier_list):
            frames_v = []
            merged_faces = []
            off = 0
            for _, (mp, _, _, mf, _, _), _, _ in tier_list:
                merged_faces.append(mf + off)
                off += len(mp)
            all_faces = np.vstack(merged_faces)
            for hw, rw in pose_samples:
                vs = []
                for _, (mp, _, _, _, mj, mw), sk, _ in tier_list:
                    if sk == "horse":
                        vs.append(skin_vertices_single(mp, mj, mw, horse_order, hw, horse_ibms))
                    else:
                        vs.append(skin_vertices_single(mp, mj, mw, rider_order, rw, rider_ibms))
                frames_v.append(np.vstack(vs))
            return np.stack(frames_v, axis=0), all_faces

        ref_frames, _ = eval_tier_frames(tiers_spec["LOD0"])
        idle_bbox_verts = ref_frames[0]
        bbox_min = [round(float(x), 4) for x in idle_bbox_verts.min(axis=0)]
        bbox_max = [round(float(x), 4) for x in idle_bbox_verts.max(axis=0)]
        bbox_size = [round(float(b - a), 4) for a, b in zip(bbox_min, bbox_max)]

        # Assemble GLB!
        copyright_str = (
            "© 2009 Wildfire Games http://www.wildfiregames.com/ | "
            "BattleLab Contributors mounted adaptation CC BY-SA 3.0 http://creativecommons.org/licenses/by-sa/3.0/"
        )
        glb = RiggedGlbWriter(copyright_str)
        tex_opaque = glb.add_image_texture("mounted_opaque_atlas", opaque_png)
        tex_hair = glb.add_image_texture("mounted_hair_cutout", hair_png)
        glb.add_material(
            {
                "name": "mounted_opaque",
                "doubleSided": True,
                "alphaMode": "OPAQUE",
                "pbrMetallicRoughness": {
                    "baseColorTexture": {"index": tex_opaque},
                    "metallicFactor": 0.0,
                    "roughnessFactor": 0.78,
                },
            }
        )
        glb.add_material(
            {
                "name": "mounted_hair_cutout",
                "doubleSided": True,
                "alphaMode": "MASK",
                "alphaCutoff": 0.45,
                "pbrMetallicRoughness": {
                    "baseColorTexture": {"index": tex_hair},
                    "metallicFactor": 0.0,
                    "roughnessFactor": 0.85,
                },
            }
        )

        # Create root and skeleton hierarchy nodes (initial pose = idle frame 0).
        root_node_id = glb.add_node({"name": "mounted_root", "children": []})
        glb.doc["scenes"][0]["nodes"].append(root_node_id)

        horse_node_ids: dict[str, int] = {}
        for jn in horse_order:
            t0 = horse_clips["idle"][jn][0][0]
            q0 = horse_clips["idle"][jn][1][0]
            s0 = horse_clips["idle"][jn][2][0]
            ndef: dict[str, Any] = {
                "name": jn,
                "translation": [float(x) for x in t0],
                "rotation": [float(x) for x in q0],
            }
            if float(np.abs(s0 - 1.0).max()) > 5e-4:
                ndef["scale"] = [float(x) for x in s0]
            nid = glb.add_node(ndef)
            horse_node_ids[jn] = nid
            pnm = horse_parents[jn]
            parent_id = root_node_id if pnm is None else horse_node_ids[pnm]
            glb.doc["nodes"][parent_id].setdefault("children", []).append(nid)

        # Named hoof reference socket nodes under the 4 horse hoof bones.
        for hk, cfg in HORSE_LEGS.items():
            sl = sole_locals[hk]
            hid = glb.add_node({"name": hk, "translation": [float(x) for x in sl]})
            glb.doc["nodes"][horse_node_ids[cfg["hoof_bone"]]].setdefault("children", []).append(hid)

        # Named saddle_seat socket under Horse_Spine_1, carrying rider_root -> rider skeleton -> rider_seat!
        saddle_node_id = glb.add_node(
            {
                "name": "saddle_seat",
                "translation": [float(x) for x in saddle_t],
                "rotation": [float(x) for x in saddle_q],
                "children": [],
            }
        )
        glb.doc["nodes"][horse_node_ids["Horse_Spine_1"]].setdefault("children", []).append(saddle_node_id)

        rider_root_id = glb.add_node(
            {
                "name": "rider_root",
                "translation": [0.0, float(SADDLE_SEAT_OFFSET_Y), 0.0],
                "rotation": [0.0, 0.0, 0.0, 1.0],
                "children": [],
            }
        )
        glb.doc["nodes"][saddle_node_id]["children"].append(rider_root_id)

        rider_node_ids: dict[str, int] = {}
        for jn in rider_order:
            t0 = rider_clips["idle"][jn][0][0]
            q0 = rider_clips["idle"][jn][1][0]
            ndef = {
                "name": jn,
                "translation": [float(x) for x in t0],
                "rotation": [float(x) for x in q0],
            }
            nid = glb.add_node(ndef)
            rider_node_ids[jn] = nid
            pnm = rider_parents[jn]
            parent_id = rider_root_id if pnm is None else rider_node_ids[pnm]
            glb.doc["nodes"][parent_id].setdefault("children", []).append(nid)

        # Named rider_seat reference node under rider_hip.
        rseat_node_id = glb.add_node({"name": "rider_seat", "translation": [float(x) for x in rider_seat_local]})
        glb.doc["nodes"][rider_node_ids["rider_hip"]].setdefault("children", []).append(rseat_node_id)

        # Add horse_skin (0) and rider_skin (1).
        horse_skin_id = glb.add_skin(
            "horse_skin",
            [horse_node_ids[jn] for jn in horse_order],
            [horse_ibms[jn] for jn in horse_order],
            horse_node_ids["Horse_root"],
        )
        rider_skin_id = glb.add_skin(
            "rider_skin",
            [rider_node_ids[jn] for jn in rider_order],
            [rider_ibms[jn] for jn in rider_order],
            rider_root_id,
        )

        # Add LOD0, LOD1, LOD2 node groups and skinned mesh primitives.
        lod_metrics: dict[str, Any] = {}
        for lod_name in ("LOD0", "LOD1", "LOD2"):
            tier_list = tiers_spec[lod_name]
            lod_group_id = glb.add_node({"name": lod_name, "children": []})
            glb.doc["nodes"][root_node_id]["children"].append(lod_group_id)

            total_verts = 0
            total_tris = 0
            part_names = []
            part_breakdown = {}
            for pname, (mp, mn, muv, mf, mj, mw), sk, mat_idx in tier_list:
                node_name = f"{pname}_{lod_name}"
                mesh_id = glb.add_skinned_mesh(node_name, mp, mn, muv, mf, mj, mw, mat_idx)
                skin_id = horse_skin_id if sk == "horse" else rider_skin_id
                mnode_id = glb.add_node({"name": node_name, "mesh": mesh_id, "skin": skin_id})
                glb.doc["nodes"][lod_group_id]["children"].append(mnode_id)
                total_verts += int(len(mp))
                total_tris += int(len(mf))
                part_names.append(node_name)
                part_breakdown[node_name] = {"vertices": int(len(mp)), "triangles": int(len(mf)), "skin": sk, "material": "mounted_opaque" if mat_idx == 0 else "mounted_hair_cutout"}

            if lod_name == "LOD0":
                surf_err = [0.0, 0.0, 0.0]
            else:
                tf, tfaces = eval_tier_frames(tier_list)
                surf_err = simplify.measure_surface_error(ref_frames, tf, tfaces)

            lod_metrics[lod_name] = {
                "vertices": total_verts,
                "triangles": total_tris,
                "drawPrimitives": len(tier_list),
                "triangleReductionPctVsLOD0": (
                    0.0
                    if lod_name == "LOD0"
                    else round((1.0 - total_tris / lod_metrics["LOD0"]["triangles"]) * 100.0, 2)
                ),
                "errorMetresP50P95Max": surf_err,
                "parts": part_names,
                "partBreakdown": part_breakdown,
            }

        # Discover which (node, path) channels ever deviate from the node's idle frame-0 rest pose
        # across ANY clip. Globally-static channels (e.g. fixed child translations) are omitted cleanly.
        clip_names_ordered = ("idle", "walk", "trot", "gallop", "settle")
        active_paths: dict[int, set[str]] = {}
        for jn in horse_order:
            nid = horse_node_ids[jn]
            t_rest, q_rest, s_rest = horse_clips["idle"][jn][0][0], horse_clips["idle"][jn][1][0], horse_clips["idle"][jn][2][0]
            paths: set[str] = set()
            for cname in clip_names_ordered:
                ts, qs, ss = horse_clips[cname][jn]
                if float(np.abs(ts - t_rest).max()) > 1e-5:
                    paths.add("translation")
                q_dots = np.abs(np.sum(qs * q_rest[None, :], axis=1))
                if float((1.0 - q_dots).max()) > 1e-6:
                    paths.add("rotation")
                if float(np.abs(ss - s_rest).max()) > 5e-4 or float(np.abs(ss - 1.0).max()) > 5e-4:
                    paths.add("scale")
            if paths:
                active_paths[nid] = paths
        for jn in rider_order:
            nid = rider_node_ids[jn]
            t_rest, q_rest, s_rest = rider_clips["idle"][jn][0][0], rider_clips["idle"][jn][1][0], rider_clips["idle"][jn][2][0]
            paths = set()
            for cname in clip_names_ordered:
                ts, qs, ss = rider_clips[cname][jn]
                if float(np.abs(ts - t_rest).max()) > 1e-5:
                    paths.add("translation")
                q_dots = np.abs(np.sum(qs * q_rest[None, :], axis=1))
                if float((1.0 - q_dots).max()) > 1e-6:
                    paths.add("rotation")
                if float(np.abs(ss - s_rest).max()) > 5e-4 or float(np.abs(ss - 1.0).max()) > 5e-4:
                    paths.add("scale")
            if paths:
                active_paths[nid] = paths

        # Add all 5 glTF animations (idle, walk, trot, gallop, settle).
        for cname in clip_names_ordered:
            dur = clip_meta[cname]["durationSec"]
            n_k = clip_meta[cname]["keyframeCount"]
            times_c = np.linspace(0.0, dur, n_k)
            tracks = []
            for jn in horse_order:
                ts, qs, ss = horse_clips[cname][jn]
                tracks.append((horse_node_ids[jn], ts, qs, ss))
            for jn in rider_order:
                ts, qs, ss = rider_clips[cname][jn]
                tracks.append((rider_node_ids[jn], ts, qs, ss))
            glb.add_animation(cname, times_c, tracks, active_paths)

        glb_bytes = glb.to_glb_bytes()
        glb_path = out_dir / f"{vname}.glb"
        glb_path.write_bytes(glb_bytes)
        glb_sha = sha256_bytes(glb_bytes)

        # Evaluate full motion QA across keys & midpoints for all 5 clips & all 3 LOD tiers!
        tier_eval_meshes = {
            lod_name: [(mp, mj, mw, sk) for _, (mp, _, _, _, mj, mw), sk, _ in tier_list]
            for lod_name, tier_list in tiers_spec.items()
        }
        motion_qa = {}
        for cname in ("idle", "walk", "trot", "gallop", "settle"):
            motion_qa[cname] = evaluate_clip_motion_qa(
                cname,
                horse_clips[cname],
                rider_clips[cname],
                horse_order,
                horse_parents,
                rider_order,
                rider_parents,
                clip_meta[cname]["durationSec"],
                clip_meta[cname]["loop"],
                clip_meta[cname]["strideMetres"],
                saddle_local_mat,
                saddle_to_rider_root,
                rider_seat_local,
                sole_locals,
                tier_eval_meshes,
                horse_order,
                rider_order,
                horse_ibms,
                rider_ibms,
            )

        opaque_dec = ATLAS_SIZE[0] * ATLAS_SIZE[1] * 4
        hair_dec = HAIR_SIZE[0] * HAIR_SIZE[1] * 4
        total_dec = opaque_dec + hair_dec

        manifest_variants[vname] = {
            "displayName": vcfg["displayName"],
            "file": f"{vname}.glb",
            "byteLength": len(glb_bytes),
            "sha256": glb_sha,
            "primarySource": vcfg["primarySource"],
            "boundingBoxIdleMetres": {"min": bbox_min, "max": bbox_max, "size": bbox_size},
            "textures": [
                {
                    "name": "mounted_opaque_atlas",
                    "width": ATLAS_SIZE[0],
                    "height": ATLAS_SIZE[1],
                    "channels": 4,
                    "encodedPngBytes": len(opaque_png),
                    "estimatedDecodedRgba8Bytes": opaque_dec,
                    "estimatedDecodedWithMipmapsBytes": int(round(opaque_dec * 4.0 / 3.0)),
                    "purpose": "sRGB albedo (RGB) + BattleLab inverse team-color mask (Alpha: 0=full team tint, 255=untinted); surface is opaque.",
                    "teamMaskCoveragePct": team_mask_pct,
                },
                {
                    "name": "mounted_hair_cutout",
                    "width": HAIR_SIZE[0],
                    "height": HAIR_SIZE[1],
                    "channels": 4,
                    "encodedPngBytes": len(hair_png),
                    "estimatedDecodedRgba8Bytes": hair_dec,
                    "estimatedDecodedWithMipmapsBytes": int(round(hair_dec * 4.0 / 3.0)),
                    "purpose": "sRGB horse mane and tail alpha-cutout cards (alphaMode: MASK, alphaCutoff: 0.45); not team-tinted.",
                },
            ],
            "textureMemorySummary": {
                "assumptions": "Uncompressed RGBA8 GPU upload (4 bytes/texel); mipmap total uses standard 4/3 geometric series factor; shared across LOD0, LOD1 and LOD2 within the GLB.",
                "totalTextureCount": 2,
                "totalMaterialCount": 2,
                "totalBaseRgba8Bytes": total_dec,
                "totalWithMipmapsRgba8Bytes": int(round(total_dec * 4.0 / 3.0)),
            },
            "lods": lod_metrics,
            "motionQa": motion_qa,
        }

        print(
            f"[{vname}] {len(glb_bytes):,} B | sha256={glb_sha[:12]} | "
            f"LOD tris: {lod_metrics['LOD0']['triangles']}/{lod_metrics['LOD1']['triangles']}/{lod_metrics['LOD2']['triangles']} | "
            f"LOD1 p95={lod_metrics['LOD1']['errorMetresP50P95Max'][1]:.4f}m LOD2 p95={lod_metrics['LOD2']['errorMetresP50P95Max'][1]:.4f}m"
        )
        for cname, mq in motion_qa.items():
            print(
                f"   {cname:6s}: seatDev={mq['peakRiderToSeatDeviationMetres']:.4f}m "
                f"drift={mq['peakPlantedHoofDriftMetres']:.4f}m "
                f"seam={mq['maxLoopSeamErrorMetres']:.5f}m "
                f"pen={mq['maxFloorPenetrationByTierMetres']}"
            )

    manifest = {
        "schemaVersion": 1,
        "packId": "battlelab.mounted-v3",
        "description": "Portable glTF 2.0 rigged horse and unarmed fictional rider pack for V3 preparation (no runtime roster integration).",
        "license": {
            "packArtLicense": "CC-BY-SA-3.0",
            "packLicenseUrl": "http://creativecommons.org/licenses/by-sa/3.0/",
            "packLicenseFile": "LICENSE.txt",
            "sourceManifest": "sources.json",
            "converterCodeLicense": "MIT",
        },
        "conventions": {
            "units": "metres",
            "sourceScaleMetresPerUnit": SCALE,
            "coordinateSystem": {
                "handedness": "right-handed",
                "upAxis": "+Y",
                "forwardAxis": "+Z",
                "leftAxis": "+X",
                "localGroundY": 0.0,
                "rootMotion": "in-place",
            },
            "lodNodeNames": ["LOD0", "LOD1", "LOD2"],
            "lodSelectionRule": "Render exactly one of LOD0 (close), LOD1 (medium) or LOD2 (distant); all three share the same skeleton, animations, materials and embedded textures.",
            "teamColor": {
                "materialName": "mounted_opaque",
                "channel": "baseColorTexture.a (inverse mask)",
                "encoding": "alpha=0 applies full team tint (rgb * teamColor); alpha=1 preserves original albedo; surface renders opaque (alphaMode: OPAQUE). Matches BattleLab V2.1 HistoricalModels.ts.",
                "nonTintedMaterial": "mounted_hair_cutout (alphaMode: MASK, alphaCutoff: 0.45) uses alpha strictly for hair card cutout.",
            },
            "referenceNodes": {
                "saddleSeat": "saddle_seat",
                "riderSeat": "rider_seat",
                "riderRoot": "rider_root",
                "hooves": {
                    "frontLeft": "hoof_fl",
                    "frontRight": "hoof_fr",
                    "backLeft": "hoof_bl",
                    "backRight": "hoof_br",
                },
            },
            "saddleToRiderTransform": {
                "horseAnchorBone": "Horse_Spine_1",
                "horseAnchorToSaddleSeat": {
                    "translationMetres": [round(float(x), 6) for x in saddle_t],
                    "rotationQuatXYZW": [round(float(x), 6) for x in saddle_q],
                },
                "saddleSeatToRiderRoot": {
                    "translationMetres": [0.0, SADDLE_SEAT_OFFSET_Y, 0.0],
                    "rotationQuatXYZW": [0.0, 0.0, 0.0, 1.0],
                    "notes": "rider_root is parented directly under saddle_seat at +0.025 m Y (saddle cloth to rider pelvis center). rider_seat is parented under rider_hip at the inverse vertical contact point so rider_seat coincides with saddle_seat in neutral idle.",
                },
                "riderHipToRiderSeat": {
                    "translationMetres": [round(float(x), 6) for x in rider_seat_local],
                },
            },
            "skeleton": {
                "horseRoot": "Horse_root",
                "horseJointCount": len(horse_order),
                "horseJoints": horse_order,
                "riderRoot": "rider_root",
                "riderJointCount": len(rider_order),
                "riderJoints": rider_order,
                "maxInfluencesPerVertex": 4,
            },
        },
        "clips": clip_meta,
        "motionQaTolerances": {
            "units": "metres",
            "peakRiderToSeatDeviation": {
                "idle": 0.015,
                "walk": 0.025,
                "trot": 0.045,
                "gallop": 0.060,
                "settle": 0.030,
                "rationale": "Bounds vertical/fore-aft posting and gallop suspension around saddle_seat while rejecting detached or sliding riders.",
            },
            "maxFloorPenetrationMetres": {
                "allTiersAndClips": 0.010,
                "rationale": "1 cm ceiling across all vertices, keyframes and interpolated midpoints for LOD0, LOD1 and LOD2.",
            },
            "peakPlantedHoofDriftMetres": {
                "idle": 0.005,
                "walk": 0.045,
                "trot": 0.055,
                "gallop": 0.075,
                "rationale": "Total horizontal drift of a planted hoof over its stance window after compensating for constant forward travel (stride / duration), accounting for linear/SLERP chord error between discrete keyframes.",
            },
            "maxLoopSeamErrorMetres": {
                "loopedClips": 0.002,
                "rationale": "Exact periodic keyframe closure on idle, walk, trot and gallop.",
            },
            "minHoofLiftMetres": {
                "walk": 0.08,
                "trot": 0.12,
                "gallop": 0.35,
                "rationale": "Every one of the four hooves must visibly lift and articulate during locomotion.",
            },
        },
        "buildTools": {
            "python": platform.python_version(),
            "numpy": np.__version__,
            "pillow": Image.__version__,
        },
        "variants": manifest_variants,
    }

    manifest_path = out_dir / "manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    return manifest


def main() -> int:
    parser = argparse.ArgumentParser(description="Build BattleLab V3 portable mounted pack.")
    parser.add_argument("cache", type=Path, help="External directory for verified upstream source cache.")
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT, help="Output pack directory.")
    parser.add_argument(
        "--sources",
        type=Path,
        default=DEFAULT_OUT / "sources.json",
        help="Pinned source manifest JSON.",
    )
    parser.add_argument("--offline", action="store_true", help="Fail instead of downloading missing cached sources.")
    parser.add_argument(
        "--verify-reproducible",
        action="store_true",
        help="Build twice into clean temporary directories and assert bit-identical SHA-256 outputs.",
    )
    args = parser.parse_args()

    if args.verify_reproducible:
        with tempfile.TemporaryDirectory() as d1, tempfile.TemporaryDirectory() as d2:
            out1, out2 = Path(d1), Path(d2)
            print("=== Reproducibility build 1 ===")
            build_pack(args.cache, out1, args.sources, offline=args.offline)
            print("=== Reproducibility build 2 ===")
            build_pack(args.cache, out2, args.sources, offline=True)
            for fname in ("outrider.glb", "warden.glb", "manifest.json"):
                h1 = sha256_file(out1 / fname)
                h2 = sha256_file(out2 / fname)
                if h1 != h2:
                    raise RuntimeError(f"Non-deterministic output for {fname}: {h1} != {h2}")
                print(f"MATCH {fname}: {h1}")
        return 0

    build_pack(args.cache, args.out, args.sources, offline=args.offline)
    return 0


if __name__ == "__main__":
    sys.exit(main())
