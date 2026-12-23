import { Headquarters, drawReport } from './livemap/headquarters.js';
import { crossingMap } from './livemap/crossingMap.js';
import { SUPPLY_PHASES, type ScenarioV1 } from '@battlelab/scenario-schema';
import {
  LifecycleState,
  unpackArmyId,
  unpackLifecycle,
  type BattleSimulation,
} from '@battlelab/simulation-core';
import { SurfaceType } from '@battlelab/terrain';
import { Matrix4, type PerspectiveCamera } from 'three';
import {
  createLiveMapProjection,
  LiveMapController,
  LiveMapOverlay,
  type LiveMapHooks,
} from './livemap/index.js';
import { resizeTerrain } from './livemap/terrainPixels.js';
import { groundView } from './livemap/cameraView.js';

export class MinimapCanvas {
  /** Actual member markers in the current 2D projection, excluding group symbols. */
  drawnPeople = 0;
  private readonly ctx: CanvasRenderingContext2D;
  private terrain?: ImageData;
  private background?: ImageData;
  private readonly size = 256;
  private terrainKey = '';
  readonly liveMap: LiveMapController;
  private readonly overlay: LiveMapOverlay;
  private readonly matrix = new Matrix4();
  private lastSim: BattleSimulation | null = null;
  private wide = false;
  readonly hq = new Headquarters();
  private readonly span = document.getElementById('live-map-span');
  private guidedSupply(sim: BattleSimulation) {
    return this.hq.isGuided && !!sim.mission?.current.score.supply;
  }
  private guidedOrchard(sim: BattleSimulation) {
    return this.hq.isGuided && sim.scenario.id === 'neon_long_orchard_wooded';
  }
  private zoom(sim: BattleSimulation) {
    if (this.wide || !this.liveMap.isExpanded) return 1;
    // Fixed public field dimensions. Rendering, taps and drags use the
    // same scale. No formation positions influence the headquarters view.
    if (this.guidedOrchard(sim)) return Math.max(1, sim.terrain.width / 184);
    if (this.guidedSupply(sim)) return Math.max(1, sim.terrain.width / 424);
    return sim.convoy ? Math.min(1.78, sim.terrain.width / 432) : 1;
  }
  private updateSpan(sim: BattleSimulation) {
    if (!this.span) return;
    const supply = this.guidedSupply(sim);
    const orchard = this.guidedOrchard(sim);
    this.span.hidden = !sim.convoy && !supply && !orchard;
    const label = !this.wide ? 'Full field' : orchard ? 'Focus orchard' : supply ? 'Focus posts' : 'Focus river';
    if (this.span.textContent !== label) this.span.textContent = label;
  }
  private drag?: { id: number; x: number; y: number; moved: boolean };

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly hooks: LiveMapHooks,
  ) {
    this.ctx = canvas.getContext('2d')!;
    this.liveMap = new LiveMapController({
      ...hooks,
      onToggleExpanded: (flag) => {
        this.drag = undefined;
        this.overlay.expand(flag);
        hooks.onToggleExpanded?.(flag);
      },
    });
    this.overlay = new LiveMapOverlay(canvas, this.liveMap, hooks);
    if (this.span) this.span.onclick = () => {
      this.wide = !this.wide;
      if (this.lastSim) this.updateSpan(this.lastSim);
    };

    const handle = (event: PointerEvent, release: boolean) => {
      const sim = this.lastSim;
      const state = this.drag;
      if (!state || !sim || state.id !== event.pointerId) return;
      event.stopPropagation();
      const box = canvas.getBoundingClientRect();
      const vp = { width: box.width, height: box.height, dpr: devicePixelRatio, zoom: this.zoom(sim) };
      const x = event.clientX - box.left,
        y = event.clientY - box.top;
      if (release) this.drag = undefined;
      if (!box.width || !box.height) return;
      if (Math.hypot(state.x - event.clientX, state.y - event.clientY) > 5) state.moved = true;
      if (state.moved) {
        const { width, depth } = sim.terrain;
        const { wx, wz } = createLiveMapProjection(width, depth, vp).screenToWorld(x, y);
        if (Math.abs(wx) <= width / 2 && Math.abs(wz) <= depth / 2) hooks.onJumpCamera?.(wx, wz);
      } else if (release) {
        const out = this.liveMap.tapAtScreen(sim, vp, x, y, this.liveMap.isExpanded ? this.hq.side ?? 'all' : 'all', this.liveMap.isExpanded ? 16 : 8);
        this.overlay.announce(out.group, out.stackSize);
      }
    };
    canvas.onpointerdown = (e) => {
      e.stopPropagation();
      if (!e.isPrimary) {
        this.drag = undefined;
        return;
      }
      if (e.button !== 0) return;
      this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
      if (canvas.hasPointerCapture(e.pointerId) || !canvas.setPointerCapture) return;
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {
        this.drag = undefined;
      }
    };
    canvas.onpointermove = (e) => handle(e, false);
    canvas.onpointerup = (e) => handle(e, true);
    canvas.onpointercancel = canvas.onlostpointercapture = () => {
      this.drag = undefined;
    };
  }

  bakeTerrain(sim: BattleSimulation): void {
    if (sim !== this.lastSim) this.wide = false;
    this.lastSim = sim;
    this.hq.reset(sim);
    this.liveMap.resetViewState();
    document.getElementById('live-map-notice')!.textContent = '';
    this.drag = undefined;
    const t = sim.terrain;
    const key = JSON.stringify(t.config);
    if (this.terrainKey === key) return;
    const s = this.size;
    const img = this.ctx.createImageData(s, s);
    const data = img.data;

    for (let py = 0; py < s; py++) {
      const wz = (py / (s - 1) - 0.5) * t.depth;
      for (let px = 0; px < s; px++) {
        const wx = (px / (s - 1) - 0.5) * t.width;
        const h = t.getHeight(wx, wz);
        const surf = t.getSurfaceAt(wx, wz);
        const cover = t.getForestCover(wx, wz);
        const idx = (py * s + px) * 4;

        let r = 64;
        let g = 80;
        let b = 50;

        if (surf === SurfaceType.DEEP_WATER) {
          r = 35;
          g = 88;
          b = 115;
        } else if (surf === SurfaceType.SHALLOW_WATER) {
          r = 76;
          g = 112;
          b = 118;
        } else if (surf === SurfaceType.BRIDGE || surf === SurfaceType.ROAD) {
          r = 128;
          g = 114;
          b = 88;
        } else {
          const elev = Math.max(-10, Math.min(35, h * 2.2));
          r = 68 + elev - cover * 26;
          g = 86 + elev * 0.85 - cover * 16;
          b = 52 + elev * 0.6 - cover * 20;
        }

        data[idx] = Math.max(15, Math.min(240, r));
        data[idx + 1] = Math.max(15, Math.min(240, g));
        data[idx + 2] = Math.max(15, Math.min(240, b));
        data[idx + 3] = 255;
      }
    }
    this.terrain = img;
    this.background = undefined;
    this.terrainKey = key;
  }

  render(
    sim: BattleSimulation,
    scenario: ScenarioV1,
    camera: PerspectiveCamera,
    selected: number,
    following: number | null,
    controlled: 0 | 1 | null = null,
  ) {
    this.lastSim = sim;
    const { canvas, ctx: c, liveMap } = this;
    const t = sim.terrain;
    const w = canvas.clientWidth,
      h = canvas.clientHeight;
    if (!w || !h) return;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(w * dpr)) canvas.width = Math.round(w * dpr);
    if (canvas.height !== Math.round(h * dpr)) canvas.height = Math.round(h * dpr);
    c.setTransform(canvas.width / w, 0, 0, canvas.height / h, 0, 0);
    c.clearRect(0, 0, w, h);
    const {
      scale: s,
      offsetX,
      offsetY,
    } = createLiveMapProjection(t.width, t.depth, { width: w, height: h, dpr, zoom:this.zoom(sim) });
    this.updateSpan(sim);
    const X = (x: number) => offsetX + x * s,
      Z = (z: number) => offsetY + z * s;
    this.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    const level = t.getHeight(0, 0);
    const side = this.hq.update(sim, liveMap.isExpanded, controlled);
    const permitted = this.hq.select(sim, selected);
    if (selected !== permitted) {
      selected = permitted;
      if (selected >= 0) this.hooks.onSelectGroup?.(selected);
    }
    const report = this.hq.read(sim, selected);
    liveMap.syncSelection(selected, following);
    liveMap.setViewFootprint(side === null ? groundView(this.matrix.elements, t.halfW, t.halfD, level) : null);
    const snap = liveMap.buildSnapshot(sim, side ?? 'all', controlled);
    const large = snap.expanded;
    if (this.terrain) {
      // putImageData addresses backing pixels and ignores the CSS transform.
      const width = Math.max(1, Math.round((t.width * s * canvas.width) / w));
      const height = Math.max(1, Math.round((t.depth * s * canvas.height) / h));
      if (this.background?.width !== width || this.background.height !== height) {
        this.background = c.createImageData(width, height);
        resizeTerrain(this.terrain, this.background);
      }
      c.putImageData(
        this.background,
        Math.round((canvas.width - width) / 2),
        Math.round((canvas.height - height) / 2),
      );
    }
    c.save();
    c.beginPath();
    c.rect(X(-t.halfW), Z(-t.halfD), t.width * s, t.depth * s);
    c.clip();
    c.fillStyle = '#928878';
    for (const b of t.blocks)
      c.fillRect(X(b.x - b.halfX), Z(b.z - b.halfZ), 2 * b.halfX * s, 2 * b.halfZ * s);
    for (const wall of t.fortifications) {
      c.lineWidth = Math.max(1.7, s * wall.thickness);
      c.strokeStyle = wall.breached ? '#8c7968' : wall.isGate ? '#ffc768' : '#d5cfc2';
      c.beginPath();
      c.moveTo(X(wall.x0), Z(wall.z0));
      c.lineTo(X(wall.x1), Z(wall.z1));
      c.stroke();
    }
    const colors = scenario.armies.map((a) => a.primaryColor);
    crossingMap(c,sim,X,Z,large);
    const supply = sim.mission?.current.score.supply;
    if (large && supply) {
      c.save();
      c.setLineDash([5,4]);
      for (const side of [0,1]) {
        const depot = snap.objectives[3 + side];
        if (depot.leader !== side) continue;
        for (const front of snap.objectives.slice(0,3)) {
          if (front.leader !== side) continue;
          c.beginPath();
          c.moveTo(X(depot.x), Z(depot.z));
          c.lineTo(X(front.x), Z(front.z));
          c.strokeStyle = side ? '#9fceff' : '#ffb69c';
          c.lineWidth = 2;
          c.stroke();
        }
      }
      c.restore();
    }
    if (!sim.convoy) for (const o of snap.objectives) {
      c.beginPath();
      if (o.kind === 'zone') c.arc(X(o.x), Z(o.z), o.radius! * s, 0, 2 * Math.PI);
      else {
        const a = o.halfX ?? o.radius!,
          b = o.halfZ ?? o.radius!;
        c.rect(X(o.x - a), Z(o.z - b), a * 2 * s, b * 2 * s);
      }
      c.fillStyle = '#ffe07320';
      c.fill();
      c.strokeStyle = o.leader === 0 || o.leader === 1 ? colors[o.leader] : '#ffdc75';
      c.lineWidth = large ? 2.3 : 1.5;
      if (o.contested) c.setLineDash([4, 3]);
      c.stroke();
      c.setLineDash([]);
    }
    const region = snap.viewFootprint?.outline;
    if (region?.length && !(sim.convoy && large)) {
      c.beginPath();
      for (const p of region) c.lineTo(X(p.x), Z(p.z));
      c.closePath();
      c.fillStyle = '#ffe29516';
      c.fill();
      c.strokeStyle = '#f9f0ca';
      c.lineWidth = 1.1;
      c.stroke();
    }
    // Sample members for texture. Every group gets a marker independently.
    this.drawnPeople = 0;
    const stride = sim.agentCount > 4000 ? 3 : 1;
    for (let i = 0; i < sim.agentCount; i += stride) {
      const id = sim.identityPacked[i],
        life = unpackLifecycle(id);
      if (side !== null && unpackArmyId(id) !== side) continue;
      if (life > LifecycleState.ROUTING || sim.mission?.carried[i]) continue;
      c.fillStyle = life === LifecycleState.ROUTING ? '#f0c869' : colors[unpackArmyId(id)];
      const x = X(sim.kinematicsA[i * 4]), y = Z(sim.kinematicsA[i * 4 + 1]);
      if (x + 1 <= X(-t.halfW) || x - 1 >= X(t.halfW) || y + 1 <= Z(-t.halfD) || y - 1 >= Z(t.halfD))
        continue;
      if (x+1<0 || x-1>w || y+1<0 || y-1>h) continue;
      c.fillRect(x - 1, y - 1, 2, 2);
      this.drawnPeople++;
    }
    const numberGroups = large && this.guidedOrchard(sim) && !this.wide && side !== null;
    for (const g of snap.groups) {
      const x = X(g.x),
        z = Z(g.z),
        active = g.index === selected;
      const ink = colors[g.armyId];
      if (large) {
        c.save();
        c.translate(x, z);
        c.rotate(-g.facing);
        const fw = Math.max(10, g.width * s),
          fd = Math.max(9, g.depth * s);
        c.strokeStyle = active ? '#fff2c8' : ink;
        c.lineWidth = active ? 2 : 1;
        c.strokeRect(-fw / 2, -fd / 2, fw, fd);
        c.beginPath();
        c.moveTo(-3, fd / 2);
        c.lineTo(0, fd / 2 + 5);
        c.lineTo(3, fd / 2);
        c.stroke();
        c.restore();
      }
      if (active && large && g.goalX !== undefined && g.goalZ !== undefined) {
        const gx = X(g.goalX),
          gz = Z(g.goalZ);
        c.strokeStyle = '#ffe098';
        c.lineWidth = 2.5;
        c.beginPath();
        c.moveTo(gx - 6, gz);
        c.lineTo(gx + 6, gz);
        c.moveTo(gx, gz - 6);
        c.lineTo(gx, gz + 6);
        c.stroke();
      }
      const m = sim.formations[g.index].movement;
      if (active && sim.tick > 0 && m.speed > 0 && Math.hypot(m.nextX - g.x, m.nextZ - g.z) * s > 8) {
        // Connect only the next waypoint, never imply a route through a wall.
        c.strokeStyle = '#fff5d7';
        c.lineWidth = 1.5;
        c.beginPath();
        c.moveTo(x, z);
        c.lineTo(X(m.nextX), Z(m.nextZ));
        c.setLineDash([3, 2]);
        c.stroke();
        c.setLineDash([]);
      }
      const convoy = large && sim.convoy?.config;
      const cargo = convoy ? convoy.wagonGroupIds.indexOf(g.id) : -1;
      const guard = convoy && convoy.rearGuardGroupIds.includes(g.id);
      const marker = numberGroups && g.armyId === side ? /^[vm]_([1-4])$/.exec(g.id)?.[1] : undefined;
      const r = (cargo >= 0 || guard || marker ? 7.5 : large ? 5 : 2.2) + (active ? 1.3 : 0);
      c.beginPath();
      if (g.shapeToken === 'circle') c.arc(x, z, r, 0, 2 * Math.PI);
      else {
        c.moveTo(x, z - r);
        c.lineTo(x + r, z);
        c.lineTo(x, z + r);
        c.lineTo(x - r, z);
        c.closePath();
      }
      c.fillStyle = ink;
      c.fill();
      c.strokeStyle = active ? '#fff7c6' : '#141917';
      c.lineWidth = active ? 2 : 1;
      c.stroke();
      if (marker) {
        c.save();
        c.textBaseline = 'middle';
        c.textAlign = 'center';
        c.font = 'bold 11px system-ui';
        c.lineWidth = 2;
        c.strokeStyle = '#201709';
        c.strokeText(marker,x,z+.5);
        c.fillStyle = '#fffbe8';
        c.fillText(marker,x,z+.5);
        c.restore();
      }
      if (cargo >= 0 || guard) {
        c.save();
        c.lineWidth=active?2.5:1;
        c.strokeStyle=active?'#fff7c6':'#ffcf70';
        c.stroke();
        c.fillStyle='#fffbe8';
        c.textBaseline='middle';
        c.textAlign='center';
        c.font='bold 11px system-ui';
        c.fillText(guard?'G':String(cargo+1),x,z+0.5);
        c.restore();
      }
      if (large && g.rallyPhase) {
        c.font = 'bold 15px sans-serif';
        c.fillStyle = '#fff0ae';
        c.fillText('↺', x + 5, z - 5);
      }
    }
    const focused = this.guidedSupply(sim) && !this.wide;
    if (large && supply && Math.min(w,h) >= (focused ? 155 : 246)) {
      c.save();
      const largeLabels = s >= 0.62;
      c.font = 'bold ' + (largeLabels ? 12 : 10) + 'px system-ui';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      for (const [i,o] of snap.objectives.entries()) {
        const label = focused && !largeLabels
          ? ['West','Center','East','South','North'][i]
          : (largeLabels ? ['West','Center','East','South depot','North depot'] :
            ['W','C','E','South','North'])[i] + ' ' + SUPPLY_PHASES[supply.phase].weights[i] / 10;
        const x = X(o.x), z = i >= 3 ? Z(o.z + Math.sign(o.z)*(focused ? 48 : 121)) : Z(o.z - 56) - 5;
        const width = c.measureText(label).width + 7;
        if (i >= 3) {
          c.strokeStyle = '#f8e0a9';
          c.lineWidth = 1;
          c.beginPath(); c.moveTo(x, Z(o.z + Math.sign(o.z)*36)); c.lineTo(x,z); c.stroke();
        }
        c.fillStyle = '#101b20ed';
        c.fillRect(x - width/2,z - 9,width,18);
        c.fillStyle = '#ffedc3';
        c.fillText(label,x,z);
      }
      c.restore();
    }
    if (report) drawReport(c, report, X(report.x), Z(report.z), s);
    c.restore();
    if (large) this.overlay.render(snap);
  }
}
