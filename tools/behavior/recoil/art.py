# SPDX-License-Identifier: MIT
"""Original map, textures and articulated pieces for the isolated native test.
Only the Python standard library is needed. See the Recoil SMF/SMT and S3O
format headers pinned in the research README for the on-disk layouts.
"""
from dataclasses import dataclass, field
from math import hypot
from pathlib import Path
from struct import pack

# Each Spring map square spans one shared game unit.
SIZE = 384
TILE = 32
STYLES = [
    (96, 123, 88), (102, 126, 91), (93, 120, 85), (128, 132, 94),
    (184, 158, 113), (175, 147, 101), (166, 145, 111), (241, 205, 116),
    (92, 108, 89), (116, 143, 128), (146, 135, 111), (207, 174, 120),
]


def color(x, z):
    r = hypot(x, z + 54)
    check = int((x + 197) * 7723 + (z + 200) * 571) % 11
    if abs(r-16) < 2 or r < 3:
        return 7
    if r < 16:
        return 9
    if abs(x) < 104 and -120 < z < -16:
        return 10 if check > 1 else 6
    if abs(x) < 11 and -20 <= z <= 96:
        return 4 + check % 2
    if abs(z+18) < 3 and abs(x) < 104:
        return 8
    if max(abs(x), abs(z)) >= 168:
        return 8
    return check % 4 if check < 8 else 0


def block(rgb):
    def end(d):
        r, g, b = rgb
        return ((r+d) >> 3) << 11 | ((g+d) >> 2) << 5 | ((b+d) >> 3)
    return pack('<HHI', end(7), end(-7), 0xEAB3BBEA)


def write_map(target: Path):
    maps = target / 'maps'
    maps.mkdir(exist_ok=True, parents=True)
    # Four BC1 mip levels 32, 16, 8, 4. No dependency on an image converter.
    blocks = [block(c) for c in STYLES]
    tile = 'court.smt'
    (maps / tile).write_bytes(pack('<16s4i', b'spring tilefile', 1, len(blocks), TILE, 1)
                               + b''.join(b * 85 for b in blocks))
    indices = b''.join(pack('<i', color(x-190, z-190))
                       for z in range(0, SIZE, 4) for x in range(0, SIZE, 4))
    mini = bytearray()
    for k in range(9):
        n = 256 >> k
        for row in range(n):
            for col in range(n):
                mini += blocks[color(((col+.5)/n-.5)*SIZE, ((row+.5)/n-.5)*SIZE)]
    assert len(mini) == 699048
    chunks = [
        pack('<H', 32768) * ((SIZE + 1) ** 2),
        bytes(SIZE * SIZE // 4),
        pack('<iii', 1, len(blocks), len(blocks)) + tile.encode() + b'\0' + indices,
        mini, bytes(SIZE * SIZE // 4), bytes(8),
    ]
    offsets = [80 + sum(map(len, chunks[:i])) for i in range(6)]
    head = pack('<16s7i2f7i', b'spring map file', 1, 7407891, SIZE, SIZE, 8, 8,
                TILE, 0, 20, *offsets, 0)
    (maps / 'Lantern Court.smf').write_bytes(head + b''.join(chunks))
    (target / 'mapinfo.lua').write_text("""
return {
 name='Lantern Court', description='A small, level tournament field',
 author='BattleLab', mapfile='maps/Lantern Court.smf', modtype=3,
 gravity=130, hardness=1000, voidWater=true,
 atmosphere={fogStart=0.82, fogEnd=1, skyColor={0.48,0.65,0.82}},
 lighting={sunDir={0.4,0.8,0.4},groundAmbientColor={0.58,0.60,0.62},
           groundDiffuseColor={0.55,0.55,0.51},unitAmbientColor={0.55,0.56,0.57}},
 teams={[0]={startPos={x=1536,z=1856}},[1]={startPos={x=1536,z=736}}}
}
""", encoding='ascii')


# The alpha channel of texture 1 sets team tint. Texture 2 sets material response.
PALETTE = [
    (0, 0, 0, 255), (237, 222, 177, 0), (51, 45, 49, 0), (137, 74, 42, 0),
    (197, 129, 76, 0), (213, 162, 112, 0), (255, 194, 77, 0), (109, 115, 120, 0),
    (152, 151, 141, 0), (91, 96, 109, 0), (66, 43, 31, 0), (156, 179, 198, 0),
]


def texture(folder, name, palette):
    header = pack('<BBB9xHHBB', 0, 0, 2, 256, 32, 32, 40)
    row = b''.join(bytes((b,g,r,a))*16 for r,g,b,a in palette)
    (folder/name).write_bytes(header + (row + bytes(1024-len(row)))*32)


@dataclass
class Piece:
    name: str
    offset: tuple = (0,0,0)
    boxes: list = field(default_factory=list)
    children: list = field(default_factory=list)

    def child(self, name, x, y, z):
        part = Piece(name, (x,y,z))
        self.children.append(part)
        return part

    def box(self, center, size, color):
        self.boxes.append((center,size,color))
        return self

    def build(self, data):
        offset = len(data)
        data += bytes(52)
        name = len(data)
        label = self.name.encode() + b'\0'
        data += label + bytes(-len(label) % 4)
        vertices = len(data)
        indices = []
        for center, size, color in self.boxes:
            # One normal per face, flat shaded. All corners sample a flat color.
            for axis in range(3):
                for sign in (-1,1):
                    first = (len(data)-vertices)//32
                    normal = [0,0,0]
                    normal[axis] = sign
                    for a,b in ((-1,-1),(1,-1),(1,1),(-1,1)):
                        p = normal[:]
                        p[(axis+1)%3] = a*sign
                        p[(axis+2)%3] = b
                        xyz = [c+d*v*.5 for c,d,v in zip(center, size, p)]
                        data += pack('<8f', *xyz, *normal, (color+.5)/16, .5)
                    indices.extend(first+j for j in (0,1,2,0,2,3))
        table = len(data)
        data += pack('<%di'%len(indices), *indices)
        children = [part.build(data) for part in self.children]
        child_table = len(data)
        data += pack('<%di'%len(children), *children)
        data[offset:offset+52] = pack('<10i3f', name, len(children), child_table,
            (table-vertices)//32,vertices,0,0,len(indices),table,0,*self.offset)
        return offset

    def save(self, path, radius, height):
        data = bytearray(52)
        tex = len(data)
        data += b'court.tga\0'
        material = len(data)
        data += b'silk.tga\0'
        data += bytes(-len(data)%4)
        root = self.build(data)
        data[:52] = pack('<12si5f4i', b'Spring unit', 0, radius, height,
                         0,height/2,0,root,0,tex,material)
        path.write_bytes(data)


def figure(mounted):
    root = Piece('base')
    if mounted:
        horse = root.child('horse',0,9,0)
        horse.box((0,0,0),(5,5,11),3).box((0,1,5),(4,5,3),3)
        horse.box((0,2,0),(5.5,2,5),0).box((0,3,.2),(4,1.2,4),2)
        head = horse.child('bridle',0,2,5)
        head.box((0,2,0),(3,5,3),3).box((0,4,1.5),(3,3,6),4)
        head.box((0,3.7,3.2),(3.2,3.2,.6),1).box((0,2,-1.7),(2,6,.8),10)
        for sign in (-1,1):
            head.box((sign,6,0),(.65,1.5,.8),10)
            head.box((sign*1.5,4.4,1.3),(.3,.55,.5),2)
        horse.child('tail',0,1,-5).box((0,-2,-1),(1.5,6,2),10)
        for i,(x,z) in enumerate(((-1.6,4),(1.6,4),(-1.6,-4),(1.6,-4))):
            leg = horse.child('hoof'+str(i), x,-1,z)
            leg.box((0,-3.4,0),(1.45,6.8,1.6),4).box((0,-7.3,.3),(1.55,1.4,2.1),2)
        hips = horse.child('hips',0,3.5,0)
    else:
        hips = root.child('hips',0,6,0)
    body = hips.child('body',0,0,0)
    body.box((0,2.2,0),(4.5,5,2.8),0).box((0,.3,0),(4.7,.8,3),10)
    body.box((0,4.5,0),(4.8,.7,3),1).box((0,2.3,1.5),(.7,3.2,.3),6)
    head = body.child('head',0,5,0)
    head.box((0,1.4,.2),(3,3,2.8),5).box((0,2.7,0),(3.7,1.4,3.6),7)
    head.box((0,3.8,0),(1.3,1.4,2.4),0).box((0,2,1.65),(3,.55,.2),2)
    for sign,suffix in ((-1,'l'), (1,'r')):
        arm = body.child('arm'+suffix,sign*2.8,4,0)
        arm.box((0,-1.3,0),(1.4,3,1.7),0).box((0,-3,.35),(1.2,1.6,1.7),5)
        leg = hips.child('leg'+suffix,sign*(2.9 if mounted else 1.2),0,0)
        leg.box((0,-1.45,0),(1.8,3,2.25),2).box((0,-4,0),(1.65,2.8,1.8),10)
        leg.box((0,-5.45,.4),(1.9,1,2.6),2)
    panel = body.child('ward',-2.9,2.3,2)
    panel.box((0,0,0),(4,5.4,.75),6).box((0,0,.45),(3.5,4.9,.35),0)
    panel.box((0,0,.75),(1.5,1.5,.45),1)
    body.child('light',2.9,2,2.6).box((0,0,0),(1.5,2,1.5),6)
    return root


def curtain(width, depth):
    slab = Piece('base')
    slab.box((0,7,0),(width,14,depth),8).box((0,2,0),(width,4,depth),9)
    slab.box((0,14.5,0),(width,1.3,depth),1)
    along = width > depth
    n = int(max(width,depth)//12)
    for i in range(n):
        t = ((i+.5)/n-.5)*max(width,depth)
        slab.box((t if along else 0,17,0 if along else t),
                 (6 if along else depth,4,6 if not along else depth),7)
    return slab


def write_models(game: Path, wide=False):
    textures = game / 'unittextures'
    meshes = game / 'objects3d'
    for folder in (textures,meshes):
        folder.mkdir(parents=True,exist_ok=True)
    texture(textures,'court.tga',PALETTE)
    texture(textures,'silk.tga',[(0,20,0,255)]*16)
    for name,mount in [('foot',False),('rider',True)]:
        figure(mount).save(meshes/(name+'.s3o'),9 if mount else 5,22 if mount else 15)
    segments = [(58,4),(60,4),(4,40)] if wide else [(22,4),(24,4),(4,16)]
    for width, depth in segments:
        curtain(width*8,depth*8).save(meshes/f'wall{width}.s3o',width*4+depth*4,19)

if __name__ == "__main__":
    import sys
    out = Path(sys.argv[1])
    wide = '--wide' in sys.argv[2:]
    if wide:
        SIZE = 768
    write_map(out/'maps/lantern.sdd')
    write_models(out/'games/court.sdd', wide)
