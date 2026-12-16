import { createHash } from 'node:crypto';
import { serializeScenario, type ScenarioV1 } from '@battlelab/scenario-schema';
import {
  BattleSimulation,
  LifecycleState,
  shotWindow,
  unpackFormationIdx,
  unpackLifecycle,
} from '@battlelab/simulation-core';

/** Observe an ordinary command game without injecting orders or impacts.
 * Track every new Marine flight at tick resolution. A half-second query
 * of shotWindow describes an opportunity, never an impact or a saved life. */
export function runBellstone(setup: ScenarioV1, sample?: (w: BattleSimulation) => void) {
  const w = new BattleSimulation(setup, false);
  const state = w.mission!.current;
  const m = setup.mission!;
  const squads = w.formations.filter((f) => f.armyId === 1);
  const initial = w.kinematicsA.slice();
  const moved = new Set<number>(),
    entered = new Set<number>();
  const stats = squads.map((f) => ({
    name: setup.formations[f.index].name,
    budget: state.groups[f.index].tokens,
    launches: 0,
    firstLaunchTick: null as number | null,
    lastLaunchTick: null as number | null,
    samples: 0,
    blockedSamples: 0,
    woodlandSamples: 0,
    crowdedSamples: 0,
    movedFive: 0,
    entered: 0,
  }));
  const byGroup = new Map(squads.map((f, i) => [f.index, stats[i]]));
  let insideAt20s: number | null = null;
  let firstVisitorLaunchTick: number | null = null;
  const observe = () => {
    const check = w.tick > 0 && w.tick % 10 === 0;
    if (w.tick === 400) insideAt20s = state.score.inside[1];
    for (const f of squads) {
      const data = byGroup.get(f.index)!;
      for (let i = f.startAgentIdx; i < f.startAgentIdx + f.initialCount; i++) {
        const k = i * 4;
        if (unpackLifecycle(w.identityPacked[i]) !== LifecycleState.ALIVE || w.mission!.carried[i]) continue;
        const x = w.kinematicsA[k],
          z = w.kinematicsA[k + 1];
        if (!moved.has(i) && (x - initial[k]) ** 2 + (z - initial[k + 1]) ** 2 >= 25) {
          moved.add(i);
          data.movedFive++;
        }
        if (!entered.has(i) && (x - m.x) ** 2 + (z - m.z) ** 2 <= m.radius ** 2) {
          entered.add(i);
          data.entered++;
        }
        if (check) {
          const result = shotWindow(w, f, i);
          data.samples++;
          if (w.terrain.getForestCover(x, z) > 0) data.woodlandSamples++;
          if (result === 'obstruction') data.blockedSamples++;
          if (result === 'crowded') data.crowdedSamples++;
        }
      }
    }
    if (
      sample &&
      (w.tick % 20 === 0 || w.winnerArmyId >= 0 || stats.some((g) => g.firstLaunchTick === w.tick))
    )
      sample(w);
  };
  observe();
  while (w.tick < m.seconds * 20 && w.winnerArmyId < 0) {
    w.step();
    for (let n = 0; n < w.projCount; n++) {
      const k = n * 4;
      if (w.projMeta[k] !== 0) continue;
      const source = w.projMeta[k + 3];
      const data = byGroup.get(unpackFormationIdx(w.identityPacked[source]));
      if (data) {
        data.firstLaunchTick ??= w.tick;
        data.lastLaunchTick = w.tick;
        data.launches++;
      } else firstVisitorLaunchTick ??= w.tick;
    }
    observe();
  }
  return {
    id: setup.id,
    seed: setup.seed,
    agents: w.agentCount,
    blocks: w.terrain.blocks.length,
    sha256: createHash('sha256').update(serializeScenario(setup)).digest('hex'),
    tick: w.tick,
    winner: state.score.winner,
    reason: state.score.reason,
    digest: w.getStateDigest(),
    firstVisitorLaunchTick,
    insideAt20s,
    insideAtEnd: state.score.inside,
    squads: squads.map((f, i) => {
      const g = state.groups[f.index];
      return {
        ...stats[i],
        spent: g.stats.spent,
        paired: g.field!.stats.paired,
      };
    }),
  };
}
