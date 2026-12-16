#!/usr/bin/env python3
"""Deterministic generator for BattleLab's High Medieval foot guard GLB.

Derives `assets/packs/0ad/medieval_foot_guard.glb` (CC BY-SA 3.0) from the
shipped `assets/packs/0ad/medieval.glb` (0 A.D. / Millennium A.D., CC BY-SA 3.0):
  1. Reshapes the Norse round shield (UV u >= 0.66) into a High Medieval
     heater/kite shield silhouette (flat top, tapered pointed base) across all
     3 LODs while keeping morph deltas valid and feet/legs untouched.
  2. Reshapes the Norse spangenhelm (UV in helmet tile, y > 1.46) into a
     flat-topped High Medieval great helm / pot helm silhouette across all 3 LODs.
  3. Repaints the 768x512 RGBA texture atlas with:
     - Team-colored High Medieval surcoat over mail hauberk + brass-buckled belt
     - Burnished steel great helm with brass cruciform face reinforcement
     - Heraldic team-colored heater shield with iron rim and pale/gold trim
     - Dark-haired clean face (distinct from the Norse grey-bearded variant)
     - Polished steel arming sword and dark oak shield backing

Preserves all 3 LODs, 32 morph targets, stride calibration, and floor contact.
"""

from __future__ import annotations

import hashlib
import io
import json
import math
import struct
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[3]
SRC_GLB = ROOT / "assets/packs/0ad/medieval.glb"
OUT_GLB = ROOT / "assets/packs/0ad/medieval_foot_guard.glb"

GLTF_MAGIC = b"glTF"
GLTF_VERSION = 2
CHUNK_JSON = 0x4E4F534A
CHUNK_BIN = 0x004E4942

COMP_DTYPES = {
    5120: np.int8,
    5121: np.uint8,
    5122: np.int16,
    5123: np.uint16,
    5125: np.uint32,
    5126: np.float32,
}
TYPE_COMPS = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}


def read_glb(path: Path) -> tuple[dict, bytearray]:
    raw = path.read_bytes()
    magic, version, _length = struct.unpack_from("<4sII", raw, 0)
    assert magic == GLTF_MAGIC and version == GLTF_VERSION
    jlen, jtype = struct.unpack_from("<II", raw, 12)
    assert jtype == CHUNK_JSON
    gltf = json.loads(raw[20 : 20 + jlen].decode("utf-8"))
    bin_off = 20 + jlen
    blen, btype = struct.unpack_from("<II", raw, bin_off)
    assert btype == CHUNK_BIN
    blob = bytearray(raw[bin_off + 8 : bin_off + 8 + blen])
    return gltf, blob


def write_glb(path: Path, gltf: dict, blob: bytes) -> None:
    jbytes = json.dumps(gltf, separators=(",", ":"), ensure_ascii=True).encode("utf-8")
    while len(jbytes) % 4 != 0:
        jbytes += b" "
    bbytes = bytes(blob)
    if len(bbytes) % 4 != 0:
        bbytes += b"\x00" * (4 - (len(bbytes) % 4))
    total = 12 + 8 + len(jbytes) + 8 + len(bbytes)
    out = bytearray()
    out += struct.pack("<4sII", GLTF_MAGIC, GLTF_VERSION, total)
    out += struct.pack("<II", len(jbytes), CHUNK_JSON)
    out += jbytes
    out += struct.pack("<II", len(bbytes), CHUNK_BIN)
    out += bbytes
    path.write_bytes(bytes(out))


def read_accessor(gltf: dict, blob: bytearray, idx: int) -> np.ndarray:
    acc = gltf["accessors"][idx]
    bv = gltf["bufferViews"][acc["bufferView"]]
    off = bv.get("byteOffset", 0) + acc.get("byteOffset", 0)
    cnt = acc["count"]
    comps = TYPE_COMPS[acc["type"]]
    dt = COMP_DTYPES[acc["componentType"]]
    arr = np.frombuffer(blob, dtype=dt, count=cnt * comps, offset=off).copy()
    return arr.reshape(cnt, comps) if comps > 1 else arr


def write_accessor(gltf: dict, blob: bytearray, idx: int, arr: np.ndarray) -> None:
    acc = gltf["accessors"][idx]
    bv = gltf["bufferViews"][acc["bufferView"]]
    off = bv.get("byteOffset", 0) + acc.get("byteOffset", 0)
    raw = np.ascontiguousarray(arr, dtype=COMP_DTYPES[acc["componentType"]]).tobytes()
    blob[off : off + len(raw)] = raw
    if acc["type"] == "VEC3":
        acc["min"] = [float(v) for v in arr.min(axis=0)]
        acc["max"] = [float(v) for v in arr.max(axis=0)]


def reshape_meshes(gltf: dict, blob: bytearray) -> dict:
    """Reshape helmet into a High Medieval great helm and round shield into a heater shield."""
    stats = {"lods": []}
    for mesh in gltf["meshes"]:
        prim = mesh["primitives"][0]
        pos_idx = prim["attributes"]["POSITION"]
        uv_idx = prim["attributes"]["TEXCOORD_0"]
        pos = read_accessor(gltf, blob, pos_idx).astype(np.float32)
        uv = read_accessor(gltf, blob, uv_idx).astype(np.float32)

        # 1. Identify helmet vertices: UV in top-middle tile (u in 0.33..0.67, v in 0..0.52) and y > 1.44
        helm_mask = (uv[:, 0] >= 0.33) & (uv[:, 0] <= 0.67) & (uv[:, 1] <= 0.52) & (pos[:, 1] > 1.44)
        if helm_mask.any():
            hp = pos[helm_mask].copy()
            cx = float(hp[:, 0].mean())
            cz = float(hp[:, 2].mean())
            y_min = float(hp[:, 1].min())
            y_max = float(hp[:, 1].max())
            h_span = max(0.05, y_max - y_min)
            # Flatten crown into a cylindrical flat-topped great helm with slightly broader visor skirt
            t = np.clip((hp[:, 1] - y_min) / h_span, 0.0, 1.0)
            dx = hp[:, 0] - cx
            dz = hp[:, 2] - cz
            r = np.sqrt(dx * dx + dz * dz) + 1e-6
            # Push upper dome outward to form cylindrical great helm walls, flatten apex cleanly
            target_r = np.where(t > 0.35, np.maximum(r, 0.118 * (1.0 - 0.12 * np.maximum(0.0, t - 0.85))), r * 1.06)
            scale_r = np.clip(target_r / r, 0.85, 1.38)
            hp[:, 0] = cx + dx * scale_r
            hp[:, 2] = cz + dz * scale_r
            # Slight downward extension at the face/chin for great helm barrel profile & flat top cap
            hp[:, 1] = np.where(t > 0.86, y_min + h_span * (0.86 + (t - 0.86) * 0.45), hp[:, 1] - (1.0 - t) * 0.032)
            pos[helm_mask] = hp

        # 2. Identify shield vertices: UV in right third (u >= 0.665)
        shield_mask = uv[:, 0] >= 0.665
        if shield_mask.any():
            sp = pos[shield_mask].copy()
            sy_min = float(sp[:, 1].min())
            sy_max = float(sp[:, 1].max())
            sy_mid = 0.5 * (sy_min + sy_max)
            sy_half = max(0.05, 0.5 * (sy_max - sy_min))
            sz_mid = float(sp[:, 2].mean())
            # Normalized vertical coordinate along shield: +1 at top, -1 at bottom
            ny = np.clip((sp[:, 1] - sy_mid) / sy_half, -1.0, 1.0)
            # Heater shield profile: broad & straight across the upper half, tapering smoothly to a point below
            width_factor = np.where(ny >= 0.15, 0.92, np.clip(0.92 * ((ny + 1.0) / 1.15) ** 0.72, 0.12, 0.92))
            dz = sp[:, 2] - sz_mid
            sp[:, 2] = sz_mid + dz * width_factor
            # Flatten the top arc into a crisp straight heater-shield top rim and elongate the lower point slightly
            sp[:, 1] = np.where(
                ny > 0.62,
                sy_mid + sy_half * (0.62 + (ny - 0.62) * 0.52),
                np.where(ny < -0.35, sp[:, 1] - (-0.35 - ny) * 0.11, sp[:, 1]),
            )
            # Ensure shield never penetrates below y = 0.05
            sp[:, 1] = np.maximum(sp[:, 1], 0.05)
            pos[shield_mask] = sp

        # Keep floor contact exact (y >= 0) across base pose and all 32 morph targets
        pos[:, 1] = np.maximum(pos[:, 1], 0.0)
        write_accessor(gltf, blob, pos_idx, pos)
        for target in prim.get("targets", []):
            t_idx = target["POSITION"]
            delta = read_accessor(gltf, blob, t_idx).astype(np.float32)
            pose_y = pos[:, 1] + delta[:, 1]
            below = pose_y < 0.0
            if below.any():
                delta[below, 1] -= pose_y[below]
                write_accessor(gltf, blob, t_idx, delta)
        stats["lods"].append(
            {
                "name": mesh.get("name"),
                "verts": int(len(pos)),
                "helmVerts": int(helm_mask.sum()),
                "shieldVerts": int(shield_mask.sum()),
            }
        )
    return stats


def paint_atlas(src_png: bytes) -> bytes:
    """Repaint the 768x512 RGBA atlas into a High Medieval foot guard uniform & heater shield."""
    img = Image.open(io.BytesIO(src_png)).convert("RGBA")
    w, h = img.size
    assert (w, h) == (768, 512), f"Unexpected atlas size {(w, h)}"
    arr = np.array(img, dtype=np.uint8)

    # 1. Torso surcoat (top-left tile x=0..255, y=64..236):
    #    Keep neck/collar & sleeves mail, paint a bold team-colored heraldic surcoat
    #    (alpha = 0 signals team primaryColor in BattleLab's crowd shader!) with gold hem & leather belt.
    yy, xx = np.mgrid[0:512, 0:768]
    surcoat_zone = (xx >= 8) & (xx <= 248) & (yy >= 72) & (yy <= 218)
    # Keep mail sleeves visible near outer edges and collar cutout near top
    collar_cut = (yy < 96) & (((xx - 128) ** 2 < 24 ** 2) | (xx < 22) | (xx > 234))
    surcoat_mask = surcoat_zone & (~collar_cut)

    # Subtle fabric fold shading baked into RGB while setting alpha=18 so team tint dominates cleanly
    fold = (np.sin(xx * 0.19) * 14 + np.cos(yy * 0.08) * 8).astype(np.int16)
    base_cloth = np.clip(218 + fold, 175, 245).astype(np.uint8)
    arr[surcoat_mask, 0] = base_cloth[surcoat_mask]
    arr[surcoat_mask, 1] = base_cloth[surcoat_mask]
    arr[surcoat_mask, 2] = base_cloth[surcoat_mask]
    arr[surcoat_mask, 3] = 16  # strong team-color mask

    # Gold/cream heraldic trim border along lower hem & vertical center stripe of surcoat
    hem_trim = (xx >= 8) & (xx <= 248) & (yy >= 208) & (yy <= 218)
    center_trim = (np.abs(xx - 128) <= 6) & (yy >= 96) & (yy <= 212)
    trim = hem_trim | center_trim
    arr[trim] = [214, 186, 118, 255]

    # Heavy dark-brown leather sword belt with brass buckle across waist (y=164..178)
    belt = (xx >= 6) & (xx <= 250) & (yy >= 164) & (yy <= 178)
    arr[belt] = [66, 44, 28, 255]
    buckle = (xx >= 118) & (xx <= 138) & (yy >= 162) & (yy <= 180)
    arr[buckle] = [204, 168, 86, 255]
    buckle_in = (xx >= 123) & (xx <= 133) & (yy >= 166) & (yy <= 176)
    arr[buckle_in] = [66, 44, 28, 255]

    # Lower mail hauberk skirt peek (y=219..246): bright steel chainmail
    skirt = (xx >= 0) & (xx <= 255) & (yy >= 219) & (yy <= 248)
    ring_pat = (((xx + yy) % 4 == 0) | ((xx - yy) % 4 == 0)).astype(np.uint8)
    steel = (118 + ring_pat * 58).astype(np.uint8)
    arr[skirt, 0] = steel[skirt]
    arr[skirt, 1] = steel[skirt]
    arr[skirt, 2] = np.clip(steel[skirt].astype(np.int16) + 8, 0, 255).astype(np.uint8)
    arr[skirt, 3] = 255

    # 2. Great Helm plate (top-middle tile x=256..511, y=0..255):
    #    Brighter burnished steel with brass cruciform face-reinforcement & dark visor eye slits
    helm_tile = (xx >= 256) & (xx <= 511) & (yy >= 0) & (yy <= 255)
    # Brighten existing iron slightly for polished steel look
    steel_rgb = np.clip(arr[helm_tile, :3].astype(np.float32) * 1.18 + 16, 0, 240).astype(np.uint8)
    arr[helm_tile, :3] = steel_rgb
    arr[helm_tile, 3] = 255

    # Brass cruciform reinforcement across helmet front
    helm_v = (xx >= 377) & (xx <= 391) & (yy >= 58) & (yy <= 198)
    helm_h = (xx >= 312) & (xx <= 456) & (yy >= 116) & (yy <= 130)
    arr[helm_v | helm_h] = [206, 174, 92, 255]
    # Visor eye slits just above the horizontal brass band
    slit_l = (xx >= 324) & (xx <= 372) & (yy >= 106) & (yy <= 114)
    slit_r = (xx >= 396) & (xx <= 444) & (yy >= 106) & (yy <= 114)
    arr[slit_l | slit_r] = [24, 24, 28, 255]

    # 3. Heater Shield front (x=518..648, y=4..508):
    #    Rich team-colored heraldic field (alpha=14) + bold pale/gold heraldic cross & iron rim
    img_out = Image.fromarray(arr, mode="RGBA")
    draw = ImageDraw.Draw(img_out)

    # Paint full shield front ellipse area with team-color mask (alpha=14)
    scx, scy = 584, 256
    srx, sry = 60, 244
    draw.ellipse((scx - srx, scy - sry, scx + srx, scy + sry), fill=(224, 224, 224, 14))
    # Bold heraldic pale/gold cross pattée across the shield face (opaque so it contrasts on every team color!)
    draw.rectangle((scx - 10, scy - 215, scx + 10, scy + 215), fill=(228, 206, 138, 255))
    draw.rectangle((scx - 54, scy - 44, scx + 54, scy + 12), fill=(228, 206, 138, 255))
    # Dark iron/steel rim border around shield face
    draw.ellipse((scx - srx, scy - sry, scx + srx, scy + sry), outline=(138, 144, 152, 255), width=8)
    draw.ellipse((scx - srx + 7, scy - sry + 7, scx + srx - 7, scy + sry - 7), outline=(58, 56, 52, 255), width=3)

    # 4. Face/hair tile (x=256..384, y=256..384): darken Norse grey hair to rich chestnut brown
    arr2 = np.array(img_out, dtype=np.uint8)
    face_tile = (xx >= 256) & (xx <= 384) & (yy >= 256) & (yy <= 384)
    r_c = arr2[:, :, 0].astype(np.int16)
    g_c = arr2[:, :, 1].astype(np.int16)
    b_c = arr2[:, :, 2].astype(np.int16)
    grey_hair = face_tile & (np.abs(r_c - b_c) < 22) & (r_c > 125)
    arr2[grey_hair, 0] = 74
    arr2[grey_hair, 1] = 52
    arr2[grey_hair, 2] = 36
    arr2[grey_hair, 3] = 255

    final_img = Image.fromarray(arr2, mode="RGBA")
    buf = io.BytesIO()
    final_img.save(buf, format="PNG", optimize=True)
    return buf.getvalue()


def main() -> int:
    gltf, blob = read_glb(SRC_GLB)
    mesh_stats = reshape_meshes(gltf, blob)

    # Extract, repaint, and replace embedded PNG bufferView cleanly
    im_bv_idx = gltf["images"][0]["bufferView"]
    im_bv = gltf["bufferViews"][im_bv_idx]
    old_off = im_bv.get("byteOffset", 0)
    old_len = im_bv["byteLength"]
    src_png = bytes(blob[old_off : old_off + old_len])
    new_png = paint_atlas(src_png)

    # Append new PNG at the 4-byte-aligned end of blob (or replace in-place if at the end)
    if old_off + old_len >= len(blob) - 4:
        del blob[old_off:]
        while len(blob) % 4 != 0:
            blob.append(0)
        new_off = len(blob)
        blob.extend(new_png)
    else:
        while len(blob) % 4 != 0:
            blob.append(0)
        new_off = len(blob)
        blob.extend(new_png)

    im_bv["byteOffset"] = new_off
    im_bv["byteLength"] = len(new_png)
    gltf["buffers"][0]["byteLength"] = len(blob)

    write_glb(OUT_GLB, gltf, blob)
    digest = hashlib.sha256(OUT_GLB.read_bytes()).hexdigest()
    print(
        json.dumps(
            {
                "output": str(OUT_GLB.relative_to(ROOT)),
                "bytes": OUT_GLB.stat().st_size,
                "sha256": digest,
                "pngBytes": len(new_png),
                **mesh_stats,
            },
            indent=2,
        )
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
