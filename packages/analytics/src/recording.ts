import {
  labels,
  intentLabel,
  currentWidth,
  withdrawalExits,
  resultText,
  controlPoints,
  type BattleSimulation,
  type Entry,
  type Intent,
} from '@battlelab/simulation-core';
import { MISSION_NAMES } from '@battlelab/scenario-schema';

export const MOTION_BYTES = 4 * 1024 * 1024,
  REVIEW_EVENTS = 2048;
export const GROUP_FIELDS = 18,
  CREW_FIELDS = 4;
const intents = Object.keys(labels) as Intent[];
const coord = (value: number) => Math.round(value * 16);
const permille = (value: number) => Math.round(value * 1000);
export function cadence(groups: number, crews: number, seconds: number) {
  const n = GROUP_FIELDS * groups + CREW_FIELDS * crews;
  // Reserve endpoint space. Use multiples of half a second to stay on the
  // ordinary telemetry clock. This affects only the observation stream.
  const limit = Math.max(3, Math.floor(MOTION_BYTES / (4 * n)));
  return Math.max(1, Math.ceil((seconds * 2) / (limit - 2))) * 10;
}

function observe(w: BattleSimulation) {
  const s = w.mission!.current,
    b = s.score;
  const buffer = new Int32Array(
    GROUP_FIELDS * w.formations.length + CREW_FIELDS * s.groups.reduce((a, g) => a + g.crews.length, 0),
  );
  let k = w.formations.length * GROUP_FIELDS;
  for (const f of w.formations) {
    const g = s.groups[f.index],
      r = f.movement;
    buffer.set(
      [
        coord(f.centroidX),
        coord(f.centroidZ),
        Math.round(f.facing * 10000),
        f.aliveCount,
        permille(f.cohesion),
        permille(f.avgStamina),
        g.tokens,
        intents.indexOf(g.intent),
        coord(r.goalX),
        coord(r.goalZ),
        coord(r.mismatch),
        g.preceding,
        permille(g.strain),
        g.stats.spent,
        r.withdrawn,
        g.contact?.seen ? g.contact.group : -1,
        Math.round(currentWidth(f) * r.breadth * r.scale * 16),
        Number(g.riding),
      ],
      f.index * GROUP_FIELDS,
    );
    for (const c of g.crews) {
      buffer.set(
        [
          coord(c.x),
          coord(c.z),
          Math.round(c.angle * 10000),
          c.active + (c.passenger >= 0 ? 8 : 0) + (c.stopped ? 16 : 0),
        ],
        k,
      );
      k += CREW_FIELDS;
    }
  }
  return {
    tick: w.tick,
    present: [...b.present],
    inside: [...b.inside],
    arrived: [...b.arrived],
    ...(w.mission!.spec.kind === 'withdraw' ? { withdrawn: [...b.withdrawn] } : {}),
    leader: b.leader,
    held: b.held,
    ...(b.controlTicks ? { points: controlPoints(b.controlTicks) } : {}),
    claims: [...b.claims],
    zoneLead: b.zones.map((z) => z.leader),
    ...(b.eligibleGroups
      ? { wards: b.zones.map((z) => ({ contested: z.ward!.groups.every(Boolean), held: z.ward!.held })) }
      : {}),
    open: w.terrain.fortifications.filter((g) => g.breached).map((g) => g.id),
    winner: b.winner,
    result: b.reason ? resultText[b.reason] : '',
    buffer,
  };
}
type Sample = ReturnType<typeof observe>;

export function scoreUnitFor(kind: string, scoring?: string): string {
  if (scoring === 'cumulative') return 'pts';
  if (kind === 'deathmatch') return 'active';
  if (kind === 'occupation') return 'wards';
  if (kind === 'plazas') return 'squares';
  if (kind === 'withdraw') return 'exited';
  if (kind === 'passage') return 'arrived';
  return 'inside';
}

/** An in-memory observation segment. No actor, checkpoint, engine, raw orders or
 * RNG state can be recovered from the recording. Only the worker writes here. */
export class Recorder {
  interval: number;
  private readonly initialInterval: number;
  private readonly samples: Sample[] = [];
  private readonly events: Entry[] = [];
  private droppedEvents = 0;
  private decimations = 0;
  private last: number;
  private readonly start: number;
  constructor(w: BattleSimulation) {
    if (!w.mission) throw Error('V3 only');
    this.start = w.tick;
    this.last = w.tick - 1;
    this.interval = cadence(
      w.formations.length,
      w.mission.current.groups.reduce((n, g) => n + g.crews.length, 0),
      w.mission.spec.seconds,
    );
    this.initialInterval = this.interval;
    this.capture(w);
  }
  capture(w: BattleSimulation) {
    if (w.tick <= this.last) return;
    this.last = w.tick;
    const s = w.mission!.current;
    const tail = s.entries;
    let i = tail.length;
    while (i > 0 && tail[i - 1].tick === w.tick) i--;
    for (; i < tail.length; i++) this.events.push({ ...tail[i] });
    if (this.events.length > REVIEW_EVENTS) {
      const overflow = this.events.length - REVIEW_EVENTS;
      this.droppedEvents += overflow;
      this.events.splice(0, overflow);
    }
    if ((w.tick - this.start) % this.interval !== 0) return;
    // No time limit in last-side-standing games. Keep the opening and a
    // uniform history inside the same motion budget, even after a long run.
    if (
      w.mission!.spec.kind === 'deathmatch' &&
      this.samples.length &&
      (this.samples.length + 2) * this.samples[0].buffer.byteLength > MOTION_BYTES
    ) {
      this.interval *= 2;
      this.decimations++;
      const count = Math.ceil(this.samples.length / 2);
      for (let j = 1; j < count; j++) this.samples[j] = this.samples[j * 2];
      this.samples.length = count;
    }
    if ((w.tick - this.start) % this.interval === 0) this.samples.push(observe(w));
  }
  truncate(tick: number) {
    if (tick < this.start || tick > this.last) throw RangeError('outside the recording');
    while (this.samples.length && this.samples.at(-1)!.tick > tick) this.samples.pop();
    while (this.events.length && this.events.at(-1)!.tick > tick) this.events.pop();
    this.last = tick;
  }
  export(w: BattleSimulation) {
    if (w.tick < this.start || w.tick > this.last) throw RangeError('outside the recording');
    const m = w.mission!,
      s = m.current,
      t = w.terrain;
    const frames = this.samples.filter((v) => v.tick <= w.tick);
    if (frames.at(-1)?.tick !== w.tick) frames.push(observe(w));
    const scoring = m.spec.scoring ?? (m.spec.kind === 'deathmatch' ? 'elimination' : 'objective');
    return {
      format: 'battlelab-observation-v1' as const,
      rate: 20,
      interval: this.interval,
      start: this.start,
      end: w.tick,
      name: w.scenario.name,
      seed: w.scenario.seed,
      policy: m.spec.policy,
      objective: MISSION_NAMES[m.spec.kind],
      kind: m.spec.kind,
      scoring,
      scoreUnit: scoreUnitFor(m.spec.kind, m.spec.scoring),
      sustain: m.spec.sustain,
      duration: m.spec.kind === 'deathmatch' ? w.tick / 20 : m.spec.seconds,
      roster: [...s.initial],
      armies: w.scenario.armies.map((a) => ({ name: a.name, color: a.primaryColor })),
      groups: w.formations.map((f) => ({
        id: f.id,
        name: f.name,
        side: f.armyId,
        initial: f.initialCount,
        crews: s.groups[f.index].crews.length,
        role: s.groups[f.index].profile.role,
      })),
      zones: m.spec.kind === 'withdraw' ? [] : s.score.zones.map(({ x, z, radius }) => ({ x, z, radius })),
      ...(m.spec.kind === 'withdraw' ? { exits: withdrawalExits(w) } : {}),
      walls: t.fortifications.map(({ x0, x1, z0, z1, id }) => ({ x0, x1, z0, z1, id })),
      blocks: t.blocks.map(({ x, z, halfX, halfZ }) => ({ x, z, halfX, halfZ })),
      width: t.width,
      depth: t.depth,
      river: t.hasRiver
        ? Array.from({ length: 97 }, (_, i) => {
            const x = ((i - 48) * t.halfW) / 48;
            return [x, t.getRiverCenterZ(x)];
          })
        : [],
      crossings: t.crossings.map(({ x, z, width }) => ({ x, z, width })),
      riverWidth: t.riverHalfWidth * 2,
      groupStride: GROUP_FIELDS,
      crewStride: CREW_FIELDS,
      intents: intents.map((k) => intentLabel(k, m.spec.kind === 'occupation', m.spec.kind === 'deathmatch')),
      provenance: {
        omittedBeforeStart: this.start > 0,
        droppedEvents: this.droppedEvents,
        decimations: this.decimations,
        initialInterval: this.initialInterval,
        eventLimit: REVIEW_EVENTS,
        motionByteLimit: MOTION_BYTES,
      },
      frames,
      events: this.events.filter((e) => e.tick <= w.tick),
    };
  }
}
export type Recording = ReturnType<Recorder['export']>;

function serializeObservation(r: Recording) {
  return JSON.stringify(r, (_k, v) => (v instanceof Int32Array ? Array.from(v) : v))
    .replaceAll('<', '\\u003c')
    .replaceAll('>', '\\u003e')
    .replaceAll('&', '\\u0026')
    .replaceAll('\u2028', '\\u2028')
    .replaceAll('\u2029', '\\u2029');
}

/** Insert inert data into a fixed viewer. Text from the scenario is never
 * markup or a string replacement pattern. The template must come from the build. */
export function reviewHTML(viewer: string, r: Recording) {
  const key = '__BATTLELAB_OBSERVATION_V1__';
  if (!viewer.includes(key)) throw Error('Review template missing its data slot');
  const data = serializeObservation(r);
  return viewer.replace(key, () => data);
}

/** Build the portable HTML artifact and report exact UTF-8 byte counts without
 * relying on Node-only or DOM globals. */
export function measureRecordingArtifact(viewer: string, r: Recording) {
  const key = '__BATTLELAB_OBSERVATION_V1__';
  if (!viewer.includes(key)) throw Error('Review template missing its data slot');
  const data = serializeObservation(r);
  const html = viewer.replace(key, () => data);
  const encoder = new TextEncoder();
  return {
    html,
    htmlBytes: encoder.encode(html).byteLength,
    jsonBytes: encoder.encode(data).byteLength,
    frameCount: r.frames.length,
    eventCount: r.events.length,
    interval: r.interval,
    start: r.start,
    end: r.end,
  };
}
