import * as THREE from 'three';
import type { BattlefieldTerrain, FortificationSegment } from '@battlelab/terrain';

export type GatehouseState = 'closed' | 'worn' | 'open';

export function classifyFortState(seg: Pick<FortificationSegment, 'breached' | 'hp' | 'maxHp'>): GatehouseState {
  if (seg.breached) return 'open';
  return seg.hp < seg.maxHp * 0.72 ? 'worn' : 'closed';
}

export interface GatehouseArtStats {
  gates: number;
  towers: number;
  closedGates: number;
  wornGates: number;
  openGates: number;
  drawCalls: number;
}

/**
 * Modular procedural gatehouse & tower cap add-ons (Issue #34C).
 * Keeps fortress_kit.glb, hashes, and assemble.ts completely untouched while adding:
 * - Dressed stone arch surround & side jambs around intact/worn gates
 * - Timber relief lintel & beams (cracked/tilted when worn, completely removed when open)
 * - Painted defender-accented crest above intact/worn gates
 * - Distinct hipped slate-and-timber tower caps on intact/worn towers (removed if breached)
 * - Open/breached gates leave the central passage floor visibly clear with zero floating trim on seek.
 */
export class GatehouseArt {
  readonly group = new THREE.Group();
  private stateKey = '';
  private meshes: THREE.Mesh[] = [];
  private geometries: THREE.BufferGeometry[] = [];
  private materials: THREE.Material[] = [];
  stats: GatehouseArtStats = {
    gates: 0,
    towers: 0,
    closedGates: 0,
    wornGates: 0,
    openGates: 0,
    drawCalls: 0,
  };

  constructor() {
    this.group.name = 'Gatehouse modular add-ons';
  }

  private clearMeshes() {
    for (const m of this.meshes) m.removeFromParent();
    for (const g of this.geometries) g.dispose();
    for (const mat of this.materials) mat.dispose();
    this.meshes = [];
    this.geometries = [];
    this.materials = [];
    this.group.clear();
  }

  private addBox(
    parent: THREE.Group,
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    mat: THREE.Material,
    name: string,
    rz = 0,
  ) {
    const geo = new THREE.BoxGeometry(w, h, d);
    this.geometries.push(geo);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = name;
    mesh.position.set(x, y, z);
    if (rz) mesh.rotation.z = rz;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    this.meshes.push(mesh);
  }

  update(terrain: BattlefieldTerrain, accentHex: string): void {
    const key =
      accentHex +
      '|' +
      terrain.fortifications
        .filter((f) => f.isGate || f.isTower)
        .map((f) => `${f.id}:${f.isGate ? 'g' : 't'}:${classifyFortState(f)}`)
        .join(',');
    if (key === this.stateKey) return;
    this.stateKey = key;
    this.clearMeshes();

    const dressedStone = new THREE.MeshStandardMaterial({ color: 0xbeb5a4, roughness: 0.86, metalness: 0.04 });
    const wornStone = new THREE.MeshStandardMaterial({ color: 0x8e8679, roughness: 0.92, metalness: 0.03 });
    const darkTimber = new THREE.MeshStandardMaterial({ color: 0x4b3828, roughness: 0.88, metalness: 0.04 });
    const slateCap = new THREE.MeshStandardMaterial({ color: 0x4b535c, roughness: 0.78, metalness: 0.12 });
    const crestColor = new THREE.Color(accentHex || '#8d4c3b');
    const crestMat = new THREE.MeshStandardMaterial({ color: crestColor, roughness: 0.72, metalness: 0.08 });
    const wornCrestMat = new THREE.MeshStandardMaterial({
      color: crestColor.clone().multiplyScalar(0.62),
      roughness: 0.88,
      metalness: 0.05,
    });
    const goldTrim = new THREE.MeshStandardMaterial({ color: 0xc9a85c, roughness: 0.55, metalness: 0.25 });
    this.materials.push(dressedStone, wornStone, darkTimber, slateCap, crestMat, wornCrestMat, goldTrim);

    let gates = 0;
    let towers = 0;
    let closedGates = 0;
    let wornGates = 0;
    let openGates = 0;

    for (const seg of terrain.fortifications) {
      const state = classifyFortState(seg);
      const angle = Math.atan2(seg.z1 - seg.z0, seg.x1 - seg.x0);

      if (seg.isGate) {
        gates++;
        if (state === 'closed') closedGates++;
        else if (state === 'worn') wornGates++;
        else openGates++;

        const gateGroup = new THREE.Group();
        gateGroup.name = `Gatehouse add-on #${seg.id} (${state})`;
        gateGroup.position.set(seg.centerX, seg.baseY, seg.centerZ);
        gateGroup.rotation.y = -angle;

        const halfL = seg.length * 0.5;
        const faceZ = seg.thickness * 0.5 + 0.18;
        const stoneMat = state === 'worn' ? wornStone : dressedStone;

        if (state === 'open') {
          // Open/breached: keep the entire central passage floor visibly clear!
          // Only low grounded outer jamb stub plinths flush at the outer edges (no floating arch/trim).
          for (const side of [-1, 1]) {
            this.addBox(
              gateGroup,
              0.9,
              Math.min(1.6, seg.height * 0.28),
              seg.thickness + 0.28,
              side * Math.max(0.6, halfL - 0.45),
              Math.min(1.6, seg.height * 0.28) * 0.5,
              0,
              wornStone,
              'Breached gate jamb stub',
            );
          }
        } else {
          // Closed or worn: dressed stone arch surround + timber relief + painted crest on both faces
          const pierX = Math.max(1.2, halfL - 0.55);
          const archTopY = seg.height * 0.78;
          for (const side of [-1, 1]) {
            // Dressed stone jamb piers
            this.addBox(
              gateGroup,
              1.05,
              archTopY,
              seg.thickness + 0.36,
              side * pierX,
              archTopY * 0.5,
              0,
              stoneMat,
              'Dressed stone gate jamb',
            );
            // Stepped arch shoulder voussoirs
            this.addBox(
              gateGroup,
              0.85,
              0.75,
              seg.thickness + 0.42,
              side * (pierX - 0.65),
              archTopY - 0.45,
              0,
              stoneMat,
              'Arch shoulder voussoir',
            );
          }

          // Dressed stone arch header & central keystone
          const spanW = Math.max(1.6, pierX * 2 + 1.1);
          this.addBox(
            gateGroup,
            spanW,
            0.82,
            seg.thickness + 0.42,
            0,
            archTopY + 0.38,
            0,
            stoneMat,
            'Dressed stone arch lintel',
          );
          this.addBox(
            gateGroup,
            0.95,
            1.15,
            seg.thickness + 0.54,
            0,
            archTopY + 0.48,
            0,
            stoneMat,
            'Arch keystone',
          );

          // Timber relief beam & vertical braces on outer face (+Z / -Z)
          const tilt = state === 'worn' ? 0.08 : 0;
          for (const fz of [-faceZ, faceZ]) {
            this.addBox(
              gateGroup,
              spanW * 0.92,
              0.36,
              0.24,
              0,
              archTopY - 0.12,
              fz,
              darkTimber,
              'Timber relief lintel',
              tilt,
            );
            // Painted heraldic crest shield mounted above the keystone
            this.addBox(
              gateGroup,
              1.35,
              1.55,
              0.22,
              0,
              seg.height + 0.05,
              fz * 0.96,
              state === 'worn' ? wornCrestMat : crestMat,
              'Painted gatehouse crest',
              tilt * 0.5,
            );
            this.addBox(
              gateGroup,
              1.48,
              0.20,
              0.26,
              0,
              seg.height + 0.85,
              fz * 0.96,
              goldTrim,
              'Crest cornice trim',
              tilt * 0.5,
            );
          }
        }

        this.group.add(gateGroup);
      } else if (seg.isTower) {
        towers++;
        if (state === 'open') continue; // Breached tower -> zero floating cap!

        const towerGroup = new THREE.Group();
        towerGroup.name = `Tower cap #${seg.id} (${state})`;
        towerGroup.position.set(seg.centerX, seg.baseY + seg.height, seg.centerZ);
        towerGroup.rotation.y = -angle;

        const capRadius = Math.max(seg.length, seg.thickness) * 0.62;
        const capHeight = state === 'worn' ? 2.1 : 2.9;

        // Timber eaves collar seated flush at tower parapet top (y = 0)
        this.addBox(
          towerGroup,
          capRadius * 1.48,
          0.32,
          capRadius * 1.48,
          0,
          0.16,
          0,
          darkTimber,
          'Tower cap timber collar',
        );

        // Distinct 4-sided pyramidal slate roof cap
        const roofGeo = new THREE.ConeGeometry(capRadius * 1.08, capHeight, 4);
        roofGeo.rotateY(Math.PI * 0.25);
        this.geometries.push(roofGeo);
        const roofMesh = new THREE.Mesh(roofGeo, state === 'worn' ? wornStone : slateCap);
        roofMesh.name = 'Tower pyramidal slate cap';
        roofMesh.position.set(0, 0.30 + capHeight * 0.5, 0);
        roofMesh.castShadow = true;
        roofMesh.receiveShadow = true;
        towerGroup.add(roofMesh);
        this.meshes.push(roofMesh);

        // Finial peak
        if (state === 'closed') {
          this.addBox(towerGroup, 0.24, 0.95, 0.24, 0, 0.30 + capHeight + 0.42, 0, goldTrim, 'Tower cap finial');
        }

        this.group.add(towerGroup);
      }
    }

    this.stats = {
      gates,
      towers,
      closedGates,
      wornGates,
      openGates,
      drawCalls: this.meshes.length,
    };
  }

  dispose(): void {
    this.clearMeshes();
    this.group.removeFromParent();
    this.stateKey = '';
  }
}
