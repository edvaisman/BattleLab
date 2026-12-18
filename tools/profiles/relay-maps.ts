/** Recreate the first failed defence and the first harmful switch in seed
 * order. Only inspect positions after commitment on a separate offline run. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LifecycleState, unpackLifecycle, type BattleSimulation } from '@battlelab/simulation-core';
import { inZone } from '../../packages/simulation-core/src/v3/objective.js';
import { isRecoveringOrReforming } from '../../packages/simulation-core/src/v3/rally.js';
import { oneChoice, replayChoice } from './relay-choice.js';

function view(w: BattleSimulation) {
  const s = w.mission!.current;
  const { score } = s;
  const [zone] = score.zones;
  assert(score.zones.length === 1 && zone.x === 0 && zone.z === -80 && zone.radius === 35);
  const inside = [0, 0],
    present = [0, 0];
  const points: number[][] = [];
  for (const f of w.formations) {
    const g = s.groups[f.index];
    assert(!g.crews.length && f.initialCount === 10);
    const group = Number(f.id.split('_')[1]) - 1;
    for (let i = f.startAgentIdx; i < f.startAgentIdx + f.initialCount; i++) {
      const life = unpackLifecycle(w.identityPacked[i]);
      if (life > LifecycleState.ROUTING) continue;
      const x = w.kinematicsA[i * 4],
        z = w.kinematicsA[i * 4 + 1];
      const ready = life !== LifecycleState.ROUTING && !isRecoveringOrReforming(g);
      const counts = ready && inZone(zone, x, z);
      if (counts) inside[f.armyId]++;
      present[f.armyId]++;
      // Stable index = 10 per group, all attacking groups then defenders.
      // Decimetres from objective centre. Eligibility uses unrounded metres.
      points.push([
        (f.armyId * 4 + group) * 10 + i - f.startAgentIdx,
        Math.round(10 * (x - zone.x)),
        Math.round(10 * (z - zone.z)),
        counts ? 2 : ready ? 1 : 0,
      ]);
    }
  }
  assert.deepEqual(inside, score.inside);
  assert.deepEqual(present, score.present);
  return { tick: w.tick, inside, present, points, leader: score.leader, held: score.held };
}

export function mapChoice(row: ReturnType<typeof oneChoice>) {
  const start = row.choices[0]!.tick;
  assert(start === 20 && row.firstMotion === 45 && row.seat === 1);
  const end = Math.min(row.normal.result[0].tick, row.changed.result[0].tick);
  const lost = [row.normal, row.changed].find((x) => x.result[0].winner === 0)!;
  assert(lost.effect.longestAttack === 600 && lost.effect.peakAt === end && lost.effect.reason === 'capture');
  const takeover = end - 599;
  const capture = (change: boolean) => {
    const frames: ReturnType<typeof view>[] = [];
    const path = change ? row.changed : row.normal;
    const run = replayChoice(row.seed, change, (w) => {
      if (
        w.tick <= end &&
        w.tick >= start &&
        (w.tick % 20 === 0 ||
          w.tick === end ||
          w.tick === row.firstMotion ||
          w.tick === takeover ||
          w.tick === takeover - 1)
      )
        frames.push(view(w));
    });
    // Round-trip to remove undefined optional properties as in the archive.
    assert.deepEqual(JSON.parse(JSON.stringify(run.result)), path.result);
    assert.deepEqual(JSON.parse(JSON.stringify(run.receipt)), path.receipt);
    assert.deepEqual(JSON.parse(JSON.stringify(run.choices)), row.choices);
    assert.deepEqual(run.effect, path.effect);
    return frames;
  };
  const normal = capture(false),
    changed = capture(true);
  assert.deepEqual(
    normal.map((x) => x.tick),
    changed.map((x) => x.tick),
  );
  assert.deepEqual(normal[0], changed[0]);
  return { seed: row.seed, start, takeover, end, normal, changed };
}

if (process.argv.includes('--relay-maps')) {
  const path = process.argv[process.argv.indexOf('--relay-maps') + 1];
  const rows = readFileSync(path, 'utf8')
    .trim()
    .split('\n')
    .map((r) => JSON.parse(r)) as ReturnType<typeof oneChoice>[];
  assert.equal(rows.length, 40);
  const loss = rows.find((r) => r.normal.result[0].winner === 0)!;
  const harm = rows.find((r) => r.normal.result[0].winner === 1 && r.changed.result[0].winner === 0)!;
  assert.deepEqual([loss.seed, harm.seed], [31000003, 31000002]);
  for (const r of [loss, harm]) console.log(JSON.stringify(mapChoice(r)));
}
