import { UNIT_CATALOG } from '@battlelab/scenario-schema';
import type { BattleSimulation } from '../BattleSimulation.js';
import type { CandidatePlan, PlannedAssignment } from './armyGeneral.js';
import type { GeneralView } from './generalView.js';
import type { MissionState } from './state.js';
import type { Situation } from './fieldState.js';
import { line, ready } from './assignment.js';
import { distance2 } from './numeric.js';

type Own = Extract<GeneralView['groups'][number], { relation: 'own' }>;

// Weight only evidence that reached this side. High urgency can justify a
// change even while leading. Routine changes wait for a setback or a gap.
const urgency: Record<Situation['cause'], number> = {
  withdrawal: 56,
  partner: 44,
  empty: 42,
  losses: 28,
  pressure: 24,
  blocked: 22,
  deadline: 50,
};

/** One shared goal needs an assessment of progress, not a contest to assign
 * the largest possible roster to the only zone. Keep existing movement and
 * group contracts until a delivered report or the public clock justifies a
 * specific reassignment. No opponent state is read outside the supplied view. */
export function objectivePlans(w: BattleSimulation, s: MissionState, v: GeneralView): CandidatePlan[] {
  const own = v.groups.filter((g): g is Own => g.relation === 'own');
  const zone = v.zones[0];
  const holding = v.leader === 'own';
  const denial = v.kind === 'hold' && v.side === 1;
  const progress =
    v.kind === 'passage' ? v.own.arrived : v.kind === 'withdraw' ? v.own.withdrawn : v.own.inside;
  const desired =
    v.kind === 'withdraw'
      ? Math.ceil(v.own.initial * 0.6)
      : v.kind === 'passage'
        ? Math.ceil(v.own.initial * 0.5)
        : Math.max(1, Math.ceil(v.own.present * 0.2));
  const gap = Math.max(0, 1 - progress / desired);
  const expectedClaims = holding ? 1 : 0;
  const keep: CandidatePlan = {
    id: 'keep',
    goal: holding
      ? 'Keep control of occupied ground'
      : denial
        ? 'Retain the existing posts'
        : v.kind === 'withdraw'
          ? 'Keep the scheduled departures'
          : v.kind === 'passage'
            ? 'Keep the exit routes'
            : v.kind === 'escort'
              ? 'Keep the escort together'
              : v.kind === 'reinforce'
                ? 'Keep the planned arrivals'
                : 'Continue toward the objective',
    score: Math.round(30 + 8 * (1 - gap) + (holding ? 10 : 0)),
    expectedClaims,
    assignments: [],
    workUnits: own.length + 1,
  };
  const plans = [keep];
  // Authored withdrawal timing is binding. Do not turn it into a zone game.
  if (v.kind === 'withdraw') return plans;

  const aggression = (w.scenario.commanders?.sides[v.side]?.aggression ?? 50) / 100;
  const discipline = (w.scenario.commanders?.sides[v.side]?.discipline ?? 50) / 100;
  const sources = new Map(own.map((g) => [g.index, g]));
  const reports = v.dispatches
    .map((r) => {
      const source = sources.get(r.source)!;
      const fraction = r.losses / Math.max(1, source.initial);
      const cost = holding && r.cause !== 'withdrawal' ? 10 * discipline : 0;
      return {
        r,
        value: urgency[r.cause] + Math.min(16, 16 * fraction) + gap * 8 - cost - (v.tick - r.observed) / 30,
      };
    })
    .sort((a, b) => b.value - a.value || a.r.observed - b.r.observed || a.r.source - b.r.source);
  for (const { r, value } of reports) {
    plans.push({
      id: 'respond',
      goal: 'Respond to ' + w.formations[r.source].name + ' · ' + r.cause,
      score: keep.score + Math.round(value),
      expectedClaims,
      assignments: [],
      response: r,
      workUnits: 1 + own.length,
    });
  }

  const candidates = own.filter(
    (g) =>
      !g.locked &&
      !g.retreating &&
      g.people > 0 &&
      g.heldBack &&
      ready(w.formations[g.index], s.groups[g.index]) &&
      !s.groups[g.index].field!.passage,
  );
  if (!candidates.length) return plans;
  const working = own.filter((g) => g.people > 0 && !g.retreating && !g.heldBack);
  const near = v.groups.some(
    (g) =>
      g.relation === 'other' &&
      !g.retreating &&
      g.people > 0 &&
      distance2(g.x - zone.x, g.z - zone.z) <= 1.25 * zone.radius,
  );
  // The defending side of a hold starts in control. Its clock cannot
  // end the match early. Do not consume every reserve on the opening tick.
  const opponentCanFinish =
    denial || v.kind === 'control' || (v.side === 1 && (v.kind === 'escort' || v.kind === 'reinforce'));
  const urgent = opponentCanFinish && v.leader === 'other' && v.heldTicks > 0;
  const opposed = near || (v.leader === 'other' && v.own.inside > 0);
  const waiting = working.filter((g) => g.stalled).length;
  const remaining = urgent ? Math.min(v.remaining, Math.max(0, v.requiredTicks - v.heldTicks)) : v.remaining;
  const holdTime =
    denial || v.kind === 'passage' ? 0 : Math.max(0, v.requiredTicks - (holding ? v.heldTicks : 0));
  // Choose one available group, keeping other reserves for the next review.
  const ranked = candidates
    .map((g) => {
      const f = w.formations[g.index];
      const distance = distance2(g.x - g.goal.x, g.z - g.goal.z);
      const eta = (20 * distance) / Math.max(0.5, UNIT_CATALOG[f.unitType].speed * 0.76);
      return { g, eta };
    })
    .sort((a, b) => a.eta - b.eta || a.g.index - b.g.index);
  const { g, eta } = ranked[0];
  const closing = (v.contest?.arrivalWindow ?? (remaining - holdTime)) <= eta + 200;
  const noCoverage = !working.length;
  const need = noCoverage
    ? 85
    : urgent
      ? 62
      : closing && !holding
        ? 49
        : opposed && !holding
          ? 32
          : waiting && gap > 0
            ? 21 + 8 * aggression
            : 0;
  if (!need) return plans;
  const group = s.groups[g.index];
  const reason = noCoverage
    ? 'Replace unavailable groups'
    : urgent
      ? 'Respond to a change of control'
      : closing
        ? 'Allow time for travel before the deadline'
        : opposed
          ? 'Reinforce the contested objective'
          : 'Provide relief after progress stalled';
  const assignment: PlannedAssignment = {
    groupIndex: g.index,
    groupId: g.id,
    task: group.profile.rider ? 'wing' : line(group) ? 'secure' : 'support',
    post: g.post,
    partner: working.find((a) => line(s.groups[a.index]))?.index ?? -1,
    x: g.goal.x,
    z: g.goal.z,
    releaseReserve: true,
    reason,
  };
  plans.push({
    id: 'reserve-surge',
    goal: reason,
    score: keep.score + Math.round(need),
    expectedClaims,
    assignments: [assignment],
    workUnits: ranked.length + v.groups.length,
  });
  return plans;
}
