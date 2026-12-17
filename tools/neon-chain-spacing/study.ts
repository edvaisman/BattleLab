/** Matched-pair causal diagnostic comparing a single commander's `spread` vs
 * `combine` choice on the first review where both are legal. */
import assert from 'node:assert/strict';
import { BattleSimulation, controlPoints, digestState } from '@battlelab/simulation-core';
import type { ArmyId } from '@battlelab/scenario-schema';
import { loadGame } from '../../apps/web/src/battleSetup.js';
import { fairGeneralView } from '../../packages/simulation-core/src/v3/generalView.js';
import { scripted, type Council } from '../../packages/simulation-core/src/v3/chain/review.js';

export const SPACING_BOARDS = [
  'v3_district',
  'neon_salt_plain_standard',
  'neon_long_orchard_clearing',
] as const;

export const SPACING_SEEDS = [16800000, 16800001, 16800002, 16800003, 16800004, 16800005] as const;

export const SPACING_SIDES: readonly ArmyId[] = [0, 1];

export type SpacingMode = 'matched' | 'null-spread' | 'null-combine' | 'natural-flip';

export interface SpacingPairOptions {
  mode?: SpacingMode;
  maxTicks?: number;
}

export interface OrderSnapshot {
  id: string;
  unitType: string;
  role: string;
  drill: string;
  stock: number;
  task: string;
  method: string | null;
  issued: number;
  partner: string | null;
  post: number;
  x: number;
  z: number;
}

export interface OrderDiff {
  id: string;
  unitType: string;
  role: string;
  spreadTask: string;
  combineTask: string;
  spreadMethod: string | null;
  combineMethod: string | null;
  spreadPartner: string | null;
  combinePartner: string | null;
  spreadPost: number;
  combinePost: number;
  spreadX: number;
  combineX: number;
  spreadZ: number;
  combineZ: number;
  widthDeltaX: number;
  depthDeltaZ: number;
  taskChanged: boolean;
  methodChanged: boolean;
  partnerChanged: boolean;
  postChanged: boolean;
  changedDimensions: string[];
}

export interface DivergenceEvent {
  tick: number;
  unit: string;
  unitType: string;
  role: string;
  spread: unknown;
  combine: unknown;
}

export interface EarliestDivergence {
  tick: number;
  unit: string;
  unitType: string;
  role: string;
  category: 'leg' | 'motion' | 'ammo' | 'bracePair' | 'arrival' | 'casualties';
  explanation: string;
}

export interface UnitOutcome {
  id: string;
  unitType: string;
  role: string;
  startDist: number;
  minDistSpread: number;
  minDistCombine: number;
  progressSpread: number;
  progressCombine: number;
  progressDelta: number;
  ammoSpentSpread: number;
  ammoSpentCombine: number;
  ammoSpentDelta: number;
  bracedSpread: number;
  bracedCombine: number;
  pairedSpread: number;
  pairedCombine: number;
  harryingSpread: number;
  harryingCombine: number;
  supportedSpread: number;
  supportedCombine: number;
  casualtiesSpread: number;
  casualtiesCombine: number;
  damageSpread: number;
  damageCombine: number;
  takenSpread: number;
  takenCombine: number;
  firstArrivalSpread: number | null;
  firstArrivalCombine: number | null;
  widthChanged: boolean;
  depthChanged: boolean;
  taskChanged: boolean;
  methodChanged: boolean;
  partnerChanged: boolean;
}

export interface ArmSummary {
  winner: number;
  won: boolean;
  tick: number;
  reason: string;
  ownPoints: number;
  enemyPoints: number;
  pointMargin: number;
  ownControlTicks: number;
  enemyControlTicks: number;
  digest: string;
  slotAmmoSpent: number;
  armyAmmoSpent: number;
  slotCasualties: number;
  armyCasualties: number;
  slotDamage: number;
  armyDamage: number;
  slotTaken: number;
  armyTaken: number;
  slotBraced: number;
  slotPaired: number;
  slotHarrying: number;
  slotSupported: number;
  armyBraced: number;
  armyPaired: number;
  armyHarrying: number;
  armySupported: number;
  firstSlotArrivalTick: number | null;
  firstSlotArrivalUnit: string | null;
}

export interface SpacingPairResult {
  board: string;
  seed: number;
  side: ArmyId;
  mode: SpacingMode;
  eligible: boolean;
  ineligibleReason?: string;
  completed: boolean;
  interventionTick?: number;
  slot?: number;
  duty?: string;
  naturalPick?: string;
  armATactic?: string;
  armBTactic?: string;
  preDigest?: string;
  invariance?: {
    preStateIdentical: boolean;
    generalFocusIdentical: boolean;
    rostersIdentical: boolean;
    transfersIdentical: boolean;
    otherCommandersIdentical: boolean;
    chosenTacticsVerified: boolean;
  };
  frontage?: {
    spreadSpanX: number;
    combineSpanX: number;
    spreadSpanZ: number;
    combineSpanZ: number;
    anyWidthChanged: boolean;
    anyDepthChanged: boolean;
    anyTaskChanged: boolean;
    anyMethodChanged: boolean;
    anyPartnerChanged: boolean;
    changedDimensions: string[];
  };
  orderDiffs?: OrderDiff[];
  earliestDivergence?: EarliestDivergence | null;
  events?: {
    leg: DivergenceEvent | null;
    motion: DivergenceEvent | null;
    ammo: DivergenceEvent | null;
    bracePair: DivergenceEvent | null;
    arrival: DivergenceEvent | null;
    casualties: DivergenceEvent | null;
  };
  unitOutcomes?: UnitOutcome[];
  spread: ArmSummary;
  combine: ArmSummary;
  deltas?: {
    winDelta: number;
    pointMarginDelta: number;
    ownPointsDelta: number;
    ownControlTicksDelta: number;
    slotAmmoSpentDelta: number;
    armyAmmoSpentDelta: number;
    slotCasualtiesDelta: number;
    armyCasualtiesDelta: number;
    slotPairedDelta: number;
    slotBracedDelta: number;
    slotHarryingDelta: number;
    slotSupportedDelta: number;
    firstArrivalTickDelta: number | null;
    meanProgressDelta: number;
    digestsIdentical: boolean;
  };
}

const chainOf = (w: BattleSimulation, side: ArmyId) => w.mission!.current.generalDecision!.sides[side].chain!;

function setupSim(board: string, seed: number, side: ArmyId, policy: Council): BattleSimulation {
  const game = loadGame(board);
  assert(game, `Unknown board: ${board}`);
  game.seed = seed;
  game.mission!.generals = side === 0 ? ['command-rules', 'fair'] : ['fair', 'command-rules'];
  return new BattleSimulation(game, false, undefined, undefined, policy);
}

function sampleOrder(w: BattleSimulation, idx: number): OrderSnapshot {
  const f = w.formations[idx];
  const g = w.mission!.current.groups[idx];
  const a = g.field!.order;
  return {
    id: f.id,
    unitType: f.unitType,
    role: g.profile.role,
    drill: g.profile.drill,
    stock: g.tokens,
    task: a.task,
    method: a.method ?? null,
    issued: a.tick,
    partner: a.partner >= 0 ? (w.formations[a.partner]?.id ?? null) : null,
    post: g.post,
    x: Number(g.goalX.toFixed(3)),
    z: Number(g.goalZ.toFixed(3)),
  };
}

function round(n: number, digits = 3): number {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}

function summarizeArm(
  w: BattleSimulation,
  side: ArmyId,
  slotMembers: number[],
  initialStocks: number[],
  firstArrival: { tick: number | null; unit: string | null },
): ArmSummary {
  const s = w.mission!.current;
  const enemy: ArmyId = side === 0 ? 1 : 0;
  const rawTicks = s.score.controlTicks ?? [0, 0];
  const pts = s.score.controlTicks ? controlPoints(s.score.controlTicks) : [0, 0];

  let slotAmmoSpent = 0;
  let armyAmmoSpent = 0;
  let slotCasualties = 0;
  let armyCasualties = 0;
  let slotDamage = 0;
  let armyDamage = 0;
  let slotTaken = 0;
  let armyTaken = 0;
  let slotBraced = 0;
  let slotPaired = 0;
  let slotHarrying = 0;
  let slotSupported = 0;
  let armyBraced = 0;
  let armyPaired = 0;
  let armyHarrying = 0;
  let armySupported = 0;

  const slotSet = new Set(slotMembers);
  for (let i = 0; i < w.formations.length; i++) {
    const f = w.formations[i];
    if (f.armyId !== side) continue;
    const g = s.groups[i];
    const st = g.field!.stats;
    const spent = Math.max(0, initialStocks[i] - g.tokens);
    const cas = Math.max(0, f.initialCount - f.aliveCount);
    armyAmmoSpent += spent;
    armyCasualties += cas;
    armyDamage += st.damage;
    armyTaken += st.taken;
    armyBraced += st.braced;
    armyPaired += st.paired;
    armyHarrying += st.harrying;
    armySupported += st.supported;
    if (slotSet.has(i)) {
      slotAmmoSpent += spent;
      slotCasualties += cas;
      slotDamage += st.damage;
      slotTaken += st.taken;
      slotBraced += st.braced;
      slotPaired += st.paired;
      slotHarrying += st.harrying;
      slotSupported += st.supported;
    }
  }

  return {
    winner: w.winnerArmyId,
    won: w.winnerArmyId === side,
    tick: w.tick,
    reason: s.score.reason ?? '',
    ownPoints: pts[side],
    enemyPoints: pts[enemy],
    pointMargin: pts[side] - pts[enemy],
    ownControlTicks: rawTicks[side],
    enemyControlTicks: rawTicks[enemy],
    digest: w.getStateDigest(),
    slotAmmoSpent,
    armyAmmoSpent,
    slotCasualties,
    armyCasualties,
    slotDamage,
    armyDamage,
    slotTaken,
    armyTaken,
    slotBraced,
    slotPaired,
    slotHarrying,
    slotSupported,
    armyBraced,
    armyPaired,
    armyHarrying,
    armySupported,
    firstSlotArrivalTick: firstArrival.tick,
    firstSlotArrivalUnit: firstArrival.unit,
  };
}

export function runSpacingPair(
  board: string,
  seed: number,
  side: ArmyId,
  opts: SpacingPairOptions = {},
): SpacingPairResult {
  const mode: SpacingMode = opts.mode ?? 'matched';

  let triggeredA = false;
  let triggeredB = false;
  let targetTick = -1;
  let targetSlot = -1;
  let targetDuty = '';
  let naturalPick = '';
  let armATactic = '';
  let armBTactic = '';

  const makeCouncil = (arm: 'A' | 'B'): Council => ({
    fingerprint: scripted.fingerprint,
    pick(b, slot, duty, units, options, memory) {
      const normal = scripted.pick(b, slot, duty, units, options, memory);
      const already = arm === 'A' ? triggeredA : triggeredB;
      if (already || slot < 0 || units.length === 0) return normal;

      const spreadIdx = options.findIndex((o) => o.id === 'spread');
      const combineIdx = options.findIndex((o) => o.id === 'combine');
      if (spreadIdx < 0 || combineIdx < 0) return normal;

      const natId = options[normal.index].id;
      if (mode === 'natural-flip' && natId !== 'spread' && natId !== 'combine') {
        return normal;
      }

      if (arm === 'A') {
        triggeredA = true;
        targetTick = b.v.tick;
        targetSlot = slot;
        targetDuty = duty;
        naturalPick = natId;
      } else {
        assert.equal(b.v.tick, targetTick);
        assert.equal(slot, targetSlot);
        assert.equal(duty, targetDuty);
        assert.equal(natId, naturalPick);
        triggeredB = true;
      }

      let chosenIdx = normal.index;
      if (mode === 'matched') {
        chosenIdx = arm === 'A' ? spreadIdx : combineIdx;
      } else if (mode === 'null-spread') {
        chosenIdx = spreadIdx;
      } else if (mode === 'null-combine') {
        chosenIdx = combineIdx;
      } else if (mode === 'natural-flip') {
        // Arm A is always 'spread', Arm B is always 'combine' so deltas have consistent sign (spread - combine).
        chosenIdx = arm === 'A' ? spreadIdx : combineIdx;
      }

      if (arm === 'A') armATactic = options[chosenIdx].id;
      else armBTactic = options[chosenIdx].id;

      return { ...normal, index: chosenIdx };
    },
  });

  const simA = setupSim(board, seed, side, makeCouncil('A'));
  const simB = setupSim(board, seed, side, makeCouncil('B'));
  const fullLimit = simA.mission!.spec.seconds * 20;
  const limit = opts.maxTicks !== undefined ? Math.min(opts.maxTicks, fullLimit) : fullLimit;

  const initialStocks = simA.mission!.current.groups.map((g) => g.tokens);
  let preDigest = simA.getStateDigest();
  let before = simA.formations.map((f) => [f.centroidX, f.centroidZ]);

  while (!triggeredA && simA.winnerArmyId < 0 && simA.tick < limit) {
    if (simA.tick % 100 === 19) {
      before = simA.formations.map((f) => [f.centroidX, f.centroidZ]);
      preDigest = simA.getStateDigest();
      assert.equal(preDigest, simB.getStateDigest(), 'Pre-intervention state diverged');
    }
    simA.step();
    simB.step();
  }

  if (!triggeredA) {
    assert.equal(triggeredB, false, 'Arm B triggered without Arm A');
    assert.equal(simA.getStateDigest(), simB.getStateDigest(), 'Ineligible arms diverged');
    return {
      board,
      seed,
      side,
      mode,
      eligible: false,
      ineligibleReason:
        mode === 'natural-flip'
          ? 'no-natural-spread-or-combine-pick'
          : 'no-commander-with-both-spread-and-combine',
      completed: simA.winnerArmyId >= 0,
      spread: summarizeArm(simA, side, [], initialStocks, { tick: null, unit: null }),
      combine: summarizeArm(simB, side, [], initialStocks, { tick: null, unit: null }),
    };
  }

  assert.equal(triggeredB, true, 'Arm B did not trigger on same review as Arm A');
  const interventionTick = simA.tick;
  assert.equal(interventionTick, simB.tick);
  assert.equal(targetTick, interventionTick);

  const chainA = chainOf(simA, side);
  const chainB = chainOf(simB, side);
  const generalFocusIdentical = chainA.directive === chainB.directive && chainA.focus === chainB.focus;
  const rostersIdentical =
    digestState(chainA.commanders.map((c) => c.members)) ===
    digestState(chainB.commanders.map((c) => c.members));
  const transfersIdentical = digestState(chainA.transfers) === digestState(chainB.transfers);

  let otherCommandersIdentical = true;
  for (let k = 0; k < chainA.commanders.length; k++) {
    if (k === targetSlot) continue;
    if (digestState(chainA.commanders[k]) !== digestState(chainB.commanders[k])) {
      otherCommandersIdentical = false;
      break;
    }
    for (const j of chainA.commanders[k].members) {
      if (digestState(sampleOrder(simA, j)) !== digestState(sampleOrder(simB, j))) {
        otherCommandersIdentical = false;
        break;
      }
    }
  }

  const cmdA = chainA.commanders[targetSlot];
  const cmdB = chainB.commanders[targetSlot];
  const chosenTacticsVerified = cmdA.tactic === armATactic && cmdB.tactic === armBTactic;
  const slotMembers = [...cmdA.members];

  const orderDiffs: OrderDiff[] = slotMembers.map((j) => {
    const oA = sampleOrder(simA, j);
    const oB = sampleOrder(simB, j);
    const widthDeltaX = round(Math.abs(oA.x - oB.x), 3);
    const depthDeltaZ = round(Math.abs(oA.z - oB.z), 3);
    const taskChanged = oA.task !== oB.task;
    const methodChanged = oA.method !== oB.method;
    const partnerChanged = oA.partner !== oB.partner;
    const postChanged = oA.post !== oB.post;
    const changedDimensions: string[] = [];
    if (widthDeltaX > 1e-3) changedDimensions.push('width');
    if (depthDeltaZ > 1e-3) changedDimensions.push('depth');
    if (taskChanged) changedDimensions.push('task');
    if (methodChanged) changedDimensions.push('method');
    if (partnerChanged) changedDimensions.push('partner');
    if (postChanged) changedDimensions.push('post');
    return {
      id: oA.id,
      unitType: oA.unitType,
      role: oA.role,
      spreadTask: oA.task,
      combineTask: oB.task,
      spreadMethod: oA.method,
      combineMethod: oB.method,
      spreadPartner: oA.partner,
      combinePartner: oB.partner,
      spreadPost: oA.post,
      combinePost: oB.post,
      spreadX: oA.x,
      combineX: oB.x,
      spreadZ: oA.z,
      combineZ: oB.z,
      widthDeltaX,
      depthDeltaZ,
      taskChanged,
      methodChanged,
      partnerChanged,
      postChanged,
      changedDimensions,
    };
  });

  const xsA = orderDiffs.map((d) => d.spreadX);
  const xsB = orderDiffs.map((d) => d.combineX);
  const zsA = orderDiffs.map((d) => d.spreadZ);
  const zsB = orderDiffs.map((d) => d.combineZ);
  const span = (vals: number[]) => (vals.length ? round(Math.max(...vals) - Math.min(...vals), 3) : 0);
  const anyWidthChanged = orderDiffs.some((d) => d.widthDeltaX > 1e-3);
  const anyDepthChanged = orderDiffs.some((d) => d.depthDeltaZ > 1e-3);
  const anyTaskChanged = orderDiffs.some((d) => d.taskChanged);
  const anyMethodChanged = orderDiffs.some((d) => d.methodChanged);
  const anyPartnerChanged = orderDiffs.some((d) => d.partnerChanged);
  const allDims = Array.from(new Set(orderDiffs.flatMap((d) => d.changedDimensions)));

  // Objective coordinates for progress tracking
  const zonesA = fairGeneralView(simA, side).zones;
  const unitZoneTarget = new Map<number, { x: number; z: number }>();
  const startDist = new Map<number, number>();
  const minDistA = new Map<number, number>();
  const minDistB = new Map<number, number>();
  const firstArrivalUnitA = new Map<number, number>();
  const firstArrivalUnitB = new Map<number, number>();
  const firstSlotArrivalA: { tick: number | null; unit: string | null } = { tick: null, unit: null };
  const firstSlotArrivalB: { tick: number | null; unit: string | null } = { tick: null, unit: null };

  for (const j of slotMembers) {
    const g = simA.mission!.current.groups[j];
    const zone = zonesA[g.post] ?? zonesA[0];
    const target = zone ? { x: zone.x, z: zone.z } : { x: g.goalX, z: g.goalZ };
    unitZoneTarget.set(j, target);
    const d0 = Math.hypot(before[j][0] - target.x, before[j][1] - target.z);
    startDist.set(j, d0);
    minDistA.set(j, d0);
    minDistB.set(j, d0);
  }

  const events: NonNullable<SpacingPairResult['events']> = {
    leg: null,
    motion: null,
    ammo: null,
    bracePair: null,
    arrival: null,
    casualties: null,
  };
  let earliestDivergence: EarliestDivergence | null = null;

  const recordEarliest = (
    category: EarliestDivergence['category'],
    tick: number,
    unit: string,
    unitType: string,
    role: string,
    explanation: string,
  ) => {
    if (!earliestDivergence) {
      earliestDivergence = { tick, unit, unitType, role, category, explanation };
    }
  };

  const trackTick = () => {
    const curA = simA.mission!.current;
    const curB = simB.mission!.current;
    const tick = simA.tick;
    for (const j of slotMembers) {
      const gA = curA.groups[j];
      const gB = curB.groups[j];
      const fA = simA.formations[j];
      const fB = simB.formations[j];
      const target = unitZoneTarget.get(j)!;

      const dA = Math.hypot(fA.centroidX - target.x, fA.centroidZ - target.z);
      const dB = Math.hypot(fB.centroidX - target.x, fB.centroidZ - target.z);
      if (dA < minDistA.get(j)!) minDistA.set(j, dA);
      if (dB < minDistB.get(j)!) minDistB.set(j, dB);

      if (gA.field!.inside > 0) {
        if (!firstArrivalUnitA.has(j)) firstArrivalUnitA.set(j, tick);
        if (firstSlotArrivalA.tick === null) {
          firstSlotArrivalA.tick = tick;
          firstSlotArrivalA.unit = fA.id;
        }
      }
      if (gB.field!.inside > 0) {
        if (!firstArrivalUnitB.has(j)) firstArrivalUnitB.set(j, tick);
        if (firstSlotArrivalB.tick === null) {
          firstSlotArrivalB.tick = tick;
          firstSlotArrivalB.unit = fB.id;
        }
      }

      if (!events.leg) {
        const legA = gA.field!.leg ? [gA.field!.leg.x, gA.field!.leg.z, gA.field!.leg.intent] : null;
        const legB = gB.field!.leg ? [gB.field!.leg.x, gB.field!.leg.z, gB.field!.leg.intent] : null;
        if (JSON.stringify(legA) !== JSON.stringify(legB)) {
          events.leg = {
            tick,
            unit: fA.id,
            unitType: fA.unitType,
            role: gA.profile.role,
            spread: legA,
            combine: legB,
          };
          recordEarliest(
            'leg',
            tick,
            fA.id,
            fA.unitType,
            gA.profile.role,
            `Field leg diverged on ${fA.id} (${fA.unitType}): spread=${JSON.stringify(legA)} vs combine=${JSON.stringify(legB)}.`,
          );
        }
      }

      if (!events.motion) {
        const distDiff = Math.hypot(fA.centroidX - fB.centroidX, fA.centroidZ - fB.centroidZ);
        if (distDiff > 0) {
          const spPos = [fA.centroidX, fA.centroidZ];
          const cbPos = [fB.centroidX, fB.centroidZ];
          events.motion = {
            tick,
            unit: fA.id,
            unitType: fA.unitType,
            role: gA.profile.role,
            spread: spPos,
            combine: cbPos,
          };
          recordEarliest(
            'motion',
            tick,
            fA.id,
            fA.unitType,
            gA.profile.role,
            `Centroid position diverged on ${fA.id} by ${distDiff}m: spread=${JSON.stringify(spPos)} vs combine=${JSON.stringify(cbPos)}.`,
          );
        }
      }

      if (!events.ammo && gA.tokens !== gB.tokens) {
        events.ammo = {
          tick,
          unit: fA.id,
          unitType: fA.unitType,
          role: gA.profile.role,
          spread: gA.tokens,
          combine: gB.tokens,
        };
        recordEarliest(
          'ammo',
          tick,
          fA.id,
          fA.unitType,
          gA.profile.role,
          `Ammo stock diverged on ${fA.id}: spread=${gA.tokens} vs combine=${gB.tokens}.`,
        );
      }

      if (!events.bracePair) {
        const bpA = {
          braced: gA.field!.stats.braced,
          paired: gA.field!.stats.paired,
          harrying: gA.field!.stats.harrying,
          supported: gA.field!.stats.supported,
        };
        const bpB = {
          braced: gB.field!.stats.braced,
          paired: gB.field!.stats.paired,
          harrying: gB.field!.stats.harrying,
          supported: gB.field!.stats.supported,
        };
        if (JSON.stringify(bpA) !== JSON.stringify(bpB)) {
          events.bracePair = {
            tick,
            unit: fA.id,
            unitType: fA.unitType,
            role: gA.profile.role,
            spread: bpA,
            combine: bpB,
          };
          recordEarliest(
            'bracePair',
            tick,
            fA.id,
            fA.unitType,
            gA.profile.role,
            `Brace/pair stats diverged on ${fA.id}: spread=${JSON.stringify(bpA)} vs combine=${JSON.stringify(bpB)}.`,
          );
        }
      }

      if (!events.arrival && gA.field!.inside > 0 !== gB.field!.inside > 0) {
        events.arrival = {
          tick,
          unit: fA.id,
          unitType: fA.unitType,
          role: gA.profile.role,
          spread: gA.field!.inside,
          combine: gB.field!.inside,
        };
        recordEarliest(
          'arrival',
          tick,
          fA.id,
          fA.unitType,
          gA.profile.role,
          `Scoring-zone arrival diverged on ${fA.id}: spread inside=${gA.field!.inside} vs combine inside=${gB.field!.inside}.`,
        );
      }

      if (!events.casualties && fA.aliveCount !== fB.aliveCount) {
        events.casualties = {
          tick,
          unit: fA.id,
          unitType: fA.unitType,
          role: gA.profile.role,
          spread: fA.aliveCount,
          combine: fB.aliveCount,
        };
        recordEarliest(
          'casualties',
          tick,
          fA.id,
          fA.unitType,
          gA.profile.role,
          `Alive count diverged on ${fA.id}: spread=${fA.aliveCount} vs combine=${fB.aliveCount}.`,
        );
      }
    }
  };

  trackTick();
  while (simA.winnerArmyId < 0 && simB.winnerArmyId < 0 && simA.tick < limit) {
    simA.step();
    simB.step();
    trackTick();
  }

  // Finish whichever arm is still running up to limit
  while (simA.winnerArmyId < 0 && simA.tick < limit) {
    simA.step();
    for (const j of slotMembers) {
      const gA = simA.mission!.current.groups[j];
      const fA = simA.formations[j];
      const target = unitZoneTarget.get(j)!;
      const dA = Math.hypot(fA.centroidX - target.x, fA.centroidZ - target.z);
      if (dA < minDistA.get(j)!) minDistA.set(j, dA);
      if (gA.field!.inside > 0) {
        if (!firstArrivalUnitA.has(j)) firstArrivalUnitA.set(j, simA.tick);
        if (firstSlotArrivalA.tick === null) {
          firstSlotArrivalA.tick = simA.tick;
          firstSlotArrivalA.unit = fA.id;
        }
      }
    }
  }
  while (simB.winnerArmyId < 0 && simB.tick < limit) {
    simB.step();
    for (const j of slotMembers) {
      const gB = simB.mission!.current.groups[j];
      const fB = simB.formations[j];
      const target = unitZoneTarget.get(j)!;
      const dB = Math.hypot(fB.centroidX - target.x, fB.centroidZ - target.z);
      if (dB < minDistB.get(j)!) minDistB.set(j, dB);
      if (gB.field!.inside > 0) {
        if (!firstArrivalUnitB.has(j)) firstArrivalUnitB.set(j, simB.tick);
        if (firstSlotArrivalB.tick === null) {
          firstSlotArrivalB.tick = simB.tick;
          firstSlotArrivalB.unit = fB.id;
        }
      }
    }
  }

  const unitOutcomes: UnitOutcome[] = slotMembers.map((j, idx) => {
    const fA = simA.formations[j];
    const fB = simB.formations[j];
    const gA = simA.mission!.current.groups[j];
    const gB = simB.mission!.current.groups[j];
    const diff = orderDiffs[idx];
    const d0 = startDist.get(j)!;
    const progA = d0 - minDistA.get(j)!;
    const progB = d0 - minDistB.get(j)!;
    const spentA = Math.max(0, initialStocks[j] - gA.tokens);
    const spentB = Math.max(0, initialStocks[j] - gB.tokens);
    return {
      id: fA.id,
      unitType: fA.unitType,
      role: gA.profile.role,
      startDist: round(d0, 2),
      minDistSpread: round(minDistA.get(j)!, 2),
      minDistCombine: round(minDistB.get(j)!, 2),
      progressSpread: round(progA, 2),
      progressCombine: round(progB, 2),
      progressDelta: round(progA - progB, 2),
      ammoSpentSpread: spentA,
      ammoSpentCombine: spentB,
      ammoSpentDelta: spentA - spentB,
      bracedSpread: gA.field!.stats.braced,
      bracedCombine: gB.field!.stats.braced,
      pairedSpread: gA.field!.stats.paired,
      pairedCombine: gB.field!.stats.paired,
      harryingSpread: gA.field!.stats.harrying,
      harryingCombine: gB.field!.stats.harrying,
      supportedSpread: gA.field!.stats.supported,
      supportedCombine: gB.field!.stats.supported,
      casualtiesSpread: Math.max(0, fA.initialCount - fA.aliveCount),
      casualtiesCombine: Math.max(0, fB.initialCount - fB.aliveCount),
      damageSpread: gA.field!.stats.damage,
      damageCombine: gB.field!.stats.damage,
      takenSpread: gA.field!.stats.taken,
      takenCombine: gB.field!.stats.taken,
      firstArrivalSpread: firstArrivalUnitA.get(j) ?? null,
      firstArrivalCombine: firstArrivalUnitB.get(j) ?? null,
      widthChanged: diff.widthDeltaX > 1e-3,
      depthChanged: diff.depthDeltaZ > 1e-3,
      taskChanged: diff.taskChanged,
      methodChanged: diff.methodChanged,
      partnerChanged: diff.partnerChanged,
    };
  });

  const spreadSummary = summarizeArm(simA, side, slotMembers, initialStocks, firstSlotArrivalA);
  const combineSummary = summarizeArm(simB, side, slotMembers, initialStocks, firstSlotArrivalB);
  const meanProgressDelta =
    unitOutcomes.length > 0
      ? round(unitOutcomes.reduce((s, u) => s + u.progressDelta, 0) / unitOutcomes.length, 2)
      : 0;

  return {
    board,
    seed,
    side,
    mode,
    eligible: true,
    completed: simA.winnerArmyId >= 0 && simB.winnerArmyId >= 0,
    interventionTick,
    slot: targetSlot,
    duty: targetDuty,
    naturalPick,
    armATactic,
    armBTactic,
    preDigest,
    invariance: {
      preStateIdentical: true,
      generalFocusIdentical,
      rostersIdentical,
      transfersIdentical,
      otherCommandersIdentical,
      chosenTacticsVerified,
    },
    frontage: {
      spreadSpanX: span(xsA),
      combineSpanX: span(xsB),
      spreadSpanZ: span(zsA),
      combineSpanZ: span(zsB),
      anyWidthChanged,
      anyDepthChanged,
      anyTaskChanged,
      anyMethodChanged,
      anyPartnerChanged,
      changedDimensions: allDims,
    },
    orderDiffs,
    earliestDivergence,
    events,
    unitOutcomes,
    spread: spreadSummary,
    combine: combineSummary,
    deltas: {
      winDelta: (spreadSummary.won ? 1 : 0) - (combineSummary.won ? 1 : 0),
      pointMarginDelta: round(spreadSummary.pointMargin - combineSummary.pointMargin, 2),
      ownPointsDelta: round(spreadSummary.ownPoints - combineSummary.ownPoints, 2),
      ownControlTicksDelta: spreadSummary.ownControlTicks - combineSummary.ownControlTicks,
      slotAmmoSpentDelta: spreadSummary.slotAmmoSpent - combineSummary.slotAmmoSpent,
      armyAmmoSpentDelta: spreadSummary.armyAmmoSpent - combineSummary.armyAmmoSpent,
      slotCasualtiesDelta: spreadSummary.slotCasualties - combineSummary.slotCasualties,
      armyCasualtiesDelta: spreadSummary.armyCasualties - combineSummary.armyCasualties,
      slotPairedDelta: spreadSummary.slotPaired - combineSummary.slotPaired,
      slotBracedDelta: spreadSummary.slotBraced - combineSummary.slotBraced,
      slotHarryingDelta: spreadSummary.slotHarrying - combineSummary.slotHarrying,
      slotSupportedDelta: spreadSummary.slotSupported - combineSummary.slotSupported,
      firstArrivalTickDelta:
        spreadSummary.firstSlotArrivalTick !== null && combineSummary.firstSlotArrivalTick !== null
          ? spreadSummary.firstSlotArrivalTick - combineSummary.firstSlotArrivalTick
          : null,
      meanProgressDelta,
      digestsIdentical: spreadSummary.digest === combineSummary.digest,
    },
  };
}

export function summarizeByBoard(rows: SpacingPairResult[]) {
  const boards = Array.from(new Set(rows.map((r) => r.board)));
  return boards.map((board) => {
    const group = rows.filter((r) => r.board === board);
    const eligible = group.filter((r) => r.eligible);
    const n = eligible.length;
    const avg = (fn: (r: SpacingPairResult) => number) =>
      n ? round(eligible.reduce((s, r) => s + fn(r), 0) / n, 2) : 0;
    const arrivalDeltas = eligible
      .map((r) => r.deltas!.firstArrivalTickDelta)
      .filter((v): v is number => v !== null);
    const earliestTicks = eligible
      .map((r) => r.earliestDivergence?.tick)
      .filter((v): v is number => v !== undefined);
    return {
      board,
      trials: group.length,
      eligible: n,
      ineligible: group.length - n,
      spreadWins: eligible.filter((r) => r.spread.won).length,
      combineWins: eligible.filter((r) => r.combine.won).length,
      spreadOnlyWins: eligible.filter((r) => r.deltas!.winDelta === 1).length,
      combineOnlyWins: eligible.filter((r) => r.deltas!.winDelta === -1).length,
      sameWinner: eligible.filter((r) => r.spread.winner === r.combine.winner).length,
      spreadDraws: eligible.filter((r) => r.spread.winner === 2).length,
      combineDraws: eligible.filter((r) => r.combine.winner === 2).length,
      bothArrived: arrivalDeltas.length,
      meanPointMarginDelta: avg((r) => r.deltas!.pointMarginDelta),
      meanOwnControlTicksDelta: avg((r) => r.deltas!.ownControlTicksDelta),
      meanSlotAmmoSpentDelta: avg((r) => r.deltas!.slotAmmoSpentDelta),
      meanArmyAmmoSpentDelta: avg((r) => r.deltas!.armyAmmoSpentDelta),
      meanSlotCasualtiesDelta: avg((r) => r.deltas!.slotCasualtiesDelta),
      meanArmyCasualtiesDelta: avg((r) => r.deltas!.armyCasualtiesDelta),
      meanSlotPairedDelta: avg((r) => r.deltas!.slotPairedDelta),
      meanSlotBracedDelta: avg((r) => r.deltas!.slotBracedDelta),
      meanSlotHarryingDelta: avg((r) => r.deltas!.slotHarryingDelta),
      meanSlotSupportedDelta: avg((r) => r.deltas!.slotSupportedDelta),
      meanFirstArrivalTickDelta: arrivalDeltas.length
        ? round(arrivalDeltas.reduce((s, v) => s + v, 0) / arrivalDeltas.length, 2)
        : null,
      meanProgressDelta: avg((r) => r.deltas!.meanProgressDelta),
      minEarliestDivergenceTick: earliestTicks.length ? Math.min(...earliestTicks) : null,
      partnerChangedPairs: eligible.filter((r) => r.frontage?.anyPartnerChanged).length,
    };
  });
}

export function summarizeByRole(rows: SpacingPairResult[]) {
  const units = rows.flatMap((r) => r.unitOutcomes ?? []);
  const keys = Array.from(new Set(units.map((u) => `${u.role}:${u.unitType}`)));
  return keys.map((key) => {
    const [role, unitType] = key.split(':');
    const group = units.filter((u) => u.role === role && u.unitType === unitType);
    const n = group.length;
    const avg = (fn: (u: UnitOutcome) => number) =>
      n ? round(group.reduce((s, u) => s + fn(u), 0) / n, 2) : 0;
    return {
      role,
      unitType,
      unitTrials: n,
      widthChangedCount: group.filter((u) => u.widthChanged).length,
      depthChangedCount: group.filter((u) => u.depthChanged).length,
      taskChangedCount: group.filter((u) => u.taskChanged).length,
      methodChangedCount: group.filter((u) => u.methodChanged).length,
      partnerChangedCount: group.filter((u) => u.partnerChanged).length,
      meanProgressDelta: avg((u) => u.progressDelta),
      meanAmmoSpentDelta: avg((u) => u.ammoSpentDelta),
      meanPairedDelta: avg((u) => u.pairedSpread - u.pairedCombine),
      meanBracedDelta: avg((u) => u.bracedSpread - u.bracedCombine),
      meanHarryingDelta: avg((u) => u.harryingSpread - u.harryingCombine),
      meanSupportedDelta: avg((u) => u.supportedSpread - u.supportedCombine),
      meanCasualtiesDelta: avg((u) => u.casualtiesSpread - u.casualtiesCombine),
      meanDamageDelta: avg((u) => u.damageSpread - u.damageCombine),
    };
  });
}
