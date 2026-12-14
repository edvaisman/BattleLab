import { UNIT_CATALOG, type ArmyId, type ScenarioV1, type TacticalStance } from '@battlelab/scenario-schema';
import type { FormationRuntimeState } from './types.js';
import { hashSeed } from './rng.js';

export interface Decision {
  tick: number;
  formationIndex: number;
  stance: TacticalStance;
  reason: string;
}
export type OrderHistory = [Decision[], Decision[]];

export function copyOrders(history: OrderHistory): OrderHistory {
  return [history[0].map((d) => ({ ...d })), history[1].map((d) => ({ ...d }))];
}

// Called after both sides' 4 Hz summaries are complete. Return proposals
// before modifying either army. No per-soldier logic or extra battle RNG.
export function nextOrder(
  s: ScenarioV1,
  forms: FormationRuntimeState[],
  orders: OrderHistory,
  side: ArmyId,
  tick: number,
): Decision | undefined {
  const traits = s.commanders?.sides[side];
  const last = orders[side].at(-1);
  if (!traits || tick < 100 || tick % 100 || (last && tick - last.tick < 200)) return;
  const eligible = forms.filter(
    (f) =>
      f.armyId === side &&
      f.aliveCount &&
      !f.isRouting &&
      !f.isShattered &&
      !s.formations[f.index].pinned &&
      UNIT_CATALOG[f.unitType].role !== 'siege',
  );
  if (!eligible.length || !forms.some((f) => f.armyId !== side && f.aliveCount && !f.isRouting)) return;
  const change = (f: FormationRuntimeState, stance: TacticalStance, reason: string) => ({
    tick,
    formationIndex: f.index,
    stance,
    reason,
  });
  const waiting = eligible.find((f) => f.stance === 'hold' && !f.engagedCount);
  if (waiting && (tick >= 200 || traits.aggression >= 20))
    return change(
      waiting,
      UNIT_CATALOG[waiting.unitType].role === 'ranged' ? 'skirmish' : 'advance',
      'The opening wait is over.',
    );
  const tired = eligible.find((f) => f.stance !== 'hold' && f.avgStamina < 0.26 && f.cohesion < 0.6);
  if (tired && traits.discipline > 50 && eligible.some((f) => f !== tired && f.stance !== 'hold'))
    return change(tired, 'hold', 'The ranks have scattered and stamina is low.');
  const rushing = eligible.find((f) => f.stance === 'charge' && (f.avgStamina < 0.46 || f.cohesion < 0.43));
  if (rushing) return change(rushing, 'advance', 'The opening rush has lost momentum.');
  const creative = eligible.filter((f) => f.stance === 'advance' || f.stance === 'charge');
  if (!last && traits.creativity >= 70 && creative.length) {
    const h = hashSeed(s.seed + '/variation/' + side);
    const unit = creative[h % creative.length];
    return change(
      unit,
      UNIT_CATALOG[unit.unitType].role === 'ranged' ? 'skirmish' : h & 1 ? 'flank_left' : 'flank_right',
      'The general breaks the opening pattern.',
    );
  }
  const engaged = eligible.find(
    (f) =>
      f.stance === 'advance' &&
      f.engagedCount > 0 &&
      f.avgStamina > 0.68 &&
      f.cohesion > 0.62 &&
      UNIT_CATALOG[f.unitType].role !== 'ranged',
  );
  if (engaged && traits.aggression >= 50)
    return change(engaged, 'charge', 'Contact has begun and the ranks are still together.');
  const stretched = eligible.find((f) => f.stance === 'flank_left' || f.stance === 'flank_right');
  if (stretched && (stretched.flankPhase || stretched.cohesion < 0.6 || tick >= 500))
    return change(stretched, 'advance', 'The wide movement has run its course.');
}
