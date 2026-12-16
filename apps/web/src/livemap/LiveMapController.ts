import {
  withdrawalExits,
  type BattleSimulation,
} from '@battlelab/simulation-core';

export interface LiveMapViewport {
  width: number;
  height: number;
  dpr: number;
  cameraYawRad?: number;
}

export interface LiveMapProjection {
  worldToScreen(wx: number, wz: number): { sx: number; sy: number };
  screenToWorld(sx: number, sy: number): { wx: number; wz: number };
  scale: number;
  offsetX: number;
  offsetY: number;
}

export interface LiveMapObjectiveMarker {
  kind: 'zone' | 'ward' | 'exit';
  label: string;
  x: number;
  z: number;
  radius?: number;
  halfX?: number;
  halfZ?: number;
  contested?: boolean;
  leader?: -1 | 0 | 1;
}

export interface LiveMapGroupMarker {
  index: number;
  id: string;
  name: string;
  armyId: 0 | 1;
  shapeToken: 'circle' | 'diamond';
  x: number;
  z: number;
  facing: number;
  width: number;
  depth: number;
  aliveCount: number;
  initialCount: number;
  isRouting: boolean;
  rallyPhase?: string;
  goalX?: number;
  goalZ?: number;
}

export interface LiveMapLegendItem {
  symbol: string;
  label: string;
}

export interface CameraFootprint {
  centerX: number;
  centerZ: number;
  halfW: number;
  halfD: number;
}

export interface LiveMapSnapshot {
  tick: number;
  mode: 'v3-objective' | 'v3-deathmatch' | 'legacy-v2';
  objectives: LiveMapObjectiveMarker[];
  groups: LiveMapGroupMarker[];
  legend: LiveMapLegendItem[];
  viewFootprint: CameraFootprint | null;
  selectedGroupIndex: number | null;
  followingGroupIndex: number | null;
  expanded: boolean;
}

export interface LiveMapHooks {
  onSelectGroup?: (groupIndex: number) => void;
  onJumpCamera?: (worldX: number, worldZ: number) => void;
  onFollowGroup?: (groupIndex: number | null) => void;
  onRecenter?: () => void;
  onToggleExpanded?: (expanded: boolean) => void;
}

/** Shared projection surviving resize, DPR, aspect-ratio letterboxing, north-up,
 * and rotated cameras without creating a second render loop. */
export function createLiveMapProjection(
  terrainWidth: number,
  terrainDepth: number,
  vp: LiveMapViewport,
): LiveMapProjection {
  const safeW = Math.max(1, vp.width);
  const safeH = Math.max(1, vp.height);
  const safeTW = Math.max(1, terrainWidth);
  const safeTD = Math.max(1, terrainDepth);
  const scale = Math.min(safeW / safeTW, safeH / safeTD);
  const offsetX = safeW * 0.5;
  const offsetY = safeH * 0.5;
  const yaw = vp.cameraYawRad ?? 0;
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);

  return {
    scale,
    offsetX,
    offsetY,
    worldToScreen(wx, wz) {
      const rx = wx * cos - wz * sin;
      const rz = wx * sin + wz * cos;
      return {
        sx: offsetX + rx * scale,
        sy: offsetY + rz * scale,
      };
    },
    screenToWorld(sx, sy) {
      const rx = (sx - offsetX) / scale;
      const rz = (sy - offsetY) / scale;
      return {
        wx: rx * cos + rz * sin,
        wz: -rx * sin + rz * cos,
      };
    },
  };
}

/** Observation-only live spectator map controller. Never issues orders,
 * mutates simulation state, or leaks hidden enemy data in restricted views. */
export class LiveMapController {
  private selectedGroupIndex: number | null = null;
  private followingGroupIndex: number | null = null;
  private expanded = false;
  private lastTapKey = '';
  private stackCursor = 0;
  private viewFootprint: CameraFootprint | null = null;

  constructor(private readonly hooks: LiveMapHooks = {}) {}

  get isExpanded(): boolean {
    return this.expanded;
  }

  get selected(): number | null {
    return this.selectedGroupIndex;
  }

  get following(): number | null {
    return this.followingGroupIndex;
  }

  setViewFootprint(fp: CameraFootprint | null): void {
    this.viewFootprint = fp ? { ...fp } : null;
  }

  toggleExpanded(): boolean {
    this.expanded = !this.expanded;
    this.hooks.onToggleExpanded?.(this.expanded);
    return this.expanded;
  }

  collapseToPlay(): void {
    if (this.expanded) {
      this.expanded = false;
      this.hooks.onToggleExpanded?.(false);
    }
  }

  recenter(): void {
    this.followingGroupIndex = null;
    this.hooks.onFollowGroup?.(null);
    this.hooks.onRecenter?.();
  }

  returnToFollow(): boolean {
    if (this.selectedGroupIndex === null) return false;
    this.followingGroupIndex = this.selectedGroupIndex;
    this.hooks.onFollowGroup?.(this.followingGroupIndex);
    return true;
  }

  resetViewState(): void {
    this.selectedGroupIndex = null;
    this.followingGroupIndex = null;
    this.lastTapKey = '';
    this.stackCursor = 0;
  }

  buildSnapshot(
    sim: BattleSimulation,
    visibleSide: 0 | 1 | 'all' = 'all',
  ): LiveMapSnapshot {
    const m = sim.mission;
    const mode: LiveMapSnapshot['mode'] = !m
      ? 'legacy-v2'
      : m.spec.kind === 'deathmatch'
        ? 'v3-deathmatch'
        : 'v3-objective';

    const objectives: LiveMapObjectiveMarker[] = [];
    const legend: LiveMapLegendItem[] = [
      { symbol: '●', label: `${sim.scenario.armies[0]?.name || 'Side A'} (circle)` },
      { symbol: '◆', label: `${sim.scenario.armies[1]?.name || 'Side B'} (diamond)` },
    ];

    if (m) {
      if (m.spec.kind === 'withdraw') {
        for (const ex of withdrawalExits(sim)) {
          objectives.push({
            kind: 'exit',
            label: `Home exit (${sim.formations[ex.group]?.name || 'Group'})`,
            x: ex.x,
            z: ex.z,
            halfX: ex.halfX,
            halfZ: ex.halfZ,
          });
        }
        legend.push({ symbol: '▭', label: 'Home withdrawal exit' });
      } else if (m.spec.kind !== 'deathmatch') {
        m.current.score.zones.forEach((z, idx) => {
          objectives.push({
            kind: z.ward ? 'ward' : 'zone',
            label: z.ward ? `Ward ${idx + 1}` : `Objective ${idx + 1}`,
            x: z.x,
            z: z.z,
            radius: z.radius,
            contested: z.ward ? z.ward.groups[0] > 0 && z.ward.groups[1] > 0 : false,
            leader: z.leader,
          });
        });
        if (objectives.length) {
          legend.push({
            symbol: objectives[0].kind === 'ward' ? '□' : '◯',
            label: objectives[0].kind === 'ward' ? 'District ward' : 'Objective zone',
          });
        }
      }
    }

    // Determine visible enemy sightings when restricted to one side
    const seenEnemyIndices = new Set<number>();
    if (visibleSide !== 'all' && m) {
      for (const f of sim.formations) {
        if (f.armyId !== visibleSide) continue;
        const g = m.current.groups[f.index];
        if (g.contact?.seen && f.targetFormationIdx >= 0) {
          seenEnemyIndices.add(f.targetFormationIdx);
        }
      }
    }

    const groups: LiveMapGroupMarker[] = [];
    let hasRally = false;
    for (const f of sim.formations) {
      if (f.aliveCount <= 0) continue;
      const isOwn = visibleSide === 'all' || f.armyId === visibleSide;
      if (!isOwn && !seenEnemyIndices.has(f.index)) continue;

      const g = m?.current.groups[f.index];
      const rallyPhase = (g as { rally?: { phase?: string } } | undefined)?.rally?.phase;
      if (rallyPhase && rallyPhase !== 'none') hasRally = true;

      groups.push({
        index: f.index,
        id: f.id,
        name: f.name,
        armyId: f.armyId,
        shapeToken: f.armyId === 0 ? 'circle' : 'diamond',
        x: f.centroidX,
        z: f.centroidZ,
        facing: f.facing,
        width: f.width,
        depth: f.depth,
        aliveCount: f.aliveCount,
        initialCount: f.initialCount,
        isRouting: f.isRouting,
        ...(rallyPhase && rallyPhase !== 'none' ? { rallyPhase } : {}),
        // Never leak opposing-side order destinations in a restricted view
        ...(isOwn && g ? { goalX: g.goalX, goalZ: g.goalZ } : {}),
      });
    }

    if (hasRally) legend.push({ symbol: '↺', label: 'Retreating / rallying group' });
    if (this.viewFootprint) legend.push({ symbol: '⛶', label: 'Active camera view' });

    return {
      tick: sim.tick,
      mode,
      objectives,
      groups,
      legend,
      viewFootprint: this.viewFootprint ? { ...this.viewFootprint } : null,
      selectedGroupIndex: this.selectedGroupIndex,
      followingGroupIndex: this.followingGroupIndex,
      expanded: this.expanded,
    };
  }

  /** Tap on the minimap/full map: identify hit group(s), cycle cleanly through
   * overlapping stacks, select the group, and jump the main camera to it. */
  tapAtScreen(
    sim: BattleSimulation,
    vp: LiveMapViewport,
    sx: number,
    sy: number,
    visibleSide: 0 | 1 | 'all' = 'all',
    hitRadiusPx = 18,
  ): { hit: boolean; group?: LiveMapGroupMarker; stackSize: number } {
    const snap = this.buildSnapshot(sim, visibleSide);
    const proj = createLiveMapProjection(sim.terrain.width, sim.terrain.depth, vp);

    const hits: Array<{ g: LiveMapGroupMarker; dist: number }> = [];
    for (const g of snap.groups) {
      const p = proj.worldToScreen(g.x, g.z);
      const dist = Math.hypot(p.sx - sx, p.sy - sy);
      if (dist <= hitRadiusPx) hits.push({ g, dist });
    }
    if (!hits.length) {
      const world = proj.screenToWorld(sx, sy);
      this.hooks.onJumpCamera?.(world.wx, world.wz);
      return { hit: false, stackSize: 0 };
    }

    hits.sort((a, b) => a.dist - b.dist || a.g.index - b.g.index);
    const tapKey = hits.map((h) => h.g.index).join(',');
    if (tapKey === this.lastTapKey && hits.length > 1) {
      this.stackCursor = (this.stackCursor + 1) % hits.length;
    } else {
      this.lastTapKey = tapKey;
      this.stackCursor = 0;
    }
    const chosen = hits[this.stackCursor].g;
    this.selectedGroupIndex = chosen.index;
    this.hooks.onSelectGroup?.(chosen.index);
    this.hooks.onJumpCamera?.(chosen.x, chosen.z);
    return { hit: true, group: chosen, stackSize: hits.length };
  }

  selectAndFollow(sim: BattleSimulation, groupIndex: number): boolean {
    const f = sim.formations[groupIndex];
    if (!f || f.aliveCount <= 0) return false;
    this.selectedGroupIndex = f.index;
    this.followingGroupIndex = f.index;
    this.hooks.onSelectGroup?.(f.index);
    this.hooks.onJumpCamera?.(f.centroidX, f.centroidZ);
    this.hooks.onFollowGroup?.(f.index);
    return true;
  }
}
