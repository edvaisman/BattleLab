/** Shared by the commander comparison and decision challenges. This observer
 * reads the full battlefield for the replay only, after orders have been chosen. */
import assert from 'node:assert/strict';
import type { ArmyId } from '@battlelab/scenario-schema';
import { type BattleSimulation, LifecycleState, unpackLifecycle } from '@battlelab/simulation-core';
const sides = [0, 1] as const;
export function dispatch(w: BattleSimulation, side: ArmyId) {
  const s = w.mission!.current,
    m = s.generalDecision!.sides[side],
    c = m.chain!;
  assert(m.vision === 'fair-reports' && !m.neuralFallback && m.lastReviewTick === w.tick);
  const work = m.recipients
    .filter((r) => r.accepted)
    .map((r) => {
      const j = r.groupIndex,
        g = s.groups[j],
        o = g.field!.order;
      assert(
        !g.lock &&
          w.formations[j].armyId === side &&
          g.assignedAt === w.tick &&
          o.issuer &&
          c.commanders[o.issuer.slot].members.includes(j),
      );
      return { j, post: r.post, task: r.task, x: g.goalX, z: g.goalZ, method: o.method, partner: o.partner };
    })
    .sort((a, b) => a.j - b.j);
  return {
    plan: m.planId,
    focus: c.focus,
    transfers: c.transfers,
    members: c.commanders.map((k) => k.members),
    work,
  };
}
export function review(w: BattleSimulation) {
  return sides.map((side) => {
    const s = w.mission!.current,
      c = s.generalDecision!.sides[side].chain!;
    const a = dispatch(w, side);
    return {
      ...a,
      directive: c.directive,
      report: c.report,
      goal: c.goal,
      commanders: c.commanders.map((k) => ({ slot: k.slot, tactic: k.tactic, duty: k.duty, goal: k.goal })),
    };
  });
}
export function geometry(w: BattleSimulation) {
  const { terrain: t } = w;
  const samples = 180,
    heights = [],
    cover = [];
  for (let i = 0; i < samples; i++)
    for (let j = 0; j < samples; j++) {
      const x = ((j + 0.5) / samples - 0.5) * t.width,
        z = ((i + 0.5) / samples - 0.5) * t.depth;
      heights.push(Math.round(t.getHeight(x, z) * 10));
      cover.push(Math.round(t.getForestCover(x, z) * 100));
    }
  return {
    samples,
    width: t.width,
    depth: t.depth,
    heights,
    cover,
    blocks: t.blocks,
    zones: w.mission!.current.score.zones.map(({ x, z, radius }) => ({ x, z, radius })),
    groups: w.formations.map((f) => ({
      name: f.name,
      id: f.id,
      side: f.armyId,
      unit: f.unitType,
      start: f.startAgentIdx,
      n: f.initialCount,
    })),
  };
}

// Withdrawals keep positive hit points. Formation summaries also lag the
// last casualty by up to one AI update. Read current game lifecycle flags.
export const present = (w: BattleSimulation, i: number) =>
  unpackLifecycle(w.identityPacked[i]) <= LifecycleState.ROUTING;

// Actual positions for every soldier still on the field at each sample, rounded to 0.5 m.
// The first byte for an absent person is 255. Each coordinate is normally a
// signed delta biased by 127. 254 introduces an absolute little-endian int16.
export function track(w: BattleSimulation) {
  const last = new Int16Array(w.agentCount * 2),
    bytes: number[] = [];
  function coord(j: number, v: number) {
    const value = Math.round(v * 2),
      delta = value - last[j];
    assert(Number.isFinite(value) && Math.abs(value) < 32768);
    if (delta >= -127 && delta <= 126) bytes.push(127 + delta);
    else bytes.push(254, value & 255, (value >> 8) & 255);
    last[j] = value;
  }
  function sample() {
    for (let i = 0; i < w.agentCount; i++) {
      if (!present(w, i)) bytes.push(255);
      else {
        coord(2 * i, w.kinematicsA[4 * i]);
        coord(2 * i + 1, w.kinematicsA[4 * i + 1]);
      }
    }
  }
  return { sample, encode: () => Buffer.from(bytes).toString('base64') };
}
export function frame(w: BattleSimulation) {
  const s = w.mission!.current;
  return {
    tick: w.tick,
    points: s.score.controlTicks!.slice(),
    inside: s.score.inside.slice(),
    losses: w.getArmySummaries().map((a) => a.casualties),
    withdrawn: w.getArmySummaries().map((a) => a.withdrawn),
    groups: w.formations.map((f, j) => {
      const g = s.groups[j],
        a = g.field!;
      let x = 0,
        z = 0,
        n = 0;
      for (let i = f.startAgentIdx; i < f.startAgentIdx + f.initialCount; i++)
        if (present(w, i)) {
          x += w.kinematicsA[i * 4];
          z += w.kinematicsA[i * 4 + 1];
          n++;
        }
      return [
        Math.round((x * 10) / Math.max(1, n)) / 10,
        Math.round((z * 10) / Math.max(1, n)) / 10,
        n,
        a.inside,
        a.leg?.intent ?? 'wait',
        a.order.method ?? a.order.task,
        Math.round(g.goalX * 10) / 10,
        Math.round(g.goalZ * 10) / 10,
        g.tokens,
        a.order.tick,
      ] as const;
    }),
  };
}
