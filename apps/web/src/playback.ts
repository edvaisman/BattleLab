import {
  BattleSimulation,
  copyOrders,
  cloneV4MovementState,
  syncRiderFootprint,
  FIXED_DT,
  GRAVITY,
  MAX_PROJECTILES,
  LifecycleState,
  unpackLifecycle,
  type BattleEvent,
  type SimSnapshot,
} from '@battlelab/simulation-core';
import { PostControl, type CallCount } from './livemap/postControl.js';
import { BattleAnalytics, Recorder, type Recording, type TelemetrySample } from '@battlelab/analytics';
import type { DisplayMotion } from '@battlelab/renderer';
import type { Directive, Mission, ScenarioV1 } from '@battlelab/scenario-schema';
import type { Checkpoint } from './recovery.js';
import { MatchContinuityAdapter, type ArchivedBranch, type ContinuityUiState } from './continuity/index.js';

export interface BatchMember {
  groupId: string;
  receiptId: number;
}

export type CommandNotice =
  | { type: 'branch'; branch: ArchivedBranch }
  | { type: 'receipt'; id: number; tick: number; error?: string };

export type Action =
  | { type: 'play'; speed: number; stopBefore?: number }
  | { type: 'pause' | 'step' | 'recording' }
  | { type: 'order'; index: number; order: Directive }
  | { type: 'orders'; members: BatchMember[]; order: Directive; keepPlaying?: true }
  | { type: 'seek'; tick: number };
export type Command =
  | { type: 'init'; scenario: ScenarioV1; generation: number; budget: number; resume?: SimSnapshot }
  | { type: 'recycle'; buffer: ArrayBuffer }
  | { type: 'trails'; enabled: boolean }
  | { type: 'cover'; enabled: boolean }
  | { type: 'selection'; ui: ContinuityUiState }
  | (Action & { sequence: number });
export interface Frame {
  generation: number;
  sequence: number;
  serial: number;
  buffer: ArrayBuffer;
  tick: number;
  winner: number;
  rng: number;
  projectiles: number;
  trails?: boolean;
  coverTicks?: Int32Array;
  bytes: number;
  formation: SimSnapshot['formations'];
  mission?: SimSnapshot['mission'];
  convoy?: SimSnapshot['convoy'];
  traffic?: SimSnapshot['v4Movement'];
  tape?: Mission['orders'];
  orderAccepted?: boolean;
  reachedDecision?: boolean;
  /** Sent only with a complete Supply Lines result. */
  postControl?: Uint8Array;
  callCounts?: CallCount[];
  notices?: CommandNotice[];
  recording?: Recording;
  saved?: Checkpoint;
  orders?: SimSnapshot['orders'];
  walls: Float64Array;
  stats: BattleSimulation['historyStats'];
  events: BattleEvent[];
  samples: TelemetrySample[];
  stepMs: number;
  backlog: number;
  dropped: number;
  factor: number;
  sentAt: number;
}

// Wall seconds are accumulated in simulation time. Only excess above 250ms is dropped.
// One tick per turn keeps pause, reset and seek commands responsive under overload.
export class FixedClock {
  last = 0;
  speed = 0;
  debt = 0;
  dropped = 0;
  factor = 0;
  private elapsed = 0;
  private ticks = 0;
  set(now: number, speed: number) {
    this.last = now;
    this.speed = speed;
    this.debt = 0;
    this.elapsed = this.ticks = this.factor = 0;
  }
  advance(now: number) {
    const delta = Math.max(0, now - this.last) / 1000;
    this.last = now;
    if (!this.speed) return false;
    this.elapsed += delta;
    this.debt += delta * this.speed;
    if (this.debt > 0.25) {
      this.dropped += (this.debt - 0.25) / this.speed;
      this.debt = 0.25;
    }
    const step = this.debt + 1e-9 >= FIXED_DT;
    if (step) {
      this.debt = Math.max(0, this.debt - FIXED_DT);
      this.ticks++;
    }
    if (this.elapsed >= 0.5) {
      this.factor = (this.ticks * FIXED_DT) / this.elapsed;
      this.elapsed = this.ticks = 0;
    }
    return step;
  }
}

// Per soldier: world pose, clip/phase/fall, HP, stamina, identity and two packed counters.
// Only live projectile slots travel. Neither history nor solver buffers leave the owner.
const STRIDE = 11;
export function encode(sim: BattleSimulation, buffer: ArrayBuffer, elapsedTicks = 1, trails = false) {
  const f = new Float32Array(buffer),
    u = new Uint32Array(buffer);
  for (let i = 0, k = 0; i < sim.agentCount; i++, k += STRIDE) {
    const j = i * 4;
    f[k] = sim.kinematicsA[j];
    f[k + 1] = sim.kinematicsB[j];
    f[k + 2] = sim.kinematicsA[j + 1];
    f[k + 3] = sim.kinematicsB[j + 1];
    // V3 uses one byte for the integer clip, leaving 24 bits for the
    // current slot owner. No extra frame bytes or per-frame allocations.
    if (sim.mission) u[k + 4] = (sim.slotIndex[i] << 8) | sim.animLive[j];
    else f[k + 4] = sim.animLive[j];
    f[k + 5] = sim.animLive[j + 1];
    f[k + 6] = sim.animLive[j + 3];
    f[k + 7] = sim.hp[i];
    f[k + 8] = sim.stamina[i];
    u[k + 9] = sim.identityPacked[i];
    u[k + 10] = (sim.ammo[i] << 16) | sim.agentKills[i];
  }
  let offset = sim.agentCount * STRIDE;
  for (const data of [sim.projPos, sim.projPrev, sim.projVel]) {
    f.set(data.subarray(0, sim.projCount * 3), offset);
    offset += sim.projCount * 3;
  }
  // Projectiles occupy a compacted array. A slot may refer to a different
  // effect at the next publication. Reconstruct the start of this display
  // segment from the live effect's age and fixed-step history, never an old slot.
  if (elapsedTicks > 1) {
    const prev = sim.agentCount * STRIDE + sim.projCount * 3;
    for (let p = 0; p < sim.projCount; p++) {
      const ticks = Math.min(elapsedTicks, Math.round(sim.projMeta[4 * p] / FIXED_DT));
      if (ticks <= 1) continue;
      const k = p * 3;
      for (let j = k; j < k + 3; j++) f[prev + j] = sim.projPos[j] - ticks * FIXED_DT * sim.projVel[j];
      if (!sim.mission) f[prev + k + 1] -= (GRAVITY * FIXED_DT * FIXED_DT * ticks * (ticks - 1)) / 2;
    }
  }
  u.set(sim.projFlags.subarray(0, sim.projCount), offset);
  offset += sim.projCount;
  // Continuity relies on the age, duration and source of this specific
  // flight. A pooled array index can be reused between two display frames.
  if (trails) {
    for (let i = 0; i < sim.projCount; i++) {
      f[offset++] = sim.projMeta[4 * i];
      f[offset++] = sim.projMeta[4 * i + 1];
      f[offset++] = sim.projMeta[4 * i + 3];
    }
  }
  return offset * 4;
}

// Keep the hot typed-array loops separate. Combining pose decoding, roster
// counts and projectile tracks crashed WebKit 26 when a new local match
// followed setup. Preserve the order here so interpolation uses the prior pose.
function applyPoses(
  view: BattleSimulation,
  f: Float32Array,
  u: Uint32Array,
  dt: number,
  snap: boolean,
  motion: DisplayMotion | undefined,
  continuous: boolean,
) {
  for (let i = 0, k = 0; i < view.agentCount; i++, k += STRIDE) {
    const j = i * 4,
      a = view.kinematicsA,
      b = view.kinematicsB,
      p = view.prevPose;
    if (motion) {
      motion.previousHeight[i] = snap ? f[k + 1] : b[j];
      motion.previousFall[i] = snap ? f[k + 6] : view.animLive[j + 3];
      motion.previousBlend[i] = snap ? 0 : view.animLive[j + 2];
      if (!view.mission && motion.gestureStart) {
        if (!continuous) motion.gestureStart[i] = -Infinity;
        else if (view.ammo[i] > u[k + 10] >>> 16) motion.gestureStart[i] = view.time;
      }
    }
    p[j] = snap ? f[k] : a[j];
    p[j + 1] = snap ? f[k + 2] : a[j + 1];
    p[j + 2] = snap ? f[k + 3] : b[j + 1];
    a[j] = f[k];
    b[j] = f[k + 1];
    a[j + 1] = f[k + 2];
    b[j + 1] = f[k + 3];
    a[j + 2] = dt > 0 ? (a[j] - p[j]) / dt : 0;
    a[j + 3] = dt > 0 ? (a[j + 1] - p[j + 1]) / dt : 0;
    // Keep the preceding phase in the render view's spare lane. Correct the
    // simulation's wrap at 100 cycles before interpolating across LOD boundaries.
    const previous = view.animLive[j + 1];
    p[j + 3] = snap ? f[k + 5] : previous > f[k + 5] ? previous - Math.PI * 200 : previous;
    // The display copy has a spare rate lane. Use its integer part for the
    // preceding clip and half the remaining blend weight in its fraction.
    // Reset and seek always show the exact destination pose.
    const clip = view.mission ? u[k + 4] & 255 : f[k + 4];
    if (view.mission) view.slotIndex[i] = u[k + 4] >>> 8;
    const oldClip = view.animLive[j],
      blend = view.animLive[j + 2];
    const from = Math.floor(blend);
    view.animLive[j + 2] = snap
      ? 0
      : oldClip !== clip
        ? oldClip + 0.5
        : from + Math.max(0, blend - from - dt / 0.3);
    view.animLive[j] = clip;
    view.animLive[j + 1] = f[k + 5];
    view.animLive[j + 3] = f[k + 6];
    view.hp[i] = f[k + 7];
    view.stamina[i] = f[k + 8];
    view.identityPacked[i] = u[k + 9];
    view.ammo[i] = u[k + 10] >>> 16;
    view.agentKills[i] = u[k + 10] & 65535;
  }
}

function updateFormationCounts(view: BattleSimulation, frame: Frame, snap: boolean, motion?: DisplayMotion) {
  // Rendered counters follow the current tick even between 4 Hz decision updates.
  for (const form of view.formations) {
    const summary = frame.formation[form.index];
    let x = 0,
      z = 0;
    summary.aliveCount = summary.routingCount = 0;
    for (let i = form.startAgentIdx; i < form.startAgentIdx + form.initialCount; i++) {
      const state = unpackLifecycle(view.identityPacked[i]);
      if (state <= LifecycleState.ROUTING) {
        summary.aliveCount++;
        x += view.kinematicsA[i * 4];
        z += view.kinematicsA[i * 4 + 1];
      }
      if (state === LifecycleState.ROUTING) summary.routingCount++;
    }
    if (summary.aliveCount)
      motion?.record(form.index, x / summary.aliveCount, z / summary.aliveCount, summary.facing, snap);
  }
}

function applyProjectiles(view: BattleSimulation, frame: Frame, f: Float32Array, u: Uint32Array) {
  view.projCount = frame.projectiles;
  let offset = view.agentCount * STRIDE;
  for (const data of [view.projPos, view.projPrev, view.projVel]) {
    const end = offset + view.projCount * 3;
    data.set(f.subarray(offset, end));
    offset = end;
  }
  view.projFlags.set(u.subarray(offset, offset + view.projCount));
  if (frame.trails) {
    offset += view.projCount;
    for (let i = 0; i < view.projCount; i++) {
      view.projMeta[4 * i] = f[offset++];
      view.projMeta[4 * i + 1] = f[offset++];
      view.projMeta[4 * i + 3] = f[offset++];
    }
  }
}

export function applyFrame(
  view: BattleSimulation,
  frame: Frame,
  snap: boolean,
  motion?: DisplayMotion,
  continuous = !snap,
) {
  const f = new Float32Array(frame.buffer),
    u = new Uint32Array(frame.buffer);
  const dt = (frame.tick - view.tick) * FIXED_DT;
  if (motion) motion.fromTime = snap ? frame.tick * FIXED_DT : view.time;
  applyPoses(view, f, u, dt, snap, motion, continuous);
  updateFormationCounts(view, frame, snap, motion);
  applyProjectiles(view, frame, f, u);
  view.terrain.restoreFortificationHp(frame.walls);
  frame.formation.forEach((state, i) => Object.assign(view.formations[i], state));
  if (frame.orders) view.orders = copyOrders(frame.orders);
  if (view.mission && frame.mission && frame.tape) {
    if (motion?.crews?.length) {
      let i = 0;
      for (const g of (snap ? frame.mission : view.mission.current).groups)
        for (const c of g.crews) {
          const p = motion.crews[i++];
          p.x = c.x;
          p.z = c.z;
          p.angle = c.angle;
        }
    }
    // Footprints normally come from the initial setup. Riding can change
    // mid-game or across a rewind, without a new per-member frame field.
    for (const f of view.formations) {
      const group = frame.mission.groups[f.index];
      if (group.profile.rider && group.riding !== view.mission.current.groups[f.index].riding)
        syncRiderFootprint(view, f, group.riding);
    }
    view.mission.current = frame.mission;
    if (view.convoy && frame.convoy) view.convoy.current = frame.convoy;
    if (frame.traffic) view.v4Movement = frame.traffic;
    if (frame.coverTicks) view.mission.coverTicks.set(frame.coverTicks);
    else view.mission.coverTicks.fill(-1);
    view.mission.refreshSeats();
    view.mission.spec.orders = frame.tape;
  }
  view.tick = frame.tick;
  view.time = view.tick * FIXED_DT;
  view.winnerArmyId = frame.winner;
  view.rng.setState(frame.rng);
}

export class Playback {
  private sim!: BattleSimulation;
  private generation = 0;
  private sequence = 0;
  private serial = 0;
  private timer?: ReturnType<typeof setTimeout>;
  private clock = new FixedClock();
  private stopBefore?: number;
  private buffers: ArrayBuffer[] = [];
  private dirty = false;
  private stepMs = 0;
  private lastSend = -Infinity;
  private sentTick = 0;
  private lastSave = -Infinity;
  private saveSoon = false;
  private continuity = new MatchContinuityAdapter();
  private notices: CommandNotice[] = [];
  private orderAccepted?: boolean;
  private recorder?: Recorder;
  private postControl?: PostControl;
  private exportRequested = false;
  private trails = false;
  private cover = false;
  private readonly analytics = new BattleAnalytics();
  constructor(private send: (frame: Frame) => void) {}
  dispose() {
    clearTimeout(this.timer);
    this.clock.speed = 0;
  }
  command(cmd: Command) {
    if (cmd.type === 'selection') {
      this.continuity.setUiState(cmd.ui);
      return;
    }
    if (cmd.type === 'cover') {
      if (this.cover !== cmd.enabled) {
        this.cover = cmd.enabled;
        this.publish();
      }
      return;
    }
    if (cmd.type === 'trails') {
      if (this.trails !== cmd.enabled) {
        this.trails = cmd.enabled;
        this.publish();
      }
      return;
    }
    if (cmd.type === 'recycle') {
      this.buffers.push(cmd.buffer);
      if (this.dirty) this.publish();
      return;
    }
    if (cmd.type !== 'init' && cmd.sequence <= this.sequence) return;
    const continueSpeed = cmd.type === 'orders' && cmd.keepPlaying ? this.clock.speed : 0;
    this.dispose();
    this.orderAccepted = undefined;
    this.exportRequested = cmd.type === 'recording';
    if (cmd.type === 'init') {
      this.trails = this.cover = false;
      this.continuity = new MatchContinuityAdapter();
      this.notices.length = 0;
      this.generation = cmd.generation;
      this.sim = new BattleSimulation(cmd.scenario, true, cmd.budget);
      if (cmd.resume) this.sim.resumeMission(cmd.resume);
      this.postControl = this.sim.mission?.spec.supply && this.sim.tick === 0
        ? new PostControl(this.sim.mission.spec.seconds) : undefined;
      this.recorder = this.sim.mission ? new Recorder(this.sim) : undefined;
      this.sequence = this.serial = this.sentTick = 0;
      this.lastSave = performance.now();
      this.saveSoon = false;
      this.analytics.reset();
      const capacity = 4 * (this.sim.agentCount * STRIDE + MAX_PROJECTILES * 13);
      this.buffers = [new ArrayBuffer(capacity), new ArrayBuffer(capacity)];
      this.analytics.record(this.sim, true);
      this.publish();
      return;
    }
    this.sequence = cmd.sequence;
    const sim = this.sim;
    if (cmd.type === 'seek') {
      const { first, last } = sim.historyStats;
      const tick = Math.max(first, Math.min(last, cmd.tick));
      if (sim.mission) this.continuity.scrubToTick(sim, tick);
      else sim.seek(tick);
    }
    const prior = this.continuity.getArchivedBranches().at(-1);
    const review = sim.tick < sim.historyStats.last;
    let accepted = false;
    if (cmd.type === 'order' || cmd.type === 'orders') {
      // One message, one authoritative tick, FIFO outcomes. Never step in
      // between members of a batch, even in the synchronous fallback.
      const members = cmd.type === 'order'
        ? [{ groupId: sim.formations[cmd.index]?.id, receiptId: 0 }] : cmd.members;
      for (const { groupId, receiptId } of members) {
        const result = this.continuity.issueOrder(sim, groupId, cmd.order);
        accepted ||= result.ok;
        if (cmd.type === 'orders')
          this.notices.push({type:'receipt', id:receiptId, tick:sim.tick + 1, error:result.error});
      }
      if (cmd.type === 'order') this.orderAccepted = accepted;
    }
    const advancing = (cmd.type === 'step' || cmd.type === 'play') && sim.winnerArmyId < 0;
    if (review && advancing) {
      if (sim.mission) this.continuity.forkAtCurrentTick(sim);
      else sim.branchHere();
    }
    if (review && (advancing || accepted)) {
      const branch = this.continuity.getArchivedBranches().at(-1);
      if (branch && branch !== prior) this.notices.unshift({type:'branch',branch});
      this.recorder?.truncate(sim.tick);
      this.postControl?.truncate(sim.tick);
      this.analytics.truncateAfter(sim.time);
    }
    if (cmd.type === 'play') this.stopBefore = cmd.stopBefore;
    else if (!continueSpeed) this.stopBefore = undefined;
    if (advancing && cmd.type === 'step') this.step();
    if (cmd.type === 'pause' || accepted) this.saveSoon = true;
    const requestedSpeed = cmd.type === 'play' ? cmd.speed : continueSpeed;
    this.clock.set(performance.now(), sim.winnerArmyId < 0 ? requestedSpeed : 0);
    this.publish();
    if (this.clock.speed) this.schedule();
  }
  private step() {
    const start = performance.now();
    this.sim.step();
    this.recorder?.capture(this.sim);
    this.postControl?.capture(this.sim.tick, this.sim.mission!.current.score.zones);
    if (this.sim.mission?.current.reinforcements) this.postControl?.onCall(this.sim);
    this.stepMs = performance.now() - start;
    if (this.sim.tick % 10 === 0) this.analytics.record(this.sim, true);
    if (this.sim.winnerArmyId >= 0 || this.sim.tick === this.stopBefore) this.clock.speed = 0;
    this.dirty = true;
  }
  private schedule() {
    const delay =
      ((FIXED_DT - this.clock.debt) * 1000) / this.clock.speed - (performance.now() - this.clock.last);
    this.timer = setTimeout(
      () => {
        if (this.clock.advance(performance.now())) this.step();
        if (this.dirty && (!this.clock.speed || performance.now() - this.lastSend >= 30)) this.publish();
        if (this.clock.speed) this.schedule();
      },
      Math.max(0, delay),
    );
  }
  private publish() {
    const buffer = this.buffers.pop();
    if (!buffer) {
      this.dirty = true;
      return;
    }
    this.dirty = false;
    const sim = this.sim;
    const bytes = encode(sim, buffer, sim.tick - this.sentTick, this.trails);
    this.sentTick = sim.tick;
    this.lastSend = performance.now();
    let saved: Checkpoint | undefined;
    if (
      sim.mission &&
      sim.winnerArmyId < 0 &&
      sim.tick > 0 &&
      sim.tick === sim.historyStats.last &&
      (this.saveSoon || this.lastSend - this.lastSave >= 6000)
    ) {
      this.continuity.setUiState({ paused: !this.clock.speed });
      saved = this.continuity.capture(sim);
      this.lastSave = this.lastSend;
    }
    this.saveSoon = false;
    const recording = this.exportRequested ? this.recorder?.export(sim) : undefined;
    this.exportRequested = false;
    // Repeat a short tail so a pause or speed command cannot swallow a sample
    // from a superseded frame. The UI de-duplicates by authoritative tick.
    const samples = this.analytics.samples.slice();
    if (samples.length > 3) this.analytics.samples.splice(0, samples.length - 3);
    this.send({
      buffer,
      bytes,
      generation: this.generation,
      sequence: this.sequence,
      serial: ++this.serial,
      tick: sim.tick,
      winner: sim.winnerArmyId,
      ...(this.postControl && { callCounts: this.postControl.callCounts(sim.tick) }),
      ...(this.postControl && sim.winnerArmyId >= 0 && { postControl: this.postControl.complete(sim.tick) }),
      ...(sim.tick === this.stopBefore && {reachedDecision:true}),
      rng: sim.rng.getState(),
      projectiles: sim.projCount,
      trails: this.trails,
      ...(this.cover && sim.mission ? { coverTicks: sim.mission.coverTicks.slice() } : {}),
      stats: sim.historyStats,
      formation: sim.captureFormations(),
      orders: sim.scenario.commanders || sim.mission ? copyOrders(sim.orders) : undefined,
      mission: sim.mission?.snapshot(),
      ...(sim.convoy ? { convoy: sim.convoy.snapshot() } : {}),
      ...(sim.v4Movement?.config.enabled ? { traffic: cloneV4MovementState(sim.v4Movement) } : {}),
      tape: sim.mission && structuredClone(sim.mission.spec.orders),
      orderAccepted: this.orderAccepted,
      notices: this.notices.length ? this.notices.splice(0) : undefined,
      recording,
      saved,
      walls: sim.terrain.cloneFortificationHp(),
      events: sim.consumeEvents(),
      samples,
      stepMs: this.stepMs,
      backlog: this.clock.debt,
      dropped: this.clock.dropped,
      factor: this.clock.factor,
      sentAt: performance.timeOrigin + performance.now(),
    });
  }
}
