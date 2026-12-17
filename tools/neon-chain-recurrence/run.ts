/** Trace private General and commander memory influence across 32 frozen runs
 * (17800000-17800003 x 4 boards x 2 seats vs fair) with single-choice
 * interventions and causal controls. */
import assert from 'node:assert/strict';
import { BattleSimulation } from '@battlelab/simulation-core';
import { loadGame } from '../../apps/web/src/battleSetup.js';
import { guided, guidedSHA } from '../command-chain/guided.js';
import type { Council } from '../../packages/simulation-core/src/v3/chain/review.js';

import type { Assignment } from '../../packages/simulation-core/src/v3/fieldState.js';

export const SCENARIOS = [
  'neon_salt_plain_standard',
  'neon_lantern_relay',
  'v3_court',
  'v3_district',
] as const;
export const SEEDS = [17800000, 17800001, 17800002, 17800003] as const;

export interface RoleCounts {
  multiOptionInferences: number;
  emptyStarts: number;
  nonzeroStates: number;
  singleOptionSkips: number;
  outputShifts: number;
  decisionChanges: number;
  postRosterReviews: number;
  postRosterOutputShifts: number;
  postRosterDecisionChanges: number;
  maxAbsLogitShift: number;
}

export interface FlipCandidate {
  scenario: string;
  seed: number;
  seat: 0 | 1;
  tick: number;
  slot: number;
  role: 'general' | 'commander';
  duty: string;
  choices: number;
  normalIndex: number;
  freshIndex: number;
  normalGoal: string;
  freshGoal: string;
  maxAbsLogitShift: number;
  rosterChanged: boolean;
}

export interface InterventionResult {
  scenario: string;
  seed: number;
  seat: 0 | 1;
  tick: number;
  slot: number;
  role: 'general' | 'commander';
  normalIndex: number;
  intervenedIndex: number;
  normalGoal: string;
  intervenedGoal: string;
  prefixDigestBase: string;
  prefixDigestAlt: string;
  prefixIdentical: boolean;
  changedRecipients: string[];
  assignmentChanges: { id: string; physical: boolean; before: Assignment; after: Assignment }[];
  firstDifferentTick: number | null;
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
  playerVisible: boolean;
}

function emptyCounts(): RoleCounts {
  return {
    multiOptionInferences: 0,
    emptyStarts: 0,
    nonzeroStates: 0,
    singleOptionSkips: 0,
    outputShifts: 0,
    decisionChanges: 0,
    postRosterReviews: 0,
    postRosterOutputShifts: 0,
    postRosterDecisionChanges: 0,
    maxAbsLogitShift: 0,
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

export function scanGame(scenario: string, seed: number, seat: 0 | 1) {
  const policy = guided();
  const game = makeGame(scenario, seed, seat);
  const gen = emptyCounts();
  const cmd = emptyCounts();
  const flips: FlipCandidate[] = [];
  const lastRoster = new Map<number, string>();
  let lastChain: unknown = null;

  const live: Council = {
    fingerprint: policy.fingerprint,
    pick(b, slot, duty, units, options, previous) {
      assert.equal(b.v.side, seat);
      const normal = policy.pick(b, slot, duty, units, options, previous);
      const fresh = policy.pick(b, slot, duty, units, options, undefined);
      const empty = !previous || previous.length === 0;
      const nonzero = !!previous && previous.some((v) => v !== 0);
      const maxShift = Math.max(...normal.logits.map((v, k) => Math.abs(v - fresh.logits[k])));
      const shifted = maxShift > 0;
      const flipped = normal.index !== fresh.index;
      const curRoster = units.map((u) => u.index).join(',');
      const rosterChanged = lastRoster.has(slot) && lastRoster.get(slot) !== curRoster;
      lastRoster.set(slot, curRoster);

      const bucket = slot === -1 ? gen : cmd;
      bucket.multiOptionInferences++;
      if (empty) bucket.emptyStarts++;
      if (nonzero) bucket.nonzeroStates++;
      if (shifted) bucket.outputShifts++;
      if (flipped) bucket.decisionChanges++;
      if (maxShift > bucket.maxAbsLogitShift) bucket.maxAbsLogitShift = maxShift;
      if (rosterChanged) {
        bucket.postRosterReviews++;
        if (shifted) bucket.postRosterOutputShifts++;
        if (flipped) bucket.postRosterDecisionChanges++;
      }
      if (flipped) {
        flips.push({
          scenario,
          seed,
          seat,
          tick: b.v.tick,
          slot,
          role: slot === -1 ? 'general' : 'commander',
          duty,
          choices: options.length,
          normalIndex: normal.index,
          freshIndex: fresh.index,
          normalGoal: options[normal.index].goal,
          freshGoal: options[fresh.index].goal,
          maxAbsLogitShift: maxShift,
          rosterChanged,
        });
      }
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
      if (chain.choices === 1) gen.singleOptionSkips++;
      for (const c of chain.commanders) {
        if (c.choices === 1) cmd.singleOptionSkips++;
      }
    }
  }
  return {
    scenario,
    seed,
    seat,
    tick: w.tick,
    winner: w.winnerArmyId,
    score: scoreSnapshot(w),
    digest: w.getStateDigest(),
    general: gen,
    commander: cmd,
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
    let normalIndex = -1;
    let normalGoal = '';
    let intervenedGoal = '';
    let orderSnap = new Map<string, Assignment>();
    let interventions = 0;
    const posByTick = new Map<number, Array<{ id: string; x: number; z: number }>>();

    const council: Council = {
      fingerprint: policy.fingerprint,
      pick(b, slot, duty, units, options, previous) {
        const normal = policy.pick(b, slot, duty, units, options, previous);
        if (b.v.tick === targetTick && slot === targetSlot) {
          interventions++;
          assert(
            Number.isInteger(replacementIndex) && replacementIndex >= 0 && replacementIndex < options.length,
          );
          normalIndex = normal.index;
          normalGoal = options[normal.index].goal;
          const idx = override ? replacementIndex : normal.index;
          intervenedGoal = options[idx].goal;
          // Keep normal.memory so the divergence starts strictly from this single choice.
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
              return [f.id, structuredClone(o)];
            }),
        );
      }
      if (w.tick >= targetTick && w.tick <= targetTick + 400) {
        posByTick.set(
          w.tick,
          w.formations.map((f) => ({ id: f.id, x: f.centroidX, z: f.centroidZ })),
        );
      }
    }
    assert.equal(interventions, 1, 'the requested choice must have happened once');
    assert(w.winnerArmyId >= 0 && prefixDigest);
    return {
      prefixDigest,
      normalIndex,
      normalGoal,
      intervenedGoal,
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

  assert.equal(base.prefixDigest, alt.prefixDigest);
  assert.equal(base.normalIndex, alt.normalIndex);
  const assignmentChanges: InterventionResult['assignmentChanges'] = [];
  for (const [id, before] of base.orderSnap) {
    const after = alt.orderSnap.get(id)!;
    const physical =
      before.task !== after.task ||
      before.method !== after.method ||
      before.partner !== after.partner ||
      before.x !== after.x ||
      before.z !== after.z;
    if (
      physical ||
      before.issuer?.duty !== after.issuer?.duty ||
      before.issuer?.tactic !== after.issuer?.tactic
    )
      assignmentChanges.push({ id, physical, before, after });
  }
  const changedRecipients = assignmentChanges.map((x) => x.id);
  let firstDifferentTick: number | null = null;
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
    if (bestD > 0 && firstDifferentTick === null) firstDifferentTick = t;
    if (bestD > 0.05) {
      firstMotionTick = t;
      firstMotionGroup = bestId;
      firstMotionDeltaM = Number(bestD.toFixed(3));
      break;
    }
  }

  const digestChanged = base.digest !== alt.digest;
  const playerVisible =
    changedRecipients.length > 0 ||
    firstMotionTick !== null ||
    base.winner !== alt.winner ||
    base.score[0] !== alt.score[0] ||
    base.score[1] !== alt.score[1];

  return {
    scenario,
    seed,
    seat,
    tick: targetTick,
    slot: targetSlot,
    role: targetSlot === -1 ? 'general' : 'commander',
    normalIndex: base.normalIndex,
    intervenedIndex: replacementIndex,
    normalGoal: base.normalGoal,
    intervenedGoal: alt.intervenedGoal,
    prefixDigestBase: base.prefixDigest,
    prefixDigestAlt: alt.prefixDigest,
    prefixIdentical: base.prefixDigest === alt.prefixDigest && base.prefixDigest.length > 0,
    changedRecipients,
    assignmentChanges,
    firstDifferentTick,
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
    digestChanged,
    playerVisible,
  };
}

export interface SyntheticMemoryResult {
  slot: number;
  memoryWidth: number;
  maxAbsLogitShift: number;
  choiceFlipped: boolean;
}

export function syntheticMemoryControl(): SyntheticMemoryResult {
  const policy = guided();
  const game = makeGame('v3_district', 17800000, 0);
  let result: SyntheticMemoryResult | null = null;
  const probe: Council = {
    fingerprint: policy.fingerprint,
    pick(b, slot, duty, units, options, previous) {
      const normal = policy.pick(b, slot, duty, units, options, previous);
      if (!result && slot === -1 && options.length > 1) {
        const synthMem = new Array(normal.memory!.length).fill(3.0);
        const fresh = policy.pick(b, slot, duty, units, options, undefined);
        const boosted = policy.pick(b, slot, duty, units, options, synthMem);
        const maxShift = Math.max(...boosted.logits.map((v, k) => Math.abs(v - fresh.logits[k])));
        result = {
          slot,
          memoryWidth: synthMem.length,
          maxAbsLogitShift: maxShift,
          choiceFlipped: boosted.index !== fresh.index,
        };
      }
      return normal;
    },
  };
  const w = new BattleSimulation(game, false, undefined, undefined, probe);
  while (w.tick < 60 && !result) w.step();
  if (!result) throw new Error('Synthetic memory control did not execute');
  return result;
}

function addCounts(dst: RoleCounts, src: RoleCounts) {
  dst.multiOptionInferences += src.multiOptionInferences;
  dst.emptyStarts += src.emptyStarts;
  dst.nonzeroStates += src.nonzeroStates;
  dst.singleOptionSkips += src.singleOptionSkips;
  dst.outputShifts += src.outputShifts;
  dst.decisionChanges += src.decisionChanges;
  dst.postRosterReviews += src.postRosterReviews;
  dst.postRosterOutputShifts += src.postRosterOutputShifts;
  dst.postRosterDecisionChanges += src.postRosterDecisionChanges;
  dst.maxAbsLogitShift = Math.max(dst.maxAbsLogitShift, src.maxAbsLogitShift);
}

export function runAll() {
  const totalGeneral = emptyCounts();
  const totalCommander = emptyCounts();
  const rows: Array<Omit<ReturnType<typeof scanGame>, 'flips'> & { flipCount: number }> = [];
  const allFlips: FlipCandidate[] = [];

  for (const scenario of SCENARIOS) {
    for (const seed of SEEDS) {
      for (const seat of [0, 1] as const) {
        const res = scanGame(scenario, seed, seat);
        addCounts(totalGeneral, res.general);
        addCounts(totalCommander, res.commander);
        allFlips.push(...res.flips);
        const { flips, ...row } = res;
        rows.push({ ...row, flipCount: flips.length });
      }
    }
  }

  // Pick up to 8 diverse single-choice interventions (prioritize commander flips + distinct worlds)
  const chosen: FlipCandidate[] = [];
  const seenWorlds = new Set<string>();
  const ordered = [
    ...allFlips.filter((f) => f.role === 'commander'),
    ...allFlips.filter((f) => f.role === 'general'),
  ];
  for (const f of ordered) {
    const key = `${f.scenario}:${f.seed}:${f.seat}`;
    if (seenWorlds.has(key)) continue;
    seenWorlds.add(key);
    chosen.push(f);
    if (chosen.length >= 8) break;
  }

  const interventions = chosen.map((f) =>
    runIntervention(f.scenario, f.seed, f.seat, f.tick, f.slot, f.freshIndex),
  );

  for (const event of interventions) {
    const ordinary = rows.find(
      (r) => r.scenario === event.scenario && r.seat === event.seat && r.seed === event.seed,
    )!;
    assert.equal(event.baseDigest, ordinary.digest);
    assert.notEqual(event.normalIndex, event.intervenedIndex);
    assert(event.prefixIdentical);
  }

  // Controls
  const first = chosen[0]!;
  const noopControl = runIntervention(
    first.scenario,
    first.seed,
    first.seat,
    first.tick,
    first.slot,
    first.normalIndex,
  );
  const dupRun = scanGame(first.scenario, first.seed, first.seat);
  const origRow = rows.find(
    (r) => r.scenario === first.scenario && r.seed === first.seed && r.seat === first.seat,
  )!;
  const duplicateIdentical = dupRun.digest === origRow.digest;
  const syntheticControl = syntheticMemoryControl();
  // Unchanged example: a real decision where fresh.index === normal.index (e.g. tick 20 empty start)
  const unchangedExample = runIntervention('v3_district', 17800000, 0, 20, -1, 1);

  assert(
    duplicateIdentical &&
      noopControl.prefixIdentical &&
      !noopControl.digestChanged &&
      !noopControl.playerVisible,
  );
  assert(
    syntheticControl.choiceFlipped && unchangedExample.prefixIdentical && !unchangedExample.digestChanged,
  );
  return {
    weights: guidedSHA,
    games: rows.length,
    totals: { general: totalGeneral, commander: totalCommander },
    rows,
    flips: allFlips,
    interventions,
    controls: {
      noopSubstitution: {
        prefixIdentical: noopControl.prefixIdentical,
        digestChanged: noopControl.digestChanged,
        playerVisible: noopControl.playerVisible,
      },
      duplicateRecoveryFromStart: {
        scenario: first.scenario,
        seed: first.seed,
        seat: first.seat,
        identical: duplicateIdentical,
        digest: dupRun.digest,
      },
      syntheticKnownPositiveMemory: syntheticControl,
      unchangedExample: {
        scenario: unchangedExample.scenario,
        seed: unchangedExample.seed,
        seat: unchangedExample.seat,
        tick: unchangedExample.tick,
        slot: unchangedExample.slot,
        digestChanged: unchangedExample.digestChanged,
        playerVisible: unchangedExample.playerVisible,
      },
    },
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  console.log(JSON.stringify(runAll(), null, 2));
}
