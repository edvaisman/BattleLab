/** Build the side-by-side review from four actual games in the first training
 * round of #149 (99121759). Only this offline recorder can choose another
 * option. No information from its observer is ever fed back to a policy. */
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import {
  FIELD_RULES,
  isProfile,
  type ArmyId,
  type GeneralMode,
  validateScenario,
} from '@battlelab/scenario-schema';
import { BattleSimulation, digestState, LifecycleState, unpackLifecycle } from '@battlelab/simulation-core';
import { loadGame } from '../../apps/web/src/battleSetup.js';
import { missionLink, readLaunch } from '../../apps/web/src/missionLinks.js';
import { policyFor } from '../../packages/simulation-core/src/v3/chain/controller.js';
import { scripted, type Council } from '../../packages/simulation-core/src/v3/chain/review.js';
import examples from './examples.json';

const directory = process.argv[2];
assert(directory, 'Pass the output folder for the recordings');
mkdirSync(directory, { recursive: true });
const pair = policyFor('neural-v2');
const keys = ['ridge', 'return', 'valley', 'market'];
const sides = [0, 1] as const;
type Row = (typeof examples)[number];
type Branch = Row['branches'][number];
function scenario(row: Row) {
  const s = loadGame(row.id);
  assert(s?.mission?.engine === 'command-v1');
  s.seed = row.seed;
  const opponent: GeneralMode =
    row.rival === 'self' ? 'neural-v2' : isProfile(row.rival) ? row.rival : 'command-rules';
  assert(row.rival === 'self' || isProfile(row.rival));
  s.mission.generals = row.seat ? [opponent, 'neural-v2'] : ['neural-v2', opponent];
  if (row.field === 'original') assert.equal(s.mission.commandRules, undefined);
  else {
    assert.equal(row.field, FIELD_RULES);
    s.mission.commandRules = FIELD_RULES;
  }
  return s;
}

function dispatch(w: BattleSimulation, side: ArmyId) {
  const s = w.mission!.current,
    m = s.generalDecision!.sides[side],
    c = m.chain!;
  assert(m.vision === 'fair-reports' && !m.neuralFallback && m.lastReviewTick === w.tick);
  const work = m.recipients
    .filter((r) => r.accepted)
    .map((r) => {
      const j = r.groupIndex,
        g = s.groups[j],
        o = g.field!.order;
      assert(
        !g.lock &&
          w.formations[j].armyId === side &&
          g.assignedAt === w.tick &&
          o.issuer &&
          c.commanders[o.issuer.slot].members.includes(j),
      );
      return { j, post: r.post, task: r.task, x: g.goalX, z: g.goalZ, method: o.method, partner: o.partner };
    })
    .sort((a, b) => a.j - b.j);
  return {
    plan: m.planId,
    focus: c.focus,
    transfers: c.transfers,
    members: c.commanders.map((k) => k.members),
    work,
  };
}
function review(w: BattleSimulation) {
  return sides.map((side) => {
    const s = w.mission!.current,
      c = s.generalDecision!.sides[side].chain!;
    const a = dispatch(w, side);
    return {
      ...a,
      directive: c.directive,
      report: c.report,
      goal: c.goal,
      commanders: c.commanders.map((k) => ({ slot: k.slot, tactic: k.tactic, duty: k.duty, goal: k.goal })),
    };
  });
}
function geometry(w: BattleSimulation) {
  const { terrain: t } = w;
  const samples = 180,
    heights = [],
    cover = [];
  for (let i = 0; i < samples; i++)
    for (let j = 0; j < samples; j++) {
      const x = ((j + 0.5) / samples - 0.5) * t.width,
        z = ((i + 0.5) / samples - 0.5) * t.depth;
      heights.push(Math.round(t.getHeight(x, z) * 10));
      cover.push(Math.round(t.getForestCover(x, z) * 100));
    }
  return {
    samples,
    width: t.width,
    depth: t.depth,
    heights,
    cover,
    blocks: t.blocks,
    zones: w.mission!.current.score.zones.map(({ x, z, radius }) => ({ x, z, radius })),
    groups: w.formations.map((f) => ({
      name: f.name,
      id: f.id,
      side: f.armyId,
      unit: f.unitType,
      start: f.startAgentIdx,
      n: f.initialCount,
    })),
  };
}

// Withdrawals keep positive hit points. Formation summaries also lag the
// last casualty by up to one AI update. Read current game lifecycle flags.
const present = (w: BattleSimulation, i: number) =>
  unpackLifecycle(w.identityPacked[i]) <= LifecycleState.ROUTING;

// Actual positions for every soldier still on the field at each sample, rounded to 0.5 m.
// The first byte for an absent person is 255. Each coordinate is normally a
// signed delta biased by 127. 254 introduces an absolute little-endian int16.
function track(w: BattleSimulation) {
  const last = new Int16Array(w.agentCount * 2),
    bytes: number[] = [];
  function coord(j: number, v: number) {
    const value = Math.round(v * 2),
      delta = value - last[j];
    assert(Number.isFinite(value) && Math.abs(value) < 32768);
    if (delta >= -127 && delta <= 126) bytes.push(127 + delta);
    else bytes.push(254, value & 255, (value >> 8) & 255);
    last[j] = value;
  }
  function sample() {
    for (let i = 0; i < w.agentCount; i++) {
      if (!present(w, i)) bytes.push(255);
      else {
        coord(2 * i, w.kinematicsA[4 * i]);
        coord(2 * i + 1, w.kinematicsA[4 * i + 1]);
      }
    }
  }
  return { sample, encode: () => Buffer.from(bytes).toString('base64') };
}
function frame(w: BattleSimulation) {
  const s = w.mission!.current;
  return {
    tick: w.tick,
    points: s.score.controlTicks!.slice(),
    inside: s.score.inside.slice(),
    losses: w.getArmySummaries().map((a) => a.casualties),
    withdrawn: w.getArmySummaries().map((a) => a.withdrawn),
    groups: w.formations.map((f, j) => {
      const g = s.groups[j],
        a = g.field!;
      let x = 0,
        z = 0,
        n = 0;
      for (let i = f.startAgentIdx; i < f.startAgentIdx + f.initialCount; i++)
        if (present(w, i)) {
          x += w.kinematicsA[i * 4];
          z += w.kinematicsA[i * 4 + 1];
          n++;
        }
      return [
        Math.round((x * 10) / Math.max(1, n)) / 10,
        Math.round((z * 10) / Math.max(1, n)) / 10,
        n,
        a.inside,
        a.leg?.intent ?? 'wait',
        a.order.method ?? a.order.task,
        Math.round(g.goalX * 10) / 10,
        Math.round(g.goalZ * 10) / 10,
        g.tokens,
        a.order.tick,
      ] as const;
    }),
  };
}

type Moment = { tick: number; orders: ReturnType<typeof review> };
type Contact = { source: number; observed: number; received: number; engaged: boolean };
type Dispatch = Parameters<Council['pick']>[0]['v']['dispatches'][number];
type State = { points: number[]; inside: number[]; losses: number[]; coords: Float32Array };
type Reference = { states: State[]; reviews: Map<number, Moment> };
function trace(w: BattleSimulation, ids: number[]) {
  const s = w.mission!.current;
  const coords = new Float32Array(ids.length * 2);
  for (let j = 0; j < ids.length; j++) {
    const i = ids[j];
    if (present(w, i)) {
      coords[2 * j] = w.kinematicsA[4 * i];
      coords[2 * j + 1] = w.kinematicsA[4 * i + 1];
    } else coords[2 * j] = coords[2 * j + 1] = Infinity;
  }
  return {
    points: s.score.controlTicks!.slice(),
    inside: s.score.inside.slice(),
    losses: w.getArmySummaries().map((a) => a.casualties),
    coords,
  };
}
function run(row: Row, branch: Branch, ref: Reference, original: boolean) {
  const d = row.decision,
    seat = row.seat as ArmyId,
    enemy = 1 - seat,
    t = d.tick;
  const index = d.labels.indexOf(branch.label);
  const events: { [key: string]: number } = {};
  let applied = 0,
    contact: Contact | undefined,
    reports: Dispatch[] = [],
    members: number[] = [],
    ids: number[] = [];
  const policy: Council = {
    fingerprint: pair.fingerprint,
    pick(...args) {
      const [b, slot, duty, units, opts] = args;
      assert.equal(b.v.vision, 'fair-reports');
      const pick = (b.v.side === seat || row.rival === 'self' ? pair : scripted).pick(...args);
      if (b.v.side !== seat || slot !== d.slot || b.v.tick !== t) return pick;
      assert.equal(duty, d.duty);
      assert.deepEqual(
        opts.map((o) => o.id),
        d.labels,
      );
      assert.deepEqual(pick.logits, d.scores);
      assert.equal(pick.index, d.selected);
      contact = b.contact;
      members = units.map((u) => u.index);
      reports = b.v.dispatches.filter((r) => members.includes(r.source));
      assert(reports.every((r) => r.observed <= r.arrives && r.arrives <= t));
      applied++;
      return { ...pick, index };
    },
  };
  const reviews: Moment[] = [];
  const w = new BattleSimulation(scenario(row), false, undefined, undefined, policy, () => {
    const r = { tick: w.tick, orders: review(w) };
    reviews.push(r);
    if (w.tick === t) {
      const sidesAtIssue = sides.map((i) => dispatch(w, i)),
        own = sidesAtIssue[seat];
      assert.deepEqual(own.members[d.slot], members);
      assert.deepEqual(
        own.work.filter((a) => members.includes(a.j)),
        branch.orders,
      );
      assert.equal(
        digestState([sidesAtIssue[enemy], { ...own, work: own.work.filter((a) => !members.includes(a.j)) }]),
        row.others,
      );
      ids = members.flatMap((j) => {
        const f = w.formations[j];
        return Array.from({ length: f.initialCount }, (_, i) => i + f.startAgentIdx);
      });
    }
    if (original) ref.reviews.set(w.tick, r);
    else {
      const prev = ref.reviews.get(w.tick);
      if (!prev) return;
      for (const side of sides)
        if (JSON.stringify(prev.orders[side].work) !== JSON.stringify(r.orders[side].work)) {
          if (side === enemy) events.opponent ??= w.tick;
          else if (w.tick > t) events.follow ??= w.tick;
        }
    }
  });
  const frames: ReturnType<typeof frame>[] = [],
    body = track(w);
  const motion: number[][] = [];
  while (w.winnerArmyId < 0 && w.tick < w.mission!.spec.seconds * 20) {
    w.step();
    if (w.tick === t - 1) assert.equal(w.getStateDigest(), row.prefix);
    if (w.tick < t - 100) continue;
    if (w.tick >= t) {
      if (w.tick > t && w.tick < t + 100 && w.tick % 5 === 0)
        for (const j of members) {
          const f = w.formations[j];
          motion.push([w.tick, j, f.centroidX, f.centroidZ]);
        }
      const state = trace(w, ids);
      if (original) ref.states[w.tick] = state;
      else {
        const before = ref.states[w.tick];
        if (before) {
          for (const k of ['points', 'inside', 'losses'] as const)
            if (sides.some((side) => before[k][side] !== state[k][side])) events[k] ??= w.tick;
          if (!events.motion)
            for (let i = 0; i < state.coords.length; i++) {
              const a = before.coords[i],
                b = state.coords[i];
              if (a !== b && Number.isFinite(a) && Number.isFinite(b)) {
                events.motion = w.tick;
                events.person = ids[i >> 1];
                events.group = w.formations.findIndex(
                  (f) => f.startAgentIdx <= events.person && f.startAgentIdx + f.initialCount > events.person,
                );
                break;
              }
            }
        }
      }
    }
    // Add the measured individual and control events from #149's North
    // Market trace to both sides of that comparison.
    const market = row.seed === 9400024 && [1619, 1632, 1635, 1694, 1695, 1761].includes(w.tick);
    if (w.winnerArmyId >= 0 || w.tick % 20 === 0 || market) {
      frames.push(frame(w));
      body.sample();
    }
  }
  assert.equal(applied, 1);
  assert.equal(digestState(motion), branch.motion);
  assert.equal(w.tick, branch.ticks);
  assert.equal(w.winnerArmyId, branch.winner);
  assert.equal(w.getStateDigest(), branch.digest);
  assert.deepEqual(frames.at(-1)!.points, branch.points);
  assert.deepEqual(frames.at(-1)!.losses, branch.losses);
  return { contact, reports, frames, events, reviews, positions: body.encode() };
}
function write(file: string, v: unknown) {
  const bytes = gzipSync(Buffer.from(JSON.stringify(v)), { level: 9 });
  writeFileSync(join(directory, file + '.bin'), bytes);
  return bytes.length;
}

// The offline mixed matchup uses one callback for the whole simulation.
// The live engine labels the scripted opponent with its own controller ID.
// Compare a copy after accounting for this single piece of bookkeeping.
function checkLive(w: BattleSimulation, row: Row, expected: string) {
  if (row.rival === 'self') assert.equal(w.getStateDigest(), expected);
  else {
    const snapshot = w.captureSnapshot();
    const opponent = snapshot.mission!.generalDecision!.sides[1 - row.seat].chain!;
    assert.equal(opponent.fingerprint, scripted.fingerprint);
    opponent.fingerprint = pair.fingerprint;
    assert.equal(
      digestState({ scenario: w.scenario, maxHp: w.maxHp, snapshot, formations: w.formations }),
      expected,
      'A linked game changed beyond the expected opponent identifier',
    );
  }
}
async function record(row: Row, key: string) {
  const s = scenario(row);
  const url = new URL(await missionLink('https://example.org/', s));
  url.searchParams.set('view', 'map');
  url.searchParams.set('group', s.formations[row.branches[row.decision.selected].orders[0].j].id);
  const reopened = await readLaunch(url, true);
  assert(reopened);
  assert.deepEqual(validateScenario(reopened).value, validateScenario(s).value);
  // Observe both sides before local execution, which can end a link on
  // the very tick it was proposed. Leave the game policy unspecified.
  const live = new BattleSimulation(reopened, false, undefined, undefined, undefined, () => {
    const record = ref.reviews.get(live.tick);
    if (record) assert.deepEqual(review(live), record.orders);
  });
  const map = geometry(live);
  // Play the linked, unmodified player too. The offline callback never goes
  // into a link. Its observed orders must agree with those from ordinary play.
  const ref: Reference = { states: [], reviews: new Map() };
  const branches = row.branches
    .map((_, i) => i)
    .sort((a, b) => Number(b === row.decision.selected) - Number(a === row.decision.selected));
  const quick = process.argv.includes('--check-links');
  let base: ReturnType<typeof run> | undefined;
  for (const i of quick ? [] : branches) {
    const b = row.branches[i],
      data = run(row, b, ref, i === row.decision.selected);
    if (i === row.decision.selected) base = data;
    const size = write(key + '-' + b.label, data);
    console.log(
      key,
      b.label,
      b.digest,
      size,
      JSON.stringify({
        contact: data.contact,
        reports: data.reports.map((r) => [r.source, r.cause, r.observed, r.arrives]),
        events: data.events,
      }),
    );
  }
  const unmodified = track(live);
  let i = 0;
  while (live.winnerArmyId < 0 && live.tick < live.mission!.spec.seconds * 20) {
    live.step();
    if (live.tick === row.decision.tick - 1) checkLive(live, row, row.prefix);
    if (base && base.frames[i]?.tick === live.tick) {
      assert.deepEqual(frame(live), base.frames[i++]);
      unmodified.sample();
    }
  }
  checkLive(live, row, row.base.digest);
  if (base) {
    assert.equal(i, base.frames.length);
    assert(unmodified.encode() === base.positions, 'Different formations on the linked field');
  }
  assert.equal(live.tick, row.base.ticks);
  assert.equal(live.winnerArmyId, row.base.winner);
  assert.deepEqual(live.mission!.current.score.controlTicks, row.base.points);
  assert.deepEqual(
    live.getArmySummaries().map((a) => a.casualties),
    row.base.losses,
  );
  const liveDigest = live.getStateDigest();
  console.log(key, 'linked game verified', live.tick, liveDigest);
  if (!quick) write(key, { ...row, map, live: './' + url.search + url.hash, liveDigest });
}
for (const [i, r] of examples.entries()) await record(r, keys[i]);
