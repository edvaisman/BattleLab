/** Offline regression for a player redirecting exactly the scheduled
 * replacement. Pass trusted local snapshots only, from the history run.
 * No altered or experimental snapshot is exposed as a player replay. */
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { serialize, deserialize } from 'node:v8';
import { parseArgs } from 'node:util';
import { BattleSimulation } from '@battlelab/simulation-core';
import { loadGame } from '../../apps/web/src/battleSetup.js';

const { values } = parseArgs({
  options: { save: { type: 'string' }, compare: { type: 'string' }, verify: { type: 'boolean' } },
});
assert(!(values.save && values.compare));
if (values.save) mkdirSync(values.save, { recursive: true });
type Snapshot = ReturnType<BattleSimulation['captureSnapshot']>;
for (let seed = 16920000; seed < 16920012; seed++) {
  const game = loadGame('neon_salt_plain_standard')!;
  game.mission!.generals = ['command-rules', 'command-rules'];
  game.seed = seed;
  const w = new BattleSimulation(game, false);
  const file = seed + '.v8';
  let unit = -1;
  if (values.compare) {
    const { snapshot, group, digest } = deserialize(readFileSync(values.compare + '/' + file)) as {
      snapshot?: Snapshot;
      group: number;
      digest: string;
    };
    if (snapshot) {
      w.resumeMission(snapshot);
      assert.equal(w.getStateDigest(), digest);
      unit = group;
    }
  } else {
    while (w.winnerArmyId < 0 && w.tick < 4000) {
      w.step();
      if (w.tick % 100 !== 20) continue;
      unit = w.mission!.current.groups.findIndex((g) => {
        const v = g.field!;
        return v.order.task === 'rally' && v.order.issuer && !v.handedOver && v.order.partner >= 0;
      });
      if (unit >= 0) break;
    }
    if (values.save)
      writeFileSync(
        values.save + '/' + file,
        serialize({
          snapshot: unit >= 0 ? w.captureSnapshot() : undefined,
          group: unit,
          digest: w.getStateDigest(),
        }),
      );
  }
  if (unit < 0) {
    console.log(JSON.stringify({ seed, eligible: false }));
    continue;
  }
  const s = w.mission!.current,
    g = s.groups[unit],
    field = g.field!,
    pair = field.order.partner;
  const start = w.tick,
    prefix = w.getStateDigest();
  assert(field.order.task === 'rally' && field.order.issuer && !field.handedOver);
  assert.equal(s.groups[pair].field!.order.task, 'relieve');
  assert(w.mission!.queue(w, pair, 'hold'));
  let arrival: number | undefined, exit: number | undefined, firstOrder: string | undefined;
  while (w.winnerArmyId < 0 && w.tick < start + 800) {
    w.step();
    if (w.tick === start + 1) {
      assert.equal(s.groups[pair].lock, 'hold');
      firstOrder = field.order.task;
    }
    if (field.order.tick !== start) exit ??= w.tick;
    if (!exit && field.handedOver && s.groups[pair].lock === 'hold') arrival ??= w.tick;
  }
  if (values.verify) {
    assert.equal(arrival, undefined);
    assert.equal(exit, start + 1);
    assert.equal(firstOrder, 'secure');
  }
  console.log(
    JSON.stringify({
      seed,
      eligible: true,
      prefix,
      unit: w.formations[unit].id,
      replacement: w.formations[pair].id,
      start,
      firstOrder,
      exit: exit ?? null,
      arrivalWhileHeld: arrival ?? null,
      tick: w.tick,
      finalTask: field.order.task,
      alive: w.formations[unit].aliveCount,
      digest: w.getStateDigest(),
    }),
  );
}
