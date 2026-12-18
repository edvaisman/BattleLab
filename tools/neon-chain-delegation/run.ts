/** Separate General directive effect from the legal menu available to a
 * commander across 32 frozen runs (17900000-17900003 x 4 boards x 2 seats vs
 * fair), with offline tacticsFor canonicalization and single-choice
 * interventions. */
import assert from 'node:assert/strict';
import { BattleSimulation } from '@battlelab/simulation-core';
import { loadGame } from '../../apps/web/src/battleSetup.js';
import { guided, guidedSHA } from '../command-chain/guided.js';
import type { Council } from '../../packages/simulation-core/src/v3/chain/review.js';
import { tacticsFor } from '../../packages/simulation-core/src/v3/chain/commander.js';
import type {
  Board,
  Directive,
  DirectivePlan,
  Formation,
  TacticPlan,
} from '../../packages/simulation-core/src/v3/chain/types.js';

export const SCENARIOS = [
  'v3_ridge',
  'v3_court',
  'neon_north_market_peer_40v40',
  'v3_district',
] as const;
export const SEEDS = [17900000, 17900001, 17900002, 17900003] as const;

export interface DutyStats {
  multiOptionReviews: number;
  singleOptionReviews: number;
  emptyCommandReviews: number;
  networkLogitChanges: number;
  networkMemoryChanges: number;
  networkChoiceFlips: number;
  maxAbsLogitDiff: number;
  maxAbsMemoryDiff: number;
  offlineMenuPhysicalChanges: number;
  offlineLabelOnlyChanges: number;
  chosenPhysicalUnavailableInNeutral: number;
}

export interface DelegationFlip {
  scenario: string;
  seed: number;
  seat: 0 | 1;
  tick: number;
  slot: number;
  duty: Directive;
  choices: number;
  actualIndex: number;
  neutralIndex: number;
  actualId: string;
  neutralId: string;
  actualGoal: string;
  neutralGoal: string;
  maxAbsLogitDiff: number;
  maxAbsMemoryDiff: number;
}

export interface OfflineSnapshot {
  tick: number;
  slot: number;
  duty: Directive;
  b: Board;
  units: Formation[];
  incoming: Set<number>;
  actualOptions: TacticPlan[];
  chosenIndex: number;
}

export interface InterventionResult {
  scenario: string;
  seed: number;
  seat: 0 | 1;
  tick: number;
  slot: number;
  duty: Directive;
  actualIndex: number;
  intervenedIndex: number;
  actualId: string;
  intervenedId: string;
  prefixDigestBase: string;
  prefixDigestAlt: string;
  prefixIdentical: boolean;
  changedRecipients: string[];
  firstMotionTick: number | null;
  firstMotionGroup: string | null;
  firstMotionDeltaM: number;
  baseWinner: number;
  altWinner: number;
  baseTick: number;
  altTick: number;
  baseScore: number[];
  altScore: number[];
  baseDigest: string;
  altDigest: string;
  digestChanged: boolean;
}

function emptyDutyStats(): DutyStats {
  return {
    multiOptionReviews: 0,
    singleOptionReviews: 0,
    emptyCommandReviews: 0,
    networkLogitChanges: 0,
    networkMemoryChanges: 0,
    networkChoiceFlips: 0,
    maxAbsLogitDiff: 0,
    maxAbsMemoryDiff: 0,
    offlineMenuPhysicalChanges: 0,
    offlineLabelOnlyChanges: 0,
    chosenPhysicalUnavailableInNeutral: 0,
  };
}

function makeGame(scenario: string, seed: number, seat: 0 | 1) {
  const game = loadGame(scenario)!;
  assert(game, `Missing scenario ${scenario}`);
  game.seed = seed;
  game.mission!.generals = seat === 0 ? ['command-rules', 'fair'] : ['fair', 'command-rules'];
  return game;
}

function scoreSnapshot(w: BattleSimulation): number[] {
  const sc = w.mission!.current.score;
  if (sc.controlTicks) return [...sc.controlTicks];
  return [
    w.formations.filter((f) => f.armyId === 0).reduce((a, f) => a + f.aliveCount, 0),
    w.formations.filter((f) => f.armyId === 1).reduce((a, f) => a + f.aliveCount, 0),
  ];
}

/** Canonicalize a TacticPlan strictly by its physical assignments (no labels). */
export function canonicalPhysicalPlan(plan: TacticPlan): string {
  return [...plan.orders]
    .sort((a, b) => a.groupIndex - b.groupIndex)
    .map((o) =>
      [
        o.groupIndex,
        o.task,
        o.partner,
        o.post,
        o.x.toFixed(3),
        o.z.toFixed(3),
        o.method ?? '',
        o.releaseReserve ? '1' : '0',
      ].join('/'),
    )
    .join('|');
}

function canonicalMenuPhysicalSet(plans: TacticPlan[]): string[] {
  return [...new Set(plans.map(canonicalPhysicalPlan))].sort();
}

function canonicalMenuLabels(plans: TacticPlan[]): string[] {
  return plans.map((p) => `${p.id}:${p.goal}`).sort();
}

export function scanGame(scenario: string, seed: number, seat: 0 | 1) {
  const policy = guided();
  const game = makeGame(scenario, seed, seat);
  const byDuty = new Map<Directive, DutyStats>();
  const getStats = (d: Directive) => {
    if (!byDuty.has(d)) byDuty.set(d, emptyDutyStats());
    return byDuty.get(d)!;
  };
  const flips: DelegationFlip[] = [];
  const offlineQueue: OfflineSnapshot[] = [];
  let currentIncoming = new Set<number>();
  let lastChain: unknown = null;
  let naturalNeutralChecks = 0;
  let naturalNeutralViolations = 0;

  const live: Council = {
    fingerprint: policy.fingerprint,
    pick(b, slot, duty, units, options, previous) {
      assert.equal(b.v.side, seat);
      const normal = policy.pick(b, slot, duty, units, options, previous);
      if (slot === -1) {
        const chosenDirective = options[normal.index] as DirectivePlan;
        currentIncoming = new Set(chosenDirective.transfers.map((t) => t.unit));
        return normal;
      }
      const neutral = policy.pick(b, slot, 'continue', units, options, previous);
      const maxLogit = Math.max(...normal.logits.map((v, i) => Math.abs(v - neutral.logits[i])));
      const maxMem =
        normal.memory && neutral.memory
          ? Math.max(...normal.memory.map((v, i) => Math.abs(v - neutral.memory![i])))
          : 0;
      const flipped = normal.index !== neutral.index;

      if (duty === 'continue') {
        naturalNeutralChecks++;
        if (maxLogit !== 0 || maxMem !== 0 || flipped) naturalNeutralViolations++;
      }

      const st = getStats(duty);
      st.multiOptionReviews++;
      if (maxLogit > 0) st.networkLogitChanges++;
      if (maxMem > 0) st.networkMemoryChanges++;
      if (flipped) st.networkChoiceFlips++;
      if (maxLogit > st.maxAbsLogitDiff) st.maxAbsLogitDiff = maxLogit;
      if (maxMem > st.maxAbsMemoryDiff) st.maxAbsMemoryDiff = maxMem;

      if (flipped) {
        flips.push({
          scenario,
          seed,
          seat,
          tick: b.v.tick,
          slot,
          duty,
          choices: options.length,
          actualIndex: normal.index,
          neutralIndex: neutral.index,
          actualId: options[normal.index].id,
          neutralId: options[neutral.index].id,
          actualGoal: options[normal.index].goal,
          neutralGoal: options[neutral.index].goal,
          maxAbsLogitDiff: maxLogit,
          maxAbsMemoryDiff: maxMem,
        });
      }

      // Queue inputs for separate offline tacticsFor menu comparison (never run in live play)
      offlineQueue.push({
        tick: b.v.tick,
        slot,
        duty,
        b,
        units: [...units],
        incoming: new Set(currentIncoming),
        actualOptions: options as TacticPlan[],
        chosenIndex: normal.index,
      });

      return normal;
    },
  };

  const w = new BattleSimulation(game, false, undefined, undefined, live);
  const s = w.mission!.current;
  const maxTicks = game.mission!.seconds * 20;
  while (w.winnerArmyId < 0 && w.tick < maxTicks) {
    w.step();
    const chain = s.generalDecision?.sides[seat]?.chain;
    if (chain && chain !== lastChain) {
      lastChain = chain;
      for (const c of chain.commanders) {
        const st = getStats(c.duty);
        if (c.members.length === 0) st.emptyCommandReviews++;
        if (c.choices === 1) st.singleOptionReviews++;
      }
    }
  }

  // Separate offline comparison: rebuild menus via tacticsFor under neutral duty
  for (const snap of offlineQueue) {
    const st = getStats(snap.duty);
    const neutralMenu = tacticsFor(snap.b, snap.slot, 'continue', snap.units, snap.incoming);
    const actualPhys = canonicalMenuPhysicalSet(snap.actualOptions);
    const neutralPhys = canonicalMenuPhysicalSet(neutralMenu);
    const physSame =
      actualPhys.length === neutralPhys.length && actualPhys.every((v, i) => v === neutralPhys[i]);
    if (!physSame) {
      st.offlineMenuPhysicalChanges++;
    } else {
      const actualLabels = canonicalMenuLabels(snap.actualOptions);
      const neutralLabels = canonicalMenuLabels(neutralMenu);
      const labelsSame =
        actualLabels.length === neutralLabels.length &&
        actualLabels.every((v, i) => v === neutralLabels[i]);
      if (!labelsSame) st.offlineLabelOnlyChanges++;
    }
    const chosenPhys = canonicalPhysicalPlan(snap.actualOptions[snap.chosenIndex]);
    if (!neutralPhys.includes(chosenPhys)) st.chosenPhysicalUnavailableInNeutral++;
  }

  return {
    scenario,
    seed,
    seat,
    tick: w.tick,
    winner: w.winnerArmyId,
    score: scoreSnapshot(w),
    digest: w.getStateDigest(),
    naturalNeutralChecks,
    naturalNeutralViolations,
    byDuty: Object.fromEntries([...byDuty.entries()]),
    flips,
  };
}

export function runIntervention(
  scenario: string,
  seed: number,
  seat: 0 | 1,
  targetTick: number,
  targetSlot: number,
  replacementIndex: number,
): InterventionResult {
  const policy = guided();

  function runWith(override: boolean) {
    const game = makeGame(scenario, seed, seat);
    let prefixDigest = '';
    let actualIndex = -1;
    let actualId = '';
    let intervenedId = '';
    let targetDuty: Directive = 'continue';
    let orderSnap: Map<string, string> = new Map();
    const posByTick = new Map<number, Array<{ id: string; x: number; z: number }>>();

    const council: Council = {
      fingerprint: policy.fingerprint,
      pick(b, slot, duty, units, options, previous) {
        const normal = policy.pick(b, slot, duty, units, options, previous);
        if (b.v.tick === targetTick && slot === targetSlot) {
          targetDuty = duty;
          actualIndex = normal.index;
          actualId = options[normal.index].id;
          const idx = override ? replacementIndex : normal.index;
          intervenedId = options[idx].id;
          // Keep normal.memory so only the single tactic index changes.
          return { index: idx, logits: normal.logits, memory: normal.memory };
        }
        return normal;
      },
    };

    const w = new BattleSimulation(game, false, undefined, undefined, council);
    const s = w.mission!.current;
    const maxTicks = game.mission!.seconds * 20;
    while (w.winnerArmyId < 0 && w.tick < maxTicks) {
      if (w.tick === targetTick - 1) prefixDigest = w.getStateDigest();
      w.step();
      if (w.tick === targetTick) {
        orderSnap = new Map(
          w.formations
            .filter((f) => f.armyId === seat)
            .map((f) => {
              const o = s.groups[f.index].field!.order;
              return [
                f.id,
                `${o.task}|${o.partner}|${o.method ?? ''}|${o.x.toFixed(1)},${o.z.toFixed(1)}|${o.issuer?.duty ?? ''}|${o.issuer?.tactic ?? ''}`,
              ];
            }),
        );
      }
      if (w.tick >= targetTick && w.tick <= targetTick + 400 && (w.tick - targetTick) % 5 === 0) {
        posByTick.set(
          w.tick,
          w.formations.map((f) => ({ id: f.id, x: f.centroidX, z: f.centroidZ })),
        );
      }
    }
    return {
      prefixDigest,
      actualIndex,
      actualId,
      intervenedId,
      targetDuty,
      orderSnap,
      posByTick,
      winner: w.winnerArmyId,
      tick: w.tick,
      score: scoreSnapshot(w),
      digest: w.getStateDigest(),
    };
  }

  const base = runWith(false);
  const alt = runWith(true);

  const changedRecipients: string[] = [];
  for (const [id, val] of base.orderSnap.entries()) {
    if (alt.orderSnap.get(id) !== val) changedRecipients.push(id);
  }

  let firstMotionTick: number | null = null;
  let firstMotionGroup: string | null = null;
  let firstMotionDeltaM = 0;
  for (const [t, bPos] of base.posByTick.entries()) {
    const aPos = alt.posByTick.get(t);
    if (!aPos) continue;
    let bestD = 0;
    let bestId: string | null = null;
    for (let k = 0; k < bPos.length; k++) {
      const d = Math.hypot(bPos[k].x - aPos[k].x, bPos[k].z - aPos[k].z);
      if (d > bestD) {
        bestD = d;
        bestId = bPos[k].id;
      }
    }
    if (bestD > 0.05) {
      firstMotionTick = t;
      firstMotionGroup = bestId;
      firstMotionDeltaM = Number(bestD.toFixed(3));
      break;
    }
  }

  return {
    scenario,
    seed,
    seat,
    tick: targetTick,
    slot: targetSlot,
    duty: base.targetDuty,
    actualIndex: base.actualIndex,
    intervenedIndex: replacementIndex,
    actualId: base.actualId,
    intervenedId: alt.intervenedId,
    prefixDigestBase: base.prefixDigest,
    prefixDigestAlt: alt.prefixDigest,
    prefixIdentical: base.prefixDigest === alt.prefixDigest && base.prefixDigest.length > 0,
    changedRecipients,
    firstMotionTick,
    firstMotionGroup,
    firstMotionDeltaM,
    baseWinner: base.winner,
    altWinner: alt.winner,
    baseTick: base.tick,
    altTick: alt.tick,
    baseScore: base.score,
    altScore: alt.score,
    baseDigest: base.digest,
    altDigest: alt.digest,
    digestChanged: base.digest !== alt.digest,
  };
}

function mergeDuty(dst: DutyStats, src: DutyStats) {
  dst.multiOptionReviews += src.multiOptionReviews;
  dst.singleOptionReviews += src.singleOptionReviews;
  dst.emptyCommandReviews += src.emptyCommandReviews;
  dst.networkLogitChanges += src.networkLogitChanges;
  dst.networkMemoryChanges += src.networkMemoryChanges;
  dst.networkChoiceFlips += src.networkChoiceFlips;
  dst.maxAbsLogitDiff = Math.max(dst.maxAbsLogitDiff, src.maxAbsLogitDiff);
  dst.maxAbsMemoryDiff = Math.max(dst.maxAbsMemoryDiff, src.maxAbsMemoryDiff);
  dst.offlineMenuPhysicalChanges += src.offlineMenuPhysicalChanges;
  dst.offlineLabelOnlyChanges += src.offlineLabelOnlyChanges;
  dst.chosenPhysicalUnavailableInNeutral += src.chosenPhysicalUnavailableInNeutral;
}

export function runAll() {
  const totalsByDuty = new Map<Directive, DutyStats>();
  const rows: Array<Omit<ReturnType<typeof scanGame>, 'flips'> & { flipCount: number }> = [];
  const allFlips: DelegationFlip[] = [];
  let naturalNeutralChecks = 0;
  let naturalNeutralViolations = 0;

  for (const scenario of SCENARIOS) {
    for (const seed of SEEDS) {
      for (const seat of [0, 1] as const) {
        const res = scanGame(scenario, seed, seat);
        naturalNeutralChecks += res.naturalNeutralChecks;
        naturalNeutralViolations += res.naturalNeutralViolations;
        for (const [d, st] of Object.entries(res.byDuty) as Array<[Directive, DutyStats]>) {
          if (!totalsByDuty.has(d)) totalsByDuty.set(d, emptyDutyStats());
          mergeDuty(totalsByDuty.get(d)!, st);
        }
        allFlips.push(...res.flips);
        const { flips, ...row } = res;
        rows.push({ ...row, flipCount: flips.length });
      }
    }
  }

  // Up to 8 illustrative interventions across distinct worlds/duties
  const chosen: DelegationFlip[] = [];
  const seen = new Set<string>();
  for (const f of allFlips) {
    const key = `${f.scenario}:${f.seed}:${f.seat}`;
    if (seen.has(key)) continue;
    seen.add(key);
    chosen.push(f);
    if (chosen.length >= 8) break;
  }
  const interventions = chosen.map((f) =>
    runIntervention(f.scenario, f.seed, f.seat, f.tick, f.slot, f.neutralIndex),
  );

  // Controls: duplicate check + neutral-to-neutral control
  const refRow = rows[0]!;
  const dup = scanGame(refRow.scenario, refRow.seed, refRow.seat);
  const neutralCtrl =
    chosen.length > 0
      ? runIntervention(
          chosen[0].scenario,
          chosen[0].seed,
          chosen[0].seat,
          chosen[0].tick,
          chosen[0].slot,
          chosen[0].actualIndex,
        )
      : runIntervention('v3_district', 17900000, 0, 20, 0, 0);

  return {
    weights: guidedSHA,
    games: rows.length,
    naturalNeutralChecks,
    naturalNeutralViolations,
    byDuty: Object.fromEntries([...totalsByDuty.entries()]),
    totalFlips: allFlips.length,
    flips: allFlips,
    interventions,
    controls: {
      duplicateCheck: {
        scenario: refRow.scenario,
        seed: refRow.seed,
        seat: refRow.seat,
        identical: dup.digest === refRow.digest,
        digest: dup.digest,
      },
      neutralToNeutral: {
        naturalNeutralChecks,
        naturalNeutralViolations,
        noopPrefixIdentical: neutralCtrl.prefixIdentical,
        noopDigestChanged: neutralCtrl.digestChanged,
      },
    },
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  console.log(JSON.stringify(runAll(), null, 2));
}
