import type { Directive, ScenarioV1 } from '@battlelab/scenario-schema';
import type { GameMode } from '../../apps/web/src/battleSetup.js';
import { BattleSimulation, type SimSnapshot } from '@battlelab/simulation-core';
import { isRecoveringOrReforming, type RallyCounts, type RallyPhase } from '../../packages/simulation-core/src/v3/rally.js';
import {
  BORDER_MARGIN_M,
  DEFAULT_MAX_TICKS,
  LOOP_REBREAK_WINDOW_TICKS,
  MIN_CONTRIBUTION_WINDOW_TICKS,
  STALL_WINDOW_TICKS,
  SUSTAINED_TICKS,
  appendBoundedTrace,
  classifyPermanentExit,
  countFormationInObjective,
  distanceToBorder,
  formatSmallestRerun,
  inspectFormationMembers,
  round1,
  summarizeMissionRule,
  validateDestination,
} from './trace.js';
import type {
  AnomalyKind,
  AuditDenominators,
  CheckpointComparisonReport,
  ContributionKind,
  CounterexampleRecord,
  CycleCategory,
  PlayerInterventionResult,
  RallyAnomaly,
  RallyAuditOptions,
  RallyAuditReport,
  RallyCycle,
  TracePoint,
} from './types.js';

interface ActiveTracker {
  cycle: RallyCycle;
  pinnedTicks: Set<number>;
  breakLiveIds: Set<number>;
  rejoinLiveIds: Set<number>;
  rejoinCombatBase: number;
  rejoinKillsBase: number;
  rejoinWithdrawnBase: number;
  rejoinArrivedBase: number;
  rejoinX: number;
  rejoinZ: number;
  rejoinOrderTick: number;
  rejoinReassignments: number;
  rejoinPost: number;
  rejoinLock: string | null;
  sustainedObjectiveTicks: number;
  sustainedKind: ContributionKind;
  lastSustainedTick: number;
  queueRejectedDuringRecovery: boolean | null;
  playerLocked: boolean;
  defectApplied: boolean;
}

interface BorderTracker {
  sinceTick: number;
  anchorX: number;
  anchorZ: number;
  reportedForCycle: string | null;
}

function emptyRallyCounts(): RallyCounts {
  return {
    broke: [0, 0],
    recovering: [0, 0],
    reforming: [0, 0],
    returned: [0, 0],
    withdrawn: [0, 0],
  };
}

function pickInterventionDirective(sim: BattleSimulation, groupIndex: number, override?: Directive): Directive {
  if (override) return override;
  const kind = sim.mission!.spec.kind;
  const g = sim.mission!.current.groups[groupIndex];
  if (kind === 'occupation' || kind === 'plazas') {
    return g.post === 1 ? 'plaza-a' : 'plaza-b';
  }
  return 'hold';
}

function addSecondary(cycle: RallyCycle, cat: CycleCategory): void {
  if (cycle.category !== cat && !cycle.secondaryCategories.includes(cat)) {
    cycle.secondaryCategories.push(cat);
  }
}

export function runRallyAudit(setup: ScenarioV1, options: RallyAuditOptions = {}): RallyAuditReport {
  const started = performance.now();
  const cloned = structuredClone(setup);
  const boardId = options.boardId ?? cloned.id;
  const mode: GameMode =
    options.mode ?? (cloned.mission?.kind === 'deathmatch' ? 'deathmatch' : 'authored');
  const maxTicks = options.maxTicks ?? DEFAULT_MAX_TICKS;
  const label = options.label ?? `${boardId}_${mode}_${cloned.seed}`;

  const sim = new BattleSimulation(cloned, false);
  const missionState = () => sim.mission!.current;
  if (!sim.mission || !missionState().rallyCounts) {
    throw new Error(`Setup ${boardId}/${mode} does not have V3 rally rules enabled (revision >= 12)`);
  }

  let resumedFromTick: number | null = null;
  if (options.resumeFrom) {
    sim.resumeMission(structuredClone(options.resumeFrom.snapshot));
    resumedFromTick = options.resumeFrom.tick;
  }

  const missionRule = summarizeMissionRule(sim);
  const totalDeadlineTicks =
    missionRule.durationSeconds > 0 ? Math.round(missionRule.durationSeconds * 20) : null;

  const priorDeadOrWithdrawn = sim.formations.map(() => new Set<number>());
  const groupCycleCounts = new Array<number>(sim.formations.length).fill(0);
  const active = new Map<number, ActiveTracker>();
  const lastCycleByGroup = new Map<number, RallyCycle>();
  const borderTrackers = new Map<number, BorderTracker>();
  const cycles: RallyCycle[] = [];
  const anomalies: RallyAnomaly[] = [];
  const anomalyKeys = new Set<string>();
  const uniqueBrokenIds = new Set<number>();
  const uniqueReturnedIds = new Set<number>();
  const uniqueContributedIds = new Set<number>();

  let defectFired = false;
  let capturedSnapshot: SimSnapshot | undefined;
  let playerInterventionResult: PlayerInterventionResult | null = options.playerIntervention
    ? {
        rosterId: null,
        queuedTick: null,
        directive: null,
        accepted: false,
        recoveryRejectionObserved: null,
        recoveryRejectionTick: null,
        deliveredTick: null,
        lockedAfter: null,
        reason: 'no eligible event occurred',
      }
    : null;
  let playerRecoveryTested = false;
  let playerOrderQueued = false;

  const emitAnomaly = (
    kind: AnomalyKind,
    tick: number,
    rosterId: string,
    side: number,
    cycleId: string,
    detail: string,
    signals: Record<string, string | number | boolean>,
  ) => {
    const dedup = `${kind}|${rosterId}|${cycleId}`;
    if (anomalyKeys.has(dedup)) return;
    anomalyKeys.add(dedup);
    anomalies.push({
      kind,
      tick,
      rosterId,
      side,
      cycleId,
      detail,
      signals,
      smallestRerun: formatSmallestRerun({
        boardId,
        mode,
        seed: cloned.seed,
        maxTicks: Math.max(tick + 240, 1200),
        playerGroup: playerInterventionResult?.rosterId,
        playerOrder: playerInterventionResult?.directive,
        playerTick: playerInterventionResult?.queuedTick,
        checkpointTick: resumedFromTick,
      }),
    });
  };

  const buildTracePoint = (
    fIdx: number,
    phase: RallyPhase,
    alive: number,
    inObjective: number,
    goalX: number,
    goalZ: number,
    override?: Partial<TracePoint>,
  ): TracePoint => {
    const f = sim.formations[fIdx];
    const g = missionState().groups[fIdx];
    const x = round1(f.centroidX);
    const z = round1(f.centroidZ);
    const gx = round1(goalX);
    const gz = round1(goalZ);
    return {
      tick: sim.tick,
      phase,
      intent: g.intent,
      alive,
      x,
      z,
      goalX: gx,
      goalZ: gz,
      distToGoal: round1(Math.hypot(goalX - f.centroidX, goalZ - f.centroidZ)),
      distToBorder: round1(distanceToBorder(sim, f.centroidX, f.centroidZ)),
      cohesion: round1(f.cohesion),
      stamina: round1(f.avgStamina),
      slotError: round1(f.movement.mismatch),
      inObjective,
      combatTotal: g.stats.close + g.stats.spent,
      locked: g.lock !== null,
      stuck: g.stuck,
      ...override,
    };
  };

  // Seed priorDeadOrWithdrawn and any already-active recovery cycles when resuming from a checkpoint
  if (resumedFromTick !== null) {
    const sInit = missionState();
    for (const f of sim.formations) {
      const i = f.index;
      const g = sInit.groups[i];
      const { accounting, liveIds } = inspectFormationMembers(sim, f, priorDeadOrWithdrawn[i]);
      if (isRecoveringOrReforming(g)) {
        const r = g.rally!;
        groupCycleCounts[i]++;
        const cycleId = `${f.id}#${groupCycleCounts[i]}`;
        for (const id of liveIds) uniqueBrokenIds.add(id);
        const remaining =
          totalDeadlineTicks !== null && r.brokenAt >= 0 ? Math.max(0, totalDeadlineTicks - r.brokenAt) : null;
        const cycle: RallyCycle = {
          cycleId,
          cycleIndexForGroup: groupCycleCounts[i],
          rosterId: f.id,
          groupIndex: i,
          side: f.armyId,
          unitType: f.unitType,
          cause: r.cause,
          reason: r.reason,
          brokenAt: r.brokenAt,
          recoverAt: r.recoverAt,
          reformedAt: r.reformedAt,
          rejoinedAt: -1,
          assignedAt: -1,
          contributedAt: -1,
          endedAt: -1,
          survivorsAtBreak: r.lastBreakCount || f.aliveCount,
          survivorsAtRejoin: 0,
          allRejoinMembersFromBreak: null,
          resurrectedMembers: [],
          tokensAtBreak: g.tokens,
          tokensAtRejoin: 0,
          tokensIncreasedDuringRecovery: false,
          commandEligibility: null,
          assignment: {
            source: 'none',
            tick: -1,
            intent: g.intent,
            task: g.field?.order.task ?? null,
            post: g.post,
            goalX: round1(g.goalX),
            goalZ: round1(g.goalZ),
            destinationValid: true,
            destinationIssue: null,
            supersededAt: -1,
            supersededBy: null,
          },
          contribution: {
            achieved: false,
            tick: -1,
            kind: 'none',
            sustainedTicks: 0,
            deltaCombat: 0,
            deltaKills: 0,
            deltaWithdrawn: 0,
            deltaArrived: 0,
            maxDisplacementM: 0,
            missionRule: missionRule.summary,
          },
          category: 'deadline',
          secondaryCategories: ['resumed_match'],
          permanentExitCause: null,
          rightCensored: false,
          remainingTicksAtBreak: remaining,
          remainingTicksAtRejoin: null,
          resumedFromCheckpoint: true,
          playerControlled: g.lock !== null,
          trace: [],
        };
        cycles.push(cycle);
        lastCycleByGroup.set(i, cycle);
        const pinned = new Set<number>([resumedFromTick]);
        appendBoundedTrace(
          cycle.trace,
          buildTracePoint(
            i,
            r.phase,
            accounting.alive + accounting.routing,
            countFormationInObjective(sim, f, g),
            r.targetX,
            r.targetZ,
          ),
          pinned,
        );
        active.set(i, {
          cycle,
          pinnedTicks: pinned,
          breakLiveIds: new Set(liveIds),
          rejoinLiveIds: new Set(),
          rejoinCombatBase: g.stats.close + g.stats.spent,
          rejoinKillsBase: f.kills,
          rejoinWithdrawnBase: f.movement.withdrawn,
          rejoinArrivedBase: sInit.score.arrived[f.armyId],
          rejoinX: f.centroidX,
          rejoinZ: f.centroidZ,
          rejoinOrderTick: g.field?.order.tick ?? g.assignedAt,
          rejoinReassignments: g.reassignments,
          rejoinPost: g.post,
          rejoinLock: g.lock,
          sustainedObjectiveTicks: 0,
          sustainedKind: 'none',
          lastSustainedTick: -1,
          queueRejectedDuringRecovery: null,
          playerLocked: g.lock !== null,
          defectApplied: false,
        });
      }
    }
  }

  while (sim.winnerArmyId === -1 && sim.tick < maxTicks) {
    const sBefore = missionState();
    // Negative control: verify official player queue rejects orders during recovery
    if (options.playerIntervention?.verifyRecoveryRejection && !playerRecoveryTested) {
      for (const f of sim.formations) {
        const g = sBefore.groups[f.index];
        if (isRecoveringOrReforming(g)) {
          const accepted = sim.mission!.queue(sim, f.index, 'hold');
          playerRecoveryTested = true;
          if (playerInterventionResult) {
            playerInterventionResult.recoveryRejectionObserved = !accepted;
            playerInterventionResult.recoveryRejectionTick = sim.tick;
          }
          const tr = active.get(f.index);
          if (tr) {
            tr.queueRejectedDuringRecovery = !accepted;
            if (tr.cycle.commandEligibility) {
              tr.cycle.commandEligibility.queueRejectedDuringRecovery = !accepted;
            }
          }
          break;
        }
      }
    }

    // Scheduled player intervention before step
    if (
      options.playerIntervention?.mode === 'scheduled' &&
      !playerOrderQueued &&
      options.playerIntervention.tick !== undefined &&
      sim.tick === options.playerIntervention.tick
    ) {
      const target = options.playerIntervention.rosterId
        ? sim.formations.find((f) => f.id === options.playerIntervention!.rosterId)
        : sim.formations[0];
      if (target) {
        const directive = pickInterventionDirective(sim, target.index, options.playerIntervention.directive);
        const accepted = sim.mission!.queue(sim, target.index, directive);
        playerOrderQueued = true;
        if (playerInterventionResult) {
          playerInterventionResult.rosterId = target.id;
          playerInterventionResult.queuedTick = sim.tick;
          playerInterventionResult.directive = directive;
          playerInterventionResult.accepted = accepted;
          playerInterventionResult.deliveredTick = accepted ? sim.tick + 1 : null;
          playerInterventionResult.reason = accepted ? 'queued scheduled player order' : 'queue rejected order';
        }
      }
    }

    sim.step();
    const tick = sim.tick;
    const s = missionState();

    // Update lock after scheduled or rejoin player order delivery
    if (
      playerInterventionResult &&
      playerInterventionResult.accepted &&
      playerInterventionResult.deliveredTick === tick &&
      playerInterventionResult.rosterId
    ) {
      const pf = sim.formations.find((f) => f.id === playerInterventionResult!.rosterId);
      if (pf) {
        playerInterventionResult.lockedAfter = s.groups[pf.index].lock;
        const tr = active.get(pf.index);
        if (tr) {
          tr.playerLocked = s.groups[pf.index].lock !== null;
          tr.cycle.playerControlled = true;
          addSecondary(tr.cycle, 'player_control');
        }
      }
    }

    // Optional checkpoint capture during real active recovery
    if (options.captureCheckpointAt !== undefined && !capturedSnapshot) {
      const shouldCapture =
        options.captureCheckpointAt === 'first-active-recovery'
          ? tick > 0 &&
            s.groups.some((g) => g.rally?.phase === 'retreating' || g.rally?.phase === 'recovering')
          : tick === options.captureCheckpointAt;
      if (shouldCapture) {
        capturedSnapshot = sim.captureSnapshot();
      }
    }

    for (const f of sim.formations) {
      const i = f.index;
      const g = s.groups[i];
      const r = g.rally!;
      const { accounting, liveIds, routingIds } = inspectFormationMembers(
        sim,
        f,
        priorDeadOrWithdrawn[i],
      );

      const hasValidResurrection = accounting.resurrectedIds.length > 0;
      if (!accounting.conservationOk) {
        emitAnomaly(
          hasValidResurrection ? 'phantom_return' : 'accounting_mismatch',
          tick,
          f.id,
          f.armyId,
          active.get(i)?.cycle.cycleId ?? `${f.id}#acct`,
          hasValidResurrection
            ? `Previously dead/withdrawn member(s) reappeared alive/routing: ${accounting.resurrectedIds.slice(0, 5).join(',')}`
            : `Member conservation mismatch: accounted=${accounting.accountedTotal} vs initial=${accounting.initialCount}`,
          {
            initial: accounting.initialCount,
            alive: accounting.alive,
            routing: accounting.routing,
            dying: accounting.dying,
            dead: accounting.dead,
            withdrawn: accounting.withdrawn,
            resurrectedCount: accounting.resurrectedIds.length,
          },
        );
      }

      // Compute observed view (reversible defect alters ONLY the observer view, never sim state)
      let observedPhase: RallyPhase = r.phase;
      let observedGoalX = g.goalX;
      let observedGoalZ = g.goalZ;
      let observedDistToBorder = distanceToBorder(sim, f.centroidX, f.centroidZ);
      let observedStuck = g.stuck;
      let observedDrift = g.drift;
      let observedRouting = f.isRouting;
      let observedRejoinedAt = r.rejoinedAt;
      let injectedDefectNow = false;

      if (
        options.defect &&
        !defectFired &&
        (!options.defect.targetRosterId || options.defect.targetRosterId === f.id)
      ) {
        if (
          options.defect.kind === 'phantom_status_flip' &&
          active.has(i) &&
          r.brokenAt !== tick &&
          (r.phase === 'recovering' || r.phase === 'retreating')
        ) {
          observedPhase = 'none';
          observedRouting = false;
          observedRejoinedAt = tick;
          injectedDefectNow = true;
          defectFired = true;
        } else if (options.defect.kind === 'invalid_destination' && r.phase === 'none' && r.rejoinedAt === tick) {
          observedGoalX = sim.terrain.halfW + 45;
          observedGoalZ = sim.terrain.halfD + 45;
          injectedDefectNow = true;
          defectFired = true;
        } else if (options.defect.kind === 'border_stall_trap' && r.phase === 'none' && active.has(i)) {
          observedDistToBorder = 2.0;
          observedStuck = true;
          observedDrift = 0;
          injectedDefectNow = true;
          // Hold border trap state across stall window below
        }
      }

      const defectBorderActive =
        options.defect?.kind === 'border_stall_trap' &&
        defectFired === false &&
        active.has(i) &&
        (!options.defect.targetRosterId || options.defect.targetRosterId === f.id) &&
        active.get(i)!.defectApplied;

      const inObjective = countFormationInObjective(sim, f, g);

      // Detect start of a new break cycle or direct permanent withdrawal without prior break
      const isNewBreak = r.brokenAt === tick;
      const isDirectWithdraw =
        observedPhase === 'withdrawn' &&
        !active.has(i) &&
        r.withdrawnAt === tick;

      if (isNewBreak || isDirectWithdraw) {
        const prev = active.get(i);
        if (prev) {
          prev.cycle.endedAt = tick;
          prev.cycle.category = 'second_break';
          addSecondary(prev.cycle, 'second_break');
          if (
            prev.cycle.rejoinedAt >= 0 &&
            !prev.cycle.contribution.achieved &&
            tick - prev.cycle.rejoinedAt <= LOOP_REBREAK_WINDOW_TICKS
          ) {
            emitAnomaly(
              'repeated_leave_rejoin_loop',
              tick,
              f.id,
              f.armyId,
              prev.cycle.cycleId,
              `Re-broke ${tick - prev.cycle.rejoinedAt} ticks after rejoin without sustained contribution`,
              {
                prevRejoinedAt: prev.cycle.rejoinedAt,
                rebreakTick: tick,
                deltaTicks: tick - prev.cycle.rejoinedAt,
                cycleIndex: prev.cycle.cycleIndexForGroup,
              },
            );
          }
          active.delete(i);
        } else {
          const priorClosed = lastCycleByGroup.get(i);
          if (
            priorClosed &&
            priorClosed.rejoinedAt >= 0 &&
            !priorClosed.contribution.achieved &&
            tick - priorClosed.rejoinedAt <= LOOP_REBREAK_WINDOW_TICKS
          ) {
            emitAnomaly(
              'repeated_leave_rejoin_loop',
              tick,
              f.id,
              f.armyId,
              priorClosed.cycleId,
              `Re-broke ${tick - priorClosed.rejoinedAt} ticks after rejoin without sustained contribution`,
              {
                prevRejoinedAt: priorClosed.rejoinedAt,
                rebreakTick: tick,
                deltaTicks: tick - priorClosed.rejoinedAt,
                cycleIndex: priorClosed.cycleIndexForGroup,
              },
            );
          }
        }

        groupCycleCounts[i]++;
        const cycleId = `${f.id}#${groupCycleCounts[i]}`;
        if (!isDirectWithdraw) {
          for (const id of liveIds) uniqueBrokenIds.add(id);
        }
        const remaining = totalDeadlineTicks !== null ? Math.max(0, totalDeadlineTicks - tick) : null;
        const cycle: RallyCycle = {
          cycleId,
          cycleIndexForGroup: groupCycleCounts[i],
          rosterId: f.id,
          groupIndex: i,
          side: f.armyId,
          unitType: f.unitType,
          cause: r.cause,
          reason: r.reason,
          brokenAt: isDirectWithdraw ? -1 : tick,
          recoverAt: -1,
          reformedAt: -1,
          rejoinedAt: -1,
          assignedAt: -1,
          contributedAt: -1,
          endedAt: isDirectWithdraw ? tick : -1,
          survivorsAtBreak: r.lastBreakCount || f.aliveCount,
          survivorsAtRejoin: 0,
          allRejoinMembersFromBreak: null,
          resurrectedMembers: [...accounting.resurrectedIds],
          tokensAtBreak: g.tokens,
          tokensAtRejoin: 0,
          tokensIncreasedDuringRecovery: false,
          commandEligibility: null,
          assignment: {
            source: 'none',
            tick: -1,
            intent: g.intent,
            task: g.field?.order.task ?? null,
            post: g.post,
            goalX: round1(g.goalX),
            goalZ: round1(g.goalZ),
            destinationValid: true,
            destinationIssue: null,
            supersededAt: -1,
            supersededBy: null,
          },
          contribution: {
            achieved: false,
            tick: -1,
            kind: 'none',
            sustainedTicks: 0,
            deltaCombat: 0,
            deltaKills: 0,
            deltaWithdrawn: 0,
            deltaArrived: 0,
            maxDisplacementM: 0,
            missionRule: missionRule.summary,
          },
          category: isDirectWithdraw ? 'permanent_exit' : 'deadline',
          secondaryCategories: resumedFromTick !== null ? ['resumed_match'] : [],
          permanentExitCause: isDirectWithdraw ? classifyPermanentExit(r.cause, r.reason, f.aliveCount) : null,
          rightCensored: false,
          remainingTicksAtBreak: remaining,
          remainingTicksAtRejoin: null,
          resumedFromCheckpoint: resumedFromTick !== null,
          playerControlled: g.lock !== null,
          trace: [],
        };
        cycles.push(cycle);
        lastCycleByGroup.set(i, cycle);
        if (!isDirectWithdraw) {
          const pinned = new Set<number>([tick]);
          const tr: ActiveTracker = {
            cycle,
            pinnedTicks: pinned,
            breakLiveIds: new Set(liveIds),
            rejoinLiveIds: new Set(),
            rejoinCombatBase: g.stats.close + g.stats.spent,
            rejoinKillsBase: f.kills,
            rejoinWithdrawnBase: f.movement.withdrawn,
            rejoinArrivedBase: missionState().score.arrived[f.armyId],
            rejoinX: f.centroidX,
            rejoinZ: f.centroidZ,
            rejoinOrderTick: g.field?.order.tick ?? g.assignedAt,
            rejoinReassignments: g.reassignments,
            rejoinPost: g.post,
            rejoinLock: g.lock,
            sustainedObjectiveTicks: 0,
            sustainedKind: 'none',
            lastSustainedTick: -1,
            queueRejectedDuringRecovery: null,
            playerLocked: g.lock !== null,
            defectApplied: false,
          };
          appendBoundedTrace(tr.cycle.trace, buildTracePoint(i, r.phase, accounting.alive + accounting.routing, inObjective, r.targetX, r.targetZ), tr.pinnedTicks);
          active.set(i, tr);
        } else {
          appendBoundedTrace(cycle.trace, buildTracePoint(i, r.phase, accounting.alive + accounting.routing, inObjective, g.goalX, g.goalZ), new Set([tick]));
        }
        continue;
      }

      const tr = active.get(i);
      if (!tr) continue;

      if (injectedDefectNow && options.defect?.kind === 'border_stall_trap') {
        tr.defectApplied = true;
      }
      const forceBorderTrap = injectedDefectNow && options.defect?.kind === 'border_stall_trap' || defectBorderActive;
      if (forceBorderTrap) {
        observedDistToBorder = 2.0;
        observedStuck = true;
        observedDrift = 0;
      }

      if (accounting.resurrectedIds.length) {
        for (const id of accounting.resurrectedIds) {
          if (!tr.cycle.resurrectedMembers.includes(id)) tr.cycle.resurrectedMembers.push(id);
        }
      }

      if (r.recoverAt === tick && tr.cycle.recoverAt < 0) {
        tr.cycle.recoverAt = tick;
        tr.pinnedTicks.add(tick);
        appendBoundedTrace(tr.cycle.trace, buildTracePoint(i, r.phase, accounting.alive + accounting.routing, inObjective, r.targetX, r.targetZ), tr.pinnedTicks);
      }

      if (r.reformedAt === tick && tr.cycle.reformedAt < 0) {
        tr.cycle.reformedAt = tick;
        tr.pinnedTicks.add(tick);
        appendBoundedTrace(tr.cycle.trace, buildTracePoint(i, r.phase, accounting.alive + accounting.routing, inObjective, g.goalX, g.goalZ), tr.pinnedTicks);
      }

      // Check permanent withdrawal or total loss
      if (observedPhase === 'withdrawn' || f.aliveCount <= 0) {
        tr.cycle.endedAt = tick;
        tr.cycle.category = 'permanent_exit';
        tr.cycle.permanentExitCause = classifyPermanentExit(r.cause, r.reason, f.aliveCount);
        tr.pinnedTicks.add(tick);
        appendBoundedTrace(tr.cycle.trace, buildTracePoint(i, observedPhase, accounting.alive + accounting.routing, inObjective, g.goalX, g.goalZ), tr.pinnedTicks);
        active.delete(i);
        borderTrackers.delete(i);
        continue;
      }

      // Detect rejoin (or phantom status flip defect)
      if (observedRejoinedAt === tick && tr.cycle.rejoinedAt < 0) {
        const destCheck = validateDestination(sim, f, observedGoalX, observedGoalZ);
        const phantomRouting = observedPhase === 'none' && !observedRouting && routingIds.length > 0;
        const phantomEmpty = observedPhase === 'none' && accounting.alive <= 0;
        const defectFlip = injectedDefectNow && options.defect?.kind === 'phantom_status_flip';
        const membersSubset = liveIds.every((id) => tr.breakLiveIds.has(id));
        const tokenIncrease = g.tokens > tr.cycle.tokensAtBreak;

        tr.cycle.rejoinedAt = tick;
        tr.cycle.survivorsAtRejoin = accounting.alive;
        tr.cycle.allRejoinMembersFromBreak = membersSubset;
        tr.cycle.tokensAtRejoin = g.tokens;
        tr.cycle.tokensIncreasedDuringRecovery = tokenIncrease;
        tr.cycle.remainingTicksAtRejoin =
          totalDeadlineTicks !== null ? Math.max(0, totalDeadlineTicks - tick) : null;
        tr.rejoinLiveIds = new Set(liveIds);
        tr.rejoinCombatBase = g.stats.close + g.stats.spent;
        tr.rejoinKillsBase = f.kills;
        tr.rejoinWithdrawnBase = f.movement.withdrawn;
        tr.rejoinArrivedBase = s.score.arrived[f.armyId];
        tr.rejoinX = f.centroidX;
        tr.rejoinZ = f.centroidZ;
        tr.rejoinOrderTick = g.field?.order.tick ?? g.assignedAt;
        tr.rejoinReassignments = g.reassignments;
        tr.rejoinPost = g.post;
        tr.rejoinLock = g.lock;

        const eligible =
          observedPhase === 'none' &&
          !observedRouting &&
          routingIds.length === 0 &&
          accounting.alive > 0 &&
          !isRecoveringOrReforming(g);

        tr.cycle.commandEligibility = {
          phaseNone: observedPhase === 'none',
          notRouting: !observedRouting && routingIds.length === 0,
          aliveMatchesLifecycle: accounting.alive === f.aliveCount && accounting.conservationOk,
          queueRejectedDuringRecovery: tr.queueRejectedDuringRecovery,
          queueEligibleAfterRejoin: eligible,
        };

        if (phantomRouting || phantomEmpty || !membersSubset || tokenIncrease || defectFlip) {
          emitAnomaly(
            'phantom_return',
            tick,
            f.id,
            f.armyId,
            tr.cycle.cycleId,
            defectFlip
              ? 'Observer saw rejoined status while members remained routing/recovering (phantom_status_flip)'
              : phantomRouting
                ? `Group reported active after rejoin while ${routingIds.length} member(s) remained ROUTING`
                : phantomEmpty
                  ? 'Group reported rejoined with 0 ALIVE members'
                  : !membersSubset
                    ? 'Rejoined formation contains member IDs absent at break'
                    : `Tokens increased during recovery (${tr.cycle.tokensAtBreak} -> ${g.tokens})`,
            {
              phase: observedPhase,
              routingMembers: routingIds.length,
              aliveMembers: accounting.alive,
              membersSubset,
              tokensAtBreak: tr.cycle.tokensAtBreak,
              tokensAtRejoin: g.tokens,
              defectInjected: defectFlip,
            },
          );
          if (defectFlip) {
            // Do not mutate sim or advance cycle as a real rejoin when only a defect flipped it
            tr.cycle.rejoinedAt = -1;
            continue;
          }
        }

        if (!defectFlip) {
          for (const id of liveIds) uniqueReturnedIds.add(id);
        }

        tr.cycle.assignedAt = tick;
        tr.cycle.assignment = {
          source: g.lock ? 'player-order' : 'auto-rejoin',
          tick,
          intent: g.intent,
          task: g.field?.order.task ?? null,
          post: g.post,
          goalX: round1(observedGoalX),
          goalZ: round1(observedGoalZ),
          destinationValid: destCheck.valid,
          destinationIssue: destCheck.issue,
          supersededAt: -1,
          supersededBy: null,
        };
        if (!destCheck.valid) {
          addSecondary(tr.cycle, 'no_valid_destination');
          emitAnomaly(
            'no_valid_destination',
            tick,
            f.id,
            f.armyId,
            tr.cycle.cycleId,
            destCheck.issue ?? 'invalid post-rejoin destination',
            {
              goalX: round1(observedGoalX),
              goalZ: round1(observedGoalZ),
              post: g.post,
              intent: g.intent,
              defectInjected: injectedDefectNow && options.defect?.kind === 'invalid_destination',
            },
          );
        }

        tr.pinnedTicks.add(tick);
        appendBoundedTrace(
          tr.cycle.trace,
          buildTracePoint(i, observedPhase, accounting.alive, inObjective, observedGoalX, observedGoalZ),
          tr.pinnedTicks,
        );

        // Positive control: issue player intervention through official queue on first real rejoin
        if (
          options.playerIntervention?.mode === 'first-rejoin' &&
          !playerOrderQueued &&
          !defectFlip
        ) {
          const directive = pickInterventionDirective(sim, i, options.playerIntervention.directive);
          const accepted = sim.mission!.queue(sim, i, directive);
          playerOrderQueued = true;
          if (playerInterventionResult) {
            playerInterventionResult.rosterId = f.id;
            playerInterventionResult.queuedTick = tick;
            playerInterventionResult.directive = directive;
            playerInterventionResult.accepted = accepted;
            playerInterventionResult.deliveredTick = accepted ? tick + 1 : null;
            playerInterventionResult.reason = accepted
              ? 'queued legal order on first natural rejoin'
              : 'official queue rejected post-rejoin order';
          }
          if (accepted) {
            tr.cycle.playerControlled = true;
            addSecondary(tr.cycle, 'player_control');
            tr.cycle.assignment.supersededAt = tick;
            tr.cycle.assignment.supersededBy = `player:${directive}`;
            addSecondary(tr.cycle, 'superseded');
          }
        }
        continue;
      }

      // Post-rejoin tracking (movement, supersession, sustained contribution, border trap)
      if (tr.cycle.rejoinedAt >= 0 && observedPhase === 'none' && !observedRouting) {
        const disp = Math.hypot(f.centroidX - tr.rejoinX, f.centroidZ - tr.rejoinZ);
        tr.cycle.contribution.maxDisplacementM = Math.max(
          tr.cycle.contribution.maxDisplacementM,
          round1(disp),
        );
        const deltaCombat = g.stats.close + g.stats.spent - tr.rejoinCombatBase;
        const deltaKills = f.kills - tr.rejoinKillsBase;
        const deltaWithdrawn = f.movement.withdrawn - tr.rejoinWithdrawnBase;
        const deltaArrived = s.score.arrived[f.armyId] - tr.rejoinArrivedBase;
        tr.cycle.contribution.deltaCombat = deltaCombat;
        tr.cycle.contribution.deltaKills = deltaKills;
        tr.cycle.contribution.deltaWithdrawn = deltaWithdrawn;
        tr.cycle.contribution.deltaArrived = deltaArrived;

        // Detect commander/player supersession before sustained contribution
        if (tr.cycle.assignment.supersededAt < 0 && !tr.cycle.contribution.achieved) {
          const orderTickNow = g.field?.order.tick ?? g.assignedAt;
          if (
            g.reassignments !== tr.rejoinReassignments ||
            g.post !== tr.rejoinPost ||
            orderTickNow !== tr.rejoinOrderTick ||
            g.lock !== tr.rejoinLock
          ) {
            tr.cycle.assignment.supersededAt = tick;
            tr.cycle.assignment.supersededBy =
              g.lock !== tr.rejoinLock && g.lock
                ? `player:${g.lock}`
                : g.post !== tr.rejoinPost
                  ? `reassigned:post-${g.post}`
                  : `commander:${g.field?.order.task ?? g.intent}`;
            addSecondary(tr.cycle, 'superseded');
          }
        }

        // Check sustained contribution per mission rule
        if (!tr.cycle.contribution.achieved) {
          const kind = sim.mission!.spec.kind;
          let tickKind: ContributionKind = 'none';
          if (kind === 'withdraw' && deltaWithdrawn > 0) {
            tickKind = 'home_exit';
          } else if (kind === 'passage' && deltaArrived > 0) {
            tickKind = 'passage_arrival';
          } else if (kind === 'occupation' && (g.presence?.ward !== undefined || inObjective > 0)) {
            tickKind = 'ward_presence';
          } else if (
            (kind === 'control' || kind === 'plazas' || kind === 'hold' || kind === 'reinforce' || kind === 'escort') &&
            inObjective > 0
          ) {
            tickKind = 'objective_zone';
          } else if (deltaCombat >= 2 || deltaKills >= 1) {
            tickKind = 'combat_engagement';
          }

          if (tickKind === 'home_exit' || tickKind === 'passage_arrival') {
            tr.cycle.contribution.achieved = true;
            tr.cycle.contribution.tick = tick;
            tr.cycle.contribution.kind = tickKind;
            tr.cycle.contribution.sustainedTicks = 1;
            tr.cycle.contributedAt = tick;
            tr.cycle.category = 'sustained_contribution';
            for (const id of liveIds) uniqueContributedIds.add(id);
            tr.pinnedTicks.add(tick);
            appendBoundedTrace(tr.cycle.trace, buildTracePoint(i, observedPhase, accounting.alive, inObjective, g.goalX, g.goalZ), tr.pinnedTicks);
          } else if (tickKind !== 'none') {
            if (tr.lastSustainedTick === tick - 1) tr.sustainedObjectiveTicks++;
            else tr.sustainedObjectiveTicks = 1;
            tr.lastSustainedTick = tick;
            tr.sustainedKind = tickKind;
            if (tr.sustainedObjectiveTicks >= SUSTAINED_TICKS || (tickKind === 'combat_engagement' && (deltaCombat >= 4 || deltaKills >= 1))) {
              tr.cycle.contribution.achieved = true;
              tr.cycle.contribution.tick = tick;
              tr.cycle.contribution.kind = tr.sustainedKind;
              tr.cycle.contribution.sustainedTicks = tr.sustainedObjectiveTicks;
              tr.cycle.contributedAt = tick;
              tr.cycle.category = 'sustained_contribution';
              for (const id of liveIds) uniqueContributedIds.add(id);
              tr.pinnedTicks.add(tick);
              appendBoundedTrace(tr.cycle.trace, buildTracePoint(i, observedPhase, accounting.alive, inObjective, g.goalX, g.goalZ), tr.pinnedTicks);
            }
          } else if (tickKind === 'none') {
            tr.sustainedObjectiveTicks = 0;
          }
        }

        // Multi-signal border trap check (never from distance alone)
        if (observedDistToBorder <= BORDER_MARGIN_M) {
          let bt = borderTrackers.get(i);
          if (!bt) {
            bt = { sinceTick: tick, anchorX: f.centroidX, anchorZ: f.centroidZ, reportedForCycle: null };
            borderTrackers.set(i, bt);
          }
          const movedSinceAnchor = forceBorderTrap
            ? 0
            : Math.hypot(f.centroidX - bt.anchorX, f.centroidZ - bt.anchorZ);
          const stallSignals = observedStuck || observedDrift < 0.25 || f.movement.mismatch > 8;
          if (
            tick - bt.sinceTick >= STALL_WINDOW_TICKS &&
            movedSinceAnchor < 2 &&
            stallSignals &&
            bt.reportedForCycle !== tr.cycle.cycleId
          ) {
            bt.reportedForCycle = tr.cycle.cycleId;
            emitAnomaly(
              'trapped_near_border',
              tick,
              f.id,
              f.armyId,
              tr.cycle.cycleId,
              `Stalled ${tick - bt.sinceTick} ticks within ${observedDistToBorder.toFixed(1)}m of board edge`,
              {
                distToBorder: round1(observedDistToBorder),
                stalledTicks: tick - bt.sinceTick,
                displacementM: round1(movedSinceAnchor),
                stuck: observedStuck,
                drift: round1(observedDrift),
                slotError: round1(f.movement.mismatch),
                defectInjected: forceBorderTrap,
              },
            );
          }
        } else {
          borderTrackers.delete(i);
        }
      }

      // Bounded periodic trace sampling
      if (tick % 40 === 0) {
        appendBoundedTrace(
          tr.cycle.trace,
          buildTracePoint(i, observedPhase, accounting.alive + accounting.routing, inObjective, observedGoalX, observedGoalZ, {
            distToBorder: round1(observedDistToBorder),
            stuck: observedStuck,
          }),
          tr.pinnedTicks,
        );
      }
    }
  }

  // Finalize all still-open cycles at match end / diagnostic limit
  const endTick = sim.tick;
  const endState = missionState();
  const rightCensoredTailTicks: number[] = [];

  for (const [i, tr] of active) {
    const f = sim.formations[i];
    const g = endState.groups[i];
    const c = tr.cycle;
    if (c.endedAt < 0) c.endedAt = endTick;
    appendBoundedTrace(
      c.trace,
      buildTracePoint(i, g.rally!.phase, f.aliveCount, countFormationInObjective(sim, f, g), g.goalX, g.goalZ),
      tr.pinnedTicks,
    );
    if (c.contribution.achieved) {
      c.category = 'sustained_contribution';
    } else if (c.secondaryCategories.includes('no_valid_destination')) {
      c.category = 'no_valid_destination';
    } else if (c.rejoinedAt < 0) {
      c.rightCensored = true;
      c.category = 'deadline';
      rightCensoredTailTicks.push(Math.max(0, endTick - c.brokenAt));
    } else {
      const remainingAfterRejoin = endTick - c.rejoinedAt;
      if (remainingAfterRejoin < MIN_CONTRIBUTION_WINDOW_TICKS) {
        c.rightCensored = true;
        c.category = 'deadline';
        rightCensoredTailTicks.push(remainingAfterRejoin);
      } else if (c.playerControlled) {
        c.category = 'player_control';
      } else if (c.assignment.supersededAt >= 0) {
        c.category = 'superseded';
      } else {
        c.category = 'returned_without_contribution';
      }
    }
  }

  // End-of-match member accounting and rallyCounts consistency check
  const memberAccountingEnd = sim.formations.map((f) =>
    inspectFormationMembers(sim, f, priorDeadOrWithdrawn[f.index]).accounting,
  );
  const totalResurrectedIds = memberAccountingEnd.reduce((s, a) => s + a.resurrectedIds.length, 0);
  const rc = endState.rallyCounts ?? emptyRallyCounts();
  const observedBroke = cycles.filter((c) => c.brokenAt >= 0).length;
  const observedReturned = cycles.filter((c) => c.rejoinedAt >= 0 && !options.defect?.kind.includes('phantom')).length;
  const rcBroke = rc.broke[0] + rc.broke[1];
  const rcReturned = rc.returned[0] + rc.returned[1];
  const rallyCountsMatchObserved =
    resumedFromTick !== null ||
    (observedBroke === rcBroke && (options.defect?.kind === 'phantom_status_flip' || observedReturned === rcReturned));

  if (!rallyCountsMatchObserved) {
    emitAnomaly(
      'accounting_mismatch',
      endTick,
      'army',
      -1,
      'rallyCounts',
      `rallyCounts (${rcBroke} broke / ${rcReturned} returned) != observed (${observedBroke} broke / ${observedReturned} returned)`,
      { rcBroke, rcReturned, observedBroke, observedReturned },
    );
  }

  // Denominators
  const brokenGroups = new Set(cycles.map((c) => c.rosterId));
  const denominators: AuditDenominators = {
    totalFormations: sim.formations.length,
    totalInitialPeople: sim.agentCount,
    formationsThatBroke: brokenGroups.size,
    totalBreakCycles: cycles.filter((c) => c.brokenAt >= 0).length,
    uniqueBrokenMembers: uniqueBrokenIds.size,
    permittedRecoveryCycles: cycles.filter((c) => c.recoverAt >= 0).length,
    regroupedCycles: cycles.filter((c) => c.reformedAt >= 0).length,
    commandEligibleCycles: cycles.filter((c) => c.commandEligibility?.queueEligibleAfterRejoin === true).length,
    acceptedAssignmentCycles: cycles.filter((c) => c.assignedAt >= 0).length,
    sustainedContributionCycles: cycles.filter((c) => c.contribution.achieved).length,
    uniqueReturnedMembers: uniqueReturnedIds.size,
    uniqueContributedMembers: uniqueContributedIds.size,
    permanentExitCycles: cycles.filter((c) => c.category === 'permanent_exit').length,
    secondBreakCycles: cycles.filter((c) => c.category === 'second_break' || c.secondaryCategories.includes('second_break')).length,
    supersededCycles: cycles.filter((c) => c.category === 'superseded' || c.secondaryCategories.includes('superseded')).length,
    noValidDestinationCycles: cycles.filter((c) => c.category === 'no_valid_destination' || c.secondaryCategories.includes('no_valid_destination')).length,
    deadlineCycles: cycles.filter((c) => c.category === 'deadline').length,
    playerControlledCycles: cycles.filter((c) => c.playerControlled).length,
    resumedMatchCycles: cycles.filter((c) => c.resumedFromCheckpoint).length,
    returnedWithoutContributionCycles: cycles.filter((c) => c.category === 'returned_without_contribution').length,
    rightCensoredCycles: cycles.filter((c) => c.rightCensored).length,
    anomaliesCount: anomalies.length,
  };

  const smallestRerun = formatSmallestRerun({
    boardId,
    mode,
    seed: cloned.seed,
    maxTicks,
    playerGroup: playerInterventionResult?.rosterId,
    playerOrder: playerInterventionResult?.directive,
    playerTick: playerInterventionResult?.queuedTick,
    checkpointTick: resumedFromTick,
  });

  // One representative counterexample in each useful observed category / anomaly kind
  const counterexamples: CounterexampleRecord[] = [];
  const seenCats = new Set<string>();
  for (const a of anomalies) {
    if (seenCats.has(a.kind)) continue;
    seenCats.add(a.kind);
    const cyc = cycles.find((c) => c.cycleId === a.cycleId);
    counterexamples.push({
      category: a.kind,
      rosterId: a.rosterId,
      firstFailedTick: a.tick,
      cycleId: a.cycleId,
      missionRule: missionRule.summary,
      summary: a.detail,
      signals: a.signals,
      smallestRerun: a.smallestRerun,
      trace: cyc?.trace ?? [],
    });
  }
  const interestingCats: CycleCategory[] = [
    'permanent_exit',
    'second_break',
    'superseded',
    'no_valid_destination',
    'deadline',
    'player_control',
    'resumed_match',
    'returned_without_contribution',
    'sustained_contribution',
  ];
  for (const cat of interestingCats) {
    if (seenCats.has(cat)) continue;
    const cyc = cycles.find((c) => c.category === cat || c.secondaryCategories.includes(cat));
    if (!cyc) continue;
    seenCats.add(cat);
    const failTick =
      cat === 'permanent_exit'
        ? cyc.endedAt
        : cat === 'second_break'
          ? cyc.endedAt
          : cat === 'superseded'
            ? cyc.assignment.supersededAt
            : cat === 'no_valid_destination'
              ? cyc.assignedAt
              : cat === 'sustained_contribution'
                ? cyc.contributedAt
                : cyc.rejoinedAt >= 0
                  ? cyc.rejoinedAt
                  : cyc.brokenAt >= 0
                    ? cyc.brokenAt
                    : endTick;
    counterexamples.push({
      category: cat,
      rosterId: cyc.rosterId,
      firstFailedTick: failTick,
      cycleId: cyc.cycleId,
      missionRule: missionRule.summary,
      summary:
        cat === 'permanent_exit'
          ? `${cyc.permanentExitCause ?? 'other'}: ${cyc.reason}`
          : cat === 'sustained_contribution'
            ? `Sustained ${cyc.contribution.kind} (${cyc.contribution.sustainedTicks}t, disp=${cyc.contribution.maxDisplacementM}m)`
            : cat === 'superseded'
              ? `Superseded by ${cyc.assignment.supersededBy}`
              : cat === 'no_valid_destination'
                ? cyc.assignment.destinationIssue ?? 'Invalid destination'
                : `${cat}: ${cyc.reason}`,
      signals: {
        brokenAt: cyc.brokenAt,
        rejoinedAt: cyc.rejoinedAt,
        endedAt: cyc.endedAt,
        survivorsAtBreak: cyc.survivorsAtBreak,
        survivorsAtRejoin: cyc.survivorsAtRejoin,
        maxDisplacementM: cyc.contribution.maxDisplacementM,
      },
      smallestRerun,
      trace: cyc.trace,
    });
  }

  return {
    label,
    boardId,
    mode,
    seed: cloned.seed,
    agents: sim.agentCount,
    tick: endTick,
    winner: sim.winnerArmyId,
    result: endState.score.reason ?? '',
    digest: sim.getStateDigest(),
    elapsedMs: Math.round(performance.now() - started),
    missionRule,
    rallyCounts: structuredClone(rc),
    rallyCountsMatchObserved,
    memberAccountingEnd,
    totalResurrectedIds,
    denominators,
    windows: {
      matchTicks: endTick,
      matchSeconds: round1(endTick / 20),
      tickLimit: maxTicks,
      sustainedContributionTicks: SUSTAINED_TICKS,
      minContributionWindowTicks: MIN_CONTRIBUTION_WINDOW_TICKS,
      stallWindowTicks: STALL_WINDOW_TICKS,
      borderMarginM: BORDER_MARGIN_M,
      loopRebreakWindowTicks: LOOP_REBREAK_WINDOW_TICKS,
      rightCensoredTailTicks,
    },
    cycles,
    anomalies,
    counterexamples,
    playerIntervention: playerInterventionResult,
    resumedFromTick,
    defectApplied: options.defect ?? null,
    smallestRerun,
    capturedSnapshot,
  };
}

export function runCheckpointControl(
  setup: ScenarioV1,
  options: Omit<RallyAuditOptions, 'resumeFrom'> = {},
): CheckpointComparisonReport {
  const boardId = options.boardId ?? setup.id;
  const mode: GameMode = options.mode ?? (setup.mission?.kind === 'deathmatch' ? 'deathmatch' : 'authored');
  const control = runRallyAudit(setup, {
    ...options,
    captureCheckpointAt: options.captureCheckpointAt ?? 'first-active-recovery',
  });
  const snap = control.capturedSnapshot;
  const anomalies: RallyAnomaly[] = [];
  if (!snap) {
    anomalies.push({
      kind: 'checkpoint_divergence',
      tick: control.tick,
      rosterId: 'match',
      side: -1,
      cycleId: 'checkpoint',
      detail: 'No active recovery snapshot captured during control run',
      signals: { captured: false },
      smallestRerun: control.smallestRerun,
    });
    return {
      boardId,
      mode,
      seed: setup.seed,
      checkpointTick: null,
      captured: false,
      digestMatch: false,
      winnerMatch: false,
      tickMatch: false,
      rallyCountsMatch: false,
      postCheckpointCyclesMatch: false,
      control,
      resumed: null,
      anomalies,
    };
  }

  const resumed = runRallyAudit(setup, {
    ...options,
    label: `${options.label ?? boardId}_resumed_t${snap.tick}`,
    captureCheckpointAt: undefined,
    resumeFrom: { snapshot: snap, tick: snap.tick },
  });

  const digestMatch = control.digest === resumed.digest;
  const winnerMatch = control.winner === resumed.winner;
  const tickMatch = control.tick === resumed.tick;
  const rallyCountsMatch = JSON.stringify(control.rallyCounts) === JSON.stringify(resumed.rallyCounts);
  const controlPostRejoins = control.cycles.filter((c) => c.rejoinedAt > snap.tick).length;
  const resumedPostRejoins = resumed.cycles.filter((c) => c.rejoinedAt > snap.tick).length;
  const postCheckpointCyclesMatch = controlPostRejoins === resumedPostRejoins;

  if (!digestMatch || !winnerMatch || !tickMatch || !rallyCountsMatch || !postCheckpointCyclesMatch) {
    anomalies.push({
      kind: 'checkpoint_divergence',
      tick: snap.tick,
      rosterId: 'match',
      side: -1,
      cycleId: `checkpoint@${snap.tick}`,
      detail: `Resumed run diverged from control (digest=${digestMatch}, winner=${winnerMatch}, tick=${tickMatch}, rallyCounts=${rallyCountsMatch}, postRejoins=${controlPostRejoins} vs ${resumedPostRejoins})`,
      signals: {
        controlDigest: control.digest,
        resumedDigest: resumed.digest,
        controlWinner: control.winner,
        resumedWinner: resumed.winner,
        controlTick: control.tick,
        resumedTick: resumed.tick,
      },
      smallestRerun: formatSmallestRerun({
        boardId,
        mode,
        seed: setup.seed,
        checkpointTick: snap.tick,
      }),
    });
  }

  return {
    boardId,
    mode,
    seed: setup.seed,
    checkpointTick: snap.tick,
    captured: true,
    digestMatch,
    winnerMatch,
    tickMatch,
    rallyCountsMatch,
    postCheckpointCyclesMatch,
    control,
    resumed,
    anomalies,
  };
}
