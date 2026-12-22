import assert from 'node:assert/strict';
import { FIELD_RULES, type ArmyId, type GeneralMode, isProfile } from '@battlelab/scenario-schema';
import { BattleSimulation, digestState } from '@battlelab/simulation-core';
import { loadGame } from '../../apps/web/src/battleSetup.js';
import { policyFor } from '../../packages/simulation-core/src/v3/chain/controller.js';
import { scripted, type Council } from '../../packages/simulation-core/src/v3/chain/review.js';
import { frozen, pins, titan } from './model.js';

export type Kind = 'released' | 'titan' | 'general' | 'commander' | 'mirror' | 'routed';
export interface Job {
  id: string;
  seed: number;
  seat: ArmyId;
  opponent: GeneralMode;
  team: Kind;
  wave?: 2;
  study?: true;
}
const released = policyFor('neural-v2'),
  first = titan();
let second: Council | undefined;
assert.notEqual(released, scripted);
export function setup(job: Job) {
  const s = loadGame(job.id);
  assert(s?.mission?.engine === 'command-v1' && Number.isSafeInteger(job.seed));
  assert(job.seat === 0 || job.seat === 1);
  assert(isProfile(job.opponent) || job.opponent === 'neural-v2');
  s.seed = job.seed;
  s.mission.commandRules = FIELD_RULES;
  assert.equal(FIELD_RULES, 'profiles-v8');
  s.mission.generals = job.seat ? [job.opponent, 'neural-v2'] : ['neural-v2', job.opponent];
  assert.equal(
    s.formations.reduce((n, g) => n + g.count, 0),
    3000,
  );
  return s;
}
function experimental(job: Job): Council | undefined {
  const { team, seat, opponent } = job;
  assert(['released', 'titan', 'mirror', 'general', 'commander', 'routed'].includes(team));
  if (job.wave !== undefined) assert(job.wave === 2 && !['released', 'routed'].includes(team));
  if (team === 'released') return;
  const wide = job.wave === 2 ? (second ??= titan(frozen('wave2'), pins.wave2)) : first;
  if (team === 'mirror') assert.equal(opponent, 'neural-v2');
  return {
    fingerprint: team === 'routed' ? released.fingerprint : wide.fingerprint + '/' + team,
    pick(...args) {
      const [b, slot] = args;
      const own = b.v.side === seat;
      assert(b.v.vision === 'fair-reports' && b.fieldRevision === FIELD_RULES);
      assert.equal(b.profile, own || opponent === 'neural-v2' ? 'balanced-v1' : opponent);
      if (!own && team !== 'mirror') return (opponent === 'neural-v2' ? released : scripted).pick(...args);
      const changed =
        team === 'titan' ||
        team === 'mirror' ||
        (team === 'general' && slot < 0) ||
        (team === 'commander' && slot >= 0);
      return (changed ? wide : released).pick(...args);
    },
  };
}
export function play(job: Job) {
  const policy = experimental(job);
  const counters = () => ({
    plans: {} as Record<string, number>,
    tactics: {} as Record<string, number>,
    accepted: 0,
    transfers: 0,
    reserve: 0,
    reviews: 0,
  });
  const counts = [counters(), counters()],
    logs: unknown[][] = [[], []];
  const follow = ([0, 1] as const).map(() => ({
    menus: {} as Record<string, number>,
    continued: {} as Record<string, number>,
    keptWithWork: 0,
    longest: 0,
    forced: 0,
  }));
  const streaks = [new Map<number, number>(), new Map<number, number>()];
  const w = new BattleSimulation(setup(job), false, undefined, undefined, policy, () => {
    const m = w.mission!.current;
    for (const s of [0, 1] as const) {
      const a = m.generalDecision!.sides[s],
        c = a.chain!,
        stats = counts[s];
      assert(!a.neuralFallback && a.vision === 'fair-reports' && a.lastReviewTick === w.tick);
      stats.reviews++;
      if (c.choices > 1) stats.plans[c.directive] = (stats.plans[c.directive] || 0) + 1;
      stats.reserve += c.transfers.filter((x) => x.from === -1).length;
      stats.transfers += c.transfers.filter((x) => x.from >= 0).length;
      for (const k of c.commanders)
        if (k.choices > 1) stats.tactics[k.tactic] = (stats.tactics[k.tactic] || 0) + 1;
      const work = a.recipients
        .filter((r) => r.accepted)
        .map((r) => {
          const g = m.groups[r.groupIndex],
            o = g.field!.order;
          assert(
            !g.lock &&
              g.assignedAt === w.tick &&
              o.issuer &&
              c.commanders[o.issuer.slot].members.includes(r.groupIndex),
          );
          return [r.groupIndex, g.goalX, g.goalZ, o.task, o.method, o.partner];
        });
      if (job.study) {
        const obs = follow[s],
          streak = streaks[s];
        for (const k of c.commanders) {
          const key = k.duty;
          const held = k.choices > 1 && k.tactic === 'continue';
          const n = held ? (streak.get(k.slot) ?? 0) + 1 : 0;
          streak.set(k.slot, n);
          obs.longest = Math.max(n, obs.longest);
          if (k.choices <= 1) {
            obs.forced++;
            continue;
          }
          obs.menus[key] = (obs.menus[key] ?? 0) + 1;
          if (held) {
            obs.continued[key] = (obs.continued[key] ?? 0) + 1;
            if (k.accepted > 0) obs.keptWithWork++;
          }
        }
      }
      stats.accepted += work.length;
      if (work.length) logs[s].push([w.tick, work]);
    }
  });
  const limit = w.mission!.spec.seconds * 20;
  while (w.tick < limit && w.winnerArmyId < 0) w.step();
  const result = w.mission!.current.score;
  assert(w.winnerArmyId >= 0 && result.reason);
  return {
    ...job,
    field: FIELD_RULES,
    winner: w.winnerArmyId,
    reason: result.reason,
    ticks: w.tick,
    control: result.controlTicks!,
    casualties: w.getArmySummaries().map((a) => a.casualties),
    present: result.present,
    orders: logs.map((log) => digestState(log)),
    counts,
    ...(job.study && { follow }),
    digest: w.getStateDigest(),
  };
}
