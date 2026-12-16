import type { ArmySummary, BattleSimulation, MissionState } from '@battlelab/simulation-core';

/** Counts are events or groups, never a headcount of people. A group can
 * return twice. Re-forming ranks are still ineligible to carry an objective. */
export function rallyReport(s: MissionState, armies: string[]) {
  const r = s.rallyCounts;
  if (!r) return '';
  const lines: string[] = [];
  for (const side of [0, 1] as const) {
    const row: string[] = [];
    if (r.recovering[side]) row.push(r.recovering[side] + ' falling back or resting');
    if (r.reforming[side]) row.push(r.reforming[side] + ' re-forming');
    if (r.broke[side])
      row.push(
        r.returned[side] + ' returns from ' + r.broke[side] + (r.broke[side] === 1 ? ' break' : ' breaks'),
      );
    if (r.withdrawn[side]) row.push(r.withdrawn[side] + ' permanently out');
    if (row.length) lines.push(armies[side] + ' · ' + row.join(' · '));
  }
  return lines.length ? 'Group recovery\n' + lines.join('\n') : '';
}

/** Member lifecycles switch back to ALIVE during rank dressing. Report those
 * people separately until they can take orders again. */
export function sideReport(w: BattleSimulation, a: ArmySummary) {
  const state = w.mission?.current;
  let forming = 0;
  if (state?.rallyCounts?.reforming[a.armyId])
    for (const f of w.formations)
      if (f.armyId === a.armyId && state.groups[f.index].rally?.phase === 'reforming')
        forming += f.aliveCount;
  return (
    a.fighting -
    forming +
    ' active, ' +
    (forming ? forming + ' re-forming, ' : '') +
    a.routing +
    ' falling back, ' +
    a.withdrawn +
    ' withdrew, ' +
    a.casualties +
    ' lost'
  );
}

export function standingSummary(s: MissionState) {
  const { present, recoverable } = s.score;
  if (recoverable?.some((n, i) => n > 0 && !present[i])) return 'Waiting for rally';
  return present.map((n) => n.toLocaleString('en-US')).join(' · ') + ' active';
}
