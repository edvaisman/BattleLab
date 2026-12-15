import { createHash } from 'node:crypto';
import { arena, type Recipe } from './arena.js';
import { BrowserArena } from './browser.js';
import { observeFrame, start, type Match, type Pose, type Signal, type State } from './policy.js';

export interface Frame {
  tick: number;
  positions: Pose[];
  animation: number[];
  joints: number[][];
  orders: string[];
  signal: Signal[];
  score: number[];
  present: number[];
  outcome: number;
  dim: number[];
  ward: number[];
}
const csv = (rows: string[]) => rows.join(' ');
const summary = (frame: Frame) =>
  [frame.tick, ...frame.score, ...frame.present, frame.outcome, ...frame.orders].join(' ');
function observe(game: Match, state: State, p: Pose[], animation: number[], joints: number[][] = []): Frame {
  if (
    p.length !== game.actors.length ||
    p.some(
      (u) =>
        ![u.x, u.z, u.fx, u.fz].every(Number.isInteger) ||
        Math.abs(u.x) > 1920 ||
        Math.abs(u.z) > 1920 ||
        Math.max(Math.abs(u.fx), Math.abs(u.fz)) > 100,
    )
  )
    throw Error('Invalid pose packet at step ' + (state.tick + 1));
  if (
    state.tick === -1 &&
    p.some((u, i) => Math.abs(u.x - game.actors[i].x) > 1 || Math.abs(u.z - game.actors[i].z) > 1)
  )
    throw Error('Changed initial placement');
  observeFrame(game, state, p);
  const dim: number[] = [],
    ward: number[] = [];
  state.players.forEach((a, i) => {
    if (a.dim > state.tick) dim.push(i);
    if (a.ward) ward.push(i);
  });
  return {
    tick: state.tick,
    positions: p,
    animation,
    joints,
    orders: state.intents.map((g) => [g.kind, g.x, g.z].join(',')),
    signal: state.events,
    score: state.score.slice(),
    present: state.presence.slice(),
    outcome: state.victor,
    dim,
    ward,
  };
}

export function browserMatch(input: Recipe) {
  const game = arena(input),
    sim = new BrowserArena(game),
    state = start(game);
  const frames: Frame[] = [];
  while (state.victor === -1) {
    frames.push(observe(game, state, sim.sample(), []));
    if (state.victor === -1) sim.advance(state.intents, state.tick);
  }
  return frames;
}

// Re-evaluate the actual native observations in TypeScript. Reject the entire
// run on missing samples, a mismatched decision, changed score or event order.
// Different engines may choose different paths; identical observations must
// yield identical rules. A failed native launch cannot turn into a draw.
export function auditNative(input: Recipe, lines: string[]) {
  const game = arena(input),
    state = start(game),
    frames: Frame[] = [];
  const segments = game.mode === 'open' ? 21 : game.mode === 'gate' ? 29 : 30;
  let i = 0;
  if (lines[i++] !== ['START', game.actors.length, segments, game.seed, game.mode].join(' '))
    throw Error('Wrong native fixture');
  while (state.victor < 0) {
    const t = state.tick + 1;
    const positions: Pose[] = [],
      animation: number[] = [],
      joints: number[][] = [];
    while (positions.length < game.actors.length) {
      const row = lines[i++] ?? '';
      const prefix = 'P ' + t + ' ' + positions.length + ' ';
      if (!row.startsWith(prefix)) throw Error('Missing position at ' + t + ' ' + positions.length);
      for (const v of row.slice(prefix.length).split(' ')) {
        if (!/^-?\d+(,-?\d+){8}$/.test(v)) throw Error('Malformed position packet');
        const split = v.split(',').map(Number);
        const [x, z, fx, fz, seen, pose] = split;
        if (
          split.length !== 9 ||
          split.slice(6).some((c) => !Number.isInteger(c) || Math.abs(c) > 100) ||
          !(seen === 0 || seen === 1) ||
          !Number.isInteger(pose) ||
          pose < 0 ||
          pose > 7
        )
          throw Error('Broken native sample or missing script ' + v);
        positions.push({ x, z, fx, fz, seen: !!seen });
        animation.push(pose);
        joints.push(split.slice(6));
      }
    }
    const events: string[] = [];
    while (lines[i]?.startsWith('E ' + t + ' ')) events.push(lines[i++].slice(('E ' + t + ' ').length));
    const frame = observe(game, state, positions, animation, joints);
    const expected = csv(frame.signal.map((e) => [e.kind, e.who, e.other].join(',')));
    if (csv(events) !== expected)
      throw Error('Events diverged at ' + t + '\n' + csv(events) + '\n' + expected);
    if (lines[i++] !== 'T ' + summary(frame))
      throw Error('Decision mismatch ' + lines[i - 1] + '\n' + summary(frame));
    frames.push(frame);
  }
  if (lines[i++] !== 'DONE ' + state.tick + ' ' + state.victor || i !== lines.length)
    throw Error('Missing or extra native result');
  return frames;
}

const dist = (p: Pose, x: number, z: number) => Math.hypot(p.x - x, p.z - z) / 10;
const inside = (p: Pose) => Math.abs(p.x) < 1000 && p.z < -200 && p.z > -1160;

export function measure(input: Recipe, frames: Frame[]) {
  const game = arena(input);
  const counts: Record<string, number> = {};
  const last = frames.at(-1)!;
  if (!last || last.outcome < 0 || last.tick !== frames.length - 1) throw Error('Truncated run');
  const entered = new Set<number>();
  const stuck: number[] = game.actors.map(() => 0);
  const stranded = new Set<number>();
  let split = 0,
    wall = 0,
    early = 0,
    first = -1,
    firstSeen = -1,
    late = 0;
  let swing = 0,
    recovered = 0,
    visible = 0;
  let walk = 0,
    ride = 0,
    standing = 0,
    shield = 0,
    glow = 0;
  const joints = { stride: 0, trot: 0, raised: 0, lowered: 0, gesture: 0 };
  for (const f of frames) {
    for (const e of f.signal) {
      counts[e.kind] = (counts[e.kind] ?? 0) + 1;
      if (e.kind === 'seen' && firstSeen === -1) firstSeen = e.tick;
    }
    for (const g of game.groups) {
      const pts = f.positions.slice(g.start, g.start + g.size);
      const x = pts.reduce((n, p) => n + p.x, 0) / g.size,
        z = pts.reduce((n, p) => n + p.z, 0) / g.size;
      if (pts.some((p) => dist(p, x, z) > 12)) split++;
    }
    f.positions.forEach((p, i) => {
      const a = game.actors[i];
      const before = frames[Math.max(0, f.tick - 1)].positions[i];
      if (p.seen) visible++;
      if (f.animation.length) {
        const pose = f.animation[i];
        const [stride, panel, arm] = f.joints[i];
        if (pose & 2 && panel > 85) joints.raised++;
        if (!(pose & 2) && panel < 60) joints.lowered++;
        if (pose & 4 && Math.abs(arm) > 85) joints.gesture++;
        if (pose & 1 && Math.abs(stride) > 25) {
          if (game.groups[a.group].role === 'guard') joints.stride++;
          else joints.trot++;
        }
        if (pose & 1) {
          if (game.groups[a.group].role === 'guard') walk++;
          else ride++;
        } else standing++;
        if (pose & 2) shield++;
        if (pose & 4) glow++;
      }
      if ((before.z < -180) !== (p.z < -180)) {
        const x = before.x + ((p.x - before.x) * (-180 - before.z)) / (p.z - before.z);
        if (f.tick <= game.unlock || (input.mode !== 'open' && Math.abs(x) > 120.5)) wall++;
      }
      if (f.tick <= game.unlock && (p.z < -180) !== (a.side === 1)) early++;
      if (a.side !== 0) return;
      if (inside(p)) {
        if (first < 0) first = f.tick;
        entered.add(i);
      }
      // Count a sustained stall only outside, with a live order across the
      // open front. Slow displacement is distinct from failing to arrive.
      const zGoal = Number(f.orders[a.group].split(',')[2]);
      if (
        f.tick > game.unlock &&
        p.z >= -180 &&
        zGoal < -200 &&
        dist(
          p,
          frames[Math.max(0, f.tick - 5)].positions[i].x,
          frames[Math.max(0, f.tick - 5)].positions[i].z,
        ) < 1
      ) {
        if (++stuck[i] >= 40) stranded.add(i);
      } else stuck[i] = 0;
    });
    if (f.tick === game.unlock + 100) late = 24 - entered.size;
  }
  // Physical recall and rejoining, not just two accepted commands. 1 game
  // unit of return travel, then 2 of progress towards the flag within 10 s.
  for (const g of game.groups)
    if (g.interrupted) {
      for (let i = g.start; i < g.start + g.size; i++) {
        const a = game.actors[i];
        const recalled = frames[35].positions[i];
        if (dist(frames[15].positions[i], a.x, a.z) - dist(recalled, a.x, a.z) >= 1) {
          swing++;
          if (dist(recalled, 0, -540) - dist(frames[85].positions[i], 0, -540) >= 2) recovered++;
        }
      }
    }
  return {
    ...input,
    tick: last.tick,
    winner: last.outcome,
    score: last.score,
    firstSeen,
    first,
    entered: entered.size,
    late: last.tick >= game.unlock + 100 ? late : null,
    early,
    wall,
    stalled: stranded.size,
    split,
    groupSamples: frames.length * game.groups.length,
    recalled: swing,
    recovered,
    visible,
    counts,
    animation: last.animation.length ? { walk, ride, standing, shield, glow, joints } : null,
    hash: createHash('sha256').update(JSON.stringify(frames)).digest('hex'),
  };
}
export type Measurement = ReturnType<typeof measure>;
