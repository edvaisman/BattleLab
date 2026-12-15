#!/usr/bin/env python3
"""Deterministic glTF 2.0 procedural fortress art kit generator for BattleLab V3.

Generates ten reusable stone fortification modules across three detail tiers
(LOD0 close, LOD1 medium, LOD2 distant) packed into a single self-contained
glTF 2.0 binary (`assets/packs/fortress-v3/fortress_kit.glb`) sharing one
material and one 1024x512 RGBA procedural masonry/timber/rubble/accent atlas.

License: MIT (original BattleLab geometry, procedural textures and tooling).
"""

from __future__ import annotations

import argparse
import hashlib
import io
import json
import platform
import struct
import sys
import tempfile
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image

HERE = Path(__file__).resolve().parent
REPO_ROOT = HERE.parents[2]
DEFAULT_OUT = REPO_ROOT / "assets/packs/fortress-v3"

ATLAS_W, ATLAS_H = 1024, 512

MIT_LICENSE_TEXT = """MIT License

Copyright (c) 2026 BattleLab Contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
"""


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


# ---------------------------------------------------------------------------
# Procedural Masonry / Timber / Rubble / Accent Atlas (1024x512 RGBA)
# ---------------------------------------------------------------------------
# Tile layout (each 256x256, 4x2 grid):
#   (0, 0) ashlar_wall   : sunlit warm limestone coursed ashlar (alpha=255)
#   (1, 0) dark_stone    : weathered dark shadow masonry / walkway / parapet cap (alpha=255)
#   (2, 0) damaged_stone : cracked, soot-darkened damaged stonework (alpha=255)
#   (3, 0) timber_door   : dark oak planks with wrought-iron bands and studs (alpha=255)
#   (0, 1) rubble_stone  : bright crushed limestone scree / breach berms (alpha=255)
#   (1, 1) breach_road   : dark compacted earth/cobble open-passage trough (alpha=255)
#   (2, 1) foundation    : rough dark cyclopean plinth stone (alpha=255)
#   (3, 1) team_banner   : understated woven heraldic pennant & trim (alpha=20 team mask!)

TILES = {
    "ashlar_wall": (0, 0, 256, 256),
    "dark_stone": (256, 0, 256, 256),
    "damaged_stone": (512, 0, 256, 256),
    "timber_door": (768, 0, 256, 256),
    "rubble_stone": (0, 256, 256, 256),
    "breach_road": (256, 256, 256, 256),
    "foundation": (512, 256, 256, 256),
    "team_banner": (768, 256, 256, 256),
}


def _hash2(x: np.ndarray, y: np.ndarray, seed: int) -> np.ndarray:
    with np.errstate(over="ignore"):
        h = (
            x.astype(np.uint32) * np.uint32(374761393)
            + y.astype(np.uint32) * np.uint32(668265263)
            + np.uint32(seed) * np.uint32(1442695041)
        )
        h = (h ^ (h >> np.uint32(13))) * np.uint32(1274126177)
        h = h ^ (h >> np.uint32(16))
    return (h & np.uint32(0xFFFF)).astype(np.float32) / 65535.0


def _value_noise(h: int, w: int, scale: int, seed: int) -> np.ndarray:
    yy, xx = np.indices((h, w))
    gx = xx // scale
    gy = yy // scale
    fx = (xx % scale) / float(scale)
    fy = (yy % scale) / float(scale)
    sx = fx * fx * (3.0 - 2.0 * fx)
    sy = fy * fy * (3.0 - 2.0 * fy)
    v00 = _hash2(gx, gy, seed)
    v10 = _hash2(gx + 1, gy, seed)
    v01 = _hash2(gx, gy + 1, seed)
    v11 = _hash2(gx + 1, gy + 1, seed)
    return (v00 * (1 - sx) + v10 * sx) * (1 - sy) + (v01 * (1 - sx) + v11 * sx) * sy


def _make_ashlar_tile(base_rgb: tuple[int, int, int], mortar_rgb: tuple[int, int, int], seed: int, damaged: bool = False) -> np.ndarray:
    sz = 256
    yy, xx = np.indices((sz, sz))
    row_h = 32
    col_w = 64
    row = yy // row_h
    x_shift = (xx + (row % 2) * (col_w // 2)) % sz
    col = x_shift // col_w
    ry = yy % row_h
    rx = x_shift % col_w

    mortar = (ry < 2) | (rx < 2) | (ry == row_h - 1)
    bevel = (ry == 2) | (rx == 2)
    block_var = (_hash2(col, row, seed) - 0.5) * 24.0
    fine = (_value_noise(sz, sz, 8, seed + 11) - 0.5) * 16.0 + (_value_noise(sz, sz, 24, seed + 29) - 0.5) * 14.0

    img = np.zeros((sz, sz, 4), dtype=np.float32)
    img[:, :, 3] = 255.0
    for c in range(3):
        img[:, :, c] = base_rgb[c] + block_var + fine
    img[bevel, :3] += 12.0
    for c in range(3):
        img[mortar, c] = mortar_rgb[c] + fine[mortar] * 0.3

    if damaged:
        # Diagonal fracture lines and dark impact scorch bands so damaged walls read unmistakably.
        diag1 = np.abs(((xx + yy * 2) % 96) - 48) < 2
        diag2 = np.abs(((xx * 2 - yy + 512) % 128) - 64) < 2
        cracks = (diag1 | diag2) & (_value_noise(sz, sz, 16, seed + 77) > 0.38)
        scorch = _value_noise(sz, sz, 32, seed + 99)
        img[:, :, :3] -= np.clip((scorch - 0.45) * 95.0, 0.0, 48.0)[:, :, None]
        img[cracks, :3] = [34.0, 31.0, 28.0]

    return np.clip(img, 0, 255).astype(np.uint8)


def _make_timber_tile(seed: int) -> np.ndarray:
    sz = 256
    yy, xx = np.indices((sz, sz))
    plank = xx // 32
    seam = (xx % 32) < 2
    grain = (_value_noise(sz, sz, 4, seed) - 0.5) * 16.0 + np.sin(yy * 0.35 + plank * 2.1) * 6.0
    pvar = (_hash2(plank, np.zeros_like(plank), seed + 5) - 0.5) * 18.0

    img = np.zeros((sz, sz, 4), dtype=np.float32)
    img[:, :, 0] = 88.0 + pvar + grain
    img[:, :, 1] = 54.0 + pvar * 0.7 + grain * 0.7
    img[:, :, 2] = 34.0 + pvar * 0.5 + grain * 0.5
    img[:, :, 3] = 255.0
    img[seam, :3] = [28.0, 18.0, 12.0]

    # Horizontal wrought-iron strap bands & rivets
    strap = ((yy > 38) & (yy < 58)) | ((yy > 118) & (yy < 138)) | ((yy > 196) & (yy < 216))
    img[strap, :3] = [44.0, 46.0, 50.0]
    rivet = strap & (((xx % 32) > 12) & ((xx % 32) < 18)) & (((yy % 80) > 44) & ((yy % 80) < 52))
    img[rivet, :3] = [96.0, 98.0, 102.0]
    return np.clip(img, 0, 255).astype(np.uint8)


def _make_rubble_tile(base_rgb: tuple[int, int, int], contrast: float, seed: int) -> np.ndarray:
    sz = 256
    n1 = _value_noise(sz, sz, 6, seed)
    n2 = _value_noise(sz, sz, 16, seed + 17)
    n3 = _value_noise(sz, sz, 40, seed + 43)
    val = (n1 * 0.45 + n2 * 0.35 + n3 * 0.20 - 0.5) * contrast
    img = np.zeros((sz, sz, 4), dtype=np.float32)
    img[:, :, 3] = 255.0
    for c in range(3):
        img[:, :, c] = base_rgb[c] + val
    return np.clip(img, 0, 255).astype(np.uint8)


def _make_banner_tile(seed: int) -> np.ndarray:
    """Understated woven banner cloth: center is team-color masked (alpha=22), border trim untinted."""
    sz = 256
    yy, xx = np.indices((sz, sz))
    weave = (((xx * 23 + yy * 71) % 11) - 5).astype(np.float32) * 1.4
    img = np.zeros((sz, sz, 4), dtype=np.float32)
    # Neutral light woven cloth that multiplies cleanly with team color where alpha is low.
    img[:, :, 0] = 208.0 + weave
    img[:, :, 1] = 204.0 + weave
    img[:, :, 2] = 196.0 + weave
    img[:, :, 3] = 22.0  # Strong team color mask (matches BattleLab inverse alpha)

    # Untinted stone/gold woven border trim and horizontal stripe.
    border = (xx < 22) | (xx > 234) | (yy < 20) | (yy > 236)
    img[border, :3] = [184.0, 170.0, 134.0]
    img[border, 3] = 255.0
    band = (yy > 184) & (yy < 204) & (~border)
    img[band, :3] = [214.0, 204.0, 172.0]
    img[band, 3] = 255.0
    return np.clip(img, 0, 255).astype(np.uint8)


def generate_atlas() -> Image.Image:
    atlas = Image.new("RGBA", (ATLAS_W, ATLAS_H), (0, 0, 0, 255))
    tiles_img = {
        "ashlar_wall": _make_ashlar_tile((190, 180, 160), (118, 110, 96), seed=101, damaged=False),
        "dark_stone": _make_ashlar_tile((118, 111, 98), (68, 63, 56), seed=202, damaged=False),
        "damaged_stone": _make_ashlar_tile((138, 129, 114), (62, 56, 48), seed=303, damaged=True),
        "timber_door": _make_timber_tile(seed=404),
        "rubble_stone": _make_rubble_tile((198, 190, 172), 68.0, seed=505),
        "breach_road": _make_rubble_tile((74, 65, 52), 34.0, seed=606),
        "foundation": _make_ashlar_tile((126, 119, 106), (72, 67, 59), seed=707, damaged=False),
        "team_banner": _make_banner_tile(seed=808),
    }
    for key, (x, y, _w, _h) in TILES.items():
        atlas.paste(Image.fromarray(tiles_img[key], mode="RGBA"), (x, y))
    return atlas


# ---------------------------------------------------------------------------
# Deterministic Architectural Mesh Builder
# ---------------------------------------------------------------------------


class MeshBuilder:
    """Builds clean, watertight, UV-mapped indexed triangle meshes with world-scale tiling."""

    def __init__(self) -> None:
        self.pos: list[np.ndarray] = []
        self.norm: list[np.ndarray] = []
        self.uv: list[np.ndarray] = []
        self.faces: list[np.ndarray] = []
        self._vcount = 0

    def _tile_uv(self, uv_local: np.ndarray, tile_key: str) -> np.ndarray:
        x, y, w, h = TILES[tile_key]
        pad = 4.0
        # Keep UVs cleanly wrapped inside the padded 248x248 tile interior without bleeding.
        u_w = np.clip(uv_local[:, 0], 0.0, 1.0)
        v_w = np.clip(uv_local[:, 1], 0.0, 1.0)
        u = (x + pad + u_w * (w - 2 * pad)) / ATLAS_W
        v = (y + pad + v_w * (h - 2 * pad)) / ATLAS_H
        return np.column_stack((u, v))

    def add_quad(
        self,
        p0: tuple[float, float, float],
        p1: tuple[float, float, float],
        p2: tuple[float, float, float],
        p3: tuple[float, float, float],
        tile_key: str,
        uv_scale: float = 4.0,
        full_tile: bool = False,
    ) -> None:
        """Add one counter-clockwise outward quad (p0, p1, p2, p3)."""
        pts = np.array([p0, p1, p2, p3], dtype=np.float64)
        e1 = pts[1] - pts[0]
        e2 = pts[2] - pts[0]
        n = np.cross(e1, e2)
        nlen = float(np.linalg.norm(n))
        if nlen < 1e-10:
            return
        n = n / nlen
        if full_tile:
            uv_l = np.array([[0.0, 1.0], [1.0, 1.0], [1.0, 0.0], [0.0, 0.0]], dtype=np.float64)
        else:
            lu = min(1.0, float(np.linalg.norm(e1)) / uv_scale)
            lv = min(1.0, float(np.linalg.norm(pts[3] - pts[0])) / uv_scale)
            uv_l = np.array([[0.0, lv], [lu, lv], [lu, 0.0], [0.0, 0.0]], dtype=np.float64)
        base = self._vcount
        self.pos.append(pts)
        self.norm.append(np.tile(n, (4, 1)))
        self.uv.append(self._tile_uv(uv_l, tile_key))
        self.faces.append(np.array([[base, base + 1, base + 2], [base, base + 2, base + 3]], dtype=np.int64))
        self._vcount += 4

    def add_box(
        self,
        cx: float,
        y0: float,
        cz: float,
        sx: float,
        sy: float,
        sz: float,
        tile_side: str,
        tile_top: str | None = None,
        uv_scale: float = 4.0,
        full_tile: bool = False,
        omit_bottom: bool = True,
        taper_top: float = 0.0,
    ) -> None:
        """Add an axis-aligned (or slightly battered) rectangular stone block."""
        hx0, hz0 = sx * 0.5, sz * 0.5
        hx1 = max(0.05, hx0 - taper_top)
        hz1 = max(0.05, hz0 - taper_top)
        y1 = y0 + sy
        ttop = tile_top or tile_side

        # 8 corners: bottom (b0..b3), top (t0..t3)
        b_fl = (cx - hx0, y0, cz + hz0)
        b_fr = (cx + hx0, y0, cz + hz0)
        b_br = (cx + hx0, y0, cz - hz0)
        b_bl = (cx - hx0, y0, cz - hz0)

        t_fl = (cx - hx1, y1, cz + hz1)
        t_fr = (cx + hx1, y1, cz + hz1)
        t_br = (cx + hx1, y1, cz - hz1)
        t_bl = (cx - hx1, y1, cz - hz1)

        # +Z front, -Z back, +X right, -X left, +Y top
        self.add_quad(b_fl, b_fr, t_fr, t_fl, tile_side, uv_scale, full_tile)
        self.add_quad(b_br, b_bl, t_bl, t_br, tile_side, uv_scale, full_tile)
        self.add_quad(b_fr, b_br, t_br, t_fr, tile_side, uv_scale, full_tile)
        self.add_quad(b_bl, b_fl, t_fl, t_bl, tile_side, uv_scale, full_tile)
        self.add_quad(t_fl, t_fr, t_br, t_bl, ttop, uv_scale, full_tile)
        if not omit_bottom:
            self.add_quad(b_bl, b_br, b_fr, b_fl, ttop, uv_scale, full_tile)

    def add_faceted_rock(
        self,
        cx: float,
        cy: float,
        cz: float,
        rx: float,
        ry: float,
        rz: float,
        tile_key: str,
        seed: int,
        detail: int = 1,
    ) -> None:
        """Add a low-poly faceted rubble boulder (octahedron or subdivided prism)."""
        rng = np.random.default_rng(seed)
        if detail <= 0:
            # 6-vertex octahedron (8 tris)
            verts = np.array(
                [
                    [0.0, 1.0, 0.0],
                    [1.0, 0.0, 0.0],
                    [0.0, 0.0, 1.0],
                    [-1.0, 0.0, 0.0],
                    [0.0, 0.0, -1.0],
                    [0.0, -0.6, 0.0],
                ],
                dtype=np.float64,
            )
            tris = np.array(
                [
                    [0, 2, 1], [0, 3, 2], [0, 4, 3], [0, 1, 4],
                    [5, 1, 2], [5, 2, 3], [5, 3, 4], [5, 4, 1],
                ],
                dtype=np.int64,
            )
        else:
            # 12-vertex icosahedron-like faceted rock (20 tris)
            phi = (1.0 + np.sqrt(5.0)) * 0.5
            verts = np.array(
                [
                    [-1, phi, 0], [1, phi, 0], [-1, -phi, 0], [1, -phi, 0],
                    [0, -1, phi], [0, 1, phi], [0, -1, -phi], [0, 1, -phi],
                    [phi, 0, -1], [phi, 0, 1], [-phi, 0, -1], [-phi, 0, 1],
                ],
                dtype=np.float64,
            )
            verts /= np.linalg.norm(verts, axis=1, keepdims=True)
            tris = np.array(
                [
                    [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11],
                    [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
                    [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9],
                    [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1],
                ],
                dtype=np.int64,
            )

        jitter = 0.80 + 0.38 * rng.random(len(verts))
        pts = verts * jitter[:, None] * np.array([rx, ry, rz])
        # Flatten bottom slightly so rock sits solidly on ground without protruding deeply.
        pts[:, 1] = np.maximum(pts[:, 1], -ry * 0.45)
        pts += np.array([cx, cy, cz])

        # Emit flat-shaded triangles for crisp sunlit stone facets.
        for tri in tris:
            p0, p1, p2 = pts[tri[0]], pts[tri[1]], pts[tri[2]]
            n = np.cross(p1 - p0, p2 - p0)
            nlen = float(np.linalg.norm(n))
            if nlen < 1e-10:
                continue
            n = n / nlen
            base = self._vcount
            self.pos.append(np.stack([p0, p1, p2], axis=0))
            self.norm.append(np.tile(n, (3, 1)))
            uv_l = np.array([[0.15, 0.85], [0.85, 0.85], [0.5, 0.15]], dtype=np.float64)
            self.uv.append(self._tile_uv(uv_l, tile_key))
            self.faces.append(np.array([[base, base + 1, base + 2]], dtype=np.int64))
            self._vcount += 3

    def build(self) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
        return (
            np.vstack(self.pos),
            np.vstack(self.norm),
            np.vstack(self.uv),
            np.vstack(self.faces),
        )


# ---------------------------------------------------------------------------
# Ten Reusable Architectural Modules (LOD0 / LOD1 / LOD2)
# ---------------------------------------------------------------------------


def build_wall_bay(lod: int, damaged: bool) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Straight curtain wall repeat bay: 8.0m X x 4.8m Z, base Y=0 (plinth to -3.0m), height ~7.8m."""
    mb = MeshBuilder()
    L, D, H = 8.0, 4.8, (7.1 if damaged else 7.8)
    wall_tile = "damaged_stone" if damaged else "ashlar_wall"

    # Underground foundation skirt (-3.0..0.0) avoids daylight on terrain slopes.
    mb.add_box(0.0, -3.0, 0.0, L, 3.0, D, "foundation")
    # Main battered stone curtain body.
    if not damaged:
        mb.add_box(0.0, 0.0, 0.0, L, H - 0.55, D, wall_tile, "dark_stone", taper_top=0.14 if lod == 0 else 0.0)
        # Walk-way parapet ledge and dark walkway trough (gives high-contrast top-down stripe!).
        mb.add_box(0.0, H - 0.55, 0.0, L, 0.55, D - 0.12, "dark_stone", "dark_stone")
        # Front parapet breastwork (+Z outward face) & rear low curb (-Z inner face).
        if lod == 2:
            # Distant strategic silhouette: bold continuous crenelated ridge + bright stone top.
            mb.add_box(0.0, H, D * 0.34, L, 1.25, 1.05, "ashlar_wall", "ashlar_wall")
            mb.add_box(0.0, H, -D * 0.38, L, 0.55, 0.65, "dark_stone", "dark_stone")
        else:
            mb.add_box(0.0, H, D * 0.35, L, 0.55, 0.95, "ashlar_wall", "ashlar_wall")
            mb.add_box(0.0, H, -D * 0.38, L, 0.55, 0.65, "dark_stone", "dark_stone")
            n_merlons = 4 if lod == 0 else 2
            mw = 1.15 if lod == 0 else 2.2
            for i in range(n_merlons):
                mx = ((i + 0.5) / n_merlons - 0.5) * L
                mb.add_box(mx, H + 0.55, D * 0.36, mw, 0.88, 0.92, "ashlar_wall", "ashlar_wall")
                if lod == 0:
                    # Subtle projecting corbel block under parapet for crisp close shadow line.
                    mb.add_box(mx, H - 0.95, D * 0.48, 0.62, 0.42, 0.24, "dark_stone")
            if lod == 0:
                # Two slender engaged stone buttresses on outer face (strictly within D=4.8m footprint).
                for bx in (-2.4, 2.4):
                    mb.add_box(bx, 0.0, D * 0.44, 0.72, H - 1.1, 0.42, "dark_stone", taper_top=0.06)
    else:
        # Damaged yet STILL CLOSED: stepped lower battered core, dark fractured upper rim,
        # broken asymmetric merlons, and minor interior/exterior rubble chips within footprint.
        mb.add_box(0.0, 0.0, 0.0, L, H - 1.1, D, wall_tile, "dark_stone")
        # Jagged upper broken stone courses still spanning full 8.0 m closure!
        mb.add_box(-2.1, H - 1.1, 0.0, 3.8, 1.15, D - 0.25, wall_tile, "dark_stone")
        mb.add_box(2.15, H - 1.1, 0.0, 3.7, 0.85, D - 0.35, wall_tile, "dark_stone")
        # Central sag notch (still ~6.0 m high — unmistakably closed, never open!).
        mb.add_box(0.0, H - 1.1, 0.0, 1.2, 0.45, D - 0.45, "dark_stone", "dark_stone")
        if lod <= 1:
            # Remaining chipped merlons on left & right shoulders only.
            mb.add_box(-2.9, H + 0.05, D * 0.34, 1.25, 0.95, 0.85, "damaged_stone", "dark_stone")
            mb.add_box(2.7, H - 0.25, D * 0.34, 1.15, 0.75, 0.85, "damaged_stone", "dark_stone")
            if lod == 0:
                for k, (rx, rz, rr) in enumerate([(-1.2, D * 0.36, 0.48), (0.6, D * 0.34, 0.56), (1.8, -D * 0.34, 0.45)]):
                    mb.add_faceted_rock(rx, 0.22, rz, rr, 0.36, rr * 0.85, "rubble_stone", 110 + k, detail=0)
    return mb.build()


def build_tower(lod: int, damaged: bool, corner: bool) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Fortress tower or heavy corner bastion: 9.0/9.6m X x 7.2m Z, base Y=0 (plinth -3.0m), height 10.5/11.2m."""
    mb = MeshBuilder()
    W = 9.6 if corner else 9.0
    D = 7.2
    H = (9.8 if corner else 9.3) if damaged else (11.2 if corner else 10.5)
    body_tile = "damaged_stone" if damaged else "ashlar_wall"

    # Foundation plinth (-3.0..0.0)
    mb.add_box(0.0, -3.0, 0.0, W, 3.0, D, "foundation")
    # Sloped stone glacis base (0.0..2.2)
    mb.add_box(0.0, 0.0, 0.0, W, 2.2, D, "foundation", "dark_stone", taper_top=0.22 if lod <= 1 else 0.0)
    # Main tower shaft
    shaft_w = W - 0.44
    shaft_d = D - 0.44
    mb.add_box(0.0, 2.2, 0.0, shaft_w, H - 3.2, shaft_d, body_tile, "dark_stone")
    # Projecting upper machicolation crown (within original W x D footprint!)
    crown_h = 1.0 if not damaged else 0.75
    mb.add_box(0.0, H - 1.0, 0.0, W - 0.08, crown_h, D - 0.08, "dark_stone", "dark_stone")

    if not damaged:
        if lod == 2:
            # Strong top-down crenelated rim around all 4 tower edges + recessed dark roof deck.
            mb.add_box(0.0, H, D * 0.40, W - 0.08, 1.35, 1.15, "ashlar_wall", "ashlar_wall")
            mb.add_box(0.0, H, -D * 0.40, W - 0.08, 1.35, 1.15, "ashlar_wall", "ashlar_wall")
            mb.add_box(-W * 0.41, H, 0.0, 1.15, 1.35, D - 2.3, "ashlar_wall", "ashlar_wall")
            mb.add_box(W * 0.41, H, 0.0, 1.15, 1.35, D - 2.3, "ashlar_wall", "ashlar_wall")
        else:
            # Corner turrets / quoined merlons around all 4 sides.
            mb.add_box(0.0, H, D * 0.41, W - 0.08, 0.55, 0.95, "ashlar_wall", "ashlar_wall")
            mb.add_box(0.0, H, -D * 0.41, W - 0.08, 0.55, 0.95, "ashlar_wall", "ashlar_wall")
            mb.add_box(-W * 0.42, H, 0.0, 0.95, 0.55, D - 1.9, "ashlar_wall", "ashlar_wall")
            mb.add_box(W * 0.42, H, 0.0, 0.95, 0.55, D - 1.9, "ashlar_wall", "ashlar_wall")
            n_x = 4 if lod == 0 else 2
            for side_z in (-1.0, 1.0):
                for i in range(n_x):
                    mx = ((i + 0.5) / n_x - 0.5) * (W - 0.6)
                    mb.add_box(mx, H + 0.55, side_z * (D * 0.41), 1.35 if lod == 0 else 2.2, 0.95, 0.95, "ashlar_wall", "ashlar_wall")
            for side_x in (-1.0, 1.0):
                for mz in (-1.6, 1.6) if lod == 0 else (0.0,):
                    mb.add_box(side_x * (W * 0.42), H + 0.55, mz, 0.95, 0.95, 1.5, "ashlar_wall", "ashlar_wall")
            if lod == 0 and corner:
                # Corner stepped stone quoins along all four vertical corners for architectural strength.
                for sx in (-1.0, 1.0):
                    for sz in (-1.0, 1.0):
                        mb.add_box(sx * (shaft_w * 0.48), 2.2, sz * (shaft_d * 0.48), 0.72, H - 3.3, 0.72, "dark_stone")

        # Understated team-colored heraldic pennant anchored directly to intact tower roof
        # (clears automatically whenever the owning segment breaches!).
        pole_x = 0.0 if not corner else -1.8
        mb.add_box(pole_x, H, 0.0, 0.22, 3.6, 0.22, "timber_door")
        mb.add_box(pole_x + 1.15, H + 2.2, 0.0, 2.1, 1.25, 0.14, "team_banner", "team_banner", full_tile=True)
    else:
        # Damaged closed tower: shattered crown rim, missing banner, jagged remaining walls.
        mb.add_box(-W * 0.25, H - 0.25, D * 0.38, W * 0.44, 1.05, 0.95, "damaged_stone", "dark_stone")
        if lod <= 1:
            mb.add_box(W * 0.24, H - 0.25, -D * 0.38, W * 0.46, 0.90, 0.95, "damaged_stone", "dark_stone")
            mb.add_box(-W * 0.40, H - 0.25, 0.0, 0.95, 0.85, D * 0.65, "damaged_stone", "dark_stone")
        if lod == 0:
            for k, (rx, rz) in enumerate([(-2.8, D * 0.34), (1.9, D * 0.36), (-1.4, -D * 0.34)]):
                mb.add_faceted_rock(rx, 0.30, rz, 0.62, 0.42, 0.54, "rubble_stone", 210 + k, detail=0)
    return mb.build()


def build_gatehouse(lod: int, damaged: bool) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Monumental stone gatehouse with visibly closed timber double doors (10.0m X x 4.8m Z, height 7.2..9.6m)."""
    mb = MeshBuilder()
    W, D = 10.0, 4.8
    door_w = 4.4
    door_h = 4.6
    pier_w = (W - door_w) * 0.5  # 2.8m flanking stone piers
    H = 7.2 if not damaged else 6.6
    stone_tile = "damaged_stone" if damaged else "ashlar_wall"

    # Foundation plinth (-3.0..0.0) spanning full 10.0 m width.
    mb.add_box(0.0, -3.0, 0.0, W, 3.0, D, "foundation")

    # Left and right flanking stone gatehouse piers (0.0..H).
    for sx in (-1.0, 1.0):
        px = sx * (door_w * 0.5 + pier_w * 0.5)
        mb.add_box(px, 0.0, 0.0, pier_w, H, D, stone_tile, "dark_stone")
        if lod == 0:
            # Projecting pier pilasters framing the gate arch (strictly inside D=4.8 m).
            mb.add_box(sx * (door_w * 0.5 + 0.35), 0.0, D * 0.44, 0.68, H + 0.3, 0.36, "dark_stone")

    # Heavy lintel & upper gatehouse bridge over the doors (door_h..H + 1.4).
    lintel_top = H + (1.4 if not damaged else 0.7)
    mb.add_box(0.0, door_h, 0.0, W, lintel_top - door_h, D, stone_tile, "dark_stone")
    if lod <= 1:
        # Stepped stone arch corbels framing the upper corners of the doorway.
        for sx in (-1.0, 1.0):
            mb.add_box(sx * (door_w * 0.5 - 0.45), door_h - 0.65, 0.0, 0.90, 0.65, D - 0.3, "dark_stone")

    # VISIBLY CLOSED massive timber double doors recessed inside the stone arch (Y=0.0..door_h, never buried!).
    # Recessed to depth 3.2m inside the 4.8m stone archway so front & rear shadow reveals read clearly!
    if not damaged:
        mb.add_box(-door_w * 0.25, 0.0, 0.0, door_w * 0.48, door_h, 3.2, "timber_door", "timber_door", full_tile=True)
        mb.add_box(door_w * 0.25, 0.0, 0.0, door_w * 0.48, door_h, 3.2, "timber_door", "timber_door", full_tile=True)
        # Central dark iron seam & crossbar.
        if lod <= 1:
            mb.add_box(0.0, 0.0, 0.0, 0.24, door_h, 3.45, "dark_stone")
            mb.add_box(0.0, 2.2, 0.0, door_w - 0.2, 0.36, 3.48, "dark_stone")
    else:
        # Splintered / scarred closed doors (visibly battered, still blocking the entire doorway!).
        mb.add_box(-door_w * 0.24, 0.0, 0.08, door_w * 0.47, door_h - 0.1, 3.1, "timber_door", "timber_door", full_tile=True)
        mb.add_box(door_w * 0.24, 0.0, -0.06, door_w * 0.47, door_h - 0.2, 3.1, "timber_door", "timber_door", full_tile=True)
        mb.add_box(0.0, 1.9, 0.0, door_w - 0.1, 0.48, 3.42, "damaged_stone")
        if lod == 0:
            mb.add_faceted_rock(-1.1, 0.22, 1.85, 0.55, 0.36, 0.45, "rubble_stone", 305, detail=0)
            mb.add_faceted_rock(1.3, 0.20, 1.75, 0.48, 0.32, 0.42, "rubble_stone", 306, detail=0)

    # Upper gatehouse battlements & understated team crest above the arch.
    if not damaged:
        mb.add_box(0.0, lintel_top, 0.0, W, 0.45, D, "dark_stone", "dark_stone")
        if lod == 2:
            mb.add_box(0.0, lintel_top + 0.45, D * 0.35, W, 1.15, 1.05, "ashlar_wall", "ashlar_wall")
        else:
            mb.add_box(0.0, lintel_top + 0.45, D * 0.36, W, 0.48, 0.90, "ashlar_wall", "ashlar_wall")
            n_m = 5 if lod == 0 else 3
            for i in range(n_m):
                mx = ((i + 0.5) / n_m - 0.5) * (W - 0.4)
                mb.add_box(mx, lintel_top + 0.93, D * 0.36, 1.2 if lod == 0 else 1.8, 0.85, 0.90, "ashlar_wall", "ashlar_wall")
        # Understated team-colored crest plaque mounted above the gate arch (front face +Z).
        mb.add_box(0.0, door_h + 0.45, D * 0.46, 2.2, 1.45, 0.32, "team_banner", "team_banner", full_tile=True)
    else:
        mb.add_box(-2.8, lintel_top, D * 0.34, 3.6, 0.95, 0.90, "damaged_stone", "dark_stone")
        mb.add_box(3.0, lintel_top, D * 0.34, 3.2, 0.80, 0.90, "damaged_stone", "dark_stone")
    return mb.build()


def build_breach_rubble_open(lod: int) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Ground-level open breach module (8.0m X x 4.8m Z, max height <= 0.48m; center lane <= 0.20m).

    High-contrast design: dark compacted earth pass down the middle flanked by bright
    crushed-limestone scree berms so an opened segment reads unambiguously in top-down
    views even in grayscale, while leaving clear passage above Y = 0.48 m.
    """
    mb = MeshBuilder()
    L, D = 8.0, 4.8

    # Ground-hugging sub-skirt prevents slope gaps, top sits cleanly at Y=+0.14m (walkable lane!).
    mb.add_box(0.0, -1.2, 0.0, L, 1.34, D * 0.92, "breach_road", "breach_road")
    # Bright crushed-limestone apron strips along front & rear edges (high value contrast vs dark pass).
    mb.add_box(0.0, -0.4, D * 0.40, L, 0.64, 0.82, "rubble_stone", "rubble_stone")
    mb.add_box(0.0, -0.4, -D * 0.40, L, 0.64, 0.82, "rubble_stone", "rubble_stone")

    # Low scattered rubble stones along the front/rear berms ONLY (keeping central lane <= 0.22 m).
    if lod == 2:
        # Minimal low scree ridges on the flanks (total height <= 0.45 m).
        mb.add_box(-2.1, 0.14, D * 0.36, 2.6, 0.28, 0.72, "rubble_stone", "rubble_stone")
        mb.add_box(2.0, 0.14, -D * 0.36, 2.6, 0.28, 0.72, "rubble_stone", "rubble_stone")
    else:
        rock_specs = (
            [
                (-3.1, 1.75, 0.72, 0.30, 0.56),
                (-1.3, 1.85, 0.62, 0.26, 0.48),
                (0.9, 1.80, 0.68, 0.28, 0.52),
                (2.9, 1.72, 0.74, 0.30, 0.55),
                (-2.8, -1.78, 0.66, 0.28, 0.52),
                (-0.6, -1.84, 0.58, 0.24, 0.46),
                (1.6, -1.76, 0.70, 0.30, 0.54),
                (3.2, -1.70, 0.60, 0.25, 0.48),
            ]
            if lod == 0
            else [
                (-2.6, 1.78, 0.80, 0.28, 0.58),
                (1.8, 1.78, 0.82, 0.28, 0.58),
                (-1.9, -1.78, 0.76, 0.28, 0.55),
                (2.4, -1.76, 0.78, 0.28, 0.56),
            ]
        )
        for k, (rx, rz, sx, sy, sz) in enumerate(rock_specs):
            mb.add_faceted_rock(rx, 0.16, rz, sx, sy, sz, "rubble_stone", 600 + k, detail=1 if lod == 0 else 0)
    return mb.build()


def build_breach_edge_pier(lod: int) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Tapered broken wall stub placed strictly at the outer 1.5m edge of a breach next to an intact neighbor."""
    mb = MeshBuilder()
    W, D = 1.5, 4.6
    # Sloped shattered stub: taller toward -X (adjacent intact wall), tapering down toward +X (open breach).
    mb.add_box(0.0, -2.0, 0.0, W, 2.0, D, "foundation")
    mb.add_box(-0.32, 0.0, 0.0, 0.86, 3.8, D - 0.15, "damaged_stone", "dark_stone")
    mb.add_box(0.28, 0.0, 0.0, 0.68, 1.9, D - 0.45, "damaged_stone", "rubble_stone")
    if lod <= 1:
        det = 1 if lod == 0 else 0
        mb.add_faceted_rock(0.45, 0.35, 1.4, 0.48, 0.42, 0.52, "rubble_stone", 710, detail=det)
        mb.add_faceted_rock(0.42, 0.32, -1.3, 0.46, 0.38, 0.50, "rubble_stone", 711, detail=det)
    return mb.build()


MODULE_BUILDERS = {
    "wall_bay_intact": (lambda lod: build_wall_bay(lod, damaged=False), (8.0, 9.15, 4.8), "wall", "intact"),
    "wall_bay_damaged": (lambda lod: build_wall_bay(lod, damaged=True), (8.0, 8.10, 4.8), "wall", "damaged"),
    "tower_intact": (lambda lod: build_tower(lod, damaged=False, corner=False), (9.0, 14.10, 7.2), "tower", "intact"),
    "tower_damaged": (lambda lod: build_tower(lod, damaged=True, corner=False), (9.0, 10.10, 7.2), "tower", "damaged"),
    "corner_bastion_intact": (lambda lod: build_tower(lod, damaged=False, corner=True), (9.6, 14.80, 7.2), "corner", "intact"),
    "corner_bastion_damaged": (lambda lod: build_tower(lod, damaged=True, corner=True), (9.6, 10.60, 7.2), "corner", "damaged"),
    "gatehouse_closed": (lambda lod: build_gatehouse(lod, damaged=False), (10.0, 10.38, 4.8), "gate", "intact"),
    "gatehouse_damaged": (lambda lod: build_gatehouse(lod, damaged=True), (10.0, 8.25, 4.8), "gate", "damaged"),
    "breach_rubble_open": (lambda lod: build_breach_rubble_open(lod), (8.0, 0.48, 4.8), "breach", "breached"),
    "breach_edge_pier": (lambda lod: build_breach_edge_pier(lod), (1.5, 3.80, 4.6), "breach_edge", "breached"),
}


# ---------------------------------------------------------------------------
# Deterministic glTF 2.0 Writer
# ---------------------------------------------------------------------------


class StaticKitGlbWriter:
    def __init__(self, copyright_text: str) -> None:
        self.blob = bytearray()
        self.doc: dict[str, Any] = {
            "asset": {
                "version": "2.0",
                "generator": "BattleLab fortress-v3 generator 1.0",
                "copyright": copyright_text,
            },
            "scene": 0,
            "scenes": [{"name": "fortress_kit_scene", "nodes": []}],
            "nodes": [],
            "meshes": [],
            "materials": [],
            "textures": [],
            "images": [],
            "samplers": [
                {
                    "magFilter": 9729,
                    "minFilter": 9987,
                    "wrapS": 33071,
                    "wrapT": 33071,
                }
            ],
            "accessors": [],
            "bufferViews": [],
            "buffers": [],
        }

    def add_buffer_view(self, data: bytes, target: int | None = None) -> int:
        pad = (-len(self.blob)) % 4
        if pad:
            self.blob.extend(bytes(pad))
        bv: dict[str, Any] = {"buffer": 0, "byteOffset": len(self.blob), "byteLength": len(data)}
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
        dtype = {5123: "<u2", 5126: "<f4"}[component_type]
        data = np.asarray(arr, dtype=dtype)
        assert np.isfinite(data).all(), "Non-finite float in fortress kit geometry"
        bv = self.add_buffer_view(data.tobytes(), target)
        acc: dict[str, Any] = {
            "bufferView": bv,
            "componentType": component_type,
            "count": int(len(data)),
            "type": accessor_type,
        }
        if include_minmax:
            flat = data.reshape(len(data), -1)
            acc["min"] = [float(x) for x in flat.min(axis=0)]
            acc["max"] = [float(x) for x in flat.max(axis=0)]
        idx = len(self.doc["accessors"])
        self.doc["accessors"].append(acc)
        return idx

    def add_texture(self, name: str, png_bytes: bytes) -> int:
        bv = self.add_buffer_view(png_bytes, None)
        img_idx = len(self.doc["images"])
        self.doc["images"].append({"name": name, "mimeType": "image/png", "bufferView": bv})
        tex_idx = len(self.doc["textures"])
        self.doc["textures"].append({"name": name, "sampler": 0, "source": img_idx})
        return tex_idx

    def add_mesh(
        self,
        name: str,
        pos: np.ndarray,
        norm: np.ndarray,
        uv: np.ndarray,
        faces: np.ndarray,
        material_idx: int,
    ) -> int:
        assert len(pos) < 65536
        assert faces.max() < len(pos)
        nlen = np.linalg.norm(norm, axis=1, keepdims=True)
        norm = norm / np.maximum(nlen, 1e-12)
        attrs = {
            "POSITION": self.add_accessor(pos, "VEC3", 5126, 34962, include_minmax=True),
            "NORMAL": self.add_accessor(norm, "VEC3", 5126, 34962),
            "TEXCOORD_0": self.add_accessor(uv, "VEC2", 5126, 34962),
        }
        idx_acc = self.add_accessor(faces.ravel(), "SCALAR", 5123, 34963)
        mesh_idx = len(self.doc["meshes"])
        self.doc["meshes"].append(
            {
                "name": name,
                "primitives": [{"attributes": attrs, "indices": idx_acc, "material": material_idx}],
            }
        )
        return mesh_idx

    def add_node(self, node_def: dict[str, Any]) -> int:
        idx = len(self.doc["nodes"])
        self.doc["nodes"].append(node_def)
        return idx

    def to_glb_bytes(self) -> bytes:
        pad = (-len(self.blob)) % 4
        if pad:
            self.blob.extend(bytes(pad))
        self.doc["buffers"].append({"byteLength": len(self.blob)})
        meta = json.dumps(self.doc, separators=(",", ":")).encode("utf-8")
        meta += b" " * ((-len(meta)) % 4)
        total_len = 12 + 8 + len(meta) + 8 + len(self.blob)
        return (
            struct.pack("<4s2I", b"glTF", 2, total_len)
            + struct.pack("<I4s", len(meta), b"JSON")
            + meta
            + struct.pack("<I4s", len(self.blob), b"BIN\x00")
            + bytes(self.blob)
        )


def build_kit(out_dir: Path) -> dict[str, Any]:
    out_dir.mkdir(parents=True, exist_ok=True)

    # Write MIT LICENSE.txt
    lic_path = out_dir / "LICENSE.txt"
    lic_path.write_text(MIT_LICENSE_TEXT, encoding="utf-8")

    # Generate shared 1024x512 RGBA procedural masonry/timber/rubble/accent atlas.
    atlas = generate_atlas()
    buf = io.BytesIO()
    atlas.save(buf, format="PNG", compress_level=9, optimize=False)
    atlas_png = buf.getvalue()
    atlas_arr = np.asarray(atlas)
    team_mask_pct = round(float((atlas_arr[:, :, 3] < 128).mean() * 100.0), 2)

    glb = StaticKitGlbWriter("Copyright (c) 2026 BattleLab Contributors | MIT License")
    tex_idx = glb.add_texture("fortress_masonry_atlas", atlas_png)
    glb.doc["materials"].append(
        {
            "name": "fortress_masonry",
            "doubleSided": False,
            "alphaMode": "OPAQUE",
            "pbrMetallicRoughness": {
                "baseColorTexture": {"index": tex_idx},
                "metallicFactor": 0.04,
                "roughnessFactor": 0.90,
            },
        }
    )

    root_id = glb.add_node({"name": "fortress_kit_root", "children": []})
    glb.doc["scenes"][0]["nodes"].append(root_id)

    lod_group_ids = {}
    for lod_name in ("LOD0", "LOD1", "LOD2"):
        gid = glb.add_node({"name": lod_name, "children": []})
        glb.doc["nodes"][root_id]["children"].append(gid)
        lod_group_ids[lod_name] = gid

    modules_manifest: dict[str, Any] = {}
    tier_totals = {f"LOD{k}": {"vertices": 0, "triangles": 0, "primitives": 0} for k in range(3)}

    for mod_id, (builder_fn, nominal_dims, role, state) in MODULE_BUILDERS.items():
        mod_tiers: dict[str, Any] = {}
        for lod in range(3):
            lod_name = f"LOD{lod}"
            pos, norm, uv, faces = builder_fn(lod)
            node_name = f"{mod_id}_{lod_name}"
            mesh_id = glb.add_mesh(node_name, pos, norm, uv, faces, material_idx=0)
            nid = glb.add_node({"name": node_name, "mesh": mesh_id})
            glb.doc["nodes"][lod_group_ids[lod_name]]["children"].append(nid)

            bmin = [round(float(x), 4) for x in pos.min(axis=0)]
            bmax = [round(float(x), 4) for x in pos.max(axis=0)]
            mod_tiers[lod_name] = {
                "nodeName": node_name,
                "vertices": int(len(pos)),
                "triangles": int(len(faces)),
                "drawPrimitives": 1,
                "boundsMinMetres": bmin,
                "boundsMaxMetres": bmax,
            }
            tier_totals[lod_name]["vertices"] += int(len(pos))
            tier_totals[lod_name]["triangles"] += int(len(faces))
            tier_totals[lod_name]["primitives"] += 1

        modules_manifest[mod_id] = {
            "role": role,
            "state": state,
            "nominalSizeMetres": {
                "lengthX": nominal_dims[0],
                "heightY": nominal_dims[1],
                "thicknessZ": nominal_dims[2],
            },
            "pivot": "bottom-center (local ground at Y=0; foundation skirt extends below Y=0)",
            "tiers": mod_tiers,
        }

    glb_bytes = glb.to_glb_bytes()
    glb_path = out_dir / "fortress_kit.glb"
    glb_path.write_bytes(glb_bytes)
    glb_sha = sha256_bytes(glb_bytes)

    decoded_base = ATLAS_W * ATLAS_H * 4
    decoded_mips = int(round(decoded_base * 4.0 / 3.0))

    manifest = {
        "schemaVersion": 1,
        "packId": "battlelab.fortress-v3",
        "description": "Portable glTF 2.0 modular stone fortress art kit for BattleLab V3 preparation (visual kit only; simulation remains authoritative).",
        "kitFile": "fortress_kit.glb",
        "kitByteLength": len(glb_bytes),
        "kitSha256": glb_sha,
        "license": {
            "artLicense": "MIT",
            "codeLicense": "MIT",
            "licenseFile": "LICENSE.txt",
            "licenseSha256": sha256_bytes(MIT_LICENSE_TEXT.encode("utf-8")),
            "author": "BattleLab Contributors",
            "generatorSource": "tools/asset-import/fortress-v3/build.py",
            "rationale": "Original deterministic MIT masonry generator chosen over culture-specific external walls to match BattleLab's exact authored segment thicknesses (4.8 m / 7.2 m), multi-size spans (16.8 m to 59.1 m via 8.0 m tiled bays), 3.0 m hillside foundation skirts, intact/damaged-closed/breached-open visual separation, and clean MIT licensing without external downloads.",
        },
        "conventions": {
            "units": "metres",
            "localAxes": {
                "alongSpan": "+X (centered at 0)",
                "up": "+Y (local ground at Y=0; foundations extend to Y=-3.0 m)",
                "outwardNormal": "+Z (faces outward away from fortress interior)",
                "handedness": "right-handed",
            },
            "faceYawRadians": {
                "front": 0.0,
                "back": round(float(np.pi), 6),
                "east": round(float(np.pi * 0.5), 6),
                "west": round(float(-np.pi * 0.5), 6),
            },
            "repeatUnitMetres": 8.0,
            "allowedBayScaleX": [0.75, 1.30],
            "segmentParameterRanges": {
                "lengthMetres": [8.0, 80.0],
                "thicknessMetres": [3.5, 9.0],
                "heightMetres": [5.0, 14.0],
                "damagedHpRatioThreshold": 0.72,
            },
            "endJoins": {
                "straightSpanJoin": "Adjacent intact wall bays butt cleanly at exact segment endpoints with zero overlap.",
                "cornerJoin": "When an enclosing front/back corner tower segment (thickness 7.2 m) and its adjacent west/east side segment are both intact, the side segment trims 3.60 m (corner half-thickness) at that corner to meet the corner bastion flush without coplanar overlap. If the corner breaches, the side segment automatically extends cleanly to its full authored endpoint.",
                "breachEdgeStub": "A 1.5 m tapered broken pier is anchored strictly inside an opened segment's end only where an adjacent segment on the same face remains intact; adjacent openings produce one continuous clear breach.",
            },
            "teamAccent": {
                "materialName": "fortress_masonry",
                "channel": "baseColorTexture.a (inverse mask)",
                "encoding": "alpha=0 applies full team accent tint; alpha=1 preserves untinted stone/timber/rubble; surface stays opaque (alphaMode: OPAQUE). Used only on understated intact tower pennants and gatehouse crests, which clear automatically upon breach.",
            },
            "lodTiers": ["LOD0", "LOD1", "LOD2"],
        },
        "textures": [
            {
                "name": "fortress_masonry_atlas",
                "width": ATLAS_W,
                "height": ATLAS_H,
                "channels": 4,
                "encodedPngBytes": len(atlas_png),
                "estimatedDecodedRgba8Bytes": decoded_base,
                "estimatedDecodedWithMipmapsBytes": decoded_mips,
                "teamAccentMaskCoveragePct": team_mask_pct,
                "assumptions": "Uncompressed RGBA8 GPU upload (4 B/texel); mipmap estimate applies 4/3 geometric series factor; shared across all 10 modules and all 3 LOD tiers.",
            }
        ],
        "budgetSummary": {
            "totalMaterials": 1,
            "totalTextures": 1,
            "uniqueModules": len(MODULE_BUILDERS),
            "maxEstimatedInstancedBatchesPerTier": len(MODULE_BUILDERS),
            "kitTotalsByTier": tier_totals,
        },
        "buildTools": {
            "python": platform.python_version(),
            "numpy": np.__version__,
            "pillow": Image.__version__,
        },
        "modules": modules_manifest,
    }

    (out_dir / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print(
        f"[fortress-v3] {len(glb_bytes):,} B | sha256={glb_sha[:12]} | "
        f"kit tris LOD0={tier_totals['LOD0']['triangles']} LOD1={tier_totals['LOD1']['triangles']} LOD2={tier_totals['LOD2']['triangles']} | "
        f"atlas PNG={len(atlas_png):,} B (team mask {team_mask_pct}%)"
    )
    return manifest


def main() -> int:
    parser = argparse.ArgumentParser(description="Build BattleLab V3 portable fortress art kit.")
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT, help="Output pack directory.")
    parser.add_argument(
        "--verify-reproducible",
        action="store_true",
        help="Build twice into clean temp dirs and assert bit-identical SHA-256 outputs.",
    )
    args = parser.parse_args()

    if args.verify_reproducible:
        with tempfile.TemporaryDirectory() as d1, tempfile.TemporaryDirectory() as d2:
            out1, out2 = Path(d1), Path(d2)
            build_kit(out1)
            build_kit(out2)
            for fname in ("fortress_kit.glb", "manifest.json", "LICENSE.txt"):
                h1 = sha256_bytes((out1 / fname).read_bytes())
                h2 = sha256_bytes((out2 / fname).read_bytes())
                if h1 != h2:
                    raise RuntimeError(f"Non-deterministic output {fname}: {h1} != {h2}")
                print(f"[MATCH] {fname}: {h1}")
        return 0

    build_kit(args.out)
    return 0


if __name__ == "__main__":
    sys.exit(main())
