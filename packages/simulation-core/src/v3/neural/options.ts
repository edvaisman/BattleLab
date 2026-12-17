import { blockAt } from '@battlelab/terrain';
import type { BattleSimulation } from '../../BattleSimulation.js';
import { ready } from '../assignment.js';
import type { CandidatePlan, PlannedAssignment } from '../armyGeneral.js';
import type { GeneralView } from '../generalView.js';
import { distance2 } from '../numeric.js';
import type { MissionState } from '../state.js';

type Own = Extract<GeneralView['groups'][number], { relation: 'own' }>;

/** Additional alternatives for points games. The learned controller can
 * change an opening even when the scripted planner recommends no change.
 * Never change a protected job, a rally, a player lock or a route slot. */
export function allocationOptions(w: BattleSimulation, state: MissionState, v: GeneralView, first: boolean) {
  const options: CandidatePlan[] = [];
  if (!v.contest || v.contest.arrivalWindow <= 0) return options;
  const own = v.groups.filter((g): g is Own => g.relation === 'own');
  const available = own.filter((g) => {
    const group = state.groups[g.index];
    return (
      !g.locked &&
      !g.retreating &&
      ready(w.formations[g.index], group) &&
      !group.field!.passage &&
      group.pressureUntil <= v.tick &&
      !group.field!.front &&
      g.energy >= 0.24 &&
      ['secure', 'wing', 'reserve'].includes(g.assignment)
    );
  });
  function job(g: Own, post: number, x: number, z: number, reason: string): PlannedAssignment {
    return {
      groupIndex: g.index,
      groupId: g.id,
      post,
      x,
      z,
      reason,
      releaseReserve: g.heldBack,
      task: g.assignment === 'wing' ? 'wing' : 'secure',
      partner: post === g.post ? state.groups[g.index].field!.order.partner : -1,
    };
  }
  function offer(id: CandidatePlan['id'], goal: string, jobs: PlannedAssignment[]) {
    const assignments = jobs.filter(
      (a) =>
        !blockAt(w.terrain.blocks, a.x, a.z, 1) &&
        Math.abs(a.x) < w.terrain.halfW &&
        Math.abs(a.z) < w.terrain.halfD,
    );
    if (assignments.length)
      options.push({
        id,
        goal,
        assignments,
        score: 0,
        expectedClaims: v.own.claims,
        workUnits: own.length + jobs.length,
      });
  }
  if (first) {
    for (const [depth, width, label] of [
      [0.56, 0.64, 'Cover the near edge'],
      [-0.56, 0.64, 'Cover the far edge'],
      [0, 0.24, 'Concentrate near the center'],
    ] as const) {
      const jobs: PlannedAssignment[] = [];
      for (const g of available) {
        if (g.heldBack || g.inside) continue;
        const area = v.zones[g.post];
        const x = area.x + width * Math.max(-area.radius, Math.min(area.radius, g.goal.x - area.x));
        const z = area.z + depth * area.radius * Math.sign(g.z - area.z);
        if (distance2(x - g.goal.x, z - g.goal.z) > 2) jobs.push(job(g, g.post, x, z, label));
      }
      offer(depth ? 'align' : 'concentrate', label, jobs);
    }
  }
  const reserves = available.filter((g) => g.heldBack);
  if (reserves.length) {
    const goal = 'Send remaining reserves to their assigned ground';
    offer(
      'reinforce',
      goal,
      reserves.map((g) => job(g, g.post, g.goal.x, g.goal.z, goal)),
    );
  }
  // Compare a single reinforcement for each public objective. Leave
  // enough time for travel before changing a group's post again.
  if (v.zones.length > 1 && v.tick >= 420) {
    for (const [post, z] of v.zones.entries()) {
      if (z.leader === 'own') continue;
      let best: Own | undefined,
        distance = Infinity;
      for (const g of available) {
        if (g.post === post || g.partner || own.some((a) => a.partner === g.id)) continue;
        if (
          !g.heldBack &&
          (v.tick - g.lastAssigned < 600 ||
            g.stalled ||
            (g.inside && v.zones[g.post].own - g.inside < v.contest.minimum))
        )
          continue;
        const d = distance2(g.x - z.x, g.z - z.z);
        if (d < distance && d < v.contest.arrivalWindow * 0.2) {
          distance = d;
          best = g;
        }
      }
      if (best) {
        const goal = 'Reinforce square ' + 'ABCD'[post];
        offer('reinforce', goal, [job(best, post, z.x, z.z, goal)]);
      }
    }
  }
  return options;
}
