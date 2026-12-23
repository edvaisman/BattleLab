/** Local vote under the same neural General against Fair. */
import assert from 'node:assert/strict';
import { BattleSimulation, controlPoints, digestState } from '@battlelab/simulation-core';
import type { ArmyId } from '@battlelab/scenario-schema';
import { loadGame } from '../../../apps/web/src/battleSetup.js';
import { policyFor } from '../../../packages/simulation-core/src/v3/chain/controller.js';
import { scripted, type Council } from '../../../packages/simulation-core/src/v3/chain/review.js';
import { History, difference, official, rounded, census } from './history.js';

export interface Small {
  map: 'neon_north_market_peer_40v40' | 'neon_salt_plain_standard';
  seed: number;
  seat: ArmyId;
}
const learned = policyFor('neural-v2');
assert.notEqual(learned, scripted);
type Arm = 'learned' | 'scripted' | 'once' | 'stock';

export function play(job: Small, branch: Arm) {
  const { map, seed, seat } = job;
  const setup = loadGame(map);
  assert(setup?.mission?.engine === 'command-v1' && !setup.mission.commandRules);
  const own = branch === 'stock' ? 'neural-v2' : 'command-rules';
  setup.mission.generals = seat ? ['fair', own] : [own, 'fair'];
  setup.seed = seed;
  const history = new History();
  const tacticsHist: Record<string, number> = {};
  type Case = {
    tick: number;
    slot: number;
    learnedTactic: string;
    scriptedTactic: string;
    learnedScore: number;
    scriptedScore: number;
    menuSize: number;
    memberIds: string[];
  };
  const first: { choice?: Case; input?: string; prefix?: ReturnType<History['sign']> } = {};
  const observer: Council = {
    fingerprint: 'offline-t3-small-' + (branch === 'once' ? 'learned' : branch),
    pick(...args) {
      const [b, slot, , units, options] = args;
      assert(b.v.side === seat && b.v.vision === 'fair-reports');
      if (slot < 0) return learned.pick(...args);
      let pick;
      if (branch === 'scripted') pick = scripted.pick(...args);
      else {
        pick = learned.pick(...args);
        if (!first.choice) {
          const other = scripted.pick(...args);
          if (other.index !== pick.index) {
            first.input = digestState([args, pick, other]);
            first.prefix = history.sign();
            first.choice = {
              tick: b.v.tick,
              slot,
              learnedTactic: options[pick.index].id,
              scriptedTactic: options[other.index].id,
              learnedScore: rounded(pick.logits[pick.index]),
              scriptedScore: rounded(other.logits[other.index]),
              menuSize: options.length,
              memberIds: units.map((u) => u.id),
            };
            if (branch === 'once') pick = { ...pick, index: other.index };
          }
        }
      }
      const key = options[pick.index].id;
      tacticsHist[key] = (tacticsHist[key] ?? 0) + 1;
      return pick;
    },
  };
  const w = new BattleSimulation(
    setup,
    false,
    undefined,
    undefined,
    branch === 'stock' ? undefined : observer,
  );
  const m = w.mission!.current;
  const count = {
    reviews: 0,
    generalChoices: 0,
    commanderChoices: 0,
    orders: 0,
    transfers: 0,
    reforms: 0,
    rallyStarts: 0,
    rallyCompletions: 0,
    sightReports: 0,
  };
  const rally = new Set<number>();
  while (w.winnerArmyId < 0 && w.tick < setup.mission.seconds * 20) {
    w.step();
    history.observe(w);
    if (w.tick % 100 === 20) {
      const r = m.generalDecision!.sides[seat],
        c = r.chain!;
      count.reviews++;
      count.generalChoices += Number(c.choices > 1);
      count.commanderChoices += c.commanders.filter((a) => a.choices > 1).length;
      count.orders += r.recipients.filter((a) => a.accepted).length;
      count.transfers += c.transfers.filter((a) => a.from >= 0).length;
      count.reforms = c.reformed;
      count.sightReports += Number(!!m.reports[seat]);
    }
    for (const f of w.formations)
      if (f.armyId === seat) {
        const active = (m.groups[f.index].rally?.phase ?? 'none') !== 'none';
        if (active) {
          if (!rally.has(f.index)) count.rallyStarts++;
          rally.add(f.index);
        } else if (rally.delete(f.index) && f.aliveCount > 0 && !f.isRouting) count.rallyCompletions++;
      }
  }
  const final = official(w, seat);
  const points = controlPoints(final.controlTicks);
  assert(count.orders === history.work[seat].length);
  const result = {
    ...final,
    branch,
    points,
    margin: points[seat] - points[1 - seat],
    ...count,
    tacticsHist,
    firstDivergence: first.choice ?? null,
  };
  return { history, first, result, receipt: history.sign(), census: census(w, seat) };
}

export function small(job: Small) {
  const a = play(job, 'learned'),
    b = play(job, 'scripted'),
    single = play(job, 'once'),
    stock = play(job, 'stock');
  assert.deepEqual(single.first, a.first);
  assert.deepEqual(stock.receipt, a.receipt);
  const { result: x } = a,
    { result: y } = b;
  for (const key of [
    'winner',
    'reason',
    'endTick',
    'controlTicks',
    'seatAlive',
    'oppAlive',
    'reviews',
    'orders',
  ] as const)
    assert.deepEqual(stock.result[key], x[key]);
  const once = difference(a.history, single.history, job.seat);
  if (a.first.choice) assert.equal(once.own, a.first.choice.tick);
  else assert.deepEqual(a.receipt, single.receipt);
  const submitted = {
    ...job,
    engine: 'command-v1',
    learned: x,
    scripted: y,
    deltaSeatWon: x.seatWon - y.seatWon,
    deltaMargin: x.margin - y.margin,
    deltaSeatCasualties: x.seatCasualties - y.seatCasualties,
    deltaOppCasualties: x.oppCasualties - y.oppCasualties,
    winnerReversal: x.winner !== y.winner,
  };
  return {
    submitted,
    stock: { ...stock.receipt, digest: stock.result.finalDigest },
    original: a.receipt,
    scripted: b.receipt,
    single: { ...single.receipt, result: single.result },
    first: { ...a.first, once, script: difference(a.history, b.history, job.seat) },
  };
}
