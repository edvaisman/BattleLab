import { LifecycleState, unpackLifecycle } from '../../../types.js';
import type { BattleSimulation } from '../../../BattleSimulation.js';
import {
  ensureGearInitialized,
  getDetachedIndicesForParent,
  measureAgentsConservation,
  registerParentBaseline,
  verifyHierarchyConservation,
} from './conservation.js';
import {
  clampToLimit,
  isWithinLimit,
  type CommanderMandate,
  type DeputyCommand,
  type DeputyContingency,
  type DeputyOrderKind,
  type DeputyOutcome,
  type DeputyReceipt,
  type GeographicLimit,
  type HierarchyReport,
  type OfficerState,
  type OutcomeCounters,
  type SectorLoan,
  type SplitReuniteConservationRecord,
  type SubformationState,
  type V4DeputiesState,
} from './types.js';

function nextId(state: V4DeputiesState, prefix: string): string {
  state.nextSeq += 1;
  return `${prefix}-${state.nextSeq}`;
}

export function createV4DeputiesState(enabled = true): V4DeputiesState {
  return {
    enabled,
    commanders: {},
    commands: [],
    receipts: [],
    subformations: {},
    loans: [],
    conservationBaseline: {},
    gearByAgent: [],
    invariantViolations: [],
    invariantChecksRun: 0,
    eventLog: [],
    outcomeCounters: {
      achieved: 0,
      refused_with_cause: 0,
      late: 0,
      overridden: 0,
      silently_abandoned: 0,
    },
    nextSeq: 0,
    lastTick: 0,
    splitReuniteHistory: [],
  };
}

export function cloneV4DeputiesState(state: V4DeputiesState): V4DeputiesState {
  return JSON.parse(JSON.stringify(state)) as V4DeputiesState;
}

export function recomputeOutcomeCounters(state: V4DeputiesState): OutcomeCounters {
  const counters: OutcomeCounters = {
    achieved: 0,
    refused_with_cause: 0,
    late: 0,
    overridden: 0,
    silently_abandoned: 0,
  };
  for (const cmd of state.commands) {
    if (cmd.outcome) {
      counters[cmd.outcome] += 1;
    }
  }
  state.outcomeCounters = counters;
  return counters;
}

function recordReceipt(
  state: V4DeputiesState,
  cmd: DeputyCommand,
  tick: number,
  outcome: DeputyOutcome,
  reason: string,
  deliveredViaOfficerId: string,
  partialExecution = false,
): DeputyReceipt {
  const receipt: DeputyReceipt = {
    id: nextId(state, 'rcpt'),
    commandId: cmd.id,
    commanderId: cmd.commanderId,
    targetUnitId: cmd.targetUnitId,
    ackedAtTick: cmd.issuedAtTick,
    resolvedAtTick: tick,
    outcome,
    reason,
    deliveredViaOfficerId,
    partialExecution,
  };
  cmd.status = 'resolved';
  cmd.outcome = outcome;
  cmd.outcomeReason = reason;
  cmd.completedAtTick = tick;
  cmd.receiptId = receipt.id;
  state.receipts.push(receipt);
  recomputeOutcomeCounters(state);
  return receipt;
}

export interface RegisterCommanderInput {
  id: string;
  name: string;
  armyId: number;
  sectorId: string;
  formationIndices: number[];
  mission: string;
  geographicLimit: GeographicLimit;
  deadlineTick: number;
  initialReserveCount: number;
  contingency: Omit<DeputyContingency, 'triggered'>;
  officer: { id: string; name: string; rank: string };
  deputyPool: Array<{ id: string; name: string; rank: string }>;
}

export function registerCommanderMandate(
  sim: BattleSimulation,
  state: V4DeputiesState,
  input: RegisterCommanderInput,
): CommanderMandate {
  ensureGearInitialized(sim, state);
  for (const fIdx of input.formationIndices) {
    registerParentBaseline(sim, state, fIdx);
  }
  const officer: OfficerState = {
    id: input.officer.id,
    name: input.officer.name,
    rank: input.officer.rank,
    alive: true,
    delayedUntilTick: 0,
    delayTicksRemaining: 0,
    successionChain: [input.officer.id],
  };
  const deputyPool: OfficerState[] = input.deputyPool.map((d) => ({
    id: d.id,
    name: d.name,
    rank: d.rank,
    alive: true,
    delayedUntilTick: 0,
    delayTicksRemaining: 0,
    successionChain: [d.id],
  }));
  const mandate: CommanderMandate = {
    id: input.id,
    name: input.name,
    armyId: input.armyId,
    sectorId: input.sectorId,
    formationIndices: [...input.formationIndices],
    mission: input.mission,
    geographicLimit: { ...input.geographicLimit },
    deadlineTick: input.deadlineTick,
    initialReserveCount: input.initialReserveCount,
    remainingReserveCount: input.initialReserveCount,
    contingency: { ...input.contingency, triggered: false },
    officer,
    deputyPool,
    fallbackExecuted: false,
    partialExecution: false,
    subformationIds: [],
  };
  state.commanders[mandate.id] = mandate;
  state.eventLog.push({
    tick: sim.tick,
    type: 'mandate_registered',
    actor: mandate.id,
    message: `Mandate "${mandate.mission}" registered for sector ${mandate.sectorId} (deadline tick ${mandate.deadlineTick}, reserve ${mandate.initialReserveCount})`,
  });
  return mandate;
}

export function reportOfficerDelay(
  sim: BattleSimulation,
  state: V4DeputiesState,
  commanderId: string,
  delayTicks: number,
  reason: string,
): void {
  const cmdr = state.commanders[commanderId];
  if (!cmdr) throw new RangeError(`Unknown commander ${commanderId}`);
  cmdr.officer.delayedUntilTick = Math.max(cmdr.officer.delayedUntilTick, sim.tick + delayTicks);
  cmdr.officer.delayTicksRemaining = Math.max(0, cmdr.officer.delayedUntilTick - sim.tick);
  state.eventLog.push({
    tick: sim.tick,
    type: 'officer_delayed',
    actor: commanderId,
    target: cmdr.officer.id,
    message: `Officer ${cmdr.officer.name} delayed ${delayTicks} ticks: ${reason}`,
  });
}

export function incapacitateOfficer(
  sim: BattleSimulation,
  state: V4DeputiesState,
  commanderId: string,
  reason: string,
): { lostOfficerId: string; successorId: string | null } {
  const cmdr = state.commanders[commanderId];
  if (!cmdr) throw new RangeError(`Unknown commander ${commanderId}`);
  const lostOfficerId = cmdr.officer.id;
  cmdr.officer.alive = false;
  cmdr.officer.incapacitatedAtTick = sim.tick;
  state.eventLog.push({
    tick: sim.tick,
    type: 'officer_lost',
    actor: commanderId,
    target: lostOfficerId,
    message: `Officer ${cmdr.officer.name} incapacitated at tick ${sim.tick}: ${reason}`,
  });

  const nextDeputyIdx = cmdr.deputyPool.findIndex((d) => d.alive);
  if (nextDeputyIdx >= 0) {
    const successor = cmdr.deputyPool[nextDeputyIdx];
    const priorChain = [...cmdr.officer.successionChain];
    cmdr.officer.successorId = successor.id;
    successor.successionChain = [...priorChain, successor.id];
    cmdr.officer = successor;
    cmdr.deputyPool.splice(nextDeputyIdx, 1);
    state.eventLog.push({
      tick: sim.tick,
      type: 'officer_succession',
      actor: commanderId,
      target: successor.id,
      message: `${successor.name} (${successor.rank}) assumed command from ${lostOfficerId}; chain=${successor.successionChain.join('->')}`,
    });
    return { lostOfficerId, successorId: successor.id };
  }

  return { lostOfficerId, successorId: null };
}

export interface IssueCommandInput {
  issuerId: string;
  commanderId: string;
  targetUnitId: string;
  parentFormationIdx: number;
  subformationId?: string;
  kind: DeputyOrderKind;
  goalX: number;
  goalZ: number;
  deadlineTick: number;
  geographicLimit?: GeographicLimit;
  priority?: number;
  isLoanOrder?: boolean;
  isContingency?: boolean;
}

export function issueDeputyCommand(
  sim: BattleSimulation,
  state: V4DeputiesState,
  input: IssueCommandInput,
): { command: DeputyCommand; receipt?: DeputyReceipt } {
  const cmdr = state.commanders[input.commanderId];
  if (!cmdr) throw new RangeError(`Unknown commander ${input.commanderId}`);
  const limit = input.geographicLimit ? { ...input.geographicLimit } : { ...cmdr.geographicLimit };
  const delayRemaining = cmdr.officer.alive ? Math.max(0, cmdr.officer.delayedUntilTick - sim.tick) : 0;

  const cmd: DeputyCommand = {
    id: nextId(state, 'cmd'),
    issuedAtTick: sim.tick,
    executeAfterTick: sim.tick + delayRemaining,
    issuerId: input.issuerId,
    commanderId: input.commanderId,
    targetUnitId: input.targetUnitId,
    parentFormationIdx: input.parentFormationIdx,
    subformationId: input.subformationId,
    kind: input.kind,
    goalX: input.goalX,
    goalZ: input.goalZ,
    deadlineTick: input.deadlineTick,
    geographicLimit: limit,
    priority: input.priority ?? 1,
    isLoanOrder: input.isLoanOrder,
    isContingency: input.isContingency,
    status: delayRemaining > 0 ? 'pending' : 'active',
  };
  state.commands.push(cmd);

  // Check if officer is lost with no successor
  if (!cmdr.officer.alive) {
    const receipt = recordReceipt(
      state,
      cmd,
      sim.tick,
      'refused_with_cause',
      `no_living_officer_for_${cmdr.id}`,
      cmdr.officer.id,
    );
    state.eventLog.push({
      tick: sim.tick,
      type: 'command_refused',
      actor: cmdr.id,
      target: cmd.id,
      message: `Command ${cmd.id} refused: no living officer in succession chain`,
    });
    return { command: cmd, receipt };
  }

  // Enforce geographic boundary limit
  if (!isWithinLimit(input.goalX, input.goalZ, limit)) {
    const receipt = recordReceipt(
      state,
      cmd,
      sim.tick,
      'refused_with_cause',
      `outside_geographic_limit_(${input.goalX.toFixed(1)},${input.goalZ.toFixed(1)})`,
      cmdr.officer.id,
    );
    state.eventLog.push({
      tick: sim.tick,
      type: 'command_refused',
      actor: cmdr.id,
      target: cmd.id,
      message: `Command ${cmd.id} (${cmd.kind}) refused: target (${input.goalX.toFixed(1)}, ${input.goalZ.toFixed(1)}) outside limit [${limit.minX},${limit.maxX}]x[${limit.minZ},${limit.maxZ}]`,
    });
    return { command: cmd, receipt };
  }

  // Override any prior active/pending command for the exact same targetUnitId in the same hierarchy
  for (const prior of state.commands) {
    if (prior.id === cmd.id) continue;
    if (prior.targetUnitId === cmd.targetUnitId && prior.status !== 'resolved') {
      prior.overriddenByCommandId = cmd.id;
      recordReceipt(
        state,
        prior,
        sim.tick,
        'overridden',
        `overridden_by_${cmd.id}_${cmd.kind}`,
        cmdr.officer.id,
      );
      state.eventLog.push({
        tick: sim.tick,
        type: 'command_overridden',
        actor: cmdr.id,
        target: prior.id,
        message: `Command ${prior.id} overridden by ${cmd.id} (${cmd.kind})`,
      });
    }
  }

  cmdr.activeOrderId = cmd.id;
  state.eventLog.push({
    tick: sim.tick,
    type: 'command_issued',
    actor: cmdr.id,
    target: cmd.id,
    message: `Command ${cmd.id} (${cmd.kind}) issued to ${cmd.targetUnitId} -> (${cmd.goalX.toFixed(1)}, ${cmd.goalZ.toFixed(1)}), deadline tick ${cmd.deadlineTick}${delayRemaining > 0 ? `, delayed ${delayRemaining}t` : ''}`,
  });
  return { command: cmd };
}

export interface SplitSubformationInput {
  parentFormationIdx: number;
  commanderId: string;
  count: number;
  orderKind: DeputyOrderKind;
  goalX: number;
  goalZ: number;
  deadlineTick: number;
  geographicLimit?: GeographicLimit;
}

export function splitSubformation(
  sim: BattleSimulation,
  state: V4DeputiesState,
  input: SplitSubformationInput,
): { subformation: SubformationState; command: DeputyCommand; receipt?: DeputyReceipt } {
  ensureGearInitialized(sim, state);
  registerParentBaseline(sim, state, input.parentFormationIdx);

  const form = sim.formations[input.parentFormationIdx];
  if (!form) throw new RangeError(`Unknown formation index ${input.parentFormationIdx}`);
  const cmdr = state.commanders[input.commanderId];
  if (!cmdr) throw new RangeError(`Unknown commander ${input.commanderId}`);

  const detachedAlready = getDetachedIndicesForParent(state, input.parentFormationIdx);
  const eligible: number[] = [];
  for (let i = form.startAgentIdx; i < form.startAgentIdx + form.initialCount; i++) {
    if (detachedAlready.has(i)) continue;
    if (unpackLifecycle(sim.identityPacked[i]) === LifecycleState.ALIVE) {
      eligible.push(i);
    }
  }
  if (input.count <= 0 || input.count > eligible.length) {
    throw new RangeError(
      `Cannot split ${input.count} alive agents from formation ${input.parentFormationIdx}; only ${eligible.length} available`,
    );
  }

  // Deterministic slice from tail of eligible agents so parent front rank stays intact
  const agentIndices = eligible.slice(eligible.length - input.count);
  const subId = nextId(state, 'sub');
  const limit = input.geographicLimit ? { ...input.geographicLimit } : { ...cmdr.geographicLimit };

  const { command, receipt } = issueDeputyCommand(sim, state, {
    issuerId: input.commanderId,
    commanderId: input.commanderId,
    targetUnitId: subId,
    parentFormationIdx: input.parentFormationIdx,
    subformationId: subId,
    kind: input.orderKind,
    goalX: input.goalX,
    goalZ: input.goalZ,
    deadlineTick: input.deadlineTick,
    geographicLimit: limit,
    priority: 2,
  });

  const conservationAtDetach = measureAgentsConservation(sim, agentIndices, state.gearByAgent);
  const subformation: SubformationState = {
    id: subId,
    parentFormationIdx: input.parentFormationIdx,
    parentUnitId: form.id,
    armyId: form.armyId,
    commanderId: input.commanderId,
    originalCommanderId: input.commanderId,
    orderId: command.id,
    goalX: input.goalX,
    goalZ: input.goalZ,
    active: !receipt, // if refused immediately, do not keep detached
    agentIndices,
    detachedAtTick: sim.tick,
    conservationAtDetach,
  };

  if (subformation.active) {
    state.subformations[subId] = subformation;
    cmdr.subformationIds.push(subId);
    state.eventLog.push({
      tick: sim.tick,
      type: 'subformation_split',
      actor: cmdr.id,
      target: subId,
      message: `Split ${agentIndices.length} alive agents from ${form.id} into ${subId} executing "${input.orderKind}" -> (${input.goalX.toFixed(1)}, ${input.goalZ.toFixed(1)})`,
    });
    verifyHierarchyConservation(sim, state);
  }

  return { subformation, command, receipt };
}

export function reuniteSubformation(
  sim: BattleSimulation,
  state: V4DeputiesState,
  subformationId: string,
): SplitReuniteConservationRecord {
  const sub = state.subformations[subformationId];
  if (!sub) throw new RangeError(`Unknown subformation ${subformationId}`);
  if (!sub.active) throw new Error(`Subformation ${subformationId} already reunited`);

  const before = measureAgentsConservation(sim, sub.agentIndices, state.gearByAgent);

  // Close any open command on this subformation so nothing is silently abandoned
  const openCmd = state.commands.find(
    (c) => c.targetUnitId === sub.id && c.status !== 'resolved',
  );
  if (openCmd) {
    const cmdr = state.commanders[sub.commanderId];
    const outcome: DeputyOutcome = sim.tick <= openCmd.deadlineTick ? 'achieved' : 'late';
    recordReceipt(
      state,
      openCmd,
      sim.tick,
      outcome,
      `reunited_with_parent_${sub.parentUnitId}`,
      cmdr?.officer.id ?? sub.commanderId,
    );
  }

  sub.active = false;
  sub.reunitedAtTick = sim.tick;
  const after = measureAgentsConservation(sim, sub.agentIndices, state.gearByAgent);
  sub.conservationAtReunite = after;

  const exactMatch =
    before.agentCount === after.agentCount &&
    before.maxHpSum === after.maxHpSum &&
    before.hpSum === after.hpSum &&
    before.ammoSum === after.ammoSum &&
    before.staminaSum === after.staminaSum &&
    before.fatigueSum === after.fatigueSum &&
    before.gearSum === after.gearSum;

  const record: SplitReuniteConservationRecord = {
    subformationId: sub.id,
    parentFormationIdx: sub.parentFormationIdx,
    detachedAtTick: sub.detachedAtTick,
    reunitedAtTick: sim.tick,
    countBefore: before.agentCount,
    countAfter: after.agentCount,
    maxHpBefore: before.maxHpSum,
    maxHpAfter: after.maxHpSum,
    hpBefore: before.hpSum,
    hpAfter: after.hpSum,
    ammoBefore: before.ammoSum,
    ammoAfter: after.ammoSum,
    staminaBefore: before.staminaSum,
    staminaAfter: after.staminaSum,
    fatigueBefore: before.fatigueSum,
    fatigueAfter: after.fatigueSum,
    gearBefore: before.gearSum,
    gearAfter: after.gearSum,
    exactMatch,
  };
  state.splitReuniteHistory.push(record);

  state.eventLog.push({
    tick: sim.tick,
    type: 'subformation_reunite',
    actor: sub.commanderId,
    target: sub.id,
    message: `Reunited ${sub.id} (${after.agentCount} agents) into ${sub.parentUnitId}; exactMatch=${exactMatch}`,
  });

  verifyHierarchyConservation(sim, state);
  return record;
}

export interface LoanInput {
  fromCommanderId: string;
  toCommanderId: string;
  subformationId: string;
  returnByTick: number;
  reason: string;
  newGoalX?: number;
  newGoalZ?: number;
}

export function loanSubformationToSector(
  sim: BattleSimulation,
  state: V4DeputiesState,
  input: LoanInput,
): { loan: SectorLoan; command: DeputyCommand; receipt?: DeputyReceipt } {
  const fromCmdr = state.commanders[input.fromCommanderId];
  const toCmdr = state.commanders[input.toCommanderId];
  const sub = state.subformations[input.subformationId];
  if (!fromCmdr) throw new RangeError(`Unknown fromCommander ${input.fromCommanderId}`);
  if (!toCmdr) throw new RangeError(`Unknown toCommander ${input.toCommanderId}`);
  if (!sub || !sub.active) throw new RangeError(`Subformation ${input.subformationId} not active`);

  const goalX = input.newGoalX ?? sub.goalX;
  const goalZ = input.newGoalZ ?? sub.goalZ;
  const clamped = clampToLimit(goalX, goalZ, toCmdr.geographicLimit);

  // Actual transfer of command ownership
  sub.commanderId = toCmdr.id;
  sub.goalX = clamped.x;
  sub.goalZ = clamped.z;
  toCmdr.subformationIds.push(sub.id);

  const loan: SectorLoan = {
    id: nextId(state, 'loan'),
    fromCommanderId: fromCmdr.id,
    toCommanderId: toCmdr.id,
    subformationId: sub.id,
    agentCount: sub.agentIndices.length,
    originalParentFormationIdx: sub.parentFormationIdx,
    loanedAtTick: sim.tick,
    returnByTick: input.returnByTick,
    status: 'active',
    reason: input.reason,
  };
  state.loans.push(loan);

  const { command, receipt } = issueDeputyCommand(sim, state, {
    issuerId: fromCmdr.id,
    commanderId: toCmdr.id,
    targetUnitId: sub.id,
    parentFormationIdx: sub.parentFormationIdx,
    subformationId: sub.id,
    kind: 'reinforce',
    goalX: clamped.x,
    goalZ: clamped.z,
    deadlineTick: input.returnByTick,
    geographicLimit: toCmdr.geographicLimit,
    isLoanOrder: true,
    priority: 3,
  });

  state.eventLog.push({
    tick: sim.tick,
    type: 'loan_transfer',
    actor: fromCmdr.id,
    target: toCmdr.id,
    message: `Loaned ${sub.id} (${sub.agentIndices.length} agents) from ${fromCmdr.sectorId} to ${toCmdr.sectorId} until tick ${input.returnByTick}: ${input.reason}`,
  });

  return { loan, command, receipt };
}

export function handbackLoan(
  sim: BattleSimulation,
  state: V4DeputiesState,
  loanId: string,
  regroupX: number,
  regroupZ: number,
): { loan: SectorLoan; command: DeputyCommand } {
  const loan = state.loans.find((l) => l.id === loanId);
  if (!loan) throw new RangeError(`Unknown loan ${loanId}`);
  const sub = state.subformations[loan.subformationId];
  const fromCmdr = state.commanders[loan.fromCommanderId];
  if (!sub || !fromCmdr) throw new RangeError(`Invalid loan references for ${loanId}`);

  let aliveNow = 0;
  for (const idx of sub.agentIndices) {
    if (unpackLifecycle(sim.identityPacked[idx]) === LifecycleState.ALIVE) aliveNow++;
  }

  sub.commanderId = fromCmdr.id;
  sub.goalX = regroupX;
  sub.goalZ = regroupZ;
  loan.returnedAtTick = sim.tick;
  loan.remainingAtHandback = aliveNow;
  loan.status = aliveNow < loan.agentCount ? 'recalled_partial' : 'handed_back';

  const { command } = issueDeputyCommand(sim, state, {
    issuerId: loan.toCommanderId,
    commanderId: fromCmdr.id,
    targetUnitId: sub.id,
    parentFormationIdx: sub.parentFormationIdx,
    subformationId: sub.id,
    kind: 'regroup',
    goalX: regroupX,
    goalZ: regroupZ,
    deadlineTick: sim.tick + 100,
    geographicLimit: fromCmdr.geographicLimit,
    isLoanOrder: true,
    priority: 2,
  });

  state.eventLog.push({
    tick: sim.tick,
    type: 'loan_handback',
    actor: loan.toCommanderId,
    target: loan.fromCommanderId,
    message: `Handed back ${sub.id} (${aliveNow}/${loan.agentCount} alive) to ${fromCmdr.sectorId}; status=${loan.status}`,
  });

  return { loan, command };
}

export function stepDeputies(
  sim: BattleSimulation,
  state: V4DeputiesState,
  dt: number,
): void {
  if (!state.enabled) return;
  state.lastTick = sim.tick;

  // 1. Update officer delay counters & check contingencies
  for (const cmdr of Object.values(state.commanders)) {
    cmdr.officer.delayTicksRemaining = cmdr.officer.alive
      ? Math.max(0, cmdr.officer.delayedUntilTick - sim.tick)
      : 0;

    if (!cmdr.contingency.triggered) {
      let shouldTrigger = false;
      let reason = '';

      if (cmdr.contingency.trigger === 'deadline_pressure' && sim.tick >= cmdr.deadlineTick - cmdr.contingency.threshold) {
        shouldTrigger = true;
        reason = `deadline_pressure_at_tick_${sim.tick}`;
      } else if (cmdr.contingency.trigger === 'officer_lost' && !cmdr.officer.alive) {
        shouldTrigger = true;
        reason = 'officer_lost';
      } else if (cmdr.contingency.trigger === 'reserve_exhausted' && cmdr.remainingReserveCount <= cmdr.contingency.threshold) {
        shouldTrigger = true;
        reason = `reserve_remaining_${cmdr.remainingReserveCount}`;
      } else if (cmdr.contingency.trigger === 'casualty_ratio') {
        let initial = 0;
        let dead = 0;
        for (const fIdx of cmdr.formationIndices) {
          const base = state.conservationBaseline[fIdx];
          if (!base) continue;
          initial += base.agentIndices.length;
          for (const idx of base.agentIndices) {
            const life = unpackLifecycle(sim.identityPacked[idx]);
            if (life === LifecycleState.DEAD || life === LifecycleState.DYING) dead++;
          }
        }
        const ratio = initial > 0 ? dead / initial : 0;
        if (ratio >= cmdr.contingency.threshold) {
          shouldTrigger = true;
          reason = `casualty_ratio_${ratio.toFixed(2)}`;
        }
      }

      if (shouldTrigger) {
        cmdr.contingency.triggered = true;
        cmdr.contingency.triggeredAtTick = sim.tick;
        cmdr.fallbackExecuted = true;
        cmdr.partialExecution = true;
        state.eventLog.push({
          tick: sim.tick,
          type: 'contingency_triggered',
          actor: cmdr.id,
          message: `Contingency ${cmdr.contingency.id} (${cmdr.contingency.action}) triggered: ${reason}`,
        });
        if (cmdr.officer.alive && cmdr.formationIndices.length > 0) {
          issueDeputyCommand(sim, state, {
            issuerId: cmdr.id,
            commanderId: cmdr.id,
            targetUnitId: sim.formations[cmdr.formationIndices[0]]?.id ?? cmdr.sectorId,
            parentFormationIdx: cmdr.formationIndices[0],
            kind: cmdr.contingency.action,
            goalX: cmdr.contingency.fallbackX,
            goalZ: cmdr.contingency.fallbackZ,
            deadlineTick: sim.tick + 120,
            geographicLimit: cmdr.geographicLimit,
            isContingency: true,
            priority: 4,
          });
        }
      }
    }
  }

  // 2. Activate pending commands once officer delay expires
  for (const cmd of state.commands) {
    if (cmd.status === 'pending' && sim.tick >= cmd.executeAfterTick) {
      cmd.status = 'active';
    }
  }

  // 3. Physically steer detached subformation agents toward their own goal
  for (const sub of Object.values(state.subformations)) {
    if (!sub.active) continue;
    const cmd = state.commands.find((c) => c.targetUnitId === sub.id && c.status !== 'resolved');
    if (cmd && cmd.status === 'pending') continue; // delayed officer has not dispatched yet

    const targetX = cmd?.goalX ?? sub.goalX;
    const targetZ = cmd?.goalZ ?? sub.goalZ;
    let alive = 0;
    let arrived = 0;

    for (let k = 0; k < sub.agentIndices.length; k++) {
      const idx = sub.agentIndices[k];
      if (unpackLifecycle(sim.identityPacked[idx]) !== LifecycleState.ALIVE) continue;
      alive++;

      const i4 = idx * 4;
      const x = sim.kinematicsA[i4];
      const z = sim.kinematicsA[i4 + 1];
      const maxSpeed = sim.kinematicsB[i4 + 3] || 3.2;

      // Loose rank offset around subformation goal so detached soldiers form a coherent group
      const col = k % 5;
      const row = Math.floor(k / 5);
      const gx = targetX + (col - 2) * 1.4;
      const gz = targetZ + row * 1.4;
      const dx = gx - x;
      const dz = gz - z;
      const dist = Math.hypot(dx, dz);

      sim.steeringMeta[i4] = gx;
      sim.steeringMeta[i4 + 1] = gz;

      if (dist <= 2.5) {
        arrived++;
        sim.kinematicsA[i4 + 2] = 0;
        sim.kinematicsA[i4 + 3] = 0;
        sim.steeringMeta[i4 + 2] = 0;
      } else {
        const speed = Math.min(maxSpeed, dist / Math.max(dt, 1e-4));
        const vx = (dx / dist) * speed;
        const vz = (dz / dist) * speed;
        sim.kinematicsA[i4] = x + vx * dt;
        sim.kinematicsA[i4 + 1] = z + vz * dt;
        sim.kinematicsA[i4 + 2] = vx;
        sim.kinematicsA[i4 + 3] = vz;
        sim.kinematicsB[i4 + 1] = Math.atan2(vx, vz);
        sim.steeringMeta[i4 + 2] = speed;
        // Light realistic fatigue cost clamped to [0, 1]
        sim.stamina[idx] = Math.max(0.05, sim.stamina[idx] - 0.002 * dt);
      }
    }

    if (alive > 0 && arrived >= Math.ceil(alive * 0.75)) {
      sub.arrivedAtTick = sub.arrivedAtTick ?? sim.tick;
      if (cmd && cmd.status === 'active') {
        const cmdr = state.commanders[sub.commanderId];
        const outcome: DeputyOutcome = sim.tick <= cmd.deadlineTick ? 'achieved' : 'late';
        recordReceipt(
          state,
          cmd,
          sim.tick,
          outcome,
          outcome === 'achieved'
            ? `arrived_on_time_at_tick_${sim.tick}`
            : `arrived_late_at_tick_${sim.tick}_deadline_${cmd.deadlineTick}`,
          cmdr?.officer.id ?? sub.commanderId,
        );
        state.eventLog.push({
          tick: sim.tick,
          type: 'command_resolved',
          actor: sub.commanderId,
          target: cmd.id,
          message: `Command ${cmd.id} resolved as ${outcome} (${arrived}/${alive} arrived at (${targetX.toFixed(1)}, ${targetZ.toFixed(1)}))`,
        });
      }
    }
  }

  // 4. Resolve expired active commands so none are silently abandoned
  for (const cmd of state.commands) {
    if (cmd.status === 'resolved') continue;
    if (sim.tick > cmd.deadlineTick) {
      const cmdr = state.commanders[cmd.commanderId];
      // For non-subformation orders that reached deadline, resolve explicitly as late (never silently_abandoned)
      if (!cmd.subformationId) {
        recordReceipt(
          state,
          cmd,
          sim.tick,
          'late',
          `deadline_exceeded_at_tick_${sim.tick}`,
          cmdr?.officer.id ?? cmd.commanderId,
          true,
        );
      }
    }
  }

  // 5. Strict every-tick conservation & disjointness invariant check
  verifyHierarchyConservation(sim, state);
}

export function getHierarchyReport(state: V4DeputiesState): HierarchyReport {
  const counters = recomputeOutcomeCounters(state);
  const receiptCommandIds = new Set(state.receipts.map((r) => r.commandId));
  let commandsWithReceipts = 0;
  for (const cmd of state.commands) {
    if (receiptCommandIds.has(cmd.id)) commandsWithReceipts++;
  }
  const successionChains: Record<string, string[]> = {};
  for (const [id, cmdr] of Object.entries(state.commanders)) {
    successionChains[id] = [...cmdr.officer.successionChain];
  }
  return {
    commandCount: state.commands.length,
    receiptCount: state.receipts.length,
    commandsWithReceipts,
    outcomeCounters: counters,
    loans: state.loans.map((l) => ({ ...l })),
    successionChains,
    subformationCount: Object.keys(state.subformations).length,
    activeSubformationCount: Object.values(state.subformations).filter((s) => s.active).length,
    splitReuniteHistory: state.splitReuniteHistory.map((r) => ({ ...r })),
    invariantChecksRun: state.invariantChecksRun,
    invariantViolations: [...state.invariantViolations],
  };
}
