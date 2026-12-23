/** Neon lane 8, adapted for a headquarters with the same delivered
 * evidence as a fair General. A subordinate's current private contact,
 * a pending dispatch and a rival formation index never reach this view. */
import type { ArmyId } from '@battlelab/scenario-schema';
import type { BattleSimulation } from '../../BattleSimulation.js';
import { MEMORY_TICKS } from '../../v3/knowledge.js';
import { fairGeneralView } from '../../v3/generalView.js';

export type IntelStaleness = 'fresh' | 'aging' | 'stale' | 'expired';

const BASE_UNCERTAINTY_M = 6;
const UNCERTAINTY_GROWTH_PER_TICK_M = 0.35;
const MAX_UNCERTAINTY_M = 55;
const REPORT_EXTRA_UNCERTAINTY_M = 4;

export function classifyIntelStaleness(ageTicks: number): IntelStaleness {
  if (ageTicks < 0) return 'fresh';
  if (ageTicks <= 20) return 'fresh';
  if (ageTicks <= 60) return 'aging';
  if (ageTicks < MEMORY_TICKS) return 'stale';
  return 'expired';
}

export function computeUncertaintyRadiusM(
  ageTicks: number,
  source: 'formation_contact' | 'army_report',
  forestCover = 0,
): number {
  const clampedAge = Math.max(0, ageTicks);
  const clampedCover = Math.max(0, Math.min(1, forestCover));
  const raw =
    BASE_UNCERTAINTY_M +
    (source === 'army_report' ? REPORT_EXTRA_UNCERTAINTY_M : 0) +
    clampedCover * 8 +
    clampedAge * UNCERTAINTY_GROWTH_PER_TICK_M;
  return Number(Math.min(MAX_UNCERTAINTY_M, raw).toFixed(2));
}

/** This circle is a visual uncertainty cue. It is not a probability or
 * the result of checking the present location of the reported group. */
export function deliveredContact(sim: BattleSimulation, side: ArmyId) {
  const mission = sim.mission;
  const r = mission?.current.reports[side];
  if (
    !mission?.current.command ||
    mission.spec.engine !== 'command-v1' ||
    !r ||
    r.army !== side ||
    !Number.isInteger(r.source) ||
    sim.formations[r.source]?.armyId !== side ||
    !Number.isInteger(r.tick) ||
    !Number.isInteger(r.received) ||
    r.tick < 0 ||
    r.tick > r.received ||
    r.received > sim.tick ||
    sim.tick - r.tick >= MEMORY_TICKS
  )
    return null;
  // Use the recorded point authorized by the General's actual view. In
  // particular, reports with a front use that front, not the individual.
  const view = fairGeneralView(sim, side);
  const p = view.groups.find((g) => g.relation === 'other' && g.id === 'report-' + r.source + '-' + r.tick);
  if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.z)) return null;
  const ageTicks = sim.tick - r.tick;
  const cover = sim.terrain.getForestCover(p.x, p.z);
  return {
    sourceFormationIndex: r.source,
    sourceName: sim.formations[r.source].name,
    observedTick: r.tick,
    receivedTick: r.received,
    ageTicks,
    staleness: classifyIntelStaleness(ageTicks),
    x: p.x,
    z: p.z,
    uncertaintyRadiusM: computeUncertaintyRadiusM(ageTicks, 'army_report', cover),
    frontEngaged: !!r.front?.engaged,
  };
}
export type HQContact = NonNullable<ReturnType<typeof deliveredContact>>;

/** A roster can change between two reviews. Attribute an assignment to
 * its actual issuer only while the friendly formation can still execute it.
 * Preserve a count of receipts from the last review separately. */
export function commandPostView(sim: BattleSimulation, side: ArmyId) {
  const m = sim.mission?.current;
  const record = m?.generalDecision?.sides[side];
  const chain = record?.chain;
  const eligible = (i: number) => {
    const f = sim.formations[i],
      g = m?.groups[i];
    return (
      f?.armyId === side &&
      f.aliveCount > 0 &&
      !f.isRouting &&
      g &&
      !g.lock &&
      g.released &&
      g.rally?.phase !== 'reforming'
    );
  };
  return {
    side,
    tick: sim.tick,
    report: deliveredContact(sim, side),
    lastReviewTick: record?.reviewCount ? record.lastReviewTick : null,
    accepted:
      record?.recipients.filter((r) => r.accepted && sim.formations[r.groupIndex]?.armyId === side).length ??
      0,
    issued: record?.recipients.filter((r) => sim.formations[r.groupIndex]?.armyId === side).length ?? 0,
    reserve: sim.formations.filter(
      (f) =>
        f.armyId === side &&
        f.aliveCount &&
        m?.groups[f.index] &&
        !m.groups[f.index].released &&
        !m.groups[f.index].lock &&
        !f.isRouting,
    ).length,
    directive: chain?.directive,
    focus: chain?.focus,
    slots:
      chain?.commanders.map((c) => ({
        slot: c.slot,
        duty: c.duty,
        tactic: c.tactic,
        members: c.members.filter((i) => eligible(i) && m!.groups[i].field?.order.issuer?.slot === c.slot),
      })) ?? [],
  };
}
export type CommandPostView = ReturnType<typeof commandPostView>;
