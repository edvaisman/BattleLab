import { createMission, townSizes, validateScenario } from '@battlelab/scenario-schema';
import { BattleSimulation, WARD_ENTRY_TICKS, townQuorum } from '@battlelab/simulation-core';

function play(riders: number, seed: number) {
  const scenario = createMission('bellstone', { townRiders: riders });
  scenario.seed = seed;
  const result = validateScenario(scenario);
  if (!result.value || !result.ok) throw Error(result.errors.join(', '));
  const w = new BattleSimulation(result.value, false);
  const st = w.mission!.current,
    b = st.score;
  const reached = st.groups.map(() => false),
    visits = [new Set<number>(), new Set<number>()];
  let contested = 0,
    inSight = 0,
    first = -1,
    last = -1,
    actions = 0,
    previous = 0,
    interruptions = 0,
    peak = 0;
  let longestLull = 0;
  const timeline = [];
  while (w.winnerArmyId === -1 && w.tick < scenario.mission!.seconds * 20) {
    w.step();
    if (b.zones.some((z) => z.ward!.groups.every(Boolean))) contested++;
    if (st.groups.some((g, i) => g.contact?.seen && !w.formations[i].isRouting && g.active)) inSight++;
    const now = st.groups.reduce((n, g) => n + g.stats.spent + g.stats.close, 0);
    if (now !== actions) {
      if (first < 0) first = w.tick;
      last = w.tick;
    }
    if (last >= 0) longestLull = Math.max(longestLull, w.tick - last);
    actions = now;
    if (b.held < previous) interruptions++;
    previous = b.held;
    peak = Math.max(peak, b.held);
    for (const [i, g] of st.groups.entries()) {
      if (
        g.presence?.ward !== g.post ||
        w.tick - g.presence.since < WARD_ENTRY_TICKS ||
        g.field!.inside < townQuorum(w.formations[i].initialCount)
      )
        continue;
      reached[i] = true;
      visits[w.formations[i].armyId].add(g.post);
    }
    if (w.tick % 600 === 0 || w.winnerArmyId !== -1)
      timeline.push({
        seconds: w.tick / 20,
        wards: b.zones.map((z) => z.ward!.groups.join('/')),
        held: b.held / 20,
        visitingReservesSent: st.activated[0],
        activeGroups: b.eligibleGroups!.slice(),
      });
  }
  if (w.winnerArmyId === -1) throw new Error('Town did not settle by deadline');
  return {
    seed,
    riders,
    duration: w.tick / 20,
    winner: w.winnerArmyId,
    reason: b.reason,
    sustainedPresenceByWard: visits.map((v) => Array.from(v).sort()),
    squadsAtPost: reached.slice(0, 4).filter(Boolean).length,
    visitorGroupsAtPost: reached.slice(4).filter(Boolean).length,
    orders: st.command!.changes,
    firstAction: first / 20,
    lastAction: last / 20,
    longestLull: longestLull / 20,
    contested: contested / 20,
    localSight: inSight / 20,
    interruptions,
    peakSeconds: peak / 20,
    remaining: b.present,
    digest: w.getStateDigest(),
    timeline,
  };
}

const runs = [];
for (const riders of [...townSizes].reverse()) {
  for (const seed of [1000001, 1000002, 1000003]) {
    const game = play(riders, seed);
    runs.push(game);
    console.error(
      [
        riders,
        seed,
        game.duration,
        game.reason,
        game.squadsAtPost,
        game.visitorGroupsAtPost,
        game.contested,
        game.interruptions,
        game.longestLull,
        game.digest,
      ].join(' '),
    );
  }
}
console.log(JSON.stringify(runs, null, 2));
