/**
 * Independent observation-boundary and information-leak probe for PR #121 (Command 5).
 *
 * Uses a Council interceptor around production `observe` and `scripted` policy (no weights)
 * on v3_district and neon_salt_plain_standard across both seats of 16700000-16700003.
 */
import assert from 'node:assert/strict';
import { BattleSimulation, digestState } from '@battlelab/simulation-core';
import { loadGame } from '../../apps/web/src/battleSetup.js';
import { fairGeneralView } from '../../packages/simulation-core/src/v3/generalView.js';
import { chainBoard } from '../../packages/simulation-core/src/v3/chain/board.js';
import { directivesFor } from '../../packages/simulation-core/src/v3/chain/general.js';
import { tacticsFor } from '../../packages/simulation-core/src/v3/chain/commander.js';
import { observe } from '../../packages/simulation-core/src/v3/chain/features.js';
import { scripted, type Council, type Proposal } from '../../packages/simulation-core/src/v3/chain/review.js';
import type { Directive } from '../../packages/simulation-core/src/v3/chain/types.js';
import type { Observation } from '../../packages/simulation-core/src/v3/neural/network.js';

export const DEV_SEEDS = [16700000, 16700001, 16700002, 16700003] as const;
export const STUDY_BOARDS = ['v3_district', 'neon_salt_plain_standard'] as const;
export type StudyBoardId = (typeof STUDY_BOARDS)[number];
export type Side = 0 | 1;

export interface TensorDiff {
  tensor: 'menu' | 'context' | 'groups' | 'plans';
  row?: number;
  index: number;
  before: number | string;
  after: number | string;
}

export function firstTensorDiff(
  aMenu: readonly string[],
  aObs: Observation,
  bMenu: readonly string[],
  bObs: Observation,
): TensorDiff | null {
  const maxMenu = Math.max(aMenu.length, bMenu.length);
  for (let i = 0; i < maxMenu; i++) {
    if (aMenu[i] !== bMenu[i]) {
      return {
        tensor: 'menu',
        index: i,
        before: aMenu[i] ?? '<missing>',
        after: bMenu[i] ?? '<missing>',
      };
    }
  }
  const maxCtx = Math.max(aObs.context.length, bObs.context.length);
  for (let i = 0; i < maxCtx; i++) {
    if (aObs.context[i] !== bObs.context[i]) {
      return {
        tensor: 'context',
        index: i,
        before: aObs.context[i] ?? Number.NaN,
        after: bObs.context[i] ?? Number.NaN,
      };
    }
  }
  const maxG = Math.max(aObs.groups.length, bObs.groups.length);
  for (let r = 0; r < maxG; r++) {
    const ga = aObs.groups[r] ?? [];
    const gb = bObs.groups[r] ?? [];
    const len = Math.max(ga.length, gb.length);
    for (let i = 0; i < len; i++) {
      if (ga[i] !== gb[i]) {
        return {
          tensor: 'groups',
          row: r,
          index: i,
          before: ga[i] ?? Number.NaN,
          after: gb[i] ?? Number.NaN,
        };
      }
    }
  }
  const maxP = Math.max(aObs.plans.length, bObs.plans.length);
  for (let r = 0; r < maxP; r++) {
    const pa = aObs.plans[r] ?? [];
    const pb = bObs.plans[r] ?? [];
    const len = Math.max(pa.length, pb.length);
    for (let i = 0; i < len; i++) {
      if (pa[i] !== pb[i]) {
        return {
          tensor: 'plans',
          row: r,
          index: i,
          before: pa[i] ?? Number.NaN,
          after: pb[i] ?? Number.NaN,
        };
      }
    }
  }
  return null;
}

export interface CapturedDecisionDigest {
  tick: number;
  side: Side;
  slot: number;
  level: 'general' | 'commander';
  duty: Directive;
  formations: number;
  menu: string[];
  menuDigest: string;
  contextDigest: string;
  groupsDigest: string;
  plansDigest: string;
  fullDigest: string;
}

function makeWorld(boardId: StudyBoardId, seed: number, council?: Council): BattleSimulation {
  const game = loadGame(boardId);
  assert(game?.mission?.engine === 'command-v1', `Expected command-v1 on ${boardId}`);
  game.seed = seed;
  game.mission.generals = ['command-rules', 'command-rules'];
  return new BattleSimulation(game, false, undefined, undefined, council);
}

export function captureReplayDigests(
  boardId: StudyBoardId,
  seed: number,
  horizonTick = 320,
): CapturedDecisionDigest[] {
  const rows: CapturedDecisionDigest[] = [];
  const spy: Council = {
    ...scripted,
    pick(b, slot, duty, units, options, h) {
      const obs = observe(b, slot, duty, units, options);
      const menu = options.map((o) => o.id);
      rows.push({
        tick: b.v.tick,
        side: b.v.side as Side,
        slot,
        level: slot < 0 ? 'general' : 'commander',
        duty,
        formations: obs.groups.length,
        menu,
        menuDigest: digestState(menu),
        contextDigest: digestState(obs.context),
        groupsDigest: digestState(obs.groups),
        plansDigest: digestState(obs.plans),
        fullDigest: digestState({ menu, obs }),
      });
      return scripted.pick(b, slot, duty, units, options, h);
    },
  };
  const w = makeWorld(boardId, seed, spy);
  while (w.tick < horizonTick && w.winnerArmyId === -1) w.step();
  return rows;
}

export interface StabilityRow {
  boardId: StudyBoardId;
  seed: number;
  decisionsCaptured: number;
  generalDecisions: number;
  commanderDecisions: number;
  replayBitwiseIdentical: boolean;
}

export function checkReplayStability(boardId: StudyBoardId, seed: number, horizonTick = 320): StabilityRow {
  const run1 = captureReplayDigests(boardId, seed, horizonTick);
  const run2 = captureReplayDigests(boardId, seed, horizonTick);
  const replayBitwiseIdentical =
    run1.length > 0 &&
    digestState(run1) === digestState(run2) &&
    run1.length === run2.length &&
    run1.every((r, i) => r.fullDigest === run2[i].fullDigest);
  return {
    boardId,
    seed,
    decisionsCaptured: run1.length,
    generalDecisions: run1.filter((r) => r.level === 'general').length,
    commanderDecisions: run1.filter((r) => r.level === 'commander').length,
    replayBitwiseIdentical,
  };
}

export interface ProbeOutcome {
  name: string;
  synthetic: boolean;
  boardId: StudyBoardId;
  seed: number;
  side: Side;
  tick: number;
  slot: number;
  level: 'general' | 'commander';
  expectedChanged: boolean;
  actualChanged: boolean;
  passed: boolean;
  firstDiff: TensorDiff | null;
  note: string;
}

/**
 * Helper: build Board + commander options + Observation directly from a live world
 * at its current tick, freezing the General directive and current commander roster.
 */
function evalSlotObservation(
  world: BattleSimulation,
  side: Side,
  slot: number,
  duty: Directive,
  memberIndices: readonly number[],
): { menu: string[]; obs: Observation; options: Proposal[] } {
  const state = world.mission!.current;
  const view = fairGeneralView(world, side);
  const chain = state.generalDecision!.sides[side].chain!;
  const board = chainBoard(world, state, view, chain);
  const unitSet = new Set(memberIndices);
  const units = slot < 0 ? board.units : board.units.filter((u) => unitSet.has(u.index));
  assert(units.length > 0, `No units found for slot ${slot}`);
  const options: Proposal[] =
    slot < 0 ? directivesFor(board) : tacticsFor(board, slot, duty, units, new Set<number>());
  const obs = observe(board, slot, slot < 0 ? 'continue' : duty, units, options);
  return { menu: options.map((o) => o.id), obs, options };
}

/**
 * Deliberately leaky offline reader (negative control): appends another commander's
 * average stamina & stock into context[0] so our diff detector must catch it.
 */
function leakyObserve(
  world: BattleSimulation,
  side: Side,
  slot: number,
  duty: Directive,
  memberIndices: readonly number[],
  leakedOtherUnitIndex: number,
): { menu: string[]; obs: Observation } {
  const clean = evalSlotObservation(world, side, slot, duty, memberIndices);
  const leakedF = world.formations[leakedOtherUnitIndex];
  const leakedCtx = [...clean.obs.context];
  leakedCtx[0] = Math.round(leakedF.avgStamina * 10000) / 10000;
  return {
    menu: clean.menu,
    obs: { ...clean.obs, context: leakedCtx },
  };
}

export function runInformationBoundaryProbes(
  boardId: StudyBoardId = 'v3_district',
  seed = 16700000,
  side: Side = 0,
): ProbeOutcome[] {
  const outcomes: ProbeOutcome[] = [];
  const otherSide: Side = side === 0 ? 1 : 0;

  // Advance a fresh world to tick 120 (after initial tick-20 deploy, active rosters on multiple slots).
  const baseW = makeWorld(boardId, seed);
  while (baseW.tick < 120) baseW.step();
  const saved = baseW.captureSnapshot();
  const makeAt120 = () => {
    const w = makeWorld(boardId, seed);
    w.resumeMission(structuredClone(saved));
    return w;
  };
  const baseChain = baseW.mission!.current.generalDecision!.sides[side].chain!;
  const activeCmds = baseChain.commanders.filter((c) => c.members.length > 0);
  assert(activeCmds.length >= 2, `Need >=2 active commanders on ${boardId}`);
  const cmdA = activeCmds[0];
  const cmdB = activeCmds[1];
  const unitAIdx = cmdA.members[0];
  const unitBIdx = cmdB.members[0];
  const frozenDuty: Directive = cmdA.duty;
  const tick = baseW.tick;

  // Baseline clean observations for General (-1) and Commander A (cmdA.slot).
  const baseGen = evalSlotObservation(baseW, side, -1, frozenDuty, []);
  const baseCmdA = evalSlotObservation(baseW, side, cmdA.slot, frozenDuty, cmdA.members);

  const pushProbe = (
    name: string,
    synthetic: boolean,
    slot: number,
    expectedChanged: boolean,
    refMenu: readonly string[],
    refObs: Observation,
    testMenu: readonly string[],
    testObs: Observation,
    note: string,
  ) => {
    const diff = firstTensorDiff(refMenu, refObs, testMenu, testObs);
    const actualChanged = diff !== null;
    outcomes.push({
      name,
      synthetic,
      boardId,
      seed,
      side,
      tick,
      slot,
      level: slot < 0 ? 'general' : 'commander',
      expectedChanged,
      actualChanged,
      passed: actualChanged === expectedChanged,
      firstDiff: diff,
      note,
    });
  };

  // --- Probe 1: Perturb unreported enemy (both General and Commander A) ---
  {
    const w = makeAt120();
    w.mission!.current.reports[side] = null; // ensure enemy is unreported
    const refGen = evalSlotObservation(w, side, -1, frozenDuty, []);
    const refCmd = evalSlotObservation(w, side, cmdA.slot, frozenDuty, cmdA.members);

    const enemy = w.formations.find((f) => f.armyId === otherSide && f.aliveCount > 0)!;
    enemy.centroidX += 42;
    enemy.centroidZ -= 37;
    enemy.avgStamina = 0.05;
    w.mission!.current.groups[enemy.index].tokens = 0;
    for (let i = enemy.startAgentIdx; i < enemy.startAgentIdx + enemy.initialCount; i++) {
      w.ammo[i] = 0;
      w.stamina[i] = 0.05;
    }
    const pertGen = evalSlotObservation(w, side, -1, frozenDuty, []);
    const pertCmd = evalSlotObservation(w, side, cmdA.slot, frozenDuty, cmdA.members);
    pushProbe(
      'unreported-enemy-general',
      true,
      -1,
      false,
      refGen.menu,
      refGen.obs,
      pertGen.menu,
      pertGen.obs,
      'Mutated hidden enemy position/ammo/stamina with no delivered report',
    );
    pushProbe(
      'unreported-enemy-commander',
      true,
      cmdA.slot,
      false,
      refCmd.menu,
      refCmd.obs,
      pertCmd.menu,
      pertCmd.obs,
      'Mutated hidden enemy position/ammo/stamina with no delivered report',
    );
  }

  // --- Probe 2: Exact sighting age 119 (visible) vs 120 (expired) vs pending (received = tick + 1) ---
  {
    const wNoRep = makeAt120();
    wNoRep.mission!.current.reports[side] = null;
    const noRepGen = evalSlotObservation(wNoRep, side, -1, frozenDuty, []);
    const noRepCmd = evalSlotObservation(wNoRep, side, cmdA.slot, frozenDuty, cmdA.members);

    const makeReportAt = (reportTick: number, receivedTick: number) => ({
      army: side,
      post: 0,
      source: unitAIdx,
      tick: reportTick,
      received: receivedTick,
      x: 15,
      z: -10,
      front: { x: 15, z: -10, span: 18, facing: 0, engaged: false },
    });

    // Age 119 -> visible!
    const w119 = makeAt120();
    w119.mission!.current.reports[side] = makeReportAt(tick - 119, tick);
    const g119 = evalSlotObservation(w119, side, -1, frozenDuty, []);
    const c119 = evalSlotObservation(w119, side, cmdA.slot, frozenDuty, cmdA.members);
    pushProbe(
      'sighting-age-119-general',
      true,
      -1,
      true,
      noRepGen.menu,
      noRepGen.obs,
      g119.menu,
      g119.obs,
      'Delivered report age 119 (< MEMORY_TICKS=120) must be visible',
    );
    pushProbe(
      'sighting-age-119-commander',
      true,
      cmdA.slot,
      true,
      noRepCmd.menu,
      noRepCmd.obs,
      c119.menu,
      c119.obs,
      'Delivered report age 119 (< MEMORY_TICKS=120) must be visible',
    );

    // Age 120 -> expired!
    const w120 = makeAt120();
    w120.mission!.current.reports[side] = makeReportAt(tick - 120, tick);
    const g120 = evalSlotObservation(w120, side, -1, frozenDuty, []);
    const c120 = evalSlotObservation(w120, side, cmdA.slot, frozenDuty, cmdA.members);
    pushProbe(
      'sighting-age-120-expired-general',
      true,
      -1,
      false,
      noRepGen.menu,
      noRepGen.obs,
      g120.menu,
      g120.obs,
      'Report age 120 (== MEMORY_TICKS) must expire',
    );
    pushProbe(
      'sighting-age-120-expired-commander',
      true,
      cmdA.slot,
      false,
      noRepCmd.menu,
      noRepCmd.obs,
      c120.menu,
      c120.obs,
      'Report age 120 (== MEMORY_TICKS) must expire',
    );

    // Pending report (received = tick + 1) -> invisible!
    const wPend = makeAt120();
    wPend.mission!.current.reports[side] = makeReportAt(tick - 10, tick + 1);
    const gPend = evalSlotObservation(wPend, side, -1, frozenDuty, []);
    const cPend = evalSlotObservation(wPend, side, cmdA.slot, frozenDuty, cmdA.members);
    pushProbe(
      'pending-sighting-general',
      true,
      -1,
      false,
      noRepGen.menu,
      noRepGen.obs,
      gPend.menu,
      gPend.obs,
      'Undelivered report (received=tick+1) must be invisible',
    );
    pushProbe(
      'pending-sighting-commander',
      true,
      cmdA.slot,
      false,
      noRepCmd.menu,
      noRepCmd.obs,
      cPend.menu,
      cPend.obs,
      'Undelivered report (received=tick+1) must be invisible',
    );
  }

  // --- Probe 3: Dispatch filtering (pending, stale, cross-side, locked, transferred vs delivered owning) ---
  {
    const wClear = makeAt120();
    wClear.mission!.current.command!.dispatches = [];
    const clearGen = evalSlotObservation(wClear, side, -1, frozenDuty, []);
    const clearCmdA = evalSlotObservation(wClear, side, cmdA.slot, frozenDuty, cmdA.members);

    const makeDispatch = (source: number, observed: number, arrives: number) => ({
      source,
      observed,
      arrives,
      x: 10,
      z: 10,
      post: 0,
      cause: 'pressure' as const,
      strength: 0.6,
      losses: 0.2,
      eventTick: observed,
    });

    // (a) Delivered dispatch from owning unitA -> MUST change Commander A & General
    const wOwn = makeAt120();
    const orderTickA = wOwn.mission!.current.groups[unitAIdx].field!.order.tick;
    wOwn.mission!.current.command!.dispatches = [
      makeDispatch(unitAIdx, Math.max(tick - 5, orderTickA), tick),
    ];
    const ownGen = evalSlotObservation(wOwn, side, -1, frozenDuty, []);
    const ownCmdA = evalSlotObservation(wOwn, side, cmdA.slot, frozenDuty, cmdA.members);
    pushProbe(
      'dispatch-delivered-owning-general',
      true,
      -1,
      true,
      clearGen.menu,
      clearGen.obs,
      ownGen.menu,
      ownGen.obs,
      'Delivered dispatch from own unit must be visible to General',
    );
    pushProbe(
      'dispatch-delivered-owning-commander',
      true,
      cmdA.slot,
      true,
      clearCmdA.menu,
      clearCmdA.obs,
      ownCmdA.menu,
      ownCmdA.obs,
      "Delivered dispatch from owning commander's member must be visible",
    );

    // (b) Pending dispatch (arrives = tick + 1) -> invisible
    const wPendD = makeAt120();
    wPendD.mission!.current.command!.dispatches = [
      makeDispatch(unitAIdx, Math.max(tick - 5, orderTickA), tick + 1),
    ];
    const pendCmdA = evalSlotObservation(wPendD, side, cmdA.slot, frozenDuty, cmdA.members);
    pushProbe(
      'dispatch-pending-filtered',
      true,
      cmdA.slot,
      false,
      clearCmdA.menu,
      clearCmdA.obs,
      pendCmdA.menu,
      pendCmdA.obs,
      'Pending dispatch (arrives=tick+1) must be filtered',
    );

    // (c) Stale dispatch (observed before current order tick / expired age) -> invisible
    const wStale = makeAt120();
    wStale.mission!.current.command!.dispatches = [makeDispatch(unitAIdx, tick - 1000, tick)];
    const staleCmdA = evalSlotObservation(wStale, side, cmdA.slot, frozenDuty, cmdA.members);
    pushProbe(
      'dispatch-stale-filtered',
      true,
      cmdA.slot,
      false,
      clearCmdA.menu,
      clearCmdA.obs,
      staleCmdA.menu,
      staleCmdA.obs,
      'Stale dispatch (observed < order.tick) must be filtered',
    );

    // (d) Cross-side dispatch -> invisible
    const enemyIdx = wClear.formations.find((f) => f.armyId === otherSide)!.index;
    const wCross = makeAt120();
    wCross.mission!.current.command!.dispatches = [makeDispatch(enemyIdx, tick - 2, tick)];
    const crossCmdA = evalSlotObservation(wCross, side, cmdA.slot, frozenDuty, cmdA.members);
    pushProbe(
      'dispatch-cross-side-filtered',
      true,
      cmdA.slot,
      false,
      clearCmdA.menu,
      clearCmdA.obs,
      crossCmdA.menu,
      crossCmdA.obs,
      'Cross-side dispatch must be filtered',
    );

    // (e) Locked-source dispatch -> invisible
    const wLocked = makeAt120();
    wLocked.mission!.current.groups[unitAIdx].lock = 'hold';
    wLocked.mission!.current.command!.dispatches = [];
    const lockBase = evalSlotObservation(wLocked, side, cmdA.slot, frozenDuty, cmdA.members);
    wLocked.mission!.current.command!.dispatches = [
      makeDispatch(unitAIdx, Math.max(tick - 2, orderTickA), tick),
    ];
    const lockWithD = evalSlotObservation(wLocked, side, cmdA.slot, frozenDuty, cmdA.members);
    pushProbe(
      'dispatch-locked-source-filtered',
      true,
      cmdA.slot,
      false,
      lockBase.menu,
      lockBase.obs,
      lockWithD.menu,
      lockWithD.obs,
      'Dispatch from locked unit must be filtered',
    );

    // (f) Transferred-source dispatch (unitA moved from cmdA to cmdB): cmdA no longer sees unitA's dispatch
    const cmdAWithoutA = cmdA.members.filter((m) => m !== unitAIdx);
    if (cmdAWithoutA.length > 0) {
      const wTrClear = makeAt120();
      wTrClear.mission!.current.command!.dispatches = [];
      const trClearA = evalSlotObservation(wTrClear, side, cmdA.slot, frozenDuty, cmdAWithoutA);
      wTrClear.mission!.current.command!.dispatches = [
        makeDispatch(unitAIdx, Math.max(tick - 2, orderTickA), tick),
      ];
      const trWithA = evalSlotObservation(wTrClear, side, cmdA.slot, frozenDuty, cmdAWithoutA);
      pushProbe(
        'dispatch-transferred-source-isolated',
        true,
        cmdA.slot,
        false,
        trClearA.menu,
        trClearA.obs,
        trWithA.menu,
        trWithA.obs,
        "After unitA leaves cmdA's roster, unitA's dispatch must not leak into cmdA",
      );
    }
  }

  // --- Probe 4: Cross-command private state isolation (stock, stamina, dispatch of cmdB vs cmdA) ---
  {
    const wOther = makeAt120();
    const fB = wOther.formations[unitBIdx];
    fB.avgStamina = 0.05;
    wOther.mission!.current.groups[unitBIdx].tokens = 0;
    for (let i = fB.startAgentIdx; i < fB.startAgentIdx + fB.initialCount; i++) {
      wOther.ammo[i] = 0;
      wOther.stamina[i] = 0.05;
    }
    const orderTickB = wOther.mission!.current.groups[unitBIdx].field!.order.tick;
    wOther.mission!.current.command!.dispatches = [
      {
        source: unitBIdx,
        observed: Math.max(tick - 2, orderTickB),
        arrives: tick,
        x: 10,
        z: 10,
        post: 0,
        cause: 'pressure' as const,
        strength: 0.6,
        losses: 0.2,
        eventTick: Math.max(tick - 2, orderTickB),
      },
    ];
    const cmdAAfterOther = evalSlotObservation(wOther, side, cmdA.slot, frozenDuty, cmdA.members);
    pushProbe(
      'other-command-private-state-isolated',
      true,
      cmdA.slot,
      false,
      baseCmdA.menu,
      baseCmdA.obs,
      cmdAAfterOther.menu,
      cmdAAfterOther.obs,
      "Mutating sibling commander B's stock, stamina, and dispatch must NOT change commander A's inputs",
    );

    // Positive control on owning command A: mutating unitA's own stock & stamina MUST change cmdA!
    const wOwnMut = makeAt120();
    const fA = wOwnMut.formations[unitAIdx];
    fA.avgStamina = 0.05;
    wOwnMut.mission!.current.groups[unitAIdx].tokens = 0;
    for (let i = fA.startAgentIdx; i < fA.startAgentIdx + fA.initialCount; i++) {
      wOwnMut.ammo[i] = 0;
      wOwnMut.stamina[i] = 0.05;
    }
    const cmdAAfterOwn = evalSlotObservation(wOwnMut, side, cmdA.slot, frozenDuty, cmdA.members);
    pushProbe(
      'owning-command-private-state-positive',
      true,
      cmdA.slot,
      true,
      baseCmdA.menu,
      baseCmdA.obs,
      cmdAAfterOwn.menu,
      cmdAAfterOwn.obs,
      "Positive control: mutating owning commander A's own unit stock/stamina MUST change cmdA's inputs",
    );

    // Negative control: deliberately leaky offline reader MUST be caught!
    const leakyBase = leakyObserve(baseW, side, cmdA.slot, frozenDuty, cmdA.members, unitBIdx);
    const leakyPert = leakyObserve(wOther, side, cmdA.slot, frozenDuty, cmdA.members, unitBIdx);
    pushProbe(
      'negative-control-leaky-reader-caught',
      true,
      cmdA.slot,
      true,
      leakyBase.menu,
      leakyBase.obs,
      leakyPert.menu,
      leakyPert.obs,
      'Negative control: deliberately leaky offline reader leaking cmdB stamina into cmdA context[0] must be detected',
    );
  }

  // --- Probe 5: Higher-order General directive actually changes legal local choice/inputs ---
  {
    const altDuty: Directive = frozenDuty === 'press' ? 'protect' : 'press';
    const altCmdA = evalSlotObservation(baseW, side, cmdA.slot, altDuty, cmdA.members);
    pushProbe(
      'higher-order-directive-changes-local',
      true,
      cmdA.slot,
      true,
      baseCmdA.menu,
      baseCmdA.obs,
      altCmdA.menu,
      altCmdA.obs,
      `Switching General directive ${frozenDuty} -> ${altDuty} changes commander A's context/menu`,
    );
  }

  // Distinguish the public duty input from a genuine menu change. Use
  // an opening review with no order cooldown on the same initial members.
  const start = makeWorld(boardId, seed);
  while (start.tick < 19) start.step();
  const view = fairGeneralView(start, side);
  view.tick = 20;
  const b = chainBoard(start, start.mission!.current, view);
  const ready = b.units.filter((u) => u.available && !u.heldBack && u.sector === 0);
  const menu = (d: Directive) => tacticsFor(b, 0, d, ready, new Set()).map((t) => t.id);
  assert(menu('press').includes('drive') && !menu('press').includes('near'));
  assert(menu('protect').includes('near') && !menu('protect').includes('drive'));

  // Also ensure baseGen was referenced cleanly
  assert(baseGen.obs.context.length > 0);
  return outcomes;
}

export interface SightStudyReport {
  seeds: readonly number[];
  boards: readonly StudyBoardId[];
  stability: StabilityRow[];
  probes: ProbeOutcome[];
  leaksFound: ProbeOutcome[];
}

export function runFullSightStudy(
  seeds: readonly number[] = DEV_SEEDS,
  boards: readonly StudyBoardId[] = STUDY_BOARDS,
): SightStudyReport {
  const stability: StabilityRow[] = [];
  for (const boardId of boards) {
    for (const seed of seeds) {
      stability.push(checkReplayStability(boardId, seed, 320));
    }
  }
  const probes: ProbeOutcome[] = [
    ...runInformationBoundaryProbes('v3_district', seeds[0] ?? 16700000, 0),
    ...runInformationBoundaryProbes('v3_district', seeds[0] ?? 16700000, 1),
    ...runInformationBoundaryProbes('neon_salt_plain_standard', seeds[0] ?? 16700000, 0),
    ...runInformationBoundaryProbes('neon_salt_plain_standard', seeds[0] ?? 16700000, 1),
  ];
  const leaksFound = probes.filter((p) => !p.passed);
  return { seeds, boards, stability, probes, leaksFound };
}
