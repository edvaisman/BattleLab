#!/usr/bin/env python3
"""Deterministically build BattleLab's CC BY-SA 3.0 medieval archer kit.

Derives assets/packs/0ad/medieval_archer.glb from the shipped 0 A.D.
han_archer.glb (archer rig, bow/quiver props, 32-frame baked morph clips,
and 3 LOD tiers) and medieval.glb (Millennium A.D. / 0 A.D. European face
tile), reshaping the broad conical straw hat into a compact iron kettle hat
(chapel-de-fer) and repainting the 768x512 RGBA atlas with a high-medieval
padded gambeson, team-colored surcoat/tabard (front and back), leather
baldric and belt, stitched leather quiver, and yew longbow.

All geometry, morph targets, LOD simplification error measurements, and
registry SHA-256 digests are computed deterministically with zero network
access.

License:
  - This script: MIT License (BattleLab Contributors)
  - Output GLB & embedded atlas: CC BY-SA 3.0 (Wildfire Games, Stanislas
    Daniel Claude Dolcini, Millennium A.D. authors, BattleLab Contributors)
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
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[3]
PACK_DIR = ROOT / "assets" / "packs" / "0ad"
HAN_ARCHER_GLB = PACK_DIR / "han_archer.glb"
MEDIEVAL_GLB = PACK_DIR / "medieval.glb"
OUT_GLB = PACK_DIR / "medieval_archer.glb"
LOD_JSON = PACK_DIR / "lod.json"

COPYRIGHT = (
    "© 2009 Wildfire Games http://www.wildfiregames.com/ | "
    "BattleLab adaptation CC BY-SA 3.0 http://creativecommons.org/licenses/by-sa/3.0/ | "
    "Quiver mesh by Stanislas Daniel Claude Dolcini | "
    "Millennium A.D. © 2015 The Council of Modders, Fallen Empire Studio, Scion Development | "
    "Medieval archer helm and surcoat adaptation by BattleLab Contributors"
)


def read_glb(path: Path) -> tuple[dict, bytes]:
    data = path.read_bytes()
    magic, version, _length = struct.unpack_from("<4sII", data, 0)
    if magic != b"glTF" or version != 2:
        raise ValueError(f"Unsupported GLB header in {path}")
    jlen, jtype = struct.unpack_from("<II", data, 12)
    if jtype != 0x4E4F534A:
        raise ValueError(f"Expected JSON chunk in {path}")
    gltf = json.loads(data[20 : 20 + jlen].decode("utf-8"))
    boff = 20 + jlen
    blen, btype = struct.unpack_from("<II", data, boff)
    if btype != 0x004E4942:
        raise ValueError(f"Expected BIN chunk in {path}")
    buf = data[boff + 8 : boff + 8 + blen]
    return gltf, buf


def write_glb(path: Path, gltf: dict, buf: bytes) -> None:
    json_bytes = json.dumps(gltf, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    jpad = (4 - (len(json_bytes) % 4)) % 4
    json_bytes += b" " * jpad
    bpad = (4 - (len(buf) % 4)) % 4
    bin_bytes = buf + (b"\x00" * bpad)
    total = 12 + 8 + len(json_bytes) + 8 + len(bin_bytes)
    header = struct.pack("<4sII", b"glTF", 2, total)
    jhdr = struct.pack("<II", len(json_bytes), 0x4E4F534A)
    bhdr = struct.pack("<II", len(bin_bytes), 0x004E4942)
    path.write_bytes(header + jhdr + json_bytes + bhdr + bin_bytes)


def get_accessor(gltf: dict, buf: bytes, idx: int) -> np.ndarray:
    acc = gltf["accessors"][idx]
    bv = gltf["bufferViews"][acc["bufferView"]]
    off = bv.get("byteOffset", 0) + acc.get("byteOffset", 0)
    ctype = {5120: "i1", 5121: "u1", 5122: "i2", 5123: "u2", 5125: "u4", 5126: "f4"}[
        acc["componentType"]
    ]
    ncomp = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}[acc["type"]]
    arr = np.frombuffer(buf, dtype="<" + ctype, count=acc["count"] * ncomp, offset=off).copy()
    return arr.reshape((acc["count"], ncomp)) if ncomp > 1 else arr


def set_accessor(gltf: dict, buf: bytearray, idx: int, arr: np.ndarray) -> None:
    acc = gltf["accessors"][idx]
    bv = gltf["bufferViews"][acc["bufferView"]]
    off = bv.get("byteOffset", 0) + acc.get("byteOffset", 0)
    raw = np.ascontiguousarray(arr, dtype="<f4").tobytes()
    buf[off : off + len(raw)] = raw
    if arr.ndim == 2:
        acc["min"] = [float(x) for x in arr.min(axis=0)]
        acc["max"] = [float(x) for x in arr.max(axis=0)]
    else:
        acc["min"] = [float(arr.min())]
        acc["max"] = [float(arr.max())]


def kabsch_rigid(src: np.ndarray, dst: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Return (R, t) minimizing ||(src @ R.T + t) - dst||."""
    c_src = src.mean(axis=0)
    c_dst = dst.mean(axis=0)
    q_src = src - c_src
    q_dst = dst - c_dst
    H = q_src.T @ q_dst
    U, _S, Vt = np.linalg.svd(H)
    R = Vt.T @ U.T
    if np.linalg.det(R) < 0:
        Vt[-1, :] *= -1
        R = Vt.T @ U.T
    t = c_dst - c_src @ R.T
    return R, t


def recompute_normals_for_subset(
    pos: np.ndarray, indices: np.ndarray, old_normals: np.ndarray, subset_mask: np.ndarray
) -> np.ndarray:
    tris = indices.reshape(-1, 3)
    acc = np.zeros_like(pos, dtype=np.float64)
    v0 = pos[tris[:, 0]].astype(np.float64)
    v1 = pos[tris[:, 1]].astype(np.float64)
    v2 = pos[tris[:, 2]].astype(np.float64)
    fn = np.cross(v1 - v0, v2 - v0)
    for k in range(3):
        np.add.at(acc, tris[:, k], fn)
    norms = np.linalg.norm(acc, axis=1, keepdims=True)
    valid = norms[:, 0] > 1e-10
    out = old_normals.copy().astype(np.float64)
    replace = subset_mask & valid
    out[replace] = acc[replace] / norms[replace]
    # Re-normalize all normals to unit length < 1e-6
    all_len = np.linalg.norm(out, axis=1, keepdims=True)
    out = np.where(all_len > 1e-10, out / np.maximum(all_len, 1e-10), np.array([0.0, 1.0, 0.0]))
    return out.astype(np.float32)


def reshape_kettle_hat(gltf: dict, buf: bytearray) -> None:
    """Reshape the wide conical Han straw hat into a compact medieval kettle hat across all LODs."""
    for lod in range(3):
        prim = gltf["meshes"][lod]["primitives"][0]
        pos = get_accessor(gltf, buf, prim["attributes"]["POSITION"])
        uv = get_accessor(gltf, buf, prim["attributes"]["TEXCOORD_0"])
        nrm = get_accessor(gltf, buf, prim["attributes"]["NORMAL"])
        idx = get_accessor(gltf, buf, prim["indices"])

        # Identify the conical hat brim/crown (top-middle atlas tile, excluding thin chin-strap)
        hat_cone_mask = (
            (uv[:, 0] >= 0.333)
            & (uv[:, 0] <= 0.625)
            & (uv[:, 1] >= 0.0)
            & (uv[:, 1] <= 0.5)
            & (pos[:, 1] >= 1.56)
        )
        hat_idx = np.where(hat_cone_mask)[0]
        if len(hat_idx) < 6:
            raise RuntimeError(f"LOD{lod}: expected conical hat vertices, found {len(hat_idx)}")

        p0 = pos[hat_idx].copy()
        # Base center of the hat in XZ and bottom Y
        cx = float(np.median(p0[:, 0]))
        cz = float(np.median(p0[:, 2]))
        y_min = float(p0[:, 1].min())
        y_max = float(p0[:, 1].max())
        y_span = max(y_max - y_min, 1e-4)

        dx = p0[:, 0] - cx
        dz = p0[:, 2] - cz
        r = np.hypot(dx, dz)
        r_max = max(float(r.max()), 1e-4)
        r_norm = np.clip(r / r_max, 0.0, 1.0)
        h_norm = np.clip((p0[:, 1] - y_min) / y_span, 0.0, 1.0)

        # Compact kettle-hat profile (chapel-de-fer):
        # - Narrower brim (~0.66x radius) than wide straw hat
        # - Rounded steel dome crown rising smoothly over the skull
        # - Slight downturned brim lip at outer edge
        scale_r = 0.62 + 0.08 * (1.0 - r_norm)
        new_x = cx + dx * scale_r
        new_z = cz + dz * scale_r

        dome_lift = 0.042 * np.sin(np.clip(1.0 - r_norm, 0.0, 1.0) * math.pi * 0.85)
        brim_drop = -0.022 * np.clip((r_norm - 0.68) / 0.32, 0.0, 1.0) ** 1.4
        # Slightly soften the sharp cone apex into a rounded steel crown
        apex_round = -0.014 * np.clip((h_norm - 0.82) / 0.18, 0.0, 1.0) ** 2
        new_y = p0[:, 1] + dome_lift + brim_drop + apex_round

        p0_new = np.stack([new_x, new_y, new_z], axis=1).astype(np.float32)

        # Update all 32 morph targets using exact per-frame rigid Kabsch transform of the hat
        for target in prim["targets"]:
            t_acc = target["POSITION"]
            delta = get_accessor(gltf, buf, t_acc)
            pt_old = p0 + delta[hat_idx]
            R, t_vec = kabsch_rigid(p0, pt_old)
            pt_new = (p0_new @ R.T) + t_vec
            delta[hat_idx] = (pt_new - p0_new).astype(np.float32)
            set_accessor(gltf, buf, t_acc, delta)

        # Commit reshaped base positions and updated normals
        pos[hat_idx] = p0_new
        set_accessor(gltf, buf, prim["attributes"]["POSITION"], pos)
        nrm_new = recompute_normals_for_subset(pos, idx, nrm, hat_cone_mask)
        set_accessor(gltf, buf, prim["attributes"]["NORMAL"], nrm_new)


def _seeded_noise(h: int, w: int, seed: int, scale: float = 1.0) -> np.ndarray:
    rng = np.random.default_rng(seed)
    return rng.normal(0.0, scale, size=(h, w))


def paint_medieval_archer_atlas(han_atlas: Image.Image, medieval_atlas: Image.Image) -> bytes:
    """Build a 768x512 RGBA PNG atlas for the medieval archer.

    Alpha follows the 0 A.D. inverse-alpha team-color convention:
      alpha = 0   -> 100% team color (multiplied by luminance)
      alpha = 255 -> 100% baked texture RGB
    """
    han_arr = np.array(han_atlas.convert("RGBA"), dtype=np.uint8)
    med_arr = np.array(medieval_atlas.convert("RGBA"), dtype=np.uint8)
    out = han_arr.copy()

    # ------------------------------------------------------------------
    # 1. Top-left 256x256: High-medieval gambeson, team surcoat & leather
    # ------------------------------------------------------------------
    body_rgb = np.zeros((256, 256, 3), dtype=np.float32)
    body_a = np.full((256, 256), 255.0, dtype=np.float32)

    # Fine linen / wool weave texture
    yy, xx = np.mgrid[0:256, 0:256]
    weave = (
        np.sin(xx * 1.15) * 4.0
        + np.sin(yy * 1.15) * 4.0
        + _seeded_noise(256, 256, seed=2601, scale=3.5)
    )
    quilting = (
        np.abs(np.sin((xx + yy) * 0.28)) * 10.0 + np.abs(np.sin((xx - yy) * 0.28)) * 10.0
    )

    # Top strip (y in [0..63]): sleeves, hose/boots, hands
    # [0..38]: Team-colored surcoat/tunic sleeves (alpha=0)
    body_rgb[0:64, 0:38] = np.clip(218.0 + weave[0:64, 0:38], 175, 245)[..., None]
    body_a[0:64, 0:38] = 0.0

    # [38..85]: Dark wool-brown / charcoal medieval hose & leather wraps
    hose_base = np.array([76.0, 62.0, 50.0])
    body_rgb[0:64, 38:85] = np.clip(hose_base + weave[0:64, 38:85, None], 25, 130)
    # Subtle leather leg-binding bands
    for by in (12, 26, 40, 54):
        body_rgb[by : by + 3, 38:85] = np.array([52.0, 38.0, 28.0])
    body_a[0:64, 38:85] = 255.0

    # [85..128]: Dark turnshoe leather boots
    boot_base = np.array([46.0, 34.0, 26.0])
    body_rgb[0:64, 85:128] = np.clip(boot_base + weave[0:64, 85:128, None] * 0.7, 18, 90)
    body_a[0:64, 85:128] = 255.0

    # [128..198]: Team-colored padded gambeson/tunic cloth (alpha=0)
    body_rgb[0:64, 128:198] = np.clip(
        215.0 + weave[0:64, 128:198] - quilting[0:64, 128:198] * 0.4, 165, 245
    )[..., None]
    body_a[0:64, 128:198] = 0.0

    # [198..256]: Preserve skin forearms/hands from medieval atlas
    body_rgb[0:64, 198:256] = med_arr[0:64, 198:256, :3].astype(np.float32)
    body_a[0:64, 198:256] = 255.0

    # Main torso & skirt (y in [64..256]):
    # Start with bright neutral linen/wool base for team-colored surcoat (front + back!)
    surcoat_luma = np.clip(226.0 + weave[64:256, :] - quilting[64:256, :] * 0.55, 175, 248)
    body_rgb[64:256, :] = surcoat_luma[..., None]
    body_a[64:256, :] = 0.0  # Strong team-color readability front and back!

    # Preserve neck/collar skin cutouts at the very top of torso (y in [64..86]) from medieval atlas
    neck_mask = (med_arr[64:88, :256, 0].astype(int) - med_arr[64:88, :256, 2].astype(int)) > 28
    body_rgb[64:88, :][neck_mask] = med_arr[64:88, :256, :3][neck_mask].astype(np.float32)
    body_a[64:88, :][neck_mask] = 255.0

    # Chainmail / padded leather collar rim at y in [64..88]
    collar_ring = (yy[64:92, :] <= 84) & (~np.pad(neck_mask, ((0, 4), (0, 0))))
    # Subtle mail texture from medieval.glb on upper shoulders (y in [64..84])
    mail_patch = med_arr[64:92, :256, :3].astype(np.float32) * 0.92
    body_rgb[64:92, :][collar_ring] = mail_patch[collar_ring]
    body_a[64:92, :][collar_ring] = 255.0

    # Padded leather shoulder guards / brigandine trim along sides (x in [52..76] & [180..204], y in [84..156])
    for x0, x1 in ((56, 74), (182, 200)):
        gamb = np.array([104.0, 82.0, 62.0]) + weave[84:162, x0:x1, None] * 0.8
        body_rgb[84:162, x0:x1] = np.clip(gamb, 45, 160)
        body_a[84:162, x0:x1] = 255.0

    # Diagonal leather quiver baldric strap across chest & back (distinguishes front & back!)
    # Front center is around x~128, back wraps around x~0/255
    for y in range(74, 174):
        t = (y - 74) / 100.0
        # Front strap: left shoulder -> right hip
        xf = int(98 + t * 62)
        body_rgb[y, max(0, xf - 5) : min(256, xf + 5)] = np.array([72.0, 46.0, 28.0])
        body_a[y, max(0, xf - 5) : min(256, xf + 5)] = 255.0
        # Brass/iron stitching highlight down strap center
        if y % 6 < 2:
            body_rgb[y, max(0, xf - 1) : min(256, xf + 1)] = np.array([145.0, 118.0, 82.0])
        # Back strap (wraps across x=220..255..30)
        xb = int((232 - t * 56) % 256)
        for dx_s in range(-4, 5):
            xi = (xb + dx_s) % 256
            body_rgb[y, xi] = np.array([64.0, 40.0, 24.0])
            body_a[y, xi] = 255.0

    # Heavy buckled medieval leather waist belt (y in [164..182])
    belt_noise = weave[164:182, :, None] * 0.6
    body_rgb[164:182, :] = np.clip(np.array([58.0, 38.0, 24.0]) + belt_noise, 24, 100)
    body_rgb[164:166, :] = np.array([92.0, 66.0, 42.0])
    body_rgb[180:182, :] = np.array([38.0, 24.0, 14.0])
    body_a[164:182, :] = 255.0
    # Brass belt buckle on front center (x in [120..136], y in [166..180])
    body_rgb[166:180, 120:136] = np.array([196.0, 162.0, 88.0])
    body_rgb[169:177, 123:133] = np.array([62.0, 42.0, 26.0])
    body_rgb[172:174, 121:135] = np.array([212.0, 178.0, 102.0])

    # Lower tunic skirt (y in [182..256]):
    # Keep upper skirt (182..216) team-colored surcoat with dark wool trim & lower hose (216..256)
    body_rgb[212:218, :] = np.array([56.0, 44.0, 34.0])  # Contrasting hem band
    body_a[212:218, :] = 255.0
    lower_wool = np.array([68.0, 56.0, 46.0]) + weave[218:256, :, None] * 0.8
    body_rgb[218:256, :] = np.clip(lower_wool, 28, 120)
    body_a[218:256, :] = 255.0

    out[0:256, 0:256, :3] = np.clip(body_rgb, 0, 255).astype(np.uint8)
    out[0:256, 0:256, 3] = np.clip(body_a, 0, 255).astype(np.uint8)

    # ------------------------------------------------------------------
    # 2. Top-middle 256x256 (x=[256..512], y=[0..256]): Iron kettle hat
    # ------------------------------------------------------------------
    hy, hx = np.mgrid[0:256, 0:256]
    # Hammered steel grain + radial sheen for both top and underside hemispheres
    steel_noise = _seeded_noise(256, 256, seed=2602, scale=7.0)
    # Smooth horizontal brush streaks
    steel_img = Image.fromarray(np.clip(142 + steel_noise, 0, 255).astype(np.uint8), mode="L")
    steel_img = steel_img.filter(ImageFilter.GaussianBlur(radius=0.8))
    steel_luma = np.array(steel_img, dtype=np.float32)

    # Two semicircular domes in the 0 A.D. hat UV (top half y<128, bottom half y>=128)
    r_top = np.hypot(hx - 128.0, hy - 0.0)
    r_bot = np.hypot(hx - 128.0, hy - 256.0)
    r_hat = np.minimum(r_top, r_bot)

    # Bright polished crown, slightly darker brim, dark iron rivet band around r ~ 98..112
    crown_grad = np.clip(1.18 - (r_hat / 145.0) * 0.42, 0.68, 1.22)
    helm_val = steel_luma * crown_grad

    # Radial reinforcing ribs on the kettle hat dome
    ang = np.arctan2(np.minimum(hy, 255 - hy), hx - 128.0)
    rib = np.exp(-((np.sin(ang * 4.0)) ** 2) * 180.0) * 26.0
    helm_val = helm_val + rib

    # Riveted brow band around r_hat in [92..106]
    band = (r_hat >= 92.0) & (r_hat <= 106.0)
    helm_val = np.where(band, helm_val * 0.78, helm_val)
    rivet = band & (np.abs(np.sin(ang * 16.0)) > 0.92) & (np.abs(r_hat - 99.0) < 3.0)
    helm_val = np.where(rivet, np.minimum(helm_val + 55.0, 235.0), helm_val)

    # Cool forged iron-steel tint (slightly bluish-grey, clearly metallic vs straw!)
    helm_rgb = np.stack(
        [
            np.clip(helm_val * 0.93, 28, 228),
            np.clip(helm_val * 0.97, 30, 232),
            np.clip(helm_val * 1.04, 34, 240),
        ],
        axis=-1,
    )

    # Leather chinstrap side strips (x < 34 or x > 222, y in [30..226])
    strap_mask = (hx < 34) | (hx > 222)
    leather_strap = np.array([78.0, 52.0, 34.0]) + steel_noise[..., None] * 0.5
    helm_rgb = np.where(strap_mask[..., None], np.clip(leather_strap, 25, 130), helm_rgb)

    out[0:256, 256:512, :3] = helm_rgb.astype(np.uint8)
    out[0:256, 256:512, 3] = 255

    # ------------------------------------------------------------------
    # 3. Bottom-middle-left 128x128 (x=[256..384], y=[256..384]): Face & coif
    # ------------------------------------------------------------------
    face = med_arr[256:384, 256:384, :3].astype(np.float32)
    # Warm chestnut hair / dark wool archer coif where Millennium A.D. has grey hair
    sat = face.max(axis=-1) - face.min(axis=-1)
    luma = face.mean(axis=-1)
    grey_hair = (sat < 22.0) & (luma > 85.0)
    face[grey_hair, 0] = np.clip(face[grey_hair, 0] * 0.44, 28, 95)
    face[grey_hair, 1] = np.clip(face[grey_hair, 1] * 0.34, 22, 74)
    face[grey_hair, 2] = np.clip(face[grey_hair, 2] * 0.28, 18, 62)
    out[256:384, 256:384, :3] = np.clip(face, 0, 255).astype(np.uint8)
    out[256:384, 256:384, 3] = 255

    # ------------------------------------------------------------------
    # 4. Bottom-left 256x256 (x=[0..256], y=[256..512]): Leather quiver & arrows
    # ------------------------------------------------------------------
    q_noise = _seeded_noise(256, 256, seed=2604, scale=5.0)
    # Dark saddle-brown stitched leather quiver body (left column x in [0..70])
    quiver = out[256:512, 0:256, :3].astype(np.float32)
    # Convert warm bamboo orange-brown to dark European saddle leather
    leather_q = np.stack(
        [
            np.clip(quiver[:, 0:72, 0] * 0.56 + 18.0 + q_noise[:, 0:72], 24, 125),
            np.clip(quiver[:, 0:72, 1] * 0.48 + 10.0 + q_noise[:, 0:72] * 0.8, 16, 90),
            np.clip(quiver[:, 0:72, 2] * 0.42 + 6.0 + q_noise[:, 0:72] * 0.6, 12, 68),
        ],
        axis=-1,
    )
    # Iron quiver rim bands
    for band_y in (18, 124, 228):
        leather_q[band_y : band_y + 10, :] = np.array([92.0, 96.0, 102.0])
    quiver[:, 0:72] = leather_q
    # Pale ash arrow shafts & crisp goose-feather fletching on the right side of quiver tile
    shaft_region = quiver[160:256, 72:256]
    bright = shaft_region.mean(axis=-1) > 40.0
    shaft_region[bright, 0] = np.clip(shaft_region[bright, 0] * 0.92 + 12.0, 40, 235)
    shaft_region[bright, 1] = np.clip(shaft_region[bright, 1] * 0.88 + 10.0, 38, 225)
    shaft_region[bright, 2] = np.clip(shaft_region[bright, 2] * 0.78 + 14.0, 34, 210)
    quiver[160:256, 72:256] = shaft_region
    out[256:512, 0:256, :3] = np.clip(quiver, 0, 255).astype(np.uint8)
    out[256:512, 0:256, 3] = 255

    # ------------------------------------------------------------------
    # 5. Right 256x512 (x=[512..768], y=[0..512]): Yew longbow stave
    # ------------------------------------------------------------------
    bow = out[0:512, 512:768, :3].astype(np.float32)
    # Shift weathered planks to warm reddish-amber English yew heartwood
    bow[0:360, :, 0] = np.clip(bow[0:360, :, 0] * 1.06 + 10.0, 30, 220)
    bow[0:360, :, 1] = np.clip(bow[0:360, :, 1] * 0.84, 20, 170)
    bow[0:360, :, 2] = np.clip(bow[0:360, :, 2] * 0.66, 14, 130)
    out[0:512, 512:768, :3] = np.clip(bow, 0, 255).astype(np.uint8)
    out[0:512, 512:768, 3] = 255

    img = Image.fromarray(out, mode="RGBA")
    buf = io.BytesIO()
    img.save(buf, format="PNG", optimize=True)
    return buf.getvalue()


def replace_embedded_png(gltf: dict, buf: bytearray, png_bytes: bytes) -> bytes:
    img_bv_idx = gltf["images"][0]["bufferView"]
    bv = gltf["bufferViews"][img_bv_idx]
    old_off = bv.get("byteOffset", 0)
    old_len = bv["byteLength"]
    # Verify image bufferView is at the end of the BIN chunk (standard in 0 A.D. pack)
    if old_off + old_len < len(buf) - 4:
        raise RuntimeError("Unexpected BIN layout: embedded PNG is not the trailing bufferView")
    new_buf = bytes(buf[:old_off]) + png_bytes
    pad = (4 - (len(new_buf) % 4)) % 4
    new_buf += b"\x00" * pad
    bv["byteLength"] = len(png_bytes)
    gltf["buffers"][0]["byteLength"] = len(new_buf)
    return new_buf


def measure_lod_errors(gltf: dict, buf: bytes) -> list[dict]:
    """Compute exact vertex, triangle, and vertex-to-LOD0 distance metrics."""
    prim0 = gltf["meshes"][0]["primitives"][0]
    pos0 = get_accessor(gltf, buf, prim0["attributes"]["POSITION"]).astype(np.float64)
    tris0 = get_accessor(gltf, buf, prim0["indices"]).reshape(-1, 3)

    # Sample surface points on LOD0 (vertices + triangle centroids + edge midpoints)
    v0 = pos0[tris0[:, 0]]
    v1 = pos0[tris0[:, 1]]
    v2 = pos0[tris0[:, 2]]
    ref_pts = np.vstack([pos0, (v0 + v1 + v2) / 3.0, (v0 + v1) * 0.5, (v1 + v2) * 0.5, (v2 + v0) * 0.5])

    metrics = []
    for lod in range(3):
        prim = gltf["meshes"][lod]["primitives"][0]
        pos = get_accessor(gltf, buf, prim["attributes"]["POSITION"]).astype(np.float64)
        idx = get_accessor(gltf, buf, prim["indices"])
        verts = int(len(pos))
        tris = int(len(idx) // 3)
        if lod == 0:
            err = [0, 0, 0]
        else:
            # Nearest-surface distance from every LOD vertex to LOD0 reference points
            dists = []
            for p in pos:
                d2 = np.sum((ref_pts - p) ** 2, axis=1)
                dists.append(math.sqrt(float(d2.min())))
            arr = np.array(dists, dtype=np.float64)
            err = [
                round(float(np.percentile(arr, 50)), 5),
                round(float(np.percentile(arr, 95)), 5),
                round(float(arr.max()), 5),
            ]
        metrics.append(
            {
                "vertices": verts,
                "triangles": tris,
                "errorMetresP50P95Max": err,
            }
        )
    return metrics


def build(update_lod_json: bool = False) -> dict:
    gltf, raw_buf = read_glb(HAN_ARCHER_GLB)
    med_gltf, med_buf = read_glb(MEDIEVAL_GLB)

    # Extract source atlases
    han_bv = gltf["bufferViews"][gltf["images"][0]["bufferView"]]
    han_atlas = Image.open(io.BytesIO(raw_buf[han_bv["byteOffset"] : han_bv["byteOffset"] + han_bv["byteLength"]]))
    med_bv = med_gltf["bufferViews"][med_gltf["images"][0]["bufferView"]]
    med_atlas = Image.open(io.BytesIO(med_buf[med_bv["byteOffset"] : med_bv["byteOffset"] + med_bv["byteLength"]]))

    buf = bytearray(raw_buf)
    reshape_kettle_hat(gltf, buf)
    png_bytes = paint_medieval_archer_atlas(han_atlas, med_atlas)
    final_buf = replace_embedded_png(gltf, buf, png_bytes)

    gltf["asset"]["copyright"] = COPYRIGHT
    gltf["asset"]["generator"] = "BattleLab 0 A.D. medieval_archer 1"

    write_glb(OUT_GLB, gltf, final_buf)
    metrics = measure_lod_errors(gltf, final_buf)
    digest = hashlib.sha256(OUT_GLB.read_bytes()).hexdigest()

    if update_lod_json:
        lod_data = json.loads(LOD_JSON.read_text(encoding="utf-8"))
        lod_data["medieval_archer"] = metrics
        ordered = {k: lod_data[k] for k in sorted(lod_data)}
        LOD_JSON.write_text(json.dumps(ordered, indent=2) + "\n", encoding="utf-8")

    return {
        "path": str(OUT_GLB.relative_to(ROOT)),
        "bytes": OUT_GLB.stat().st_size,
        "sha256": digest,
        "lod": metrics,
    }


def main() -> int:
    update_lod = "--update-lod" in sys.argv
    info = build(update_lod_json=update_lod)
    print(json.dumps(info, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
