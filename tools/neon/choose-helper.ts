/** Investigate four known outcomes. Enumerate every off-center friendly
 * responder at the same call. A branch is a counterfactual, never advice
 * from the future. Commitments are the same ordinary button for everyone. */
import assert from 'node:assert/strict';
import { profileGame } from '@battlelab/scenario-schema';
import { BattleSimulation, controlPoints } from '@battlelab/simulation-core';
import { fairGeneralView } from '../../packages/simulation-core/src/v3/generalView.js';
import { MatchContinuityAdapter } from '../../apps/web/src/continuity/MatchContinuityAdapter.js';

const cases = [
  [68940002, 0],
  [68940003, 0],
  [68970002, 0],
  [68970003, 1],
] as const;
for (const [seed, seat] of cases) {
  const config = profileGame('v4_supply_lines', seed)!;
  config.mission!.generals =
    seat === 0 ? ['balanced-v1', 'disciplined-v1'] : ['disciplined-v1', 'balanced-v1'];
  const start = () => new BattleSimulation(structuredClone(config), false);
  const initial = start();
  while (initial.tick < 521) initial.step();
  function call() {
    return fairGeneralView(initial, seat).groups.find(
      (g) =>
        g.relation === 'own' &&
        !g.heldBack &&
        !g.retreating &&
        g.post === 1 &&
        g.people > 0 &&
        g.people * 5 <= 4 * g.initial &&
        g.inside * 2 >= g.people,
    );
  }
  while (!call() && initial.winnerArmyId < 0) initial.step();
  assert.ok(call() && initial.winnerArmyId < 0);
  const view = fairGeneralView(initial, seat);
  const snap = initial.captureSnapshot(),
    root = initial.getStateDigest(),
    at = initial.tick;
  const own = view.groups.filter((g) => g.relation === 'own');
  const candidates = own.filter((g) => g.post !== 1);
  assert.ok(candidates.some((g) => g.id === 'side' + seat + '_9'));
  const baseline: { x: number; z: number }[][] = [];
  for (const c of [undefined, ...candidates]) {
    const w = start();
    w.resumeMission(structuredClone(snap));
    assert.equal(w.getStateDigest(), root);
    const api = new MatchContinuityAdapter();
    api.setUiState({ controlledSide: seat });
    const result = c ? api.issueOrder(w, c.id, 'supply-center') : undefined;
    const who = c?.index;
    const motion = (f: (typeof w.formations)[number]) => ({ x: f.centroidX, z: f.centroidZ });
    let firstMotion: number | null = null,
      arrival: number | null = null,
      dispatch: number | null = null;
    const held: number[] = [];
    while (w.winnerArmyId < 0 && w.tick < 3600) {
      w.step();
      const row = w.mission!.current;
      held.push(row.score.zones.reduce((mask, z, i) => mask | (z.leader === seat ? 1 << i : 0), 0));
      if (who === undefined || !c) baseline.push(w.formations.map(motion));
      else {
        const g = row.groups[who],
          f = w.formations[who];
        if (w.tick === at + 1 && result?.ok && g.since === w.tick && g.post === 1 && g.lock === 'join')
          dispatch = w.tick;
        if (dispatch && !arrival && g.lock === 'join' && g.post === 1 && g.field!.inside * 2 >= c.people)
          arrival = w.tick;
        const alt = baseline[held.length - 1]?.[who];
        if (!firstMotion && alt && Math.hypot(f.centroidX - alt.x, f.centroidZ - alt.z) > 0.01)
          firstMotion = w.tick;
      }
    }
    assert.ok(w.winnerArmyId >= 0 && w.mission!.current.score.reason);
    const heldTicks = Array.from({ length: 5 }, (_, i) => held.filter((post) => post & (1 << i)).length);
    const left = w.formations.filter((f) => f.armyId === seat).reduce((sum, f) => sum + f.aliveCount, 0);
    console.log(
      JSON.stringify({
        seed,
        seat,
        root,
        at,
        defender: call()!.id,
        dispatch,
        firstMotion,
        arrival,
        ...(c
          ? {
              group: c.id,
              role: c.role,
              post: c.post,
              people: c.people,
              inside: c.inside,
              leftAtPost: view.zones[c.post].own - c.inside,
              quorum: view.contest!.minimum,
              heldBack: c.heldBack,
              locked: c.locked,
              distance: Math.hypot(c.x, c.z),
              ok: result!.ok,
              error: result?.error ?? null,
            }
          : {}),
        tape: w.mission!.spec.orders,
        tick: w.tick,
        winner: w.winnerArmyId,
        points: controlPoints(w.mission!.current.score.controlTicks!),
        heldTicks,
        left,
        digest: w.getStateDigest(),
      }),
    );
  }
}
