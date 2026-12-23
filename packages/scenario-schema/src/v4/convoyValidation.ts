import type { Mission, FormationPlacement } from '../types.js';
import type { ConvoyLiveMissionConfig } from './convoyLive.js';

function fields(o: unknown, names: string[]) {
  return (
    !!o &&
    typeof o === 'object' &&
    !Array.isArray(o) &&
    Object.keys(o).length === names.length &&
    names.every((k) => Object.hasOwn(o, k))
  );
}

/** Only the published direction of travel is implemented. No duplicate
 * columns, incompatible clocks or instant wins from out-of-map lines. */
export function validConvoy(
  value: unknown,
  m: Mission,
  roster: FormationPlacement[],
  halfW: number,
  halfD: number,
): value is ConvoyLiveMissionConfig {
  if (
    m.kind !== 'control' ||
    m.scoring !== 'cumulative' ||
    m.supply ||
    m.opening !== 'contest' ||
    m.traffic !== 'columns-v1' ||
    m.engine !== 'command-v1' ||
    m.district ||
    !m.commandRules ||
    !fields(value, [
      'version',
      'corridor',
      'evacLineZ',
      'requiredClearedGroups',
      'wagonGroupIds',
      'rearGuardGroupIds',
      'escortArmyId',
      'raiderArmyId',
      'minSurvivingToClear',
      'rearGuardHoldMinTicks',
      'maxTicks',
    ])
  )
    return false;
  const c = value as ConvoyLiveMissionConfig;
  if (
    c.version !== 'convoy-live-v1' ||
    c.escortArmyId !== 0 ||
    c.raiderArmyId !== 1 ||
    c.maxTicks !== m.seconds * 20 ||
    !Number.isSafeInteger(c.rearGuardHoldMinTicks) ||
    c.rearGuardHoldMinTicks < 1 ||
    c.rearGuardHoldMinTicks >= c.maxTicks ||
    !Number.isFinite(c.minSurvivingToClear) ||
    c.minSurvivingToClear <= 0 ||
    c.minSurvivingToClear > 1 ||
    !Array.isArray(c.wagonGroupIds) ||
    !Array.isArray(c.rearGuardGroupIds) ||
    !c.rearGuardGroupIds.length ||
    !Number.isSafeInteger(c.requiredClearedGroups) ||
    c.requiredClearedGroups < 1 ||
    c.requiredClearedGroups > c.wagonGroupIds.length
  )
    return false;
  const d = c.corridor;
  if (
    !fields(d, ['x', 'zMin', 'zMax', 'halfWidth', 'fordZ']) ||
    ![d.x, d.zMin, d.zMax, d.halfWidth, d.fordZ, c.evacLineZ].every(Number.isFinite) ||
    m.x !== d.x ||
    m.z !== d.zMin ||
    d.fordZ !== 0 ||
    d.zMin > -15 ||
    d.zMax < 15 ||
    d.zMax >= halfD - 10 ||
    c.evacLineZ <= -halfD + 15 ||
    c.evacLineZ > d.zMin - 8 ||
    d.halfWidth < 10 ||
    Math.abs(d.x) + d.halfWidth > halfW
  )
    return false;
  const ids = [...c.wagonGroupIds, ...c.rearGuardGroupIds];
  return (
    ids.length === new Set(ids).size &&
    ids.every(
      (id) =>
        typeof id === 'string' &&
        roster.some((f) => f.armyId === c.escortArmyId && f.id === id && f.z > d.zMax),
    )
  );
}
