import {
  createMission,
  validateScenario,
  type Drill,
  type FormationPlacement,
  type ScenarioV1,
} from '@battlelab/scenario-schema';

/** A small mixed slice from Junction for paired controls. Neither the
 * commander nor the action resolver knows which comparison is running. */
export function contactSetup(
  drill: Drill = 'patient',
  protection?: FormationPlacement['protection'],
  hold = false,
  count = 10,
  reserve = false,
) {
  const s = createMission('junction');
  const front = s.formations[1],
    other = s.formations.find((f) => f.armyId === 1 && f.unitType === 'archers')!;
  Object.assign(front, { count: 40, shape: 'line', drill, x: 0, z: 15 });
  Object.assign(other, { count, x: 0, z: -16 });
  if (protection) front.protection = protection;
  s.formations = [front, other];
  if (reserve)
    s.formations.push({ ...front, id: 'relief', name: 'Relief group', duty: 'reserve', x: 24, z: 38 });
  s.mission!.engine = 'command-v1';
  s.mission!.orders = [{ tick: 1, group: other.id, order: 'hold' }];
  if (hold) s.mission!.orders.push({ tick: 1, group: front.id, order: 'hold' });
  return checked(s);
}
export function checked(s: ScenarioV1) {
  const r = validateScenario(s);
  if (!r.ok || !r.value?.mission) throw Error(r.errors.join(', '));
  return r.value;
}
