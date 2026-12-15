"""Original BattleLab fictional unarmed riding garments and procedural woven swatches.

All authored geometry is in glTF bind-pose metres (+X left, +Y up, +Z forward)
and contains zero weapons or historical faction insignia.
Part of the MIT-licensed BattleLab conversion toolchain; combined pack outputs
under assets/packs/mounted-v3/ follow the pack CC-BY-SA-3.0 license.
"""

from __future__ import annotations

import numpy as np
from PIL import Image


def weave_tile(rgb: tuple[int, int, int], size: tuple[int, int], team_alpha: int = 255) -> np.ndarray:
    """Generate a deterministic two-tone woven cloth/leather RGBA tile."""
    w, h = size
    y, x = np.indices((h, w))
    grain = ((x * 29 + y * 97 + (x * y) * 17) % 13 - 6) + ((x + y) % 3) * 3
    tile = np.full((h, w, 4), team_alpha, dtype=np.uint8)
    tile[:, :, :3] = np.clip(np.asarray(rgb, dtype=np.int32) + grain[:, :, None], 0, 255).astype(np.uint8)
    return tile


def rider_body_texture(
    rest_gltf: np.ndarray, faces: np.ndarray, uv: np.ndarray, variant: str
) -> tuple[Image.Image, np.ndarray]:
    """Build a 256x256 2x2 riding outfit texture and remap body UVs into its quadrants.

    Quadrants (top-left origin in image space):
      (0, 0): trousers / lower riding coat (untinted)
      (1, 0): chest tunic / surcoat panel (team-colored, low alpha)
      (0, 1): sleeves / upper trim (neutral or lightly team-trimmed)
      (1, 1): boots, gloves & leather belt (untinted dark leather)
    """
    is_warden = variant == "warden"
    tri_center = rest_gltf[faces].mean(axis=1)
    x, y, _ = tri_center.T

    # Separate boots/gloves, sleeves, trousers, and chest tunic by bind-pose Y and |X|.
    boots_or_gloves = (y < 0.36) | ((np.abs(x) > 0.29) & (y < 1.06))
    belt = (y >= 0.88) & (y <= 0.99) & (np.abs(x) < 0.22)
    sleeves = (np.abs(x) > 0.20) & (y >= 1.06)
    chest = (~boots_or_gloves) & (~belt) & (~sleeves) & (y >= 0.99)

    quad = np.zeros(len(faces), dtype=np.int32)
    quad[chest] = 1
    quad[sleeves] = 2
    quad[boots_or_gloves | belt] = 3

    # Source Collada UVs have V=0 at bottom; flip V inside each quadrant after remapping.
    qx = quad % 2
    qy = 1 - (quad // 2)  # V=1 is top row in Collada space
    offset = np.column_stack((qx, qy))
    remapped = np.clip(uv, 0.0, 1.0) * 0.44 + 0.03 + np.repeat(offset, 3, axis=0) * 0.5

    if is_warden:
        trouser_rgb = (58, 63, 70)
        tunic_rgb = (196, 198, 194)
        tunic_alpha = 22  # Strong team color on warden surcoat
        sleeve_rgb = (166, 170, 174)
        sleeve_alpha = 64  # Subtle team-tinted sleeves
        leather_rgb = (40, 36, 34)
    else:
        trouser_rgb = (92, 86, 68)
        tunic_rgb = (202, 198, 188)
        tunic_alpha = 26  # Strong team color on outrider jerkin
        sleeve_rgb = (118, 110, 88)
        sleeve_alpha = 255  # Untinted neutral woven sleeves
        leather_rgb = (62, 44, 30)

    q0 = weave_tile(trouser_rgb, (128, 128), 255)
    q1 = weave_tile(tunic_rgb, (128, 128), tunic_alpha)
    q2 = weave_tile(sleeve_rgb, (128, 128), sleeve_alpha)
    q3 = weave_tile(leather_rgb, (128, 128), 255)

    # Add subtle geometric hem/stripe piping on tunic & sleeves (non-historical).
    yy, xx = np.indices((128, 128))
    q1[(yy < 10) | (yy > 118)] = [218, 212, 198, 255]
    q1[(np.abs(xx - 64) < 5) & (yy > 20) & (yy < 108)] = [72, 68, 64, 255]
    q2[(yy > 106) & (yy < 118)] = [212, 206, 190, 24]
    q3[(yy > 56) & (yy < 72)] = [152, 130, 88, 255]  # brass-toned belt buckle / strap band

    img = np.vstack([np.hstack([q0, q1]), np.hstack([q2, q3])])
    return Image.fromarray(img, mode="RGBA"), remapped


def paint_gear_atlas_tiles(atlas: Image.Image, variant: str) -> dict[str, tuple[int, int, int, int]]:
    """Populate gear and cloak swatches into the 768x512 opaque RGBA atlas.

    Returns tile rectangles (x, y, w, h) in pixel coordinates.
    """
    is_warden = variant == "warden"
    # Four 64x128 tiles along (256..512, 384..512)
    rects = {
        "hat_base": (256, 384, 64, 128),
        "leather": (320, 384, 64, 128),
        "team_trim": (384, 384, 64, 128),
        "pack_cloth": (448, 384, 64, 128),
        "mantle": (512, 256, 256, 256),
    }

    hat_rgb = (54, 60, 68) if is_warden else (78, 72, 56)
    leather_rgb = (44, 38, 34) if is_warden else (76, 52, 34)
    pack_rgb = (98, 92, 78) if is_warden else (112, 98, 74)

    tiles_data = {
        "hat_base": weave_tile(hat_rgb, (64, 128), 255),
        "leather": weave_tile(leather_rgb, (64, 128), 255),
        "team_trim": weave_tile((216, 214, 208), (64, 128), 16),
        "pack_cloth": weave_tile(pack_rgb, (64, 128), 255),
    }
    # Add woven straps on pack_cloth
    yy, xx = np.indices((128, 64))
    tiles_data["pack_cloth"][(np.abs(xx - 16) < 4) | (np.abs(xx - 48) < 4)] = [44, 36, 28, 255]
    tiles_data["pack_cloth"][(yy > 56) & (yy < 72)] = [212, 208, 198, 20]

    # Large 256x256 mantle/cloak/scarf tile with strong team body and untinted border trim.
    mantle = weave_tile((206, 206, 200), (256, 256), 18)
    my, mx = np.indices((256, 256))
    border = (my < 22) | (my > 234) | (mx < 18) | (mx > 238)
    mantle[border] = [56, 58, 62, 255] if is_warden else [86, 78, 62, 255]
    piping = ((my >= 22) & (my < 30)) | ((my > 226) & (my <= 234))
    mantle[piping] = [214, 202, 168, 255]
    # Clean geometric diamond stripe near lower hem (fictional decorative border)
    hem_band = (my > 196) & (my < 220) & (((mx + my) % 16) < 5)
    mantle[hem_band] = [224, 214, 184, 255]
    tiles_data["mantle"] = mantle

    for key, (x, y, w, h) in rects.items():
        atlas.paste(Image.fromarray(tiles_data[key], mode="RGBA"), (x, y))
    return rects


def _uv_in_rect(uv_local: np.ndarray, rect: tuple[int, int, int, int], atlas_size: tuple[int, int]) -> np.ndarray:
    x, y, w, h = rect
    pad = 4.0
    aw, ah = atlas_size
    u = (x + pad + np.clip(uv_local[:, 0], 0.0, 1.0) * (w - 2 * pad)) / aw
    v = (y + pad + np.clip(uv_local[:, 1], 0.0, 1.0) * (h - 2 * pad)) / ah
    return np.column_stack((u, v))


def _loft_shell(
    rings: list[tuple[np.ndarray, float]],
    close_bottom: bool = True,
    close_top: bool = True,
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Create a closed lofted mesh from ring point arrays [(ring_pts (N,3), v_coord), ...].

    Returns (positions, uvs, faces) with outward counter-clockwise winding.
    """
    n_seg = len(rings[0][0])
    verts = []
    uvs = []
    faces = []
    for r_idx, (pts, v_coord) in enumerate(rings):
        assert len(pts) == n_seg
        for i in range(n_seg + 1):
            p = pts[i % n_seg]
            verts.append(p)
            uvs.append([i / n_seg, v_coord])
        if r_idx > 0:
            prev_row = (r_idx - 1) * (n_seg + 1)
            cur_row = r_idx * (n_seg + 1)
            for i in range(n_seg):
                a, b = prev_row + i, prev_row + i + 1
                c, d = cur_row + i, cur_row + i + 1
                faces.append([a, b, d])
                faces.append([a, d, c])

    if close_bottom:
        bot_pts, _ = rings[0]
        center_idx = len(verts)
        verts.append(bot_pts.mean(axis=0))
        uvs.append([0.5, 0.05])
        for i in range(n_seg):
            faces.append([center_idx, i + 1, i])

    if close_top:
        top_pts, _ = rings[-1]
        center_idx = len(verts)
        verts.append(top_pts.mean(axis=0))
        uvs.append([0.5, 0.95])
        base = (len(rings) - 1) * (n_seg + 1)
        for i in range(n_seg):
            faces.append([center_idx, base + i, base + i + 1])

    pos = np.asarray(verts, dtype=np.float64)
    uv = np.asarray(uvs, dtype=np.float64)
    fac = np.asarray(faces, dtype=np.int64)
    # Verify outward winding from centroid; flip if inverted.
    centroid = pos.mean(axis=0)
    p0, p1, p2 = pos[fac[:, 0]], pos[fac[:, 1]], pos[fac[:, 2]]
    fn = np.cross(p1 - p0, p2 - p0)
    signed = np.einsum("ij,ij->i", fn, (p0 + p1 + p2) / 3.0 - centroid).sum()
    if signed < 0:
        fac = fac[:, [0, 2, 1]]
    return pos, uv, fac


def _circle_ring(
    center: tuple[float, float, float],
    rx: float,
    rz: float,
    n_seg: int = 12,
    tilt_x: float = 0.0,
) -> np.ndarray:
    angles = np.linspace(0.0, 2.0 * np.pi, n_seg, endpoint=False)
    xs = np.cos(angles) * rx
    zs = np.sin(angles) * rz
    ys = np.zeros_like(xs)
    if abs(tilt_x) > 1e-6:
        c, s = np.cos(tilt_x), np.sin(tilt_x)
        ys, zs = ys * c - zs * s, ys * s + zs * c
    return np.column_stack((xs + center[0], ys + center[1], zs + center[2]))


def _box_prism(
    center: tuple[float, float, float],
    size: tuple[float, float, float],
    bevel: float = 0.78,
    tilt_x: float = 0.0,
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Build a beveled octagonal prism centered at `center` with extents `size`."""
    cx, cy, cz = center
    sx, sy, sz = size
    r = bevel
    outline = np.array(
        [[-r, -1], [r, -1], [1, -r], [1, r], [r, 1], [-r, 1], [-1, r], [-1, -r]],
        dtype=np.float64,
    ) * 0.5
    profile = [(-0.5, 0.86, 0.0), (-0.36, 1.0, 0.2), (0.36, 1.0, 0.8), (0.5, 0.86, 1.0)]
    rings = []
    c, s = np.cos(tilt_x), np.sin(tilt_x)
    for hy, w, v_coord in profile:
        pts = np.zeros((len(outline), 3), dtype=np.float64)
        pts[:, 0] = outline[:, 0] * w * sx
        ly = hy * sy
        lz = outline[:, 1] * w * sz
        pts[:, 1] = ly * c - lz * s + cy
        pts[:, 2] = ly * s + lz * c + cz
        pts[:, 0] += cx
        rings.append((pts, v_coord))
    return _loft_shell(rings, True, True)


def _cylinder_x(
    center: tuple[float, float, float], length: float, radius: float, n_seg: int = 10
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Horizontal cylinder aligned along X (for bedrolls / packs)."""
    cx, cy, cz = center
    angles = np.linspace(0.0, 2.0 * np.pi, n_seg, endpoint=False)
    rings = []
    for fx, rad_s, vc in [(-0.5, 0.82, 0.0), (-0.42, 1.0, 0.15), (0.42, 1.0, 0.85), (0.5, 0.82, 1.0)]:
        x = cx + fx * length
        y = cy + np.cos(angles) * radius * rad_s
        z = cz + np.sin(angles) * radius * rad_s
        rings.append((np.column_stack((np.full(n_seg, x), y, z)), vc))
    return _loft_shell(rings, True, True)


def _merge_pieces(
    pieces: list[tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray]],
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    pos_l, uv_l, fac_l, j_l, w_l = [], [], [], [], []
    offset = 0
    for p, uv, f, j, w in pieces:
        pos_l.append(p)
        uv_l.append(uv)
        fac_l.append(f + offset)
        j_l.append(j)
        w_l.append(w)
        offset += len(p)
    return (
        np.vstack(pos_l),
        np.vstack(uv_l),
        np.vstack(fac_l),
        np.vstack(j_l),
        np.vstack(w_l),
    )


def _rigid_skin(n_verts: int, joint_idx: int) -> tuple[np.ndarray, np.ndarray]:
    j = np.zeros((n_verts, 4), dtype=np.uint16)
    w = np.zeros((n_verts, 4), dtype=np.float32)
    j[:, 0] = joint_idx
    w[:, 0] = 1.0
    return j, w


def build_rider_gear(
    variant: str,
    joint_map: dict[str, int],
    atlas_rects: dict[str, tuple[int, int, int, int]],
    atlas_size: tuple[int, int],
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Generate fictional unarmed rider gear in glTF rider bind space.

    Returns (positions, uvs, faces, joints_u16 (N,4), weights_f32 (N,4)).
    """
    pieces: list[tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray]] = []
    j_head = joint_map["rider_head"]
    j_chest = joint_map["rider_chest"]
    j_spine1 = joint_map["rider_spine1"]
    j_hip = joint_map["rider_hip"]
    j_arm_l = joint_map["rider_arm_L"]
    j_arm_r = joint_map["rider_arm_R"]
    j_fore_l = joint_map["rider_forearm_L"]
    j_fore_r = joint_map["rider_forearm_R"]
    j_leg_l = joint_map["rider_leg_L"]
    j_leg_r = joint_map["rider_leg_R"]

    def add_piece(
        pos: np.ndarray,
        uv_local: np.ndarray,
        faces: np.ndarray,
        tile_key: str,
        joints: np.ndarray,
        weights: np.ndarray,
    ) -> None:
        uv_packed = _uv_in_rect(uv_local, atlas_rects[tile_key], atlas_size)
        pieces.append((pos, uv_packed, faces, joints, weights))

    if variant == "outrider":
        # 1. Sleek peaked field cap (low dome + forward visor + team band) on rider_head
        cap_rings = [
            (_circle_ring((0.0, 1.695, 0.008), 0.102, 0.122, 12, tilt_x=-0.06), 0.0),
            (_circle_ring((0.0, 1.735, 0.004), 0.106, 0.124, 12, tilt_x=-0.04), 0.35),
            (_circle_ring((0.0, 1.785, -0.002), 0.088, 0.102, 12, tilt_x=0.0), 0.72),
            (_circle_ring((0.0, 1.815, -0.006), 0.042, 0.048, 12, tilt_x=0.0), 1.0),
        ]
        p, uv, f = _loft_shell(cap_rings, True, True)
        add_piece(p, uv, f, "hat_base", *_rigid_skin(len(p), j_head))

        # Team-colored hatband around cap base
        band_rings = [
            (_circle_ring((0.0, 1.698, 0.008), 0.106, 0.126, 12, tilt_x=-0.05), 0.0),
            (_circle_ring((0.0, 1.724, 0.006), 0.109, 0.128, 12, tilt_x=-0.05), 1.0),
        ]
        p, uv, f = _loft_shell(band_rings, True, True)
        add_piece(p, uv, f, "team_trim", *_rigid_skin(len(p), j_head))

        # Forward curved leather peak/visor
        p, uv, f = _box_prism((0.0, 1.704, 0.130), (0.172, 0.016, 0.110), bevel=0.58, tilt_x=0.06)
        add_piece(p, uv, f, "leather", *_rigid_skin(len(p), j_head))

        # 2. Snug woven neck scarf/cowl around collar (team-colored)
        scarf_rings = [
            (_circle_ring((0.0, 1.440, 0.005), 0.152, 0.140, 12, tilt_x=0.10), 0.0),
            (_circle_ring((0.0, 1.495, -0.012), 0.122, 0.114, 12, tilt_x=0.05), 0.55),
            (_circle_ring((0.0, 1.538, -0.022), 0.094, 0.094, 12, tilt_x=0.0), 1.0),
        ]
        p, uv, f = _loft_shell(scarf_rings, True, True)
        add_piece(p, uv, f, "mantle", *_rigid_skin(len(p), j_chest))

        # 3. Compact courier satchel on left hip & slim leather waist belt
        belt_rings = [
            (_circle_ring((0.0, 0.945, 0.002), 0.178, 0.146, 12), 0.0),
            (_circle_ring((0.0, 1.005, 0.006), 0.176, 0.144, 12), 1.0),
        ]
        p, uv, f = _loft_shell(belt_rings, True, True)
        add_piece(p, uv, f, "leather", *_rigid_skin(len(p), j_hip))

        p, uv, f = _box_prism((0.205, 0.905, -0.025), (0.072, 0.155, 0.145), bevel=0.72, tilt_x=0.05)
        add_piece(p, uv, f, "pack_cloth", *_rigid_skin(len(p), j_hip))

        # 4. Trim leather riding cuffs on both forearms
        for sx, j_fore in ((1.0, j_fore_l), (-1.0, j_fore_r)):
            p, uv, f = _box_prism((sx * 0.315, 1.085, 0.020), (0.088, 0.130, 0.088), bevel=0.65)
            add_piece(p, uv, f, "leather", *_rigid_skin(len(p), j_fore))

    else:
        # WARDEN: Unmistakably larger, dramatic fictional silhouette across all LODs!
        # 1. Tall domed & broad-brimmed fictional riding hat with upright crest fin
        hat_rings = [
            (_circle_ring((0.0, 1.675, 0.004), 0.124, 0.140, 14), 0.0),
            (_circle_ring((0.0, 1.700, 0.004), 0.215, 0.235, 14, tilt_x=-0.04), 0.25),
            (_circle_ring((0.0, 1.720, 0.002), 0.210, 0.228, 14, tilt_x=-0.04), 0.35),
            (_circle_ring((0.0, 1.735, 0.000), 0.122, 0.136, 14), 0.50),
            (_circle_ring((0.0, 1.835, -0.008), 0.108, 0.118, 14), 0.80),
            (_circle_ring((0.0, 1.905, -0.012), 0.068, 0.078, 14), 1.0),
        ]
        p, uv, f = _loft_shell(hat_rings, True, True)
        add_piece(p, uv, f, "hat_base", *_rigid_skin(len(p), j_head))

        # Tall team-colored dorsal crest/plume rising to Y=2.00 in bind space
        crest_rings = [
            (_circle_ring((0.0, 1.860, -0.010), 0.024, 0.110, 10), 0.0),
            (_circle_ring((0.0, 1.935, -0.018), 0.028, 0.138, 10), 0.5),
            (_circle_ring((0.0, 1.990, -0.032), 0.014, 0.095, 10), 1.0),
        ]
        p, uv, f = _loft_shell(crest_rings, True, True)
        add_piece(p, uv, f, "team_trim", *_rigid_skin(len(p), j_head))

        # Broad team-colored crown band above brim
        band_rings = [
            (_circle_ring((0.0, 1.728, 0.002), 0.128, 0.142, 12), 0.0),
            (_circle_ring((0.0, 1.768, 0.000), 0.124, 0.138, 12), 1.0),
        ]
        p, uv, f = _loft_shell(band_rings, True, True)
        add_piece(p, uv, f, "team_trim", *_rigid_skin(len(p), j_head))

        # 2. Broad layered shoulder mantle (widens front/back silhouette dramatically!)
        mantle_rings = [
            (_circle_ring((0.0, 1.320, -0.015), 0.345, 0.235, 14, tilt_x=0.06), 0.0),
            (_circle_ring((0.0, 1.405, -0.018), 0.315, 0.210, 14, tilt_x=0.05), 0.40),
            (_circle_ring((0.0, 1.485, -0.020), 0.235, 0.170, 14, tilt_x=0.03), 0.78),
            (_circle_ring((0.0, 1.535, -0.022), 0.135, 0.125, 14), 1.0),
        ]
        p, uv, f = _loft_shell(mantle_rings, True, True)
        # Smooth skin blend across chest and shoulders so mantle follows arms naturally.
        j = np.zeros((len(p), 4), dtype=np.uint16)
        w = np.zeros((len(p), 4), dtype=np.float32)
        for i, pt in enumerate(p):
            if pt[0] > 0.17:
                j[i, 0], j[i, 1] = j_chest, j_arm_l
                w[i, 0], w[i, 1] = 0.72, 0.28
            elif pt[0] < -0.17:
                j[i, 0], j[i, 1] = j_chest, j_arm_r
                w[i, 0], w[i, 1] = 0.72, 0.28
            else:
                j[i, 0], w[i, 0] = j_chest, 1.0
        add_piece(p, uv, f, "mantle", j, w)

        # 3. Flowing long riding cloak draping behind rider's back (distinctive side & rear silhouette!)
        # Thickened closed ribbon loft curving back over the saddle cantle.
        cloak_profiles = [
            # (y, z_center, half_width, half_thick, v_coord)
            (1.460, -0.135, 0.235, 0.024, 0.05),
            (1.300, -0.195, 0.275, 0.024, 0.32),
            (1.120, -0.275, 0.315, 0.022, 0.60),
            (0.940, -0.375, 0.355, 0.020, 0.84),
            (0.815, -0.445, 0.370, 0.016, 0.98),
        ]
        cloak_rings = []
        n_seg = 12
        ang = np.linspace(0.0, 2.0 * np.pi, n_seg, endpoint=False)
        for py, pz, hw, ht, vc in cloak_profiles:
            xs = np.cos(ang) * hw
            # Subtle concave curve hugging the back
            zs = pz + np.sin(ang) * ht + 0.035 * (np.cos(ang) ** 2)
            ys = np.full(n_seg, py)
            cloak_rings.append((np.column_stack((xs, ys, zs)), vc))
        p, uv, f = _loft_shell(cloak_rings, True, True)
        # Smooth spine blend from chest at top to spine1/hip near lower hem.
        j = np.zeros((len(p), 4), dtype=np.uint16)
        w = np.zeros((len(p), 4), dtype=np.float32)
        for i, pt in enumerate(p):
            t_down = float(np.clip((1.46 - pt[1]) / (1.46 - 0.81), 0.0, 1.0))
            if t_down < 0.5:
                a = t_down * 2.0
                j[i, 0], j[i, 1] = j_chest, j_spine1
                w[i, 0], w[i, 1] = 1.0 - a, a
            else:
                a = (t_down - 0.5) * 2.0
                j[i, 0], j[i, 1] = j_spine1, j_hip
                w[i, 0], w[i, 1] = 1.0 - a, a
        add_piece(p, uv, f, "mantle", j, w)

        # 4. Tall flared riding boot cuffs around lower legs
        for sx, j_leg in ((1.0, j_leg_l), (-1.0, j_leg_r)):
            boot_rings = [
                (_circle_ring((sx * 0.145, 0.255, -0.055), 0.068, 0.072, 10), 0.0),
                (_circle_ring((sx * 0.132, 0.430, -0.030), 0.082, 0.086, 10), 0.65),
                (_circle_ring((sx * 0.126, 0.515, -0.018), 0.094, 0.098, 10), 1.0),
            ]
            p, uv, f = _loft_shell(boot_rings, True, True)
            add_piece(p, uv, f, "leather", *_rigid_skin(len(p), j_leg))

    return _merge_pieces(pieces)


def build_horse_extra_tack(
    variant: str,
    horse_joint_map: dict[str, int],
    atlas_rects: dict[str, tuple[int, int, int, int]],
    atlas_size: tuple[int, int],
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray] | None:
    """Optional extra fictional horse tack in glTF horse bind space (warden cantle bedroll)."""
    if variant != "warden":
        return None
    j_spine1 = horse_joint_map["Horse_Spine_1"]
    # Rolled travel blanket strapped across the horse's back just behind the rider's seat.
    # Horse bind spine1 is at (0, 1.357, -0.118); horse back surface around Z=-0.22 is Y~1.67.
    p, uv_l, f = _cylinder_x((0.0, 1.715, -0.255), length=0.48, radius=0.082, n_seg=12)
    uv = _uv_in_rect(uv_l, atlas_rects["pack_cloth"], atlas_size)
    j, w = _rigid_skin(len(p), j_spine1)
    return p, uv, f, j, w
