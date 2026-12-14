import {
  UNIT_CATALOG,
  FORMATION_TEMPLATES,
  commanderName,
  type ArmyId,
  type UnitTypeId,
  type TacticalStance,
  type ScenarioV1,
  type FormationShape,
} from '@battlelab/scenario-schema';
import type { Deployment } from '@battlelab/simulation-core';

export const orderLabel: Record<TacticalStance, string> = {
  charge: 'Charge',
  advance: 'Advance',
  hold: 'Hold ground',
  flank_left: 'Move wide left',
  flank_right: 'Move wide right',
  skirmish: 'Skirmish',
  bombard: 'Bombard',
};

// Read the orders that will actually spawn, including manually pinned units
// and any layouts constrained by occupied space or terrain.
export function briefArmy(s: ScenarioV1, deployment: Deployment, side: ArmyId) {
  const list = deployment.formations.filter((f) => f.armyId === side);
  const units = new Map<UnitTypeId, number>();
  const shapes = new Map<FormationShape, number>();
  const orders = new Map<TacticalStance, number>();
  let total = 0,
    strength = 0,
    tempo = 0,
    pinned = 0,
    constrained = 0;
  for (const f of list) {
    total += f.count;
    strength += UNIT_CATALOG[f.unitType].maxHp * f.count;
    tempo += (f.tempo ?? 1) * f.count;
    if (f.pinned) pinned++;
    if (deployment.constrained.includes(f.id)) constrained++;
    units.set(f.unitType, (units.get(f.unitType) ?? 0) + f.count);
    shapes.set(f.shape, (shapes.get(f.shape) ?? 0) + f.count);
    orders.set(f.stance, (orders.get(f.stance) ?? 0) + f.count);
  }
  const ranked = <T>(map: Map<T, number>) => [...map].sort((a, b) => b[1] - a[1]);
  const traits = s.commanders?.sides[side];
  const [main] = ranked(orders)[0];
  const shape = ranked(shapes)[0][0];
  const speed = tempo / total;
  let headline = orderLabel[main];
  if (main === 'advance')
    headline = speed < 0.99 ? 'Measured advance' : speed > 1.05 ? 'Rapid advance' : 'Steady advance';
  if (main === 'charge') headline = 'Opening rush';
  if (
    main === 'hold' &&
    traits &&
    list.some((f) => !f.pinned && f.stance === 'hold' && UNIT_CATALOG[f.unitType].role !== 'siege')
  )
    headline = 'Wait, then advance';
  if (orders.has('flank_left') && orders.has('flank_right')) headline = 'Wide on both sides';
  const plan = ranked(orders).map(([stance, n]) => ({ label: orderLabel[stance], n }));
  const mix = ranked(units).map(([id, n]) => ({ label: UNIT_CATALOG[id].shortName, n }));
  const movement: Record<TacticalStance, string> = {
    advance: 'move forward',
    charge: 'rush ahead',
    hold: 'stay in place',
    skirmish: 'keep their distance',
    flank_left: 'swing left',
    flank_right: 'swing right',
    bombard: 'stay back',
  };
  const second = ranked(orders)[1];
  const detail = second
    ? plan[0].n.toLocaleString('en-US') +
      ' ' +
      movement[main] +
      ' and ' +
      second[1].toLocaleString('en-US') +
      ' ' +
      movement[second[0]] +
      '.'
    : 'All ' + total.toLocaleString('en-US') + ' ' + movement[main] + '.';
  return {
    total,
    strength,
    mix,
    plan,
    style: commanderName(traits),
    headline,
    detail,
    pinned,
    constrained,
    formations: list.length,
    mainShape: FORMATION_TEMPLATES[shape].name,
    pace: speed,
  };
}

export function briefing(s: ScenarioV1, deployment: Deployment) {
  const left = briefArmy(s, deployment, 0),
    right = briefArmy(s, deployment, 1);
  const leftShare = Math.round((100 * left.strength) / (left.strength + right.strength));
  return [
    { ...left, share: leftShare },
    { ...right, share: 100 - leftShare },
  ] as const;
}
