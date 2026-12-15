import * as THREE from 'three';
import { UNIT_CATALOG, type UnitTypeId } from '@battlelab/scenario-schema';

interface PartSpec {
  geom: THREE.BufferGeometry;
  partId: number;
  tintMask: number;
  color: number;
  px?: number;
  py?: number;
  pz?: number;
  rx?: number;
  ry?: number;
  rz?: number;
}

const PART_TORSO = 0;
const PART_HEAD = 1;
const PART_LEG_L = 2;
const PART_LEG_R = 3;
const PART_ARM_R_WEAPON = 4;
const PART_ARM_L_SHIELD = 5;
const PART_CAPE = 6;
const PART_HORSE_FRONT = 7;
const PART_HORSE_BACK = 8;

function bakeAndMergeParts(parts: PartSpec[]): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const partIds: number[] = [];
  const tintMasks: number[] = [];

  const mat = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const pos = new THREE.Vector3();
  const scale = new THREE.Vector3(1, 1, 1);
  const col = new THREE.Color();

  for (const p of parts) {
    const g = p.geom.index ? p.geom.toNonIndexed() : p.geom.clone();
    euler.set(p.rx ?? 0, p.ry ?? 0, p.rz ?? 0);
    quat.setFromEuler(euler);
    pos.set(p.px ?? 0, p.py ?? 0, p.pz ?? 0);
    mat.compose(pos, quat, scale);
    g.applyMatrix4(mat);
    g.computeVertexNormals();

    const posAttr = g.getAttribute('position');
    const normAttr = g.getAttribute('normal');
    col.setHex(p.color);

    for (let i = 0; i < posAttr.count; i++) {
      positions.push(posAttr.getX(i), posAttr.getY(i), posAttr.getZ(i));
      normals.push(normAttr.getX(i), normAttr.getY(i), normAttr.getZ(i));
      colors.push(col.r, col.g, col.b);
      partIds.push(p.partId);
      tintMasks.push(p.tintMask);
    }
    g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  merged.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  merged.setAttribute('aPartId', new THREE.Float32BufferAttribute(partIds, 1));
  merged.setAttribute('aTintMask', new THREE.Float32BufferAttribute(tintMasks, 1));
  merged.computeBoundingSphere();
  return merged;
}

function addHumanoidBase(
  parts: PartSpec[],
  yOff: number,
  armorColor: number,
  helmetType: string,
  hasCape: boolean,
  scale = 1.0,
): void {
  const s = scale;
  const skin = 0xd6a782;
  const leather = 0x5c3c24;
  const metalDark = 0x5a6068;

  // Legs (left & right)
  parts.push({
    geom: new THREE.BoxGeometry(0.16 * s, 0.72 * s, 0.17 * s),
    partId: PART_LEG_L,
    tintMask: 0.25,
    color: leather,
    px: -0.11 * s,
    py: yOff + 0.36 * s,
  });
  parts.push({
    geom: new THREE.BoxGeometry(0.16 * s, 0.72 * s, 0.17 * s),
    partId: PART_LEG_R,
    tintMask: 0.25,
    color: leather,
    px: 0.11 * s,
    py: yOff + 0.36 * s,
  });

  // Tunic skirt / waist
  parts.push({
    geom: new THREE.CylinderGeometry(0.21 * s, 0.26 * s, 0.34 * s, 7),
    partId: PART_TORSO,
    tintMask: 0.92,
    color: 0xffffff,
    py: yOff + 0.74 * s,
  });

  // Cuirass / chest armor
  parts.push({
    geom: new THREE.BoxGeometry(0.44 * s, 0.56 * s, 0.28 * s),
    partId: PART_TORSO,
    tintMask: armorColor === 0xffffff ? 0.85 : 0.15,
    color: armorColor,
    py: yOff + 1.14 * s,
  });

  // Pauldrons / shoulders
  parts.push({
    geom: new THREE.BoxGeometry(0.56 * s, 0.16 * s, 0.26 * s),
    partId: PART_TORSO,
    tintMask: 0.2,
    color: armorColor === 0xffffff ? 0x8e8068 : armorColor,
    py: yOff + 1.38 * s,
  });

  // Head
  parts.push({
    geom: new THREE.BoxGeometry(0.24 * s, 0.26 * s, 0.24 * s),
    partId: PART_HEAD,
    tintMask: 0,
    color: skin,
    py: yOff + 1.58 * s,
  });

  if (helmetType === 'visor') {
    // The arena fallback keeps the same two wrist bands and dark visor as the baked suit.
    parts.push(
      {
        geom: new THREE.BoxGeometry(0.32 * s, 0.27 * s, 0.33 * s),
        partId: PART_HEAD,
        tintMask: 0.9,
        color: 0xffffff,
        py: yOff + 1.65 * s,
      },
      {
        geom: new THREE.BoxGeometry(0.31 * s, 0.11 * s, 0.09 * s),
        partId: PART_HEAD,
        tintMask: 0,
        color: 0x153043,
        py: yOff + 1.61 * s,
        pz: 0.15 * s,
      },
      {
        geom: new THREE.BoxGeometry(0.34 * s, 0.43 * s, 0.15 * s),
        partId: PART_TORSO,
        tintMask: 0.25,
        color: 0x263645,
        py: yOff + 1.18 * s,
        pz: -0.2 * s,
      },
    );
    for (const side of [-1, 1])
      parts.push({
        geom: new THREE.BoxGeometry(0.155 * s, 0.08 * s, 0.16 * s),
        partId: side > 0 ? PART_ARM_R_WEAPON : PART_ARM_L_SHIELD,
        tintMask: 0.1,
        color: 0xbbf9ff,
        px: side * 0.31 * s,
        py: yOff + 0.99 * s,
        pz: 0.125 * s,
        rx: -0.3,
      });
  } else if (helmetType === 'galea' || helmetType === 'corinthian' || helmetType === 'plumed') {
    const helmColor = helmetType === 'corinthian' ? 0xb58d42 : 0x9aa2ab;
    parts.push({
      geom: new THREE.CylinderGeometry(0.15 * s, 0.17 * s, 0.22 * s, 8),
      partId: PART_HEAD,
      tintMask: 0,
      color: helmColor,
      py: yOff + 1.66 * s,
    });
    // Iconic crest / horsehair plume
    parts.push({
      geom: new THREE.BoxGeometry(0.07 * s, 0.22 * s, 0.36 * s),
      partId: PART_CAPE,
      tintMask: 0.95,
      color: 0xffffff,
      py: yOff + 1.84 * s,
      pz: -0.02 * s,
    });
  } else if (helmetType === 'kettle') {
    parts.push({
      geom: new THREE.ConeGeometry(0.24 * s, 0.18 * s, 8),
      partId: PART_HEAD,
      tintMask: 0,
      color: 0x8d959e,
      py: yOff + 1.72 * s,
    });
  } else if (helmetType === 'conical') {
    parts.push({
      geom: new THREE.ConeGeometry(0.17 * s, 0.26 * s, 7),
      partId: PART_HEAD,
      tintMask: 0.35,
      color: 0x9e8c6c,
      py: yOff + 1.74 * s,
    });
  } else {
    // Hood / light cap
    parts.push({
      geom: new THREE.BoxGeometry(0.27 * s, 0.16 * s, 0.28 * s),
      partId: PART_HEAD,
      tintMask: 0.85,
      color: 0xffffff,
      py: yOff + 1.69 * s,
    });
  }

  // Flowing cloak / cape
  if (hasCape) {
    parts.push({
      geom: new THREE.BoxGeometry(0.42 * s, 0.78 * s, 0.06 * s),
      partId: PART_CAPE,
      tintMask: 0.95,
      color: 0xffffff,
      py: yOff + 1.02 * s,
      pz: -0.18 * s,
      rx: 0.12,
    });
  }

  // Arms
  parts.push({
    geom: new THREE.BoxGeometry(0.13 * s, 0.48 * s, 0.14 * s),
    partId: PART_ARM_R_WEAPON,
    tintMask: 0.4,
    color: metalDark,
    px: 0.31 * s,
    py: yOff + 1.16 * s,
    pz: 0.06 * s,
    rx: -0.3,
  });
  parts.push({
    geom: new THREE.BoxGeometry(0.13 * s, 0.48 * s, 0.14 * s),
    partId: PART_ARM_L_SHIELD,
    tintMask: 0.4,
    color: metalDark,
    px: -0.31 * s,
    py: yOff + 1.16 * s,
    pz: 0.08 * s,
    rx: -0.35,
  });
}

function addWeaponAndShield(parts: PartSpec[], yOff: number, unitType: UnitTypeId, s: number): void {
  const def = UNIT_CATALOG[unitType];
  const wood = 0x6b4728;
  const steel = 0xc9d0d6;
  const bronze = 0xc59a4a;

  // Shield on left arm
  if (def.visual.shield === 'scutum') {
    // Tall curved-look Roman rectangular scutum + bronze boss
    parts.push({
      geom: new THREE.BoxGeometry(0.56 * s, 0.96 * s, 0.07 * s),
      partId: PART_ARM_L_SHIELD,
      tintMask: 0.95,
      color: 0xffffff,
      px: -0.36 * s,
      py: yOff + 1.02 * s,
      pz: 0.29 * s,
    });
    parts.push({
      geom: new THREE.BoxGeometry(0.14 * s, 0.14 * s, 0.1 * s),
      partId: PART_ARM_L_SHIELD,
      tintMask: 0,
      color: bronze,
      px: -0.36 * s,
      py: yOff + 1.02 * s,
      pz: 0.33 * s,
    });
  } else if (def.visual.shield === 'hoplon') {
    // Large round bronze Greek hoplon
    parts.push({
      geom: new THREE.CylinderGeometry(0.42 * s, 0.42 * s, 0.07 * s, 10),
      partId: PART_ARM_L_SHIELD,
      tintMask: 0.55,
      color: bronze,
      px: -0.36 * s,
      py: yOff + 1.05 * s,
      pz: 0.28 * s,
      rx: Math.PI / 2,
    });
  } else if (def.visual.shield === 'kite') {
    parts.push({
      geom: new THREE.BoxGeometry(0.48 * s, 0.88 * s, 0.07 * s),
      partId: PART_ARM_L_SHIELD,
      tintMask: 0.92,
      color: 0xffffff,
      px: -0.37 * s,
      py: yOff + 1.02 * s,
      pz: 0.28 * s,
    });
  } else if (def.visual.shield === 'buckler') {
    parts.push({
      geom: new THREE.CylinderGeometry(0.28 * s, 0.28 * s, 0.06 * s, 8),
      partId: PART_ARM_L_SHIELD,
      tintMask: 0.7,
      color: wood,
      px: -0.34 * s,
      py: yOff + 1.08 * s,
      pz: 0.26 * s,
      rx: Math.PI / 2,
    });
  }

  // Weapon on right arm
  if (def.visual.weapon === 'gladius' || def.visual.weapon === 'axe') {
    parts.push({
      geom: new THREE.BoxGeometry(0.07 * s, 0.78 * s, 0.04 * s),
      partId: PART_ARM_R_WEAPON,
      tintMask: 0,
      color: steel,
      px: 0.34 * s,
      py: yOff + 1.24 * s,
      pz: 0.44 * s,
      rx: 1.05,
    });
    if (def.visual.weapon === 'axe') {
      parts.push({
        geom: new THREE.BoxGeometry(0.05 * s, 0.24 * s, 0.22 * s),
        partId: PART_ARM_R_WEAPON,
        tintMask: 0,
        color: steel,
        px: 0.34 * s,
        py: yOff + 1.46 * s,
        pz: 0.68 * s,
      });
    }
  } else if (def.visual.weapon === 'sarissa' || def.visual.weapon === 'spear') {
    // Dramatic long phalanx spear/sarissa angled forward
    parts.push({
      geom: new THREE.CylinderGeometry(0.03 * s, 0.035 * s, 3.6 * s, 5),
      partId: PART_ARM_R_WEAPON,
      tintMask: 0,
      color: wood,
      px: 0.34 * s,
      py: yOff + 1.45 * s,
      pz: 1.05 * s,
      rx: 1.15,
    });
    parts.push({
      geom: new THREE.ConeGeometry(0.07 * s, 0.38 * s, 4),
      partId: PART_ARM_R_WEAPON,
      tintMask: 0,
      color: steel,
      px: 0.34 * s,
      py: yOff + 2.18 * s,
      pz: 2.72 * s,
      rx: 1.15,
    });
  } else if (def.visual.weapon === 'bow') {
    // Curved recurve bow held forward + quiver on back
    parts.push({
      geom: new THREE.TorusGeometry(0.46 * s, 0.03 * s, 5, 10, Math.PI * 1.1),
      partId: PART_ARM_L_SHIELD,
      tintMask: 0,
      color: wood,
      px: -0.22 * s,
      py: yOff + 1.22 * s,
      pz: 0.42 * s,
      ry: Math.PI / 2,
      rz: -Math.PI * 0.55,
    });
    parts.push({
      geom: new THREE.CylinderGeometry(0.08 * s, 0.07 * s, 0.52 * s, 6),
      partId: PART_TORSO,
      tintMask: 0,
      color: 0x5c3c24,
      px: 0.14 * s,
      py: yOff + 1.22 * s,
      pz: -0.22 * s,
      rz: 0.25,
    });
  } else if (def.visual.weapon === 'lance') {
    // Long cavalry couched lance + pennon
    parts.push({
      geom: new THREE.CylinderGeometry(0.035 * s, 0.045 * s, 3.8 * s, 5),
      partId: PART_ARM_R_WEAPON,
      tintMask: 0,
      color: wood,
      px: 0.42 * s,
      py: yOff + 1.38 * s,
      pz: 1.18 * s,
      rx: 1.22,
    });
    parts.push({
      geom: new THREE.ConeGeometry(0.07 * s, 0.36 * s, 4),
      partId: PART_ARM_R_WEAPON,
      tintMask: 0,
      color: steel,
      px: 0.42 * s,
      py: yOff + 2.02 * s,
      pz: 2.98 * s,
      rx: 1.22,
    });
    parts.push({
      geom: new THREE.BoxGeometry(0.03 * s, 0.24 * s, 0.45 * s),
      partId: PART_CAPE,
      tintMask: 0.98,
      color: 0xffffff,
      px: 0.42 * s,
      py: yOff + 1.82 * s,
      pz: 2.35 * s,
    });
  }
}

function buildSiegeOnagerGeometry(): THREE.BufferGeometry {
  const parts: PartSpec[] = [];
  const timber = 0x6b4728;
  const darkWood = 0x4b3019;
  const iron = 0x4d5259;
  const stone = 0x99958b;

  // Heavy wheeled siege chassis beams
  parts.push({
    geom: new THREE.BoxGeometry(0.32, 0.35, 3.8),
    partId: PART_TORSO,
    tintMask: 0,
    color: timber,
    px: -0.95,
    py: 0.65,
  });
  parts.push({
    geom: new THREE.BoxGeometry(0.32, 0.35, 3.8),
    partId: PART_TORSO,
    tintMask: 0,
    color: timber,
    px: 0.95,
    py: 0.65,
  });
  parts.push({
    geom: new THREE.BoxGeometry(2.2, 0.32, 0.38),
    partId: PART_TORSO,
    tintMask: 0,
    color: darkWood,
    py: 0.65,
    pz: 1.45,
  });
  parts.push({
    geom: new THREE.BoxGeometry(2.2, 0.32, 0.38),
    partId: PART_TORSO,
    tintMask: 0,
    color: darkWood,
    py: 0.65,
    pz: -1.45,
  });
  // Upright torsion stop-frame
  parts.push({
    geom: new THREE.BoxGeometry(0.28, 1.8, 0.3),
    partId: PART_TORSO,
    tintMask: 0,
    color: timber,
    px: -0.88,
    py: 1.55,
    pz: 0.65,
  });
  parts.push({
    geom: new THREE.BoxGeometry(0.28, 1.8, 0.3),
    partId: PART_TORSO,
    tintMask: 0,
    color: timber,
    px: 0.88,
    py: 1.55,
    pz: 0.65,
  });
  parts.push({
    geom: new THREE.BoxGeometry(2.15, 0.32, 0.34),
    partId: PART_TORSO,
    tintMask: 0.7,
    color: 0xffffff,
    py: 2.35,
    pz: 0.65,
  });
  // 4 Heavy spoked-look wheels
  for (const wx of [-1.22, 1.22]) {
    for (const wz of [-1.2, 1.2]) {
      parts.push({
        geom: new THREE.CylinderGeometry(0.55, 0.55, 0.22, 10),
        partId: PART_TORSO,
        tintMask: 0,
        color: darkWood,
        px: wx,
        py: 0.55,
        pz: wz,
        rz: Math.PI / 2,
      });
    }
  }
  // Torsion throwing arm + iron cup + loaded stone (animated by PART_ARM_R_WEAPON!)
  parts.push({
    geom: new THREE.BoxGeometry(0.22, 2.7, 0.22),
    partId: PART_ARM_R_WEAPON,
    tintMask: 0,
    color: timber,
    py: 1.75,
    pz: -0.45,
    rx: -0.55,
  });
  parts.push({
    geom: new THREE.CylinderGeometry(0.32, 0.22, 0.24, 7),
    partId: PART_ARM_R_WEAPON,
    tintMask: 0,
    color: iron,
    py: 2.75,
    pz: -1.15,
  });
  parts.push({
    geom: new THREE.DodecahedronGeometry(0.26, 0),
    partId: PART_ARM_R_WEAPON,
    tintMask: 0,
    color: stone,
    py: 2.9,
    pz: -1.15,
  });

  // Two stylized artillery crew standing beside chassis
  addHumanoidBase(parts, 0, 0x8a7d68, 'kettle', false, 0.88);
  // Shift crew slightly to the side (handled by shifting only crew vertices? Easier: offset inline!)
  return bakeAndMergeParts(parts);
}

export function buildUnitGeometry(unitType: UnitTypeId): THREE.BufferGeometry {
  if (unitType === 'siege_onager') {
    return buildSiegeOnagerGeometry();
  }

  const def = UNIT_CATALOG[unitType];
  const s = def.visual.scale;
  const parts: PartSpec[] = [];

  if (def.visual.isMounted) {
    // Detailed stylized warhorse + armored rider!
    const horseCoat = 0x5d3c23;
    const mane = 0x2b1d12;

    // Horse barrel torso
    parts.push({
      geom: new THREE.BoxGeometry(0.68, 0.68, 1.75),
      partId: PART_TORSO,
      tintMask: 0,
      color: horseCoat,
      py: 1.18,
    });
    // Faction cloth caparison / barding over horse flanks
    parts.push({
      geom: new THREE.BoxGeometry(0.74, 0.56, 1.35),
      partId: PART_TORSO,
      tintMask: 0.92,
      color: 0xffffff,
      py: 1.12,
      pz: -0.05,
    });
    // Neck & head
    parts.push({
      geom: new THREE.BoxGeometry(0.34, 0.72, 0.42),
      partId: PART_HORSE_FRONT,
      tintMask: 0,
      color: horseCoat,
      py: 1.65,
      pz: 0.78,
      rx: 0.42,
    });
    parts.push({
      geom: new THREE.BoxGeometry(0.28, 0.28, 0.62),
      partId: PART_HORSE_FRONT,
      tintMask: 0,
      color: horseCoat,
      py: 1.92,
      pz: 1.12,
      rx: 0.35,
    });
    // Mane & tail
    parts.push({
      geom: new THREE.BoxGeometry(0.12, 0.68, 0.14),
      partId: PART_HORSE_FRONT,
      tintMask: 0,
      color: mane,
      py: 1.72,
      pz: 0.62,
      rx: 0.42,
    });
    parts.push({
      geom: new THREE.BoxGeometry(0.14, 0.74, 0.14),
      partId: PART_CAPE,
      tintMask: 0,
      color: mane,
      py: 1.05,
      pz: -0.96,
      rx: 0.28,
    });
    // Front legs (animated together as gallop front pair)
    parts.push({
      geom: new THREE.BoxGeometry(0.16, 0.96, 0.18),
      partId: PART_HORSE_FRONT,
      tintMask: 0,
      color: horseCoat,
      px: -0.22,
      py: 0.48,
      pz: 0.64,
    });
    parts.push({
      geom: new THREE.BoxGeometry(0.16, 0.96, 0.18),
      partId: PART_HORSE_FRONT,
      tintMask: 0,
      color: horseCoat,
      px: 0.22,
      py: 0.48,
      pz: 0.64,
    });
    // Rear legs
    parts.push({
      geom: new THREE.BoxGeometry(0.18, 0.96, 0.2),
      partId: PART_HORSE_BACK,
      tintMask: 0,
      color: horseCoat,
      px: -0.22,
      py: 0.48,
      pz: -0.66,
    });
    parts.push({
      geom: new THREE.BoxGeometry(0.18, 0.96, 0.2),
      partId: PART_HORSE_BACK,
      tintMask: 0,
      color: horseCoat,
      px: 0.22,
      py: 0.48,
      pz: -0.66,
    });

    // Mounted rider seated in saddle (yOff = 1.08)
    addHumanoidBase(parts, 1.08, 0x9aa3ad, def.visual.helmet, def.visual.hasCape, 0.92);
    addWeaponAndShield(parts, 1.08, unitType, 0.92);
    return bakeAndMergeParts(parts);
  }

  // Foot soldier
  const armorColor =
    unitType === 'heavy_infantry'
      ? 0x9fa7b0
      : unitType === 'sword_cohort'
        ? 0xb5bcc4
        : unitType === 'spear_phalanx'
          ? 0xc69e52
          : 0xffffff;
  addHumanoidBase(parts, 0, armorColor, def.visual.helmet, def.visual.hasCape, s);
  addWeaponAndShield(parts, 0, unitType, s);
  return bakeAndMergeParts(parts);
}

// Used by the lit mesh, its depth pass and the distant view atlas.
export const articulation = `
        vec3 rotXAround(vec3 p, float pivotY, float pivotZ, float ang) {
          float s = sin(ang);
          float c = cos(ang);
          vec3 q = vec3(p.x, p.y - pivotY, p.z - pivotZ);
          return vec3(q.x, q.y * c - q.z * s + pivotY, q.y * s + q.z * c + pivotZ);
        }

      vec3 articulate(vec3 transformed, vec4 anim) {
        float clip = anim.x;
        float ph = anim.y;
        float deathP = anim.w;

        float moving = (clip > 0.5 && clip < 2.5) || (clip > 5.5 && clip < 6.5) ? 1.0 : 0.0;
        float charging = (clip > 1.5 && clip < 2.5) ? 1.0 : 0.0;
        float attacking = (clip > 2.5 && clip < 3.5) ? 1.0 : 0.0;
        float blocking = (clip > 3.5 && clip < 4.5) ? 1.0 : 0.0;
        float shooting = (clip > 4.5 && clip < 5.5) ? 1.0 : 0.0;

        if (deathP > 0.001) {
          // Non-graphic defeat fall backward/sideways onto ground
          float fallAng = smoothstep(0.0, 1.0, deathP) * -1.48;
          transformed = rotXAround(transformed, 0.08, 0.0, fallAng);
          transformed.y = max(0.05, transformed.y * (1.0 - deathP * 0.22));
        } else {
          float stride = sin(ph) * (0.48 + charging * 0.25) * moving;
          if (uIsMounted < 0.5) {
            if (aPartId > 1.5 && aPartId < 2.5) {
              // Left leg
              transformed = rotXAround(transformed, 0.72, 0.0, stride);
            } else if (aPartId > 2.5 && aPartId < 3.5) {
              // Right leg
              transformed = rotXAround(transformed, 0.72, 0.0, -stride);
            } else if (aPartId > 3.5 && aPartId < 4.5) {
              // Right arm + weapon: march swing, overhead/thrust attack, or siege snap
              float swing = -stride * 0.55;
              if (attacking > 0.5) {
                swing = deathP < 0.0 ? -1.9 * sin(-deathP * 3.14159) : -0.95 + sin(ph * 1.8) * 1.05;
              } else if (shooting > 0.5) {
                swing = deathP < 0.0 ? -1.45 * sin(-deathP * 3.14159) : -0.55 + sin(ph * 1.4) * 0.65;
              }
              transformed = rotXAround(transformed, 1.32, 0.0, swing);
            } else if (aPartId > 4.5 && aPartId < 5.5) {
              // Left arm + shield
              float guard = stride * 0.35 - blocking * 0.55 - attacking * 0.2;
              transformed = rotXAround(transformed, 1.28, 0.0, guard);
            } else if (aPartId > 5.5 && aPartId < 6.5) {
              // Cape / crest flutter
              float flutter = sin(ph * 1.5 + transformed.y * 2.0) * (0.14 + moving * 0.22);
              transformed = rotXAround(transformed, 1.4, -0.15, flutter);
            }
            // Natural vertical stride bounce & forward charge lean
            transformed.y += abs(sin(ph)) * (0.06 + charging * 0.05) * moving;
            if (charging > 0.5) {
              transformed = rotXAround(transformed, 0.1, 0.0, 0.14);
            }
          } else {
            // Mounted cavalry gallop cycle
            float gallop = sin(ph * 1.35) * (0.52 + charging * 0.25) * moving;
            if (aPartId > 6.5 && aPartId < 7.5) {
              transformed = rotXAround(transformed, 0.95, 0.62, gallop);
            } else if (aPartId > 7.5 && aPartId < 8.5) {
              transformed = rotXAround(transformed, 0.95, -0.62, -gallop);
            } else if (aPartId > 3.5 && aPartId < 4.5 && attacking > 0.5) {
              transformed = rotXAround(transformed, 2.2, 0.0, -0.55 + sin(ph * 1.8) * 0.75);
            } else if (aPartId > 5.5 && aPartId < 6.5) {
              float flutter = sin(ph * 1.8) * (0.18 + moving * 0.25);
              transformed = rotXAround(transformed, 2.2, -0.2, flutter);
            }
            transformed.y += abs(sin(ph * 1.35)) * (0.11 + charging * 0.06) * moving;
          }
        }
        return transformed;
      }
`;

/**
 * Custom MeshStandardMaterial with GPU-driven procedural articulation via `onBeforeCompile`.
 * Animates legs, weapons, shields, capes, horses, and fall-over defeat for 10,000+ instances
 * in 1 draw call per archetype with zero per-frame CPU skeletal bone work.
 */
export function createAnimatedSoldierMaterial(isMounted: boolean): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.72,
    metalness: 0.18,
  });

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uIsMounted = { value: isMounted ? 1.0 : 0.0 };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute float aPartId;
        attribute float aTintMask;
        attribute vec4 aAnim;     // x: clipId, y: phase, z: rate, w: deathProgress
        attribute vec4 aTeamTint; // rgb: faction primary color, a: variant shade
        uniform float uIsMounted;
        varying float vTintMask;
        varying vec4 vTeamTint;
        varying float vStateDim;

        ${articulation}
        `,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vTintMask = aTintMask;
        vTeamTint = aTeamTint;

        transformed = articulate(transformed, aAnim);
        vStateDim = aAnim.x > 6.5 ? 0.58 : (aAnim.x > 5.5 ? 0.76 : 1.0);
        `,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying float vTintMask;
        varying vec4 vTeamTint;
        varying float vStateDim;
        `,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec3 factionCol = vTeamTint.rgb * vTeamTint.a;
        diffuseColor.rgb = mix(diffuseColor.rgb * (0.9 + 0.2 * vTeamTint.a), factionCol, vTintMask);
        diffuseColor.rgb *= vStateDim;
        `,
      );
  };

  mat.customProgramCacheKey = () =>
    isMounted ? 'battlelab-soldier-mounted-v1' : 'battlelab-soldier-foot-v1';
  return mat;
}

// Low-poly silhouettes for V1 fallback units beyond the readable detail radius.
export function buildDistantUnit(unit: UnitTypeId): THREE.BufferGeometry {
  const mounted = unit === 'cavalry';
  const lift = mounted ? 0.95 : 0;
  const parts: PartSpec[] = [];
  function box(w: number, h: number, d: number, y: number, z: number, mask: number, partId = 0, x = 0) {
    parts.push({
      geom: new THREE.BoxGeometry(w, h, d),
      partId,
      tintMask: mask,
      color: 0x908678,
      px: x,
      py: y,
      pz: z,
    });
  }
  if (unit === 'siege_onager') {
    box(2.5, 1.4, 3.4, 0.7, 0, 0.25);
    box(0.3, 2.1, 0.3, 1.85, 0, 0);
  } else {
    if (mounted) {
      box(0.86, 1.15, 2.2, 0.97, 0, 0);
      box(0.53, 0.92, 0.62, 1.61, 1, 0);
    }
    box(0.56, 0.77, 0.34, 1.1 + lift, 0, 0.87);
    box(0.36, 0.38, 0.36, 1.66 + lift, 0, 0.12);
    if (!mounted) for (const x of [-0.15, 0.15]) box(0.21, 0.72, 0.23, 0.36, 0, 0.1, x < 0 ? 2 : 3, x);
    if (unit === 'spear_phalanx') box(0.055, 3, 0.055, 1.8, 0.18, 0.12, 4, 0.45);
    if (UNIT_CATALOG[unit].visual.shield !== 'none') box(0.65, 0.78, 0.12, 1.04 + lift, 0.28, 0.7, 5, -0.25);
  }
  return bakeAndMergeParts(parts);
}
