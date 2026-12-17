/** PR #126 diagnostic: matched-pair counterfactual comparing one legal
 * already-deployed General transfer (between two existing commands) against
 * keeping all commanders in place (`continue`), tracking coupled changes,
 * donor/recipient objectives, persistence, and final match outcomes. */
import assert from 'node:assert/strict';
import { BattleSimulation, controlPoints, digestState } from '@battlelab/simulation-core';
import type { ArmyId } from '@battlelab/scenario-schema';
import { loadGame } from '../../apps/web/src/battleSetup.js';
import { scripted, type Council } from '../../packages/simulation-core/src/v3/chain/review.js';

export const TRANSFER_BOARDS = [
  'neon_north_market_peer_40v40',
  'neon_salt_plain_standard',
  'neon_four_bells_standard',
  'v3_district',
] as const;

export const TRANSFER_SEEDS = [
  17300000, 17300001, 17300002, 17300003, 17300004, 17300005,
] as const;

export const TRANSFER_SIDES: readonly ArmyId[] = [0, 1];

export type TransferMode = 'matched' | 'null-continue';

export interface TransferSpec {
  unit: number;
  unitId: string;
  unitType: string;
  role: string;
  from: number;
  to: number;
}

export interface TransferPairResult {
  board: string;
  seed: number;
  side: ArmyId;
  mode: TransferMode;
  eligible: boolean;
  ineligibleReason?: string;
  completed: boolean;
  interventionTick?: number;
  naturalPickId?: string;
  transferPlanId?: string;
  continuePlanId?: string;
  transfers?: TransferSpec[];
  commonPrefixIdentical: boolean;
  coupledChanges?: {
    directiveChanged: boolean;
    transferDirective: string;
    continueDirective: string;
    focusChanged: boolean;
    transferFocus: number;
    continueFocus: number;
    changedRosterSlots: number[];
    changedTacticSlots: number[];
    changedAcceptedUnits: string[];
    isPureSingleUnitEffect: boolean;
  };
  firstMotionDivergence?: {
    tick: number;
    unitId: string;
    isMovedUnit: boolean;
    distMeters: number;
  } | null;
  movedUnitTracking?: {
    unitId: string;
    donorSlot: number;
    recipientSlot: number;
    donorPost: number;
    recipientPost: number;
    samePhysicalZone: boolean;
    persistenceTicks: number;
    persistenceOutcome: 'held-to-end' | 'recalled' | 'rerouted' | 'eliminated';
    reachedRecipientZone: boolean;
    firstRecipientArrivalTick: number | null;
    recipientInsideTicks: number;
    recipientScoringTicks: number;
  };
  objectiveEffects?: {
    donorHeldTicksTransfer: number;
    donorHeldTicksContinue: number;
    donorHeldTicksDelta: number;
    recipientHeldTicksTransfer: number;
    recipientHeldTicksContinue: number;
    recipientHeldTicksDelta: number;
  };
  transferArm: {
    winner: number;
    won: boolean;
    tick: number;
    ownPoints: number;
    enemyPoints: number;
    pointMargin: number;
    ownControlTicks: number;
    digest: string;
  };
  continueArm: {
    winner: number;
    won: boolean;
    tick: number;
    ownPoints: number;
    enemyPoints: number;
    pointMargin: number;
    ownControlTicks: number;
    digest: string;
  };
  deltas?: {
    winDelta: number;
    pointMarginDelta: number;
    ownControlTicksDelta: number;
    digestsIdentical: boolean;
  };
}

function setupSim(board: string, seed: number, side: ArmyId, policy: Council): BattleSimulation {
  const game = loadGame(board);
  assert(game, `Unknown board: ${board}`);
  game.seed = seed;
  game.mission!.generals = side === 0 ? ['command-rules', 'fair'] : ['fair', 'command-rules'];
  return new BattleSimulation(game, false, undefined, undefined, policy);
}

function chainOf(w: BattleSimulation, side: ArmyId) {
  return w.mission!.current.generalDecision!.sides[side].chain!;
}

function summarizeEnd(w: BattleSimulation, side: ArmyId) {
  const s = w.mission!.current;
  const enemy: ArmyId = side === 0 ? 1 : 0;
  const raw = s.score.controlTicks ?? [0, 0];
  const pts = s.score.controlTicks ? controlPoints(s.score.controlTicks) : [0, 0];
  return {
    winner: w.winnerArmyId,
    won: w.winnerArmyId === side,
    tick: w.tick,
    ownPoints: pts[side],
    enemyPoints: pts[enemy],
    pointMargin: pts[side] - pts[enemy],
    ownControlTicks: raw[side],
    digest: w.getStateDigest(),
  };
}

function getTransfers(opt: unknown): Array<{ unit: number; from: number; to: number }> {
  if (opt && typeof opt === 'object' && 'transfers' in opt && Array.isArray((opt as { transfers?: unknown }).transfers)) {
    return (opt as { transfers: Array<{ unit: number; from: number; to: number }> }).transfers;
  }
  return [];
}

function zonePostForSlot(w: BattleSimulation, slot: number): number {
  const zones = w.mission!.current.score.zones;
  return zones.length > 1 ? Math.min(slot, zones.length - 1) : 0;
}

export function runTransferPair(
  board: string,
  seed: number,
  side: ArmyId,
  opts: { mode?: TransferMode; maxTicks?: number } = {},
): TransferPairResult {
  const mode: TransferMode = opts.mode ?? 'matched';

  let triggeredA = false;
  let triggeredB = false;
  let naturalPickId = '';
  let transferPlanId = '';
  let continuePlanId = '';
  let rawTransfers: Array<{ unit: number; from: number; to: number }> = [];

  const makeCouncil = (arm: 'transfer' | 'continue'): Council => ({
    fingerprint: scripted.fingerprint,
    pick(b, slot, duty, units, options, memory) {
      const normal = scripted.pick(b, slot, duty, units, options, memory);
      const already = arm === 'transfer' ? triggeredA : triggeredB;
      if (already || slot !== -1 || b.v.side !== side || b.v.tick <= 20) return normal;

      // Keep-in-place option: prefer 'continue' with 0 transfers, else any 0-transfer option
      let keepIdx = options.findIndex((o) => o.id === 'continue' && getTransfers(o).length === 0);
      if (keepIdx < 0) keepIdx = options.findIndex((o) => getTransfers(o).length === 0);

      // Already-deployed transfer between two existing commands (exclude held reserves from=-1 and unavailable releases from=-2)
      // Prefer a single-unit transfer ('reinforce') over 2-unit 'regroup'
      const deployedTransferIndices = options
        .map((o, i) => ({ o, i, tr: getTransfers(o) }))
        .filter(
          ({ tr }) =>
            tr.length > 0 && tr.every((t) => t.from >= 0 && t.to >= 0 && t.from !== t.to),
        )
        .sort((a, c) => a.tr.length - c.tr.length);

      if (keepIdx < 0 || deployedTransferIndices.length === 0) return normal;

      const trChoice = deployedTransferIndices[0];
      if (arm === 'transfer') {
        triggeredA = true;
        naturalPickId = options[normal.index].id;
        transferPlanId = trChoice.o.id;
        continuePlanId = options[keepIdx].id;
        rawTransfers = trChoice.tr.map((t) => ({ unit: t.unit, from: t.from, to: t.to }));
      } else {
        triggeredB = true;
      }

      const chosenIdx = mode === 'null-continue' ? keepIdx : arm === 'transfer' ? trChoice.i : keepIdx;
      return { ...normal, index: chosenIdx };
    },
  });

  const simT = setupSim(board, seed, side, makeCouncil('transfer'));
  const simC = setupSim(board, seed, side, makeCouncil('continue'));
  const fullLimit = simT.mission!.spec.seconds * 20;
  const limit = opts.maxTicks !== undefined ? Math.min(opts.maxTicks, fullLimit) : fullLimit;

  let commonPrefixIdentical = true;

  while (!triggeredA && simT.winnerArmyId < 0 && simT.tick < limit) {
    if (simT.tick % 100 === 19) {
      if (simT.getStateDigest() !== simC.getStateDigest()) commonPrefixIdentical = false;
    }
    simT.step();
    simC.step();
  }

  if (!triggeredA) {
    assert.equal(triggeredB, false, 'Continue arm triggered without transfer arm');
    assert.equal(simT.getStateDigest(), simC.getStateDigest(), 'Ineligible arms diverged');
    return {
      board,
      seed,
      side,
      mode,
      eligible: false,
      ineligibleReason: 'no-post-opening-deployed-unit-transfer-offered',
      completed: simT.winnerArmyId >= 0,
      commonPrefixIdentical,
      transferArm: summarizeEnd(simT, side),
      continueArm: summarizeEnd(simC, side),
    };
  }

  assert.equal(triggeredB, true, 'Continue arm did not trigger on same review');
  const interventionTick = simT.tick;

  const chT = chainOf(simT, side);
  const chC = chainOf(simC, side);
  const transfers: TransferSpec[] = rawTransfers.map((t) => ({
    unit: t.unit,
    unitId: simT.formations[t.unit].id,
    unitType: simT.formations[t.unit].unitType,
    role: simT.mission!.current.groups[t.unit].profile.role,
    from: t.from,
    to: t.to,
  }));

  const changedRosterSlots: number[] = [];
  const changedTacticSlots: number[] = [];
  for (let k = 0; k < chT.commanders.length; k++) {
    if (digestState(chT.commanders[k].members) !== digestState(chC.commanders[k].members)) {
      changedRosterSlots.push(k);
    }
    if (chT.commanders[k].tactic !== chC.commanders[k].tactic) {
      changedTacticSlots.push(k);
    }
  }

  const accT = new Map(
    simT.mission!.current.generalDecision!.sides[side].recipients
      .filter((r) => r.accepted)
      .map((r) => [
        r.groupId,
        JSON.stringify([
          r.task,
          r.post,
          simT.mission!.current.groups[r.groupIndex].field!.order.method ?? null,
          simT.mission!.current.groups[r.groupIndex].goalX.toFixed(1),
          simT.mission!.current.groups[r.groupIndex].goalZ.toFixed(1),
        ]),
      ]),
  );
  const accC = new Map(
    simC.mission!.current.generalDecision!.sides[side].recipients
      .filter((r) => r.accepted)
      .map((r) => [
        r.groupId,
        JSON.stringify([
          r.task,
          r.post,
          simC.mission!.current.groups[r.groupIndex].field!.order.method ?? null,
          simC.mission!.current.groups[r.groupIndex].goalX.toFixed(1),
          simC.mission!.current.groups[r.groupIndex].goalZ.toFixed(1),
        ]),
      ]),
  );
  const allUnitIds = Array.from(new Set([...accT.keys(), ...accC.keys()]));
  const changedAcceptedUnits = allUnitIds.filter((id) => accT.get(id) !== accC.get(id));

  const directiveChanged = chT.directive !== chC.directive;
  const focusChanged = chT.focus !== chC.focus;
  const isPureSingleUnitEffect =
    transfers.length === 1 &&
    changedAcceptedUnits.length <= 1 &&
    changedTacticSlots.length === 0;

  // Track primary moved unit and donor/recipient zones forward
  const primary = transfers[0];
  const donorPost = zonePostForSlot(simT, primary.from);
  const recipientPost = zonePostForSlot(simT, primary.to);
  const samePhysicalZone = donorPost === recipientPost;

  let firstMotionDivergence: TransferPairResult['firstMotionDivergence'] = null;
  let persistenceTicks = 0;
  let persistenceEnded = false;
  let persistenceOutcome: 'held-to-end' | 'recalled' | 'rerouted' | 'eliminated' = 'held-to-end';
  let firstRecipientArrivalTick: number | null = null;
  let recipientInsideTicks = 0;
  let recipientScoringTicks = 0;
  let donorHeldTicksTransfer = 0;
  let donorHeldTicksContinue = 0;
  let recipientHeldTicksTransfer = 0;
  let recipientHeldTicksContinue = 0;

  const trackStep = () => {
    const curT = simT.mission!.current;
    const curC = simC.mission!.current;

    if (curT.score.zones[donorPost]?.leader === side) donorHeldTicksTransfer++;
    if (curC.score.zones[donorPost]?.leader === side) donorHeldTicksContinue++;
    if (curT.score.zones[recipientPost]?.leader === side) recipientHeldTicksTransfer++;
    if (curC.score.zones[recipientPost]?.leader === side) recipientHeldTicksContinue++;

    // First differing motion across any own unit
    if (!firstMotionDivergence) {
      for (let i = 0; i < simT.formations.length; i++) {
        const fT = simT.formations[i];
        if (fT.armyId !== side) continue;
        const fC = simC.formations[i];
        const dist = Math.hypot(fT.centroidX - fC.centroidX, fT.centroidZ - fC.centroidZ);
        if (dist > 1e-3) {
          firstMotionDivergence = {
            tick: simT.tick,
            unitId: fT.id,
            isMovedUnit: i === primary.unit,
            distMeters: Number(dist.toFixed(4)),
          };
          break;
        }
      }
    }

    // Track moved unit persistence & recipient scoring contribution
    if (!persistenceEnded) {
      const fMoved = simT.formations[primary.unit];
      const gMoved = curT.groups[primary.unit];
      const chainNow = chainOf(simT, side);
      const inRecipient = chainNow.commanders[primary.to]?.members.includes(primary.unit) ?? false;
      const inDonor = chainNow.commanders[primary.from]?.members.includes(primary.unit) ?? false;

      if (fMoved.aliveCount <= 0) {
        persistenceEnded = true;
        persistenceOutcome = 'eliminated';
      } else if (simT.tick > interventionTick && !inRecipient) {
        persistenceEnded = true;
        persistenceOutcome = inDonor ? 'recalled' : 'rerouted';
      } else {
        persistenceTicks++;
        if (gMoved.post === recipientPost && gMoved.field!.inside > 0) {
          if (firstRecipientArrivalTick === null) firstRecipientArrivalTick = simT.tick;
          recipientInsideTicks++;
          if (curT.score.zones[recipientPost]?.leader === side) {
            recipientScoringTicks++;
          }
        }
      }
    }
  };

  while (simT.winnerArmyId < 0 && simC.winnerArmyId < 0 && simT.tick < limit) {
    simT.step();
    simC.step();
    trackStep();
  }
  while (simT.winnerArmyId < 0 && simT.tick < limit) {
    simT.step();
    const curT = simT.mission!.current;
    if (curT.score.zones[donorPost]?.leader === side) donorHeldTicksTransfer++;
    if (curT.score.zones[recipientPost]?.leader === side) recipientHeldTicksTransfer++;
  }
  while (simC.winnerArmyId < 0 && simC.tick < limit) {
    simC.step();
    const curC = simC.mission!.current;
    if (curC.score.zones[donorPost]?.leader === side) donorHeldTicksContinue++;
    if (curC.score.zones[recipientPost]?.leader === side) recipientHeldTicksContinue++;
  }

  const transferArm = summarizeEnd(simT, side);
  const continueArm = summarizeEnd(simC, side);

  return {
    board,
    seed,
    side,
    mode,
    eligible: true,
    completed: transferArm.winner >= 0 && continueArm.winner >= 0,
    interventionTick,
    naturalPickId,
    transferPlanId,
    continuePlanId,
    transfers,
    commonPrefixIdentical,
    coupledChanges: {
      directiveChanged,
      transferDirective: chT.directive,
      continueDirective: chC.directive,
      focusChanged,
      transferFocus: chT.focus,
      continueFocus: chC.focus,
      changedRosterSlots,
      changedTacticSlots,
      changedAcceptedUnits,
      isPureSingleUnitEffect,
    },
    firstMotionDivergence,
    movedUnitTracking: {
      unitId: primary.unitId,
      donorSlot: primary.from,
      recipientSlot: primary.to,
      donorPost,
      recipientPost,
      samePhysicalZone,
      persistenceTicks,
      persistenceOutcome,
      reachedRecipientZone: firstRecipientArrivalTick !== null,
      firstRecipientArrivalTick,
      recipientInsideTicks,
      recipientScoringTicks,
    },
    objectiveEffects: {
      donorHeldTicksTransfer,
      donorHeldTicksContinue,
      donorHeldTicksDelta: donorHeldTicksTransfer - donorHeldTicksContinue,
      recipientHeldTicksTransfer,
      recipientHeldTicksContinue,
      recipientHeldTicksDelta: recipientHeldTicksTransfer - recipientHeldTicksContinue,
    },
    transferArm,
    continueArm,
    deltas: {
      winDelta: (transferArm.won ? 1 : 0) - (continueArm.won ? 1 : 0),
      pointMarginDelta: transferArm.pointMargin - continueArm.pointMargin,
      ownControlTicksDelta: transferArm.ownControlTicks - continueArm.ownControlTicks,
      digestsIdentical: transferArm.digest === continueArm.digest,
    },
  };
}
