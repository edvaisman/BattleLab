import type { BattleSimulation } from '../../BattleSimulation.js';
import { assign } from '../../v3/assignment.js';
import { note } from '../../v3/fieldState.js';
import { detectTurnBack, recoverFromTurnBack, verifyPhysicalReplacement } from './handover.js';
import { evaluateReliefChoice } from './selector.js';
import type {
  EqualTimeSnapshot,
  ReliefDecision,
  ReliefEvaluationMetrics,
  ReliefPolicyOptions,
  ReliefRecoveryRecord,
} from './types.js';

interface ActivePair {
  incumbentIndex: number;
  responderIndex: number;
  post: number;
  startedTick: number;
  handedOver: boolean;
}

export interface ReliefRunReport {
  mode: 'baseline' | 'relief_choice' | 'control_noop';
  seed: number;
  seat: 0 | 1;
  equalTimeTick: number;
  equalTime: EqualTimeSnapshot | null;
  finishTick: number;
  winnerArmyId: number;
  finishDigest: string;
  finishArmy0Alive: number;
  finishArmy1Alive: number;
  finishArmy0Stamina: number;
  finishArmy1Stamina: number;
  finishArmy0HeldTicks: number;
  finishArmy1HeldTicks: number;
  metrics: ReliefEvaluationMetrics;
  decisions: ReliefDecision[];
  recoveries: ReliefRecoveryRecord[];
}

function emptyMetrics(): ReliefEvaluationMetrics {
  return {
    decisionsEvaluated: 0,
    dispatchesIssued: 0,
    keepPlanChosen: 0,
    askSupportChosen: 0,
    completedHandovers: 0,
    blockedHalfInside: 0,
    earlyAbandonments: 0,
    turnBackRecoveries: 0,
    fallbackAssignments: 0,
    dispatchedByRole: {},
    gapsAvoided: 0,
    tomorrowPreservations: 0,
  };
}

function avgStamina(w: BattleSimulation, armyId: 0 | 1): number {
  let sum = 0;
  let count = 0;
  for (const f of w.formations) {
    if (f.armyId !== armyId || f.aliveCount <= 0) continue;
    sum += f.avgStamina;
    count++;
  }
  return count > 0 ? Number((sum / count).toFixed(4)) : 0;
}

function totalAlive(w: BattleSimulation, armyId: 0 | 1): number {
  let sum = 0;
  for (const f of w.formations) if (f.armyId === armyId) sum += f.aliveCount;
  return sum;
}

function totalZoneFeet(w: BattleSimulation, armyId: 0 | 1): number {
  const s = w.mission!.current;
  let sum = 0;
  for (const f of w.formations) {
    if (f.armyId !== armyId || f.aliveCount <= 0) continue;
    sum += s.groups[f.index].field?.inside ?? 0;
  }
  return sum;
}

/**
 * Run a real BattleSimulation with optional Delivery 46 relief-choice policy.
 * Zero process.env flags, zero mutation of V2/V3 defaults — all state is local to this run.
 */
export function runReliefStudyGame(
  w: BattleSimulation,
  seat: 0 | 1,
  mode: 'baseline' | 'relief_choice' | 'control_noop',
  equalTimeTick: number,
  maxTicks: number,
  options: ReliefPolicyOptions = {},
): ReliefRunReport {
  const s = w.mission!.current;
  const seed = w.scenario.seed;
  const metrics = emptyMetrics();
  const decisions: ReliefDecision[] = [];
  const recoveries: ReliefRecoveryRecord[] = [];
  const activePairs = new Map<number, ActivePair>();
  let equalTime: EqualTimeSnapshot | null = null;
  let lastEvalTick = -300;

  const fatigueThreshold = options.incumbentFatigueThreshold ?? 0.42;
  const lossThreshold = options.incumbentLossThreshold ?? 0.35;
  const stressThreshold = options.incumbentStressThreshold ?? 0.24;
  const tomorrowWeight = options.tomorrowReserveWeight ?? 1.0;

  const captureEqualTime = (): EqualTimeSnapshot => {
    const score = s.score;
    return {
      tick: w.tick,
      army0Alive: totalAlive(w, 0),
      army1Alive: totalAlive(w, 1),
      army0Stamina: avgStamina(w, 0),
      army1Stamina: avgStamina(w, 1),
      army0ZoneFeet: totalZoneFeet(w, 0),
      army1ZoneFeet: totalZoneFeet(w, 1),
      army0HeldTicks: score.leader === 0 ? score.held : 0,
      army1HeldTicks: score.leader === 1 ? score.held : 0,
      leader: (score.leader ?? -1) as -1 | 0 | 1,
      completedHandovers: metrics.completedHandovers,
      blockedHalfInside: metrics.blockedHalfInside,
      earlyAbandonments: metrics.earlyAbandonments,
      turnBackRecoveries: metrics.turnBackRecoveries,
      digest: w.getStateDigest(),
    };
  };

  while (w.winnerArmyId < 0 && w.tick < maxTicks) {
    w.step();

    // Observe active relief pairs in all modes for honest apples-to-apples comparison.
    for (const [incIdx, pair] of [...activePairs.entries()]) {
      const incGroup = s.groups[incIdx];
      const incField = incGroup.field!;

      if (incField.handedOver && !pair.handedOver) {
        const check = verifyPhysicalReplacement(w, s, incIdx, pair.responderIndex);
        if (!check.verified && options.guardEarlyAbandonment && mode === 'relief_choice') {
          incField.handedOver = false;
          if (check.halfInsideBlocked) metrics.blockedHalfInside++;
          const inc = w.formations[incIdx];
          if (inc && inc.aliveCount > 0 && !inc.isRouting && incField.inside > 0) {
            const zone = s.score.zones[incGroup.post];
            assign(w, s, inc, {
              task: 'secure',
              partner: pair.responderIndex,
              tick: w.tick,
              reason: `D61 early-abandonment guard blocked premature release (${check.reason})`,
              x: zone?.x ?? inc.centroidX,
              z: zone?.z ?? inc.centroidZ,
            });
            note(s, w.tick, incIdx, 'revision', `D61 guard blocked premature handover (${check.reason})`, undefined, pair.responderIndex);
          }
          continue;
        }
        if (!check.verified && check.halfInsideBlocked) metrics.blockedHalfInside++;
        if (!check.verified && incField.inside > 0) metrics.earlyAbandonments++;
        pair.handedOver = true;
        metrics.completedHandovers++;
        activePairs.delete(incIdx);
        continue;
      }

      if (mode === 'relief_choice') {
        const tb = detectTurnBack(w, s, incIdx, pair.responderIndex);
        if (tb) {
          const rec = recoverFromTurnBack(w, s, incIdx, pair.responderIndex, tb, maxTicks - w.tick);
          recoveries.push(rec);
          metrics.turnBackRecoveries++;
          if (rec.action === 'fallback_assigned') {
            metrics.fallbackAssignments++;
            activePairs.set(incIdx, {
              incumbentIndex: incIdx,
              responderIndex: rec.fallbackIndex,
              post: pair.post,
              startedTick: w.tick,
              handedOver: false,
            });
          } else {
            activePairs.delete(incIdx);
          }
          continue;
        }

        const check = verifyPhysicalReplacement(w, s, incIdx, pair.responderIndex);
        if (check.halfInsideBlocked) {
          metrics.blockedHalfInside++;
          // Prevent early release when replacement is only half-inside.
          incField.handedOver = false;
        } else if (check.verified) {
          pair.handedOver = true;
          incField.handedOver = true;
          metrics.completedHandovers++;
          note(s, w.tick, incIdx, 'revision', 'Physical replacement verified · handover complete', undefined, pair.responderIndex);
          activePairs.delete(incIdx);
        }
      }
    }

    // Also track baseline engine relief handovers that arise natively.
    if (mode === 'baseline' || mode === 'control_noop') {
      for (const f of w.formations) {
        if (f.armyId !== seat) continue;
        const g = s.groups[f.index];
        const v = g.field!;
        if (v.order.task === 'rally' && v.order.partner >= 0 && !activePairs.has(f.index)) {
          activePairs.set(f.index, {
            incumbentIndex: f.index,
            responderIndex: v.order.partner,
            post: g.post,
            startedTick: w.tick,
            handedOver: v.handedOver,
          });
        }
      }
    }

    // Periodically evaluate relief choice for the target seat.
    if (mode !== 'baseline' && w.tick >= 200 && w.tick - lastEvalTick >= 200) {
      lastEvalTick = w.tick;
      for (const f of w.formations) {
        if (f.armyId !== seat || f.aliveCount <= 0 || f.isRouting) continue;
        if (activePairs.has(f.index)) continue;
        const g = s.groups[f.index];
        const v = g.field!;
        if (g.lock || !g.released) continue;
        const lossRatio = (f.initialCount - f.aliveCount) / Math.max(1, f.initialCount);
        const needsRelief =
          f.avgStamina < fatigueThreshold || lossRatio > lossThreshold || v.stress > stressThreshold;
        if (!needsRelief) continue;

        const decision = evaluateReliefChoice(w, s, {
          tick: w.tick,
          armyId: seat,
          incumbentIndex: f.index,
          incumbentPost: g.post,
          arrivalWindowTicks: Math.max(60, maxTicks - w.tick),
          tomorrowReserveWeight: tomorrowWeight,
          incumbentPressured: !!v.front && v.front.distance < 24,
          controlNoOp: mode === 'control_noop',
        });

        metrics.decisionsEvaluated++;
        if (decision.candidates.some((c) => c.wouldLeaveGap && c.groupIndex !== decision.selected.groupIndex)) {
          metrics.gapsAvoided++;
        }
        if (decision.candidates.some((c) => c.factors.survivalPenalty < -15)) {
          metrics.tomorrowPreservations++;
        }
        if (decisions.length < 40) decisions.push(decision);

        if (mode === 'control_noop') {
          metrics.keepPlanChosen++;
          continue;
        }

        if (decision.selected.kind === 'keep_plan') {
          metrics.keepPlanChosen++;
        } else if (decision.selected.kind === 'ask_support') {
          metrics.askSupportChosen++;
          note(s, w.tick, f.index, 'revision', decision.reason);
        } else if (decision.selected.kind === 'dispatch') {
          const repIdx = decision.selected.groupIndex;
          const rep = w.formations[repIdx];
          const repGroup = s.groups[repIdx];
          const zone = s.score.zones[g.post];
          const dir = Math.sign(g.homeZ - (zone?.z ?? 0)) || 1;
          const rx = f.centroidX;
          const rz = f.centroidZ + dir * 5;
          const fx = f.centroidX * 0.85 + (zone?.x ?? 0) * 0.15;
          const fz = f.centroidZ + dir * 14;

          repGroup.released = true;
          assign(w, s, rep, {
            task: 'relieve',
            partner: f.index,
            tick: w.tick,
            reason: decision.reason,
            x: rx,
            z: rz,
          });
          assign(w, s, f, {
            task: 'rally',
            partner: repIdx,
            tick: w.tick,
            reason: 'Hold until verified physical relief arrives',
            x: fx,
            z: fz,
            method: 'rest',
          });
          activePairs.set(f.index, {
            incumbentIndex: f.index,
            responderIndex: repIdx,
            post: g.post,
            startedTick: w.tick,
            handedOver: false,
          });
          metrics.dispatchesIssued++;
          const roleKey = decision.selected.riding
            ? `${decision.selected.role}_mounted`
            : decision.selected.role;
          metrics.dispatchedByRole[roleKey] = (metrics.dispatchedByRole[roleKey] ?? 0) + 1;
          note(s, w.tick, f.index, 'revision', decision.reason, undefined, repIdx);
          break; // At most one new relief pair per review tick per seat.
        }
      }
    }

    if (!equalTime && w.tick >= equalTimeTick) {
      equalTime = captureEqualTime();
    }
  }

  if (!equalTime) {
    equalTime = captureEqualTime();
  }

  const score = s.score;
  return {
    mode,
    seed,
    seat,
    equalTimeTick,
    equalTime,
    finishTick: w.tick,
    winnerArmyId: w.winnerArmyId,
    finishDigest: w.getStateDigest(),
    finishArmy0Alive: totalAlive(w, 0),
    finishArmy1Alive: totalAlive(w, 1),
    finishArmy0Stamina: avgStamina(w, 0),
    finishArmy1Stamina: avgStamina(w, 1),
    finishArmy0HeldTicks: score.leader === 0 ? score.held : 0,
    finishArmy1HeldTicks: score.leader === 1 ? score.held : 0,
    metrics,
    decisions,
    recoveries,
  };
}
