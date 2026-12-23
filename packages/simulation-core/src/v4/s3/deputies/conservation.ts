import { LifecycleState, unpackLifecycle } from '../../../types.js';
import type { BattleSimulation } from '../../../BattleSimulation.js';
import type { ConservationTotals, V4DeputiesState } from './types.js';

export function ensureGearInitialized(sim: BattleSimulation, state: V4DeputiesState): void {
  if (state.gearByAgent.length === sim.agentCount) return;
  state.gearByAgent = new Array<number>(sim.agentCount).fill(1);
}

export function measureAgentsConservation(
  sim: BattleSimulation,
  agentIndices: readonly number[],
  gearByAgent: readonly number[],
): ConservationTotals {
  let aliveCount = 0;
  let deadCount = 0;
  let routingCount = 0;
  let hpSum = 0;
  let maxHpSum = 0;
  let ammoSum = 0;
  let staminaSum = 0;
  let fatigueSum = 0;
  let gearSum = 0;

  for (let i = 0; i < agentIndices.length; i++) {
    const idx = agentIndices[i];
    const life = unpackLifecycle(sim.identityPacked[idx]);
    if (life === LifecycleState.ALIVE) aliveCount++;
    else if (life === LifecycleState.ROUTING) routingCount++;
    else if (life === LifecycleState.DEAD || life === LifecycleState.DYING) deadCount++;

    const hp = sim.hp[idx];
    const maxHp = sim.maxHp[idx];
    const stamina = sim.stamina[idx];
    hpSum += hp;
    maxHpSum += maxHp;
    ammoSum += sim.ammo[idx];
    staminaSum += stamina;
    fatigueSum += 1 - stamina;
    gearSum += gearByAgent[idx] ?? 0;
  }

  return {
    agentCount: agentIndices.length,
    aliveCount,
    deadCount,
    routingCount,
    hpSum,
    maxHpSum,
    ammoSum,
    staminaSum,
    fatigueSum,
    gearSum,
  };
}

export function registerParentBaseline(
  sim: BattleSimulation,
  state: V4DeputiesState,
  parentFormationIdx: number,
): void {
  if (state.conservationBaseline[parentFormationIdx]) return;
  ensureGearInitialized(sim, state);
  const form = sim.formations[parentFormationIdx];
  if (!form) throw new RangeError(`Unknown formation index ${parentFormationIdx}`);
  const agentIndices: number[] = [];
  for (let i = form.startAgentIdx; i < form.startAgentIdx + form.initialCount; i++) {
    agentIndices.push(i);
  }
  const totals = measureAgentsConservation(sim, agentIndices, state.gearByAgent);
  state.conservationBaseline[parentFormationIdx] = {
    agentIndices,
    initialMaxHpSum: totals.maxHpSum,
    initialGearSum: totals.gearSum,
  };
}

export function getDetachedIndicesForParent(
  state: V4DeputiesState,
  parentFormationIdx: number,
): Set<number> {
  const detached = new Set<number>();
  for (const sub of Object.values(state.subformations)) {
    if (!sub.active || sub.parentFormationIdx !== parentFormationIdx) continue;
    for (const idx of sub.agentIndices) detached.add(idx);
  }
  return detached;
}

export function verifyHierarchyConservation(
  sim: BattleSimulation,
  state: V4DeputiesState,
): { ok: boolean; violations: string[] } {
  const violations: string[] = [];
  state.invariantChecksRun++;

  // Global active subformation disjointness
  const globalSeen = new Map<number, string>();
  for (const sub of Object.values(state.subformations)) {
    if (!sub.active) continue;
    for (const idx of sub.agentIndices) {
      if (idx < 0 || idx >= sim.agentCount) {
        violations.push(`tick=${sim.tick}: subformation ${sub.id} references out-of-range agent ${idx}`);
        continue;
      }
      const existing = globalSeen.get(idx);
      if (existing) {
        violations.push(
          `tick=${sim.tick}: duplicate agent ${idx} across active subformations ${existing} and ${sub.id}`,
        );
      } else {
        globalSeen.set(idx, sub.id);
      }
    }
  }

  // Per-parent exact partition and conservation check
  for (const [fIdxStr, baseline] of Object.entries(state.conservationBaseline)) {
    const fIdx = Number(fIdxStr);
    const baselineSet = new Set(baseline.agentIndices);
    const parentRetained: number[] = [];
    const unionSeen = new Set<number>();

    for (const sub of Object.values(state.subformations)) {
      if (!sub.active || sub.parentFormationIdx !== fIdx) continue;
      for (const idx of sub.agentIndices) {
        if (!baselineSet.has(idx)) {
          violations.push(
            `tick=${sim.tick}: subformation ${sub.id} contains foreign agent ${idx} not in parent formation ${fIdx}`,
          );
        }
        if (unionSeen.has(idx)) {
          violations.push(
            `tick=${sim.tick}: duplicate agent ${idx} inside parent formation ${fIdx} hierarchy`,
          );
        }
        unionSeen.add(idx);
      }
    }

    for (const idx of baseline.agentIndices) {
      if (!unionSeen.has(idx)) {
        parentRetained.push(idx);
        unionSeen.add(idx);
      }
    }

    if (unionSeen.size !== baseline.agentIndices.length) {
      violations.push(
        `tick=${sim.tick}: parent ${fIdx} partition size mismatch: got ${unionSeen.size}, expected ${baseline.agentIndices.length}`,
      );
    }

    const totals = measureAgentsConservation(
      sim,
      [...parentRetained, ...[...unionSeen].filter((idx) => !parentRetained.includes(idx))],
      state.gearByAgent,
    );

    if (totals.agentCount !== baseline.agentIndices.length) {
      violations.push(
        `tick=${sim.tick}: parent ${fIdx} agentCount drift: ${totals.agentCount} !== ${baseline.agentIndices.length}`,
      );
    }
    if (Math.abs(totals.maxHpSum - baseline.initialMaxHpSum) > 1e-4) {
      violations.push(
        `tick=${sim.tick}: parent ${fIdx} maxHpSum drift: ${totals.maxHpSum} !== ${baseline.initialMaxHpSum}`,
      );
    }
    if (totals.gearSum !== baseline.initialGearSum) {
      violations.push(
        `tick=${sim.tick}: parent ${fIdx} gearSum drift: ${totals.gearSum} !== ${baseline.initialGearSum}`,
      );
    }
    if (
      !Number.isFinite(totals.hpSum) ||
      !Number.isFinite(totals.ammoSum) ||
      !Number.isFinite(totals.staminaSum) ||
      !Number.isFinite(totals.fatigueSum)
    ) {
      violations.push(`tick=${sim.tick}: parent ${fIdx} non-finite conservation metric detected`);
    }
  }

  if (violations.length > 0) {
    state.invariantViolations.push(...violations);
    for (const msg of violations) {
      state.eventLog.push({
        tick: sim.tick,
        type: 'invariant_violation',
        actor: 'conservation',
        message: msg,
      });
    }
  }

  return { ok: violations.length === 0, violations };
}
