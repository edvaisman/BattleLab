import { SUPPLY_POSTS, SUPPLY_PHASES } from '@battlelab/scenario-schema';
import { withdrawalExits, type BattleSimulation } from '@battlelab/simulation-core';

export interface LiveMapViewport {
  zoom?: number;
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
  outline?: Array<{ x: number; z: number }>;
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
  onInspect?: (groupIndex: number) => void;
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

  const offsetX = safeW * 0.5;
  const offsetY = safeH * 0.5;
  const yaw = vp.cameraYawRad ?? 0;
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  const w = Math.abs(cos) * safeTW + Math.abs(sin) * safeTD;
  const h = Math.abs(sin) * safeTW + Math.abs(cos) * safeTD;
  const scale = Math.min(safeW / w, safeH / h) * (vp.zoom ?? 1);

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
    this.collapseToPlay();
    this.viewFootprint = null;
    this.selectedGroupIndex = null;
    this.followingGroupIndex = null;
    this.lastTapKey = '';
    this.stackCursor = 0;
  }

  syncSelection(index: number, following: number | null) {
    this.selectedGroupIndex = index >= 0 ? index : null;
    this.followingGroupIndex = following;
  }

  buildSnapshot(sim: BattleSimulation, visibleSide: 0 | 1 | 'all' = 'all', controlled: 0 | 1 | null = null): LiveMapSnapshot {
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
      if (sim.convoy) {
        const { corridor: c, evacLineZ } = sim.convoy.config;
        objectives.push(
          { kind: 'exit', label: 'Supply crossing', x:c.x,z:c.zMin,halfX:c.halfWidth,halfZ:1 },
          { kind: 'exit', label: 'Rear guard', x:c.x,z:c.zMax+31,halfX:c.halfWidth,halfZ:31 },
          { kind: 'exit', label: 'Evacuation line', x:0,z:evacLineZ,halfX:sim.terrain.halfW,halfZ:1 },
        );
        legend.push({symbol:'▭', label:'Rear guard position'}, {symbol:'┄', label:'Evacuation line'});
      } else if (m.spec.kind === 'withdraw') {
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
            label: m.current.score.supply
              ? SUPPLY_POSTS[idx].name + ' ' + SUPPLY_PHASES[m.current.score.supply.phase].weights[idx] / 10 + '/s'
              : z.ward ? `Ward ${idx + 1}` : `Objective ${idx + 1}`,
            x: z.x,
            z: z.z,
            radius: z.radius,
            contested: visibleSide === 'all' && z.inside[0] > 0 && z.inside[1] > 0,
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

    // Rival sightings need a dated report and an uncertainty marker, never
    // the live formation centroid. The perspective view owns those reports.
    const groups: LiveMapGroupMarker[] = [];
    let hasRally = false;
    for (const f of sim.formations) {
      if (visibleSide !== 'all' && f.armyId !== visibleSide) continue;
      if (f.aliveCount <= 0) continue;

      const g = m?.current.groups[f.index];
      const phase = g?.rally?.phase;
      const rallyPhase = phase && phase !== 'none' ? phase : f.isRouting ? 'retreating' : null;
      if (rallyPhase) hasRally = true;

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
        ...(rallyPhase ? { rallyPhase } : {}),
        // Never leak opposing-side order destinations in a restricted view
        ...(g && sim.tick > 0 && (controlled === null || controlled === f.armyId) ? m?.spec.traffic
          ? { goalX: f.movement.goalX, goalZ: f.movement.goalZ }
          : { goalX: g.goalX, goalZ: g.goalZ } : {}),
      });
    }

    if (hasRally) legend.push({ symbol: '↺', label: 'Falling back or regrouping' });
    if (groups.some((g) => g.goalX !== undefined))
      legend.push({ symbol: '+', label: 'Selected destination' });
    legend.push({ symbol: '▱', label: 'Formation and facing' });
    if (sim.tick > 0) legend.push({ symbol: '┄', label: 'Next waypoint' });
    if (objectives.some((o) => o.contested)) legend.push({ symbol: '◌', label: 'Both sides present' });
    if (visibleSide !== 'all') legend.push({ symbol:'?', label:'Reported contact · the dotted circle grows as the report ages and expires after six seconds.' });
    if (visibleSide === 'all' && this.viewFootprint) legend.push({ symbol: '⛶', label: 'Camera view at ground level' });

    return {
      tick: sim.tick,
      mode,
      objectives,
      groups,
      legend,
      viewFootprint: visibleSide === 'all' && this.viewFootprint ? { ...this.viewFootprint } : null,
      selectedGroupIndex: groups.some((g) => g.index === this.selectedGroupIndex)
        ? this.selectedGroupIndex
        : null,
      followingGroupIndex: groups.some((g) => g.index === this.followingGroupIndex)
        ? this.followingGroupIndex
        : null,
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

    const world = proj.screenToWorld(sx, sy);
    if (Math.abs(world.wx) > sim.terrain.halfW || Math.abs(world.wz) > sim.terrain.halfD)
      return { hit: false, stackSize: 0 };
    const hits: Array<{ g: LiveMapGroupMarker; dist: number }> = [];
    for (const g of snap.groups) {
      const p = proj.worldToScreen(g.x, g.z);
      const dist = Math.hypot(p.sx - sx, p.sy - sy);
      if (dist <= hitRadiusPx) hits.push({ g, dist });
    }
    if (!hits.length) {
      this.lastTapKey = '';
      this.followingGroupIndex = null;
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
    this.followingGroupIndex = null;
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
