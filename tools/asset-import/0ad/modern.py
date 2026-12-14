"""Original BattleLab costumes and gesture animation on the licensed 0 A.D. biped.

Both uniforms are fictional. Source coordinates are X left, Y back, Z up.
All authored garment dimensions are in metres in the bind pose.
"""

import numpy as np
from PIL import Image


def normalized(v):
    return v / max(1e-9, np.linalg.norm(v))


def turn(a, b):
    """Shortest rotation taking one limb direction to another."""
    a, b = normalized(a), normalized(b)
    v = np.cross(a, b)
    if np.dot(a, b) < -0.99999:
        normal = normalized(np.cross(a, np.eye(3)[np.argmin(abs(a))]))
        return 2 * np.outer(normal, normal) - np.eye(3)
    x, y, z = v
    cross = np.array([[0., -z, y], [z, 0., -x], [-y, x, 0.]])
    return np.eye(3) + cross + (cross @ cross) / (1 + a @ b)


def gesture(rig, scale, heavy):
    """Bake wrist cues, conserving the two original segment lengths.

    Keep the lower-body animation, stride, breathing and fall. Undo part of
    the old asymmetrical shoulder twist and keep the head facing forward.
    A light uniform gives a quick one-arm wave. The heavier suit lifts both
    wrists, which carry the game's colored pulse markers.
    """
    upper = ["chest", "neck", "head", "prop-head"]
    for side in ("L", "R"):
        upper += [key + "_" + side for key in
                  ("shoulder", "arm", "forearm", "hand", "finger", "fingertip")]
    wave = ([0, .15, .42, .84, 1., .94, .56, .18] if heavy else
            [0, .06, .45, 1., .86, .46, .22, .04])
    for index in range(24):
        march = 8 <= index < 16
        phase = (index % 8) * np.pi / 4
        swing = np.sin(phase)
        weight = wave[index % 8] if index >= 16 else 0
        theta = np.deg2rad((26 if heavy else 17) + (6 if heavy else -5) * weight)
        c, s = np.cos(theta), np.sin(theta)
        rotation = np.array([[c, -s, 0], [s, c, 0], [0., 0., 1.]])
        pivot = rig["chest"][index, :3, 3].copy()
        for key in upper:
            pose = rig[key][index]
            pose[:3, 3] = rotation @ (pose[:3, 3] - pivot) + pivot
            if key not in ("prop-head", "head"):
                pose[:3, :3] = rotation @ pose[:3, :3]

        for side, sign in (("L", 1), ("R", -1)):
            arm, forearm, hand, finger, tip = [
                rig[bone + "_" + side][index] for bone in ("arm", "forearm", "hand", "finger", "fingertip")]
            a, b, w = [bone[:3, 3].copy() for bone in (arm, forearm, hand)]
            length, reach = np.linalg.norm(b - a), np.linalg.norm(w - b)
            # Swing opposite the same foot. Heavy sleeves have less excursion.
            stride = (rig["hip"][index, 1, 3] - rig["foot_" + side][index, 1, 3]) * scale if march else 0
            pulse = weight if heavy or sign > 0 else .25 * weight
            target = np.array([sign * (.035 - .09 * pulse),
                               -.18 + stride * (.36 if heavy else .53) - pulse * .30,
                               -.34 + .02 * sign * swing + .32 * pulse]) / scale
            axis = normalized(target)
            d = np.clip(np.linalg.norm(target), abs(length - reach) + .01, length + reach - .018)
            # Project the elbow pole onto the plane normal to the reach.
            pole = np.array([sign * .68, .83, -1.])
            bend = normalized(pole - axis * (pole @ axis))
            along = (length ** 2 + d ** 2 - reach ** 2) / (2 * d)
            elbow = a + axis * along + bend * np.sqrt(max(0, length ** 2 - along ** 2))
            wrist = a + axis * d
            arm[:3, :3] = turn(b - a, elbow - a) @ arm[:3, :3]
            rotate = turn(w - b, wrist - elbow)
            for joint in (forearm, hand, finger, tip):
                joint[:3, 3] = elbow + rotate @ (joint[:3, 3] - b)
                joint[:3, :3] = rotate @ joint[:3, :3]


def weave(rgb, size, team=255):
    """Textile swatch with a deterministic, repeated two-tone thread."""
    w, h = size
    y, x = np.indices((h, w))
    grain = ((x * 31 + y * 101 + x * y * 19) % 13 - 6) + (x + y) % 3 * 3
    tile = np.full((h, w, 4), team, dtype=np.uint8)
    tile[:, :, :3] = np.clip(np.array(rgb) + grain[:, :, None], 0, 255)
    return tile


def fatigues(rest, faces, uv, heavy):
    """Use the original UV islands within four cloth and leather swatches."""
    centre = rest[faces, :3].mean(axis=1)
    x, _, z = centre.T
    boots = (z < .21) | ((abs(x) > .286) & (z < 1.02))
    sleeve = (abs(x) > .21) & (z > 1.25)
    base = np.where(boots, 3, np.where(sleeve, 2, np.where(z < .92, 0, 1)))
    # The converter flips source V coordinates before packing.
    offset = np.column_stack((base % 2, 1 - base // 2))
    texcoords = np.clip(uv, 0, 1) * .45 + .025 + np.repeat(offset, 3, axis=0) * .5
    fabric = (65, 83, 87) if heavy else (113, 114, 77)
    tiles = [weave(fabric, (128, 128)), weave((82, 91, 83), (128, 128)),
             weave((184, 188, 180), (128, 128), 32), weave((43, 42, 40), (128, 128))]
    y, x = np.indices((128, 128))
    for swatch in tiles[:2]:
        # Staggered blocks give the fabric variation as the limbs turn.
        block = ((x // 7) * 41 + (y // 6) * 43 + (x // 13) * (y // 9)) % 17
        value = np.where(block < 4, -18, np.where(block > 12, 20, 0))
        swatch[:, :, :3] = swatch[:, :, :3] + value[:, :, None]
    atlas = np.vstack([np.hstack(tiles[:2]), np.hstack(tiles[2:])])
    return Image.fromarray(atlas), texcoords


def trims(atlas, heavy):
    """Generate a small palette in unused space to the right of the head."""
    colors = {
        "shell": ((66, 78, 80) if heavy else (116, 110, 77), 255),
        "rubber": ((34, 39, 40), 255),
        "team": ((217, 218, 208), 18),
        "visor": ((61, 143, 161) if heavy else (54, 79, 90), 255),
        "stripe": ((191, 242, 249) if heavy else (255, 195, 92), 255),
        "panel": ((173, 174, 166), 54),
        "bag": ((77, 88, 89) if heavy else (101, 92, 65), 255)
    }
    y, x = np.indices((128, 128))
    tiles = {}
    for i, (name, (color, team)) in enumerate(colors.items()):
        ox, oy = 512 + i % 2 * 128, i // 2 * 128
        tile = weave(color, (128, 128), team)
        if name == "panel":
            tile[(abs(x - 64) < 4) | (y > 100)] = [39, 44, 41, 255]
            tile[(abs(x - 64) > 44) & (y < 90)] = [57, 63, 62, 255]
            tile[(y > 81) & (y < 86)] = [225, 219, 186, 255]
            # An original split chevron, no real-force markings.
            tile[(abs(x - 64) < 30) & (abs(y - 55 + abs(x - 64) // 2) < 4)] = [250, 232, 197, 255]
        if name == "visor":
            tile[:, :, :3] = np.clip(tile[:, :, :3] * (1.55 - y / 120)[:, :, None], 0, 255)
            tile[(y > 30) & (y < 35)] = [194, 229, 230, 255]
        if name == "bag":
            tile[(y > 27) & (y < 36) | (abs(x - 64) > 24) & (abs(x - 64) < 33)] = [35, 39, 38, 255]
            tile[(y > 50) & (y < 78) & (abs(x - 64) < 23)] = [211, 205, 185, 18]
        atlas.paste(Image.fromarray(tile), (ox, oy))
        tiles[name] = np.array([ox, oy])
    return tiles


def uniform(parts, atlas, rig, inverse, scale, heavy):
    """Attach layered low-poly clothing, using inverse binds for body fit."""
    tiles = trims(atlas, heavy)

    def add(joint, paint, origin, size, mid, far, profile=None, roundness=.75, local=False):
        # Octagonal cross sections. The profile controls the taper and
        # offset of each ring along the height of the garment.
        if profile is None:
            profile = [(-.50, .88, 0), (-.37, 1, 0), (.37, 1, 0), (.50, .88, 0)]
        r = roundness
        outline = np.array([[-r, -1], [r, -1], [1, -r], [1, r], [r, 1], [-r, 1], [-1, r], [-1, -r]])
        points, faces = [], []
        for layer, (height, width, shift) in enumerate(profile):
            for i, (x, y) in enumerate(outline):
                points.append([x * width * .5, y * width * .5 + shift, height])
                if layer:
                    a = (layer - 1) * 8 + i
                    b = (layer - 1) * 8 + (i + 1) % 8
                    faces.extend([(a, b, b + 8), (a, b + 8, a + 8)])
        last = len(points) - 8
        for i in range(1, 7):
            faces.extend([(0, i + 1, i), (last, last + i, last + i + 1)])
        points = np.asarray(points)
        faces = np.asarray(faces)
        tex = (points[:, [0, 2]] * [112, -112] + [64, 64] + tiles[paint]) / atlas.size
        xyz = points * size + origin
        if local:
            # Limb bones use +Y for the segment axis. The head socket
            # follows the mesh convention and already has +Z up.
            if joint != "prop-head":
                xyz = xyz[:, [0, 2, 1]] * [1, 1, -1]
            transform = rig[joint]
        else:
            transform = rig[joint] @ inverse[joint]
        bind = np.column_stack((xyz / scale, np.ones(len(xyz))))
        frames = (transform @ bind.T).transpose(0, 2, 1)[:, :, [0, 2, 1]] * [scale, scale, -scale]
        parts[str(len(parts))] = (frames, faces, tex[faces.ravel()], [len(faces), mid, far], False)

    # A cap with a short peak and a closed helmet have different silhouettes.
    cap = [(-.5, 1, 0), (-.2, 1, 0), (.22, .86, .01), (.46, .52, .02), (.5, .29, .02)]
    add("prop-head", "shell" if heavy else "team", (0, -.008, .147 if heavy else .18),
        (.25, .295, .212) if heavy else (.206, .255, .112), 44, 24, cap, .42, True)
    add("prop-head", "team" if heavy else "shell", (0, -.10, .136),
        (.246, .156, .036) if heavy else (.19, .184, .018), 24, 0, local=True)
    add("prop-head", "visor", (0, -.102, .081 if heavy else .097),
        (.212, .11, .104) if heavy else (.188, .06, .045), 24, 12, roundness=.46, local=True)
    if heavy:
        add("prop-head", "rubber", (0, -.09, .006), (.19, .136, .113), 24, 0, roundness=.52, local=True)

    add("hip", "rubber", (0, -.012, .964), (.361, .305, .077), 24, 0)
    add("chest", "shell", (0, -.015, 1.263), (.412, .366, .469) if heavy else (.354, .327, .385),
        36, 18, roundness=.55)
    add("chest", "panel", (0, -.196 if heavy else -.175, 1.29),
        (.35, .067, .335) if heavy else (.288, .047, .274), 28, 14)
    add("chest", "bag", (0, .209 if heavy else .165, 1.25),
        (.365, .205, .476) if heavy else (.262, .138, .34), 30, 16)
    for side, sign in (("L", 1), ("R", -1)):
        if heavy:
            add("arm_" + side, "team", (.019 * sign, 0, .047), (.182, .207, .194), 26, 14, local=True)
            add("leg_" + side, "rubber", (0, .041, .044), (.127, .103, .152), 16, 0, local=True)
        else:
            add("chest", "rubber", (.109 * sign, -.189, 1.337), (.032, .045, .256), 12, 0)
        if heavy or side == "L":
            # A conspicuous colored pulse cuff animates with the wrist.
            add("forearm_" + side, "rubber", (0, 0, .158),
                (.159, .157, .186) if heavy else (.128, .124, .148), 23, 12, roundness=.48, local=True)
            add("forearm_" + side, "stripe", (0, 0, .203),
                (.17, .166, .044) if heavy else (.138, .131, .03), 16, 0, roundness=.48, local=True)
