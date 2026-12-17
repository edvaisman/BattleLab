/** PR #125 diagnostic: round-trip recovery across handovers, reserve re-entries,
 * and player hold/release cycles, plus validator mutation battery distinguishing
 * single-snapshot invariants from history-dependent facts. */
import assert from 'node:assert/strict';
import { BattleSimulation, controlPoints, digestState } from '@battlelab/simulation-core';
import type { ArmyId } from '@battlelab/scenario-schema';
import { loadGame } from '../../apps/web/src/battleSetup.js';

export const RECOVERY_BOARDS = [
  'neon_salt_plain_standard',
  'neon_four_bells_standard',
  'neon_north_market_peer_40v40',
  'v3_ridge',
  'v3_district',
] as const;

export const RECOVERY_SEEDS = [17200000, 17200001, 17200002, 17200003] as const;
export const KNOWN_CONTROL_BOARD = 'neon_salt_plain_standard';
export const KNOWN_CONTROL_SEED = 16920000;

export type ChangeKind = 'handover' | 'reserve-reentry' | 'unavailable-reentry';

export interface DiscoveredEvent {
  board: string;
  seed: number;
  side: ArmyId;
  tick: number;
  kind: ChangeKind;
  unitIndex: number;
  unitId: string;
  from: number;
  to: number;
  reserveSince?: number;
}

export interface RecoveryCheckResult {
  board: string;
  seed: number;
  label: string;
  targetTick: number;
  offset: -1 | 0 | 1;
  captureTick: number;
  horizonTicks: number;
  reviewsCompared: number;
  transfersAtTarget: Array<{ side: ArmyId; unit: number; from: number; to: number }>;
  ownerChanges: Array<{ side: ArmyId; unit: number; from: string; to: string }>;
  fullCompletion: boolean;
  typedArraysSurvived: boolean;
  digestMatch: boolean;
  ownershipMatch: boolean;
  legsMatch: boolean;
  movementMatch: boolean;
  finalScoreMatch: boolean;
  finalTick: number;
  winner: number;
  portableReplayChecked: boolean;
  portableReplayMatch: boolean | null;
}

export interface MutationCaseResult {
  name: string;
  verifiableFromSingleSnapshot: boolean;
  expectedAccepted: boolean;
  actuallyAccepted: boolean;
  classification:
    | 'expected-accept'
    | 'expected-reject'
    | 'false-acceptance'
    | 'false-rejection'
    | 'history-dependent-accept';
  errorMessage: string | null;
  detail: string;
}

function chainOf(w: BattleSimulation, side: ArmyId) {
  return w.mission!.current.generalDecision?.sides[side].chain;
}

function ownershipDigest(w: BattleSimulation): string {
  return digestState(
    ([0, 1] as const).map((side) => {
      const c = chainOf(w, side);
      return c
        ? {
            directive: c.directive,
            focus: c.focus,
            members: c.commanders.map((r) => r.members),
            reserves: c.reserves,
            unavailable: c.unavailable,
            transfers: c.transfers,
          }
        : null;
    }),
  );
}

function legsDigest(w: BattleSimulation): string {
  return digestState(
    w.mission!.current.groups.map((g) => ({
      intent: g.intent,
      leg: g.field?.leg ?? null,
    })),
  );
}

function movementDigest(w: BattleSimulation): string {
  return digestState(w.formations.map((f) => [f.id, f.aliveCount, f.centroidX, f.centroidZ]));
}

function scoreTuple(w: BattleSimulation) {
  const s = w.mission!.current;
  return {
    winner: w.winnerArmyId,
    reason: s.score.reason ?? '',
    points: s.score.controlTicks ? controlPoints(s.score.controlTicks) : [0, 0],
  };
}

export function discoverAuthorityChanges(board: string, seed: number, maxTicks = 1500): DiscoveredEvent[] {
  const game = loadGame(board);
  assert(game, `Unknown board: ${board}`);
  game.seed = seed;
  game.mission!.generals = ['command-rules', 'command-rules'];
  const w = new BattleSimulation(game, false);
  const limit = Math.min(maxTicks, w.mission!.spec.seconds * 20);
  const events: DiscoveredEvent[] = [];

  while (w.winnerArmyId < 0 && w.tick < limit) {
    w.step();
    if (w.tick % 100 !== 20) continue;
    for (const side of [0, 1] as const) {
      const c = chainOf(w, side);
      if (!c) continue;
      for (const t of c.transfers) {
        const kind: ChangeKind =
          t.from === -1 ? 'reserve-reentry' : t.from === -2 ? 'unavailable-reentry' : 'handover';
        events.push({
          board,
          seed,
          side,
          tick: w.tick,
          kind,
          unitIndex: t.unit,
          unitId: w.formations[t.unit]?.id ?? String(t.unit),
          from: t.from,
          to: t.to,
          reserveSince: t.reserveSince,
        });
      }
    }
  }
  return events;
}

export function runRecoveryTriplet(
  board: string,
  seed: number,
  targetTick: number,
  opts: {
    label: string;
    offsets?: readonly (-1 | 0 | 1)[];
    horizonTicks?: number;
    fullCompletion?: boolean;
    playerHold?: { unitIndex: number; holdAt: number; releaseAt: number };
    checkPortableReplay?: boolean;
  },
): RecoveryCheckResult[] {
  const results: RecoveryCheckResult[] = [];
  const offsets: readonly (-1 | 0 | 1)[] = [-1, 0, 1];

  for (const offset of opts.offsets ?? offsets) {
    const captureTick = targetTick + offset;
    assert(captureTick > 0, 'Choose a boundary with a real preceding tick');
    const transfersAtTarget: RecoveryCheckResult['transfersAtTarget'] = [];
    const ownerChanges: RecoveryCheckResult['ownerChanges'] = [];
    let reviewsCompared = 0;
    const game = loadGame(board);
    assert(game, `Unknown board: ${board}`);
    game.seed = seed;
    game.mission!.generals = ['command-rules', 'command-rules'];

    const sim = new BattleSimulation(game, false);
    const fullLimit = sim.mission!.spec.seconds * 20;

    const owners = () => {
      const all = new Map<number, string>();
      for (const side of [0, 1] as const) {
        const c = chainOf(sim, side);
        if (!c) continue;
        for (const r of c.commanders) for (const i of r.members) all.set(i, 'commander-' + r.slot);
        for (const i of c.reserves) all.set(i, 'reserve');
        for (const i of c.unavailable) all.set(i, 'unavailable');
      }
      return all;
    };
    let before = new Map<number, string>();
    function advance() {
      if (sim.tick === targetTick - 1) before = owners();
      sim.step();
      if (sim.tick === targetTick) {
        for (const side of [0, 1] as const) {
          if (sim.mission!.current.generalDecision?.sides[side].lastReviewTick === targetTick)
            for (const t of chainOf(sim, side)!.transfers)
              transfersAtTarget.push({ side, unit: t.unit, from: t.from, to: t.to });
        }
        for (const [unit, to] of owners()) {
          const from = before.get(unit) ?? 'none';
          if (from !== to) ownerChanges.push({ side: sim.formations[unit].armyId as ArmyId, unit, from, to });
        }
      }
    }
    while (sim.tick < captureTick && sim.winnerArmyId < 0) {
      if (opts.playerHold) {
        if (sim.tick === opts.playerHold.holdAt - 1) {
          assert(sim.mission!.queue(sim, opts.playerHold.unitIndex, 'hold'), 'Expected legal player hold');
        }
        if (sim.tick === opts.playerHold.releaseAt - 1) {
          assert(
            sim.mission!.queue(sim, opts.playerHold.unitIndex, 'release'),
            'Expected legal player release',
          );
        }
      }
      advance();
    }
    assert.equal(sim.tick, captureTick, 'World ended before the requested boundary');
    const snap = sim.captureSnapshot();
    const cloned = structuredClone(snap);
    const typedArraysSurvived =
      cloned.kinematicsA instanceof Float32Array &&
      cloned.kinematicsB instanceof Float32Array &&
      cloned.ammo instanceof Uint16Array;

    const recoveredGame = structuredClone(sim.scenario);
    const recovered = new BattleSimulation(recoveredGame, false);
    recovered.resumeMission(cloned);
    assert.equal(sim.getStateDigest(), recovered.getStateDigest(), 'Immediate state mismatch');

    const endTick = opts.fullCompletion
      ? fullLimit
      : Math.min(fullLimit, captureTick + (opts.horizonTicks ?? 220));

    while (sim.tick < endTick && sim.winnerArmyId < 0) {
      if (opts.playerHold) {
        if (sim.tick === opts.playerHold.holdAt - 1) {
          assert(sim.mission!.queue(sim, opts.playerHold.unitIndex, 'hold'), 'Expected legal player hold');
          assert(
            recovered.mission!.queue(recovered, opts.playerHold.unitIndex, 'hold'),
            'Expected legal player hold',
          );
        }
        if (sim.tick === opts.playerHold.releaseAt - 1) {
          assert(
            sim.mission!.queue(sim, opts.playerHold.unitIndex, 'release'),
            'Expected legal player release',
          );
          assert(
            recovered.mission!.queue(recovered, opts.playerHold.unitIndex, 'release'),
            'Expected legal player release',
          );
        }
      }
      advance();
      recovered.step();
      assert.equal(sim.tick, recovered.tick);
      assert.equal(sim.winnerArmyId, recovered.winnerArmyId);
      if (sim.tick % 100 === 20) {
        reviewsCompared++;
        assert.equal(ownershipDigest(sim), ownershipDigest(recovered), 'Ownership diverged at ' + sim.tick);
        assert.equal(legsDigest(sim), legsDigest(recovered), 'Legs diverged at ' + sim.tick);
        assert.equal(movementDigest(sim), movementDigest(recovered), 'Motion diverged at ' + sim.tick);
      }
    }

    if (opts.fullCompletion) assert(sim.winnerArmyId >= 0, 'Expected a completed match');
    assert(sim.tick > targetTick, 'No post-boundary evidence');
    const digestMatch = sim.getStateDigest() === recovered.getStateDigest();
    const ownershipMatch = ownershipDigest(sim) === ownershipDigest(recovered);
    const legsMatch = legsDigest(sim) === legsDigest(recovered);
    const movementMatch = movementDigest(sim) === movementDigest(recovered);
    const finalScoreMatch = JSON.stringify(scoreTuple(sim)) === JSON.stringify(scoreTuple(recovered));

    let portableReplayChecked = false;
    let portableReplayMatch: boolean | null = null;
    if (opts.checkPortableReplay && offset === 0) {
      portableReplayChecked = true;
      // Normal portable replay: JSON round-trip of scenario + recorded mission.orders from tick 0
      const portableScenario = JSON.parse(JSON.stringify(sim.scenario));
      const replayed = new BattleSimulation(portableScenario, false);
      while (replayed.tick < sim.tick && replayed.winnerArmyId < 0) {
        replayed.step();
      }
      portableReplayMatch =
        replayed.getStateDigest() === sim.getStateDigest() &&
        replayed.getStateDigest() === recovered.getStateDigest();
    }

    results.push({
      board,
      seed,
      label: opts.label,
      targetTick,
      offset,
      captureTick,
      horizonTicks: sim.tick - captureTick,
      reviewsCompared,
      ownerChanges,
      transfersAtTarget,
      fullCompletion: Boolean(opts.fullCompletion && sim.winnerArmyId >= 0),
      typedArraysSurvived,
      digestMatch,
      ownershipMatch,
      legsMatch,
      movementMatch,
      finalScoreMatch,
      finalTick: sim.tick,
      winner: sim.winnerArmyId,
      portableReplayChecked,
      portableReplayMatch,
    });
  }

  return results;
}

export function runValidatorMutationBattery(
  board = KNOWN_CONTROL_BOARD,
  seed = KNOWN_CONTROL_SEED,
  captureTick = 1020,
): MutationCaseResult[] {
  const game = loadGame(board)!;
  game.seed = seed;
  game.mission!.generals = ['command-rules', 'command-rules'];
  const sim = new BattleSimulation(game, false);
  while (sim.tick < captureTick && sim.winnerArmyId < 0) sim.step();
  assert.equal(sim.tick, captureTick);
  const baseSnap = sim.captureSnapshot();
  const last = chainOf(sim, 0)!;
  const current = sim.mission!.current.generalDecision!.sides[0];
  assert.equal(current.lastReviewTick, captureTick);
  assert.equal(last.directive, 'continue', 'Mutation fixture needs a non-transfer directive');
  assert(last.commanders.length > 1 && last.commanders[0].members.length > 0);

  // Helper to run one mutation against BattleSimulation.resumeMission
  const testCase = (
    name: string,
    verifiableFromSingleSnapshot: boolean,
    expectedAccepted: boolean,
    detail: string,
    mutate: (snap: ReturnType<BattleSimulation['captureSnapshot']>) => void,
  ): MutationCaseResult => {
    const cloned = structuredClone(baseSnap);
    mutate(cloned);
    const g = loadGame(board)!;
    g.seed = seed;
    g.mission!.generals = ['command-rules', 'command-rules'];
    const target = new BattleSimulation(g, false);
    let actuallyAccepted = true;
    let errorMessage: string | null = null;
    try {
      target.resumeMission(cloned);
    } catch (err) {
      actuallyAccepted = false;
      errorMessage = err instanceof Error ? err.message : String(err);
    }
    let classification: MutationCaseResult['classification'];
    if (expectedAccepted && actuallyAccepted) classification = 'expected-accept';
    else if (!expectedAccepted && !actuallyAccepted) classification = 'expected-reject';
    else if (expectedAccepted && !actuallyAccepted) classification = 'false-rejection';
    else if (!verifiableFromSingleSnapshot && actuallyAccepted) classification = 'history-dependent-accept';
    else classification = 'false-acceptance';

    return {
      name,
      verifiableFromSingleSnapshot,
      expectedAccepted,
      actuallyAccepted,
      classification,
      errorMessage,
      detail,
    };
  };

  const ownSide0 = sim.formations.filter((f) => f.armyId === 0).map((f) => f.index);
  const enemySide1 = sim.formations.filter((f) => f.armyId === 1).map((f) => f.index);
  const u0 = ownSide0[0];
  const e0 = enemySide1[0];

  return [
    testCase(
      'unmodified-control',
      true,
      true,
      'Unchanged structuredClone snapshot at tick 1020 must be accepted.',
      () => {},
    ),
    testCase(
      'self-partnership',
      true,
      false,
      `Set side 0 unit ${u0} order.partner = ${u0} (self-link). Single-snapshot verifiable.`,
      (snap) => {
        snap.mission!.groups[u0].field!.order.partner = u0;
      },
    ),
    testCase(
      'cross-side-partner',
      true,
      false,
      `Set side 0 unit ${u0} order.partner = ${e0} (enemy unit). Single-snapshot verifiable.`,
      (snap) => {
        snap.mission!.groups[u0].field!.order.partner = e0;
      },
    ),
    testCase(
      'cross-side-roster-claim',
      true,
      false,
      `Add enemy unit ${e0} to side 0 commander 0 members. Single-snapshot verifiable.`,
      (snap) => {
        snap.mission!.generalDecision!.sides[0].chain!.commanders[0].members.push(e0);
      },
    ),
    testCase(
      'other-sector-issuer-claim',
      true,
      false,
      'Contradict issuer and roster at the review itself by assigning another valid slot.',
      (snap) => {
        const chain = snap.mission!.generalDecision!.sides[0].chain!;
        const slot0Unit = chain.commanders[0].members[0];
        const otherSlot = chain.commanders.length > 1 ? 1 : 0;
        snap.mission!.groups[slot0Unit].field!.order.issuer = {
          slot: otherSlot,
          duty: 'continue',
          tactic: 'near',
        };
      },
    ),
    testCase(
      'invalid-sector-issuer-slot',
      true,
      false,
      'Set unit order.issuer.slot = 99 (out of bounds). Single-snapshot verifiable.',
      (snap) => {
        snap.mission!.groups[u0].field!.order.issuer = {
          slot: 99,
          duty: 'continue',
          tactic: 'near',
        };
      },
    ),
    testCase(
      'impossible-reserve-timestamp-zero',
      true,
      false,
      'Inject transfer with from=-1 and reserveSince=0. Single-snapshot verifiable.',
      (snap) => {
        const chain = snap.mission!.generalDecision!.sides[0].chain!;
        const member = chain.commanders[0].members[0];
        chain.transfers = [{ unit: member, from: -1, to: 0, reserveSince: 0 }];
      },
    ),
    testCase(
      'impossible-reserve-timestamp-at-review',
      true,
      false,
      'Inject transfer with from=-1 and reserveSince=lastReviewTick. Single-snapshot verifiable.',
      (snap) => {
        const side0 = snap.mission!.generalDecision!.sides[0];
        const chain = side0.chain!;
        const member = chain.commanders[0].members[0];
        chain.transfers = [{ unit: member, from: -1, to: 0, reserveSince: side0.lastReviewTick }];
      },
    ),
    testCase(
      'conflicting-player-lock-at-review',
      true,
      false,
      'Inject a hold at the review while the unit is still owned. This is invalid even with no delegated order. A hold after a review is legal.',
      (snap) => {
        const chain = snap.mission!.generalDecision!.sides[0].chain!;
        const member = chain.commanders[0].members[0];
        snap.mission!.groups[member].lock = 'hold';
        snap.mission!.groups[member].field!.order.method = 'push';
        snap.mission!.groups[member].field!.order.issuer = {
          slot: 0,
          duty: 'continue',
          tactic: 'near',
        };
      },
    ),
    testCase(
      'missing-commander',
      true,
      false,
      'Pop last commander from chain.commanders. Single-snapshot verifiable.',
      (snap) => {
        snap.mission!.generalDecision!.sides[0].chain!.commanders.pop();
      },
    ),
    testCase(
      'duplicate-roster-member',
      true,
      false,
      'Duplicate a unit into both commander 0 members and chain.reserves. Single-snapshot verifiable.',
      (snap) => {
        const chain = snap.mission!.generalDecision!.sides[0].chain!;
        chain.reserves.push(chain.commanders[0].members[0]);
      },
    ),
    testCase(
      'duplicate-transfer-unit',
      true,
      false,
      'Emit two transfer entries for the same unit in chain.transfers. Single-snapshot verifiable.',
      (snap) => {
        const chain = snap.mission!.generalDecision!.sides[0].chain!;
        const member = chain.commanders[0].members[0];
        chain.transfers = [
          { unit: member, from: -1, to: 0, reserveSince: 100 },
          { unit: member, from: -2, to: 0 },
        ];
      },
    ),
    testCase(
      'false-handoff-source-self',
      true,
      false,
      'Inject transfer with from === to (0 -> 0). Single-snapshot verifiable.',
      (snap) => {
        const chain = snap.mission!.generalDecision!.sides[0].chain!;
        const member = chain.commanders[0].members[0];
        chain.transfers = [{ unit: member, from: 0, to: 0 }];
      },
    ),
    testCase(
      'transfer-during-continue',
      true,
      false,
      'Add a transfer to a continue directive. Its mere existence contradicts the directive even without a prior roster.',
      (snap) => {
        const chain = snap.mission!.generalDecision!.sides[0].chain!;
        const member = chain.commanders[0].members[0];
        chain.transfers = [{ unit: member, from: -2, to: 0 }];
      },
    ),
  ];
}
