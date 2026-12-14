"""Blender 4.3.2 background stage. Run through convert.py."""

import json
from pathlib import Path
import struct
import sys

import bpy
from mathutils.bvhtree import BVHTree
import numpy as np


def transfer(frames, faces, reduced, body):
    # For a rigid prop a single affine map is exact. For the body, transfer
    # motion from the nearest triangle without welding seams across parts.
    if not body:
        rest = np.column_stack((frames[0], np.ones(len(frames[0]))))
        points = np.column_stack((reduced, np.ones(len(reduced))))
        return points @ (np.linalg.pinv(rest) @ frames)
    tree = BVHTree.FromPolygons(frames[0], faces, all_triangles=True)
    result = np.empty((len(frames), len(reduced), 3))
    for v, point in enumerate(reduced):
        near, _, face, _ = tree.find_nearest(point)
        near = np.asarray(near)
        ids = faces[face]
        a, b, c = frames[0, ids]
        u, w = np.linalg.lstsq(np.stack([b - a, c - a], axis=1), near - a, rcond=None)[0]
        result[:, v] = [1 - u - w, u, w] @ frames[:, ids] + (point - near)
    return result


def part_geometry(frames, faces, uv, budget, body):
    mesh = bpy.data.meshes.new("source")
    mesh.from_pydata(frames[0].tolist(), [], faces.tolist())
    mesh.uv_layers.new().data.foreach_set("uv", np.ascontiguousarray(uv, dtype="f").ravel())
    mesh.update()
    obj = bpy.data.objects.new("part", mesh)
    bpy.context.collection.objects.link(obj)
    if budget < len(faces):
        decimate = obj.modifiers.new("budget", "DECIMATE")
        # Preserve the two endpoints of very slender rigid pieces. Unweighted
        # collapse can remove half a metre of a silhouette even at middle LOD.
        centered = frames[0] - frames[0].mean(axis=0)
        _, extents, axes = np.linalg.svd(centered, full_matrices=False)
        if not body and extents[0] > 5 * extents[1]:
            along = centered @ axes[0]
            ends = np.where((along < along.min() + 0.01) | (along > along.max() - 0.01))[0]
            group = obj.vertex_groups.new(name="endpoints")
            group.add(ends.tolist(), 1, "REPLACE")
            decimate.vertex_group = group.name
            decimate.invert_vertex_group = True
        decimate.ratio = budget / len(faces)
        decimate.use_collapse_triangulate = True
    evaluated = obj.evaluated_get(bpy.context.evaluated_depsgraph_get()).data
    positions = np.array([v.co for v in evaluated.vertices])
    normals = np.array([v.normal for v in evaluated.vertices])
    corners = np.array([v.vertex_index for v in evaluated.loops])
    coords = np.array([v.uv for v in evaluated.uv_layers.active.data])
    if budget < len(faces):
        frames = transfer(frames, faces, positions, body)
    bpy.data.objects.remove(obj, do_unlink=True)
    bpy.data.meshes.remove(mesh)
    # Split vertices only at actual atlas seams. Continuous shading keeps the
    # crowd texture small and allows indexing via WebGL2 gl_VertexID.
    _, first, remap = np.unique(np.column_stack([corners, coords.round(6)]), axis=0,
                                return_index=True, return_inverse=True)
    ids = corners[first]
    return frames[:, ids], normals[ids], coords[first], remap.ravel()


def level(parts, lod):
    positions, normals, uv, indices = [], [], [], []
    offset = 0
    for frames, faces, coords, budgets, skinned in parts:
        if budgets[lod] == 0:
            continue
        p, n, tex, ix = part_geometry(frames, faces, coords, budgets[lod], skinned)
        indices.append(ix + offset)
        offset += len(n)
        positions.append(p)
        normals.append(n)
        uv.append(tex)
    result = np.concatenate(positions, axis=1)
    result[:, :, 1] -= positions[0][:, :, 1].min(axis=1)[:, None]
    # Correct any small residual fall intersections after decimation.
    # Only accessory tips can move. Keep each sole and march sample exact.
    np.maximum(result[24:, :, 1], 0, out=result[24:, :, 1])
    return result, np.concatenate(normals), np.concatenate(uv), np.concatenate(indices)


def surface_error(reference, simplified):
    # One-way vertex-to-surface error across ALL poses, in metres.
    errors = []
    for source, reduced in zip(reference[0], simplified[0]):
        tree = BVHTree.FromPolygons(reduced, simplified[3].reshape(-1, 3), all_triangles=True)
        errors.extend(tree.find_nearest(vertex)[3] for vertex in source)
    return [round(val, 5) for val in np.percentile(errors, [50, 95, 100])]


class Glb:
    """Small deterministic writer for a single shared atlas and indexed morphs."""

    def __init__(self):
        self.blob = bytearray()
        self.doc = {
            "asset": {
                "version": "2.0", "generator": "BattleLab 0 A.D. bake 1",
                "copyright": "© 2009 Wildfire Games http://www.wildfiregames.com/ | BattleLab adaptation CC BY-SA 3.0 http://creativecommons.org/licenses/by-sa/3.0/",
            },
            "buffers": [], "bufferViews": [], "accessors": [],
            "meshes": [], "nodes": [], "scene": 0, "scenes": [{"nodes": [0, 1, 2]}],
            "images": [], "textures": [{"source": 0}],
            "materials": [{"doubleSided": True, "pbrMetallicRoughness": {
                "baseColorTexture": {"index": 0}, "metallicFactor": 0, "roughnessFactor": 0.78,
            }}],
            "animations": [],
        }

    def view(self, data, target=None):
        views = self.doc["bufferViews"]
        views.append({"buffer": 0, "byteOffset": len(self.blob), "byteLength": len(data)})
        if target is not None:
            views[-1]["target"] = target
        self.blob.extend(data)
        self.blob.extend(bytes(-len(data) % 4))
        return len(views) - 1

    def accessor(self, data, target=34962):
        index = target == 34963
        data = np.asarray(data, dtype="<u2" if index else "<f4").reshape(len(data), -1)
        assert np.isfinite(data).all()
        items = self.doc["accessors"]
        items.append({
            "bufferView": self.view(data.tobytes(), target), "componentType": 5123 if index else 5126,
            "count": len(data), "type": {1: "SCALAR", 2: "VEC2", 3: "VEC3"}[data.shape[1]],
            "min": data.min(axis=0).tolist(), "max": data.max(axis=0).tolist(),
        })
        return len(items) - 1

    def add_lod(self, geometry, lod):
        frames, normals, uv, indices = geometry
        assert indices.max() < len(normals) < 65536
        assert np.allclose(np.linalg.norm(normals, axis=1), 1), "Degenerate normal after decimation"
        name = f"LOD{lod}"
        attrs = {"POSITION": self.accessor(frames[0]), "NORMAL": self.accessor(normals),
                 "TEXCOORD_0": self.accessor(uv)}
        primitive = {"attributes": attrs, "material": 0, "indices": self.accessor(indices, 34963),
                     "targets": [{"POSITION": self.accessor(p - frames[0])} for p in frames]}
        self.doc["meshes"].append({"name": name, "primitives": [primitive]})
        self.doc["nodes"].append({"name": name, "mesh": lod})

    def add_animations(self, durations):
        for i, (name, duration) in enumerate(zip(["idle", "march", "attack", "fall"], durations)):
            keys = list(range(i * 8, i * 8 + 8))
            if i < 3:
                keys.append(keys[0])
            times = self.accessor(np.linspace(0, duration, len(keys)), None)
            weights = self.accessor(np.eye(32)[keys].ravel(), None)
            self.doc["animations"].append({
                "name": name,
                "samplers": [{"input": times, "output": weights, "interpolation": "LINEAR"}],
                "channels": [{"sampler": 0, "target": {"node": node, "path": "weights"}} for node in range(3)],
            })

    def save(self, path, png):
        self.doc["images"].append({"mimeType": "image/png", "bufferView": self.view(png)})
        self.doc["buffers"].append({"byteLength": len(self.blob)})
        meta = json.dumps(self.doc, separators=(",", ":")).encode()
        meta += b" " * (-len(meta) % 4)
        header = struct.pack("<4s4I", b"glTF", 2, 28 + len(meta) + len(self.blob), len(meta), 0x4E4F534A)
        path.write_bytes(header + meta + struct.pack("<I4s", len(self.blob), b"BIN\x00") + self.blob)


def bake(folder, out):
    if bpy.app.version != (4, 3, 2):
        raise RuntimeError("Use Blender 4.3.2 for reproducible LODs")
    measures = {}
    for source in sorted(folder.glob("*.npz")):
        name = source.stem
        glb = Glb()
        if name == "medieval":
            glb.doc["asset"]["copyright"] += " | Millennium A.D. © 2015 The Council of Modders, Fallen Empire Studio, Scion Development"
        if name in ("egyptian", "hittite"):
            glb.doc["asset"]["copyright"] += " | Aristeia © 2015 The Council of Modders, Fallen Empire Studio, Scion Development"
        if name == "han_archer":
            glb.doc["asset"]["copyright"] += " | Quiver mesh by Stanislas Daniel Claude Dolcini"
        if name.startswith("modern_"):
            glb.doc["asset"]["copyright"] += " | Uniform and gesture adaptation by BattleLab Contributors"
        with np.load(source) as data:
            parts = [[data[f"{i}_{j}"] for j in range(5)] for i in range(len(data) // 5)]
        measures[name] = []
        for lod in range(3):
            geometry = level(parts, lod)
            if lod == 0:
                reference = geometry
            result = {"vertices": len(geometry[1]), "triangles": len(geometry[3]) // 3,
                      "errorMetresP50P95Max": surface_error(reference, geometry) if lod else [0, 0, 0]}
            print(name, lod, result)
            measures[name].append(result)
            glb.add_lod(geometry, lod)
        action_seconds = {"athens": 35 / 24, "carthage": 35 / 24, "hittite": 37 / 24, "han_archer": 2.5}
        glb.add_animations([2 if name.startswith("modern_") else 2.5, 40 / 24, action_seconds.get(name, 1), 1.25])
        glb.save(out / f"{name}.glb", source.with_suffix(".png").read_bytes())
    (out / "lod.json").write_text(json.dumps(measures, indent=2) + "\n")


bake(*map(Path, sys.argv[sys.argv.index("--") + 1:]))
