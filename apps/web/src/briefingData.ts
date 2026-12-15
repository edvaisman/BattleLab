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
    edgeAdjusted = 0,
    constrained = 0;
  for (const f of list) {
    total += f.count;
    strength += UNIT_CATALOG[f.unitType].maxHp * f.count;
    tempo += (f.tempo ?? 1) * f.count;
    if (f.pinned) pinned++;
    if (deployment.constrained.includes(f.id)) constrained++;
    if (deployment.edgeAdjusted.includes(f.id)) edgeAdjusted++;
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
  const waiting = list.find(
    (f) => !f.pinned && f.stance === 'hold' && UNIT_CATALOG[f.unitType].role !== 'siege',
  );
  if (main === 'hold' && traits && waiting)
    headline =
      UNIT_CATALOG[waiting.unitType].role === 'ranged' ? 'Wait, then skirmish' : 'Wait, then advance';
  if (orders.has('flank_left') && orders.has('flank_right')) headline = 'Wide on both sides';
  const plan = ranked(orders).map(([stance, n]) => ({ label: orderLabel[stance], n }));
  const mix = ranked(units).map(([id, n]) => ({ label: UNIT_CATALOG[id].shortName, n }));
  const movement: Record<TacticalStance, string> = {
    advance: 'move forward',
    charge: 'rush ahead',
    hold: 'hold ground',
    skirmish: 'keep their distance',
    flank_left: 'swing left',
    flank_right: 'swing right',
    bombard: 'stay back',
  };
  const format = (n: number) => n.toLocaleString('en-US');
  const ordered = ranked(orders);
  const phrase = (n: number, stance: TacticalStance) =>
    format(n) + (n === 1 ? ' will ' : ' ') + movement[stance];
  const wide = (orders.get('flank_left') ?? 0) + (orders.get('flank_right') ?? 0);
  let detail: string;
  if (orders.has('flank_left') && orders.has('flank_right')) {
    const hold = orders.get('hold');
    detail = format(wide) + ' move out on both sides' + (hold ? ' while ' + phrase(hold, 'hold') + '.' : '.');
  } else if (ordered.length > 1) {
    const phrases = ordered.slice(0, 3).map(([order, n]) => phrase(n, order));
    detail = new Intl.ListFormat('en-US').format(phrases) + '.';
  } else if (main === 'hold' && traits && waiting) {
    detail = phrase(total, main) + '. The general can release one group at a time.';
  } else {
    const layout =
      (shapes.get(shape) ?? 0) > total / 2 ? FORMATION_TEMPLATES[shape].name : 'Mixed formations';
    detail = phrase(total, main) + '. ' + layout + ' · ' + speed.toFixed(2) + '× pace.';
  }
  if (s.terrain.preset === 'hilltop_fortress') {
    if (side === 0) {
      const siege = list.some(f => UNIT_CATALOG[f.unitType].role === 'siege');
      const mobile = list.some(f => f.stance !== 'hold' && f.stance !== 'bombard');
      if (siege || mobile) {
        headline = siege ? 'Open a breach' : 'Claim the gate';
        detail = (siege ? 'The siege group opens a passage. ' : 'Occupy the gate approach to open it. ') + detail;
      }
    } else if (list.some(f => f.z < -18)) {
      headline = main === 'hold' ? 'Hold the courtyard' : 'Guard the gate';
      detail = 'The walls block entry until a gap opens. ' + detail;
    }
  }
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
    edgeAdjusted,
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
