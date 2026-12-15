"""Deterministic Garland-Heckbert QEM mesh simplifier with UV-seam and skin preservation.

Pure NumPy + standard-library heapq (single-threaded, deterministic tie-breaking).
Part of the MIT-licensed BattleLab conversion toolchain.
"""

from __future__ import annotations

import heapq
from collections import defaultdict
import numpy as np


def _plane_quadric(p0: np.ndarray, p1: np.ndarray, p2: np.ndarray) -> np.ndarray:
    n = np.cross(p1 - p0, p2 - p0)
    area2 = float(np.linalg.norm(n))
    if area2 < 1e-12:
        return np.zeros((4, 4), dtype=np.float64)
    n = n / area2
    d = -float(np.dot(n, p0))
    plane = np.array([n[0], n[1], n[2], d], dtype=np.float64)
    # Weight slightly by area so tiny slivers do not dominate large surfaces.
    return np.outer(plane, plane) * (0.5 * area2 + 1e-6)


def _border_quadric(p0: np.ndarray, p1: np.ndarray, face_normal: np.ndarray, weight: float) -> np.ndarray:
    edge = p1 - p0
    bn = np.cross(edge, face_normal)
    length = float(np.linalg.norm(bn))
    if length < 1e-12:
        return np.zeros((4, 4), dtype=np.float64)
    bn = bn / length
    d = -float(np.dot(bn, p0))
    plane = np.array([bn[0], bn[1], bn[2], d], dtype=np.float64)
    return np.outer(plane, plane) * (weight * float(np.linalg.norm(edge)))


def compute_vertex_normals(positions: np.ndarray, faces: np.ndarray) -> np.ndarray:
    """Compute area-weighted unit vertex normals with safe fallback."""
    normals = np.zeros_like(positions, dtype=np.float64)
    if len(faces) > 0:
        p0 = positions[faces[:, 0]]
        p1 = positions[faces[:, 1]]
        p2 = positions[faces[:, 2]]
        fn = np.cross(p1 - p0, p2 - p0)
        np.add.at(normals, faces[:, 0], fn)
        np.add.at(normals, faces[:, 1], fn)
        np.add.at(normals, faces[:, 2], fn)
    norms = np.linalg.norm(normals, axis=1, keepdims=True)
    bad = norms[:, 0] < 1e-10
    normals[~bad] /= norms[~bad]
    normals[bad] = np.array([0.0, 1.0, 0.0], dtype=np.float64)
    return normals


def _point_to_triangles_dist2(points: np.ndarray, tri_a: np.ndarray, tri_b: np.ndarray, tri_c: np.ndarray) -> np.ndarray:
    """Exact squared Euclidean distance from each point (P,3) to closest triangle (T,3) in chunks."""
    # Real-Time Collision Detection (Ericson, Section 5.1.5) vectorized over triangles.
    ab = tri_b - tri_a  # (T, 3)
    ac = tri_c - tri_a  # (T, 3)
    out = np.full(len(points), np.inf, dtype=np.float64)
    # Process in chunks to keep peak memory tiny.
    chunk = 128
    for start in range(0, len(points), chunk):
        pts = points[start : start + chunk]  # (B, 3)
        ap = pts[:, None, :] - tri_a[None, :, :]  # (B, T, 3)
        d1 = np.einsum("bti,ti->bt", ap, ab)
        d2 = np.einsum("bti,ti->bt", ap, ac)

        bp = pts[:, None, :] - tri_b[None, :, :]
        d3 = np.einsum("bti,ti->bt", bp, ab)
        d4 = np.einsum("bti,ti->bt", bp, ac)

        cp = pts[:, None, :] - tri_c[None, :, :]
        d5 = np.einsum("bti,ti->bt", cp, ab)
        d6 = np.einsum("bti,ti->bt", cp, ac)

        vc = d1 * d4 - d3 * d2
        vb = d5 * d2 - d1 * d6
        va = d3 * d6 - d5 * d4

        # Compute barycentric coordinates (u, v, w) clamped to triangle.
        u = np.zeros_like(d1)
        v = np.zeros_like(d1)
        w = np.zeros_like(d1)

        # Region inside face
        denom = va + vb + vc
        safe_denom = np.where(np.abs(denom) > 1e-15, denom, 1.0)
        inside = (va >= 0.0) & (vb >= 0.0) & (vc >= 0.0) & (denom > 1e-15)
        u = np.where(inside, va / safe_denom, u)
        v = np.where(inside, vb / safe_denom, v)
        w = np.where(inside, vc / safe_denom, w)

        # Vertex A
        reg_a = (~inside) & (d1 <= 0.0) & (d2 <= 0.0)
        u = np.where(reg_a, 1.0, u)

        # Vertex B
        reg_b = (~inside) & (~reg_a) & (d3 >= 0.0) & (d4 <= d3)
        v = np.where(reg_b, 1.0, v)

        # Vertex C
        reg_c = (~inside) & (~reg_a) & (~reg_b) & (d6 >= 0.0) & (d5 <= d6)
        w = np.where(reg_c, 1.0, w)

        # Edge AB
        reg_ab = (~inside) & (~reg_a) & (~reg_b) & (~reg_c) & (vc <= 0.0) & (d1 >= 0.0) & (d3 <= 0.0)
        t_ab = np.clip(d1 / np.where(np.abs(d1 - d3) > 1e-15, d1 - d3, 1.0), 0.0, 1.0)
        u = np.where(reg_ab, 1.0 - t_ab, u)
        v = np.where(reg_ab, t_ab, v)

        # Edge AC
        reg_ac = (~inside) & (~reg_a) & (~reg_b) & (~reg_c) & (~reg_ab) & (vb <= 0.0) & (d2 >= 0.0) & (d6 <= 0.0)
        t_ac = np.clip(d2 / np.where(np.abs(d2 - d6) > 1e-15, d2 - d6, 1.0), 0.0, 1.0)
        u = np.where(reg_ac, 1.0 - t_ac, u)
        w = np.where(reg_ac, t_ac, w)

        # Edge BC (remaining)
        reg_bc = ~(inside | reg_a | reg_b | reg_c | reg_ab | reg_ac)
        num = d4 - d3
        den = (d4 - d3) + (d5 - d6)
        t_bc = np.clip(num / np.where(np.abs(den) > 1e-15, den, 1.0), 0.0, 1.0)
        v = np.where(reg_bc, 1.0 - t_bc, v)
        w = np.where(reg_bc, t_bc, w)

        closest = (
            u[:, :, None] * tri_a[None, :, :]
            + v[:, :, None] * tri_b[None, :, :]
            + w[:, :, None] * tri_c[None, :, :]
        )
        diff = pts[:, None, :] - closest
        dist2 = np.einsum("bti,bti->bt", diff, diff)
        out[start : start + chunk] = dist2.min(axis=1)
    return out


def closest_triangle_barycentrics(
    query_pts: np.ndarray, ref_pos: np.ndarray, ref_faces: np.ndarray
) -> tuple[np.ndarray, np.ndarray]:
    """Return (face_indices, barycentric_weights (N,3)) on ref mesh closest to each query point."""
    tri_a = ref_pos[ref_faces[:, 0]]
    tri_b = ref_pos[ref_faces[:, 1]]
    tri_c = ref_pos[ref_faces[:, 2]]
    ab = tri_b - tri_a
    ac = tri_c - tri_a

    best_face = np.zeros(len(query_pts), dtype=np.int64)
    best_bary = np.zeros((len(query_pts), 3), dtype=np.float64)
    chunk = 128
    for start in range(0, len(query_pts), chunk):
        pts = query_pts[start : start + chunk]
        ap = pts[:, None, :] - tri_a[None, :, :]
        d1 = np.einsum("bti,ti->bt", ap, ab)
        d2 = np.einsum("bti,ti->bt", ap, ac)
        bp = pts[:, None, :] - tri_b[None, :, :]
        d3 = np.einsum("bti,ti->bt", bp, ab)
        d4 = np.einsum("bti,ti->bt", bp, ac)
        cp = pts[:, None, :] - tri_c[None, :, :]
        d5 = np.einsum("bti,ti->bt", cp, ab)
        d6 = np.einsum("bti,ti->bt", cp, ac)

        vc = d1 * d4 - d3 * d2
        vb = d5 * d2 - d1 * d6
        va = d3 * d6 - d5 * d4

        u = np.zeros_like(d1)
        v = np.zeros_like(d1)
        w = np.zeros_like(d1)

        denom = va + vb + vc
        safe_denom = np.where(np.abs(denom) > 1e-15, denom, 1.0)
        inside = (va >= 0.0) & (vb >= 0.0) & (vc >= 0.0) & (denom > 1e-15)
        u = np.where(inside, va / safe_denom, u)
        v = np.where(inside, vb / safe_denom, v)
        w = np.where(inside, vc / safe_denom, w)

        reg_a = (~inside) & (d1 <= 0.0) & (d2 <= 0.0)
        u = np.where(reg_a, 1.0, u)
        reg_b = (~inside) & (~reg_a) & (d3 >= 0.0) & (d4 <= d3)
        v = np.where(reg_b, 1.0, v)
        reg_c = (~inside) & (~reg_a) & (~reg_b) & (d6 >= 0.0) & (d5 <= d6)
        w = np.where(reg_c, 1.0, w)

        reg_ab = (~inside) & (~reg_a) & (~reg_b) & (~reg_c) & (vc <= 0.0) & (d1 >= 0.0) & (d3 <= 0.0)
        t_ab = np.clip(d1 / np.where(np.abs(d1 - d3) > 1e-15, d1 - d3, 1.0), 0.0, 1.0)
        u = np.where(reg_ab, 1.0 - t_ab, u)
        v = np.where(reg_ab, t_ab, v)

        reg_ac = (~inside) & (~reg_a) & (~reg_b) & (~reg_c) & (~reg_ab) & (vb <= 0.0) & (d2 >= 0.0) & (d6 <= 0.0)
        t_ac = np.clip(d2 / np.where(np.abs(d2 - d6) > 1e-15, d2 - d6, 1.0), 0.0, 1.0)
        u = np.where(reg_ac, 1.0 - t_ac, u)
        w = np.where(reg_ac, t_ac, w)

        reg_bc = ~(inside | reg_a | reg_b | reg_c | reg_ab | reg_ac)
        num = d4 - d3
        den = (d4 - d3) + (d5 - d6)
        t_bc = np.clip(num / np.where(np.abs(den) > 1e-15, den, 1.0), 0.0, 1.0)
        v = np.where(reg_bc, 1.0 - t_bc, v)
        w = np.where(reg_bc, t_bc, w)

        closest = (
            u[:, :, None] * tri_a[None, :, :]
            + v[:, :, None] * tri_b[None, :, :]
            + w[:, :, None] * tri_c[None, :, :]
        )
        diff = pts[:, None, :] - closest
        dist2 = np.einsum("bti,bti->bt", diff, diff)
        idx = np.argmin(dist2, axis=1)
        rows = np.arange(len(pts))
        best_face[start : start + chunk] = idx
        best_bary[start : start + chunk, 0] = u[rows, idx]
        best_bary[start : start + chunk, 1] = v[rows, idx]
        best_bary[start : start + chunk, 2] = w[rows, idx]
    return best_face, best_bary


def transfer_skin_weights(
    new_pos: np.ndarray,
    ref_pos: np.ndarray,
    ref_faces: np.ndarray,
    ref_joints: np.ndarray,
    ref_weights: np.ndarray,
) -> tuple[np.ndarray, np.ndarray]:
    """Transfer top-4 normalized skin weights from ref_pos/ref_faces to new_pos via closest triangle."""
    face_idx, bary = closest_triangle_barycentrics(new_pos, ref_pos, ref_faces)
    out_j = np.zeros((len(new_pos), 4), dtype=np.uint16)
    out_w = np.zeros((len(new_pos), 4), dtype=np.float32)
    for i in range(len(new_pos)):
        tri = ref_faces[face_idx[i]]
        accum: dict[int, float] = {}
        for k in range(3):
            bw = float(bary[i, k])
            if bw <= 1e-8:
                continue
            v = int(tri[k])
            for s in range(4):
                w = float(ref_weights[v, s]) * bw
                if w > 0.0:
                    j = int(ref_joints[v, s])
                    accum[j] = accum.get(j, 0.0) + w
        if not accum:
            out_j[i] = ref_joints[int(tri[0])]
            out_w[i] = ref_weights[int(tri[0])]
            continue
        top = sorted(accum.items(), key=lambda kv: (-kv[1], kv[0]))[:4]
        total = sum(w for _, w in top)
        for slot, (j, w) in enumerate(top):
            out_j[i, slot] = j
            out_w[i, slot] = w / total
    return out_j, out_w


def measure_surface_error(
    ref_frames: np.ndarray,
    simp_frames: np.ndarray,
    simp_faces: np.ndarray,
) -> list[float]:
    """Compute one-way [p50, p95, max] vertex-to-surface error in metres across sampled poses."""
    errs = []
    for ref_p, simp_p in zip(ref_frames, simp_frames):
        d2 = _point_to_triangles_dist2(
            ref_p,
            simp_p[simp_faces[:, 0]],
            simp_p[simp_faces[:, 1]],
            simp_p[simp_faces[:, 2]],
        )
        errs.append(np.sqrt(np.maximum(d2, 0.0)))
    all_errs = np.concatenate(errs)
    return [round(float(v), 5) for v in np.percentile(all_errs, [50, 95, 100])]


def simplify_part(
    positions: np.ndarray,
    uvs: np.ndarray,
    faces: np.ndarray,
    joints: np.ndarray,
    weights: np.ndarray,
    target_tris: int,
    pin_mask: np.ndarray | None = None,
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Deterministically simplify a single skinned mesh part down to ~target_tris.

    Returns (positions, normals, uvs, faces, joints, weights).
    Operates on spatial vertices so UV seams stay topologically closed, while keeping
    per-corner UVs strictly within their original atlas tiles.
    """
    positions = np.asarray(positions, dtype=np.float64)
    uvs = np.asarray(uvs, dtype=np.float64)
    faces = np.asarray(faces, dtype=np.int64)

    if target_tris >= len(faces) or len(faces) <= 4:
        normals = compute_vertex_normals(positions, faces)
        return positions, normals, uvs, faces, joints.copy(), weights.copy()

    # Weld identical spatial coordinates to avoid cracking along UV seams.
    quant = np.round(positions * 1e5).astype(np.int64)
    _, first_idx, spat_of_vert = np.unique(quant, axis=0, return_index=True, return_inverse=True)
    spat_of_vert = spat_of_vert.ravel()
    n_spat = len(first_idx)
    s_pos = positions[first_idx].copy()

    # Track per-spatial-vertex UV set & pin flags.
    s_pinned = np.zeros(n_spat, dtype=bool)
    if pin_mask is not None:
        for v_idx, flag in enumerate(pin_mask):
            if flag:
                s_pinned[spat_of_vert[v_idx]] = True

    s_uv_vals: list[list[np.ndarray]] = [[] for _ in range(n_spat)]
    for v_idx, s_idx in enumerate(spat_of_vert):
        uv = uvs[v_idx]
        if not any(np.linalg.norm(uv - prev) < 1e-4 for prev in s_uv_vals[s_idx]):
            s_uv_vals[s_idx].append(uv.copy())
    s_is_seam = np.array([len(lst) > 1 for lst in s_uv_vals], dtype=bool)

    # Active triangles store both spatial vertex indices and per-corner UVs.
    active_faces: list[list[int]] = []
    face_uvs: list[list[np.ndarray]] = []
    face_alive: list[bool] = []
    v_faces: list[set[int]] = [set() for _ in range(n_spat)]

    for tri in faces:
        s0, s1, s2 = int(spat_of_vert[tri[0]]), int(spat_of_vert[tri[1]]), int(spat_of_vert[tri[2]])
        if s0 == s1 or s1 == s2 or s2 == s0:
            continue
        fi = len(active_faces)
        active_faces.append([s0, s1, s2])
        face_uvs.append([uvs[tri[0]].copy(), uvs[tri[1]].copy(), uvs[tri[2]].copy()])
        face_alive.append(True)
        v_faces[s0].add(fi)
        v_faces[s1].add(fi)
        v_faces[s2].add(fi)

    alive_count = len(active_faces)
    if alive_count <= target_tris:
        normals = compute_vertex_normals(positions, faces)
        return positions, normals, uvs, faces, joints.copy(), weights.copy()

    # Identify boundary edges (1 incident face) and UV-seam edges.
    edge_faces: dict[tuple[int, int], list[int]] = defaultdict(list)
    for fi, (a, b, c) in enumerate(active_faces):
        for u, v in ((a, b), (b, c), (c, a)):
            key = (u, v) if u < v else (v, u)
            edge_faces[key].append(fi)

    s_is_boundary = np.zeros(n_spat, dtype=bool)
    Q = np.zeros((n_spat, 4, 4), dtype=np.float64)
    for fi, (a, b, c) in enumerate(active_faces):
        pa, pb, pc = s_pos[a], s_pos[b], s_pos[c]
        q = _plane_quadric(pa, pb, pc)
        Q[a] += q
        Q[b] += q
        Q[c] += q

    for (u, v), flist in edge_faces.items():
        if len(flist) == 1:
            s_is_boundary[u] = True
            s_is_boundary[v] = True
            a, b, c = active_faces[flist[0]]
            fn = np.cross(s_pos[b] - s_pos[a], s_pos[c] - s_pos[a])
            nlen = float(np.linalg.norm(fn))
            if nlen > 1e-12:
                bq = _border_quadric(s_pos[u], s_pos[v], fn / nlen, weight=12.0)
                Q[u] += bq
                Q[v] += bq
        elif s_is_seam[u] and s_is_seam[v]:
            a, b, c = active_faces[flist[0]]
            fn = np.cross(s_pos[b] - s_pos[a], s_pos[c] - s_pos[a])
            nlen = float(np.linalg.norm(fn))
            if nlen > 1e-12:
                sq = _border_quadric(s_pos[u], s_pos[v], fn / nlen, weight=3.0)
                Q[u] += sq
                Q[v] += sq

    v_alive = np.ones(n_spat, dtype=bool)
    v_ver = np.zeros(n_spat, dtype=np.int64)

    def eval_collapse(u: int, v: int) -> tuple[float, np.ndarray, int]:
        """Return (cost, new_pos, mode): mode 0=keep u, 1=keep v, 2=midpoint/optimal."""
        if s_pinned[u] and s_pinned[v]:
            return (1e18, s_pos[u], 0)
        qsum = Q[u] + Q[v]

        def q_err(pt: np.ndarray) -> float:
            h = np.array([pt[0], pt[1], pt[2], 1.0], dtype=np.float64)
            return max(0.0, float(h @ qsum @ h))

        # Protect pinned / boundary / UV-seam vertices by keeping their exact position & UVs.
        u_prot = (4 if s_pinned[u] else 0) + (2 if s_is_boundary[u] else 0) + (1 if s_is_seam[u] else 0)
        v_prot = (4 if s_pinned[v] else 0) + (2 if s_is_boundary[v] else 0) + (1 if s_is_seam[v] else 0)

        penalty = 0.0
        if (s_is_boundary[u] and s_is_boundary[v]) or (s_is_seam[u] and s_is_seam[v]):
            penalty += 1e-5

        if u_prot > v_prot:
            return (q_err(s_pos[u]) + penalty, s_pos[u].copy(), 0)
        if v_prot > u_prot:
            return (q_err(s_pos[v]) + penalty, s_pos[v].copy(), 1)

        cands: list[tuple[float, np.ndarray, int]] = [
            (q_err(s_pos[u]), s_pos[u].copy(), 0),
            (q_err(s_pos[v]), s_pos[v].copy(), 1),
        ]
        # Only place an off-endpoint vertex when neither endpoint is on a UV seam.
        if not s_is_seam[u] and not s_is_seam[v] and not s_is_boundary[u] and not s_is_boundary[v]:
            mid = 0.5 * (s_pos[u] + s_pos[v])
            cands.append((q_err(mid), mid, 2))
            A = qsum[:3, :3]
            if abs(float(np.linalg.det(A))) > 1e-10:
                try:
                    opt = np.linalg.solve(A, -qsum[:3, 3])
                    seg_len = float(np.linalg.norm(s_pos[v] - s_pos[u])) + 1e-6
                    if float(np.linalg.norm(opt - mid)) <= 1.2 * seg_len:
                        cands.append((q_err(opt), opt, 2))
                except np.linalg.LinAlgError:
                    pass
        best = min(cands, key=lambda item: (item[0], item[2]))
        return (best[0] + penalty, best[1], best[2])

    heap: list[tuple[float, int, int, int, int, int]] = []
    # Keep deterministic edge iteration order.
    for u, v in sorted(edge_faces.keys()):
        cost, _, mode = eval_collapse(u, v)
        if cost < 1e17:
            heapq.heappush(heap, (cost, u, v, 0, 0, mode))

    while alive_count > target_tris and heap:
        cost, u, v, vu, vv, _ = heapq.heappop(heap)
        if not v_alive[u] or not v_alive[v] or v_ver[u] != vu or v_ver[v] != vv:
            continue
        shared = v_faces[u] & v_faces[v]
        if not shared:
            continue

        # Re-evaluate placement cleanly.
        cost_now, new_pos, mode = eval_collapse(u, v)
        if cost_now >= 1e17:
            continue

        # Reject if collapse would flip any surviving adjacent triangle normal.
        keep = u if mode != 1 else v
        drop = v if keep == u else u
        flipped = False
        for fi in (v_faces[u] | v_faces[v]) - shared:
            if not face_alive[fi]:
                continue
            a, b, c = active_faces[fi]
            old_n = np.cross(s_pos[b] - s_pos[a], s_pos[c] - s_pos[a])
            old_len = float(np.linalg.norm(old_n))
            pts_new = [new_pos if idx in (u, v) else s_pos[idx] for idx in (a, b, c)]
            new_n = np.cross(pts_new[1] - pts_new[0], pts_new[2] - pts_new[0])
            new_len = float(np.linalg.norm(new_n))
            if new_len < 1e-11:
                flipped = True
                break
            if old_len > 1e-11 and float(np.dot(old_n, new_n)) < 0.35 * old_len * new_len:
                flipped = True
                break
        if flipped:
            continue

        # Compute UV transfer interpolation factor for non-seam collapses.
        seg = s_pos[drop] - s_pos[keep]
        seg_d2 = float(np.dot(seg, seg))
        t_interp = (
            float(np.clip(np.dot(new_pos - s_pos[keep], seg) / seg_d2, 0.0, 1.0))
            if (mode == 2 and seg_d2 > 1e-12)
            else 0.0
        )

        # Build UV lookup from shared triangles so corners migrating from drop -> keep
        # pick the UV matching the same chart!
        shared_uv_map: list[tuple[np.ndarray, np.ndarray]] = []
        for fi in shared:
            tri = active_faces[fi]
            fuv = face_uvs[fi]
            ki = tri.index(keep)
            di = tri.index(drop)
            shared_uv_map.append((fuv[di].copy(), fuv[ki].copy()))

        # Kill shared triangles.
        for fi in list(shared):
            if face_alive[fi]:
                face_alive[fi] = False
                alive_count -= 1
                for idx in active_faces[fi]:
                    v_faces[idx].discard(fi)

        # Update surviving triangles referencing keep or drop.
        for fi in list(v_faces[drop]):
            if not face_alive[fi]:
                continue
            tri = active_faces[fi]
            fuv = face_uvs[fi]
            di = tri.index(drop)
            if keep in tri:
                face_alive[fi] = False
                alive_count -= 1
                for idx in tri:
                    v_faces[idx].discard(fi)
                continue
            tri[di] = keep
            # Match UV on drop to closest UV in shared triangles to avoid crossing atlas islands.
            cur_uv = fuv[di]
            if shared_uv_map:
                best_pair = min(shared_uv_map, key=lambda pair: float(np.linalg.norm(cur_uv - pair[0])))
                if float(np.linalg.norm(cur_uv - best_pair[0])) < 0.08:
                    fuv[di] = (1.0 - t_interp) * best_pair[1] + t_interp * best_pair[0]
            v_faces[keep].add(fi)

        if t_interp > 0.0 and shared_uv_map:
            target_uv = (1.0 - t_interp) * shared_uv_map[0][1] + t_interp * shared_uv_map[0][0]
            for fi in v_faces[keep]:
                if not face_alive[fi]:
                    continue
                tri = active_faces[fi]
                ki = tri.index(keep)
                if float(np.linalg.norm(face_uvs[fi][ki] - shared_uv_map[0][1])) < 0.02:
                    face_uvs[fi][ki] = target_uv.copy()

        v_faces[drop].clear()
        v_alive[drop] = False
        s_pos[keep] = new_pos
        Q[keep] = Q[keep] + Q[drop]
        s_pinned[keep] = s_pinned[keep] or s_pinned[drop]
        s_is_boundary[keep] = s_is_boundary[keep] or s_is_boundary[drop]
        s_is_seam[keep] = s_is_seam[keep] or s_is_seam[drop]
        v_ver[keep] += 1

        # Push updated neighbor edges deterministically.
        nbrs = sorted({idx for fi in v_faces[keep] if face_alive[fi] for idx in active_faces[fi] if idx != keep})
        for nb in nbrs:
            if not v_alive[nb]:
                continue
            a_i, b_i = (keep, nb) if keep < nb else (nb, keep)
            c_new, _, m_new = eval_collapse(a_i, b_i)
            if c_new < 1e17:
                heapq.heappush(heap, (c_new, a_i, b_i, int(v_ver[a_i]), int(v_ver[b_i]), m_new))

    # Reconstruct deduplicated (spatial_id, quantized_uv) vertices for clean glTF export.
    vert_map: dict[tuple[int, int, int], int] = {}
    out_pos: list[np.ndarray] = []
    out_uv: list[np.ndarray] = []
    out_faces: list[list[int]] = []

    for fi, alive in enumerate(face_alive):
        if not alive:
            continue
        tri = active_faces[fi]
        fuv = face_uvs[fi]
        if tri[0] == tri[1] or tri[1] == tri[2] or tri[2] == tri[0]:
            continue
        # Skip zero-area slivers.
        area2 = float(np.linalg.norm(np.cross(s_pos[tri[1]] - s_pos[tri[0]], s_pos[tri[2]] - s_pos[tri[0]])))
        if area2 < 1e-11:
            continue
        face_out = []
        for k in range(3):
            sid = tri[k]
            uv = fuv[k]
            key = (sid, int(round(float(uv[0]) * 1e5)), int(round(float(uv[1]) * 1e5)))
            vid = vert_map.get(key)
            if vid is None:
                vid = len(out_pos)
                vert_map[key] = vid
                out_pos.append(s_pos[sid].copy())
                out_uv.append(uv.copy())
            face_out.append(vid)
        out_faces.append(face_out)

    new_pos_arr = np.asarray(out_pos, dtype=np.float64)
    new_uv_arr = np.asarray(out_uv, dtype=np.float64)
    new_faces_arr = np.asarray(out_faces, dtype=np.int64)
    new_normals = compute_vertex_normals(new_pos_arr, new_faces_arr)
    new_joints, new_weights = transfer_skin_weights(new_pos_arr, positions, faces, joints, weights)
    return new_pos_arr, new_normals, new_uv_arr, new_faces_arr, new_joints, new_weights
