/** Fully prespecified transfer check at 46 seconds. Store each pair as it
 * finishes. Filenames, observations, menus and seats stay outside the model. */
import { readFileSync, writeFileSync, mkdirSync, renameSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { BattleSimulation, digestState } from '@battlelab/simulation-core';
import { policyFor } from '../../../packages/simulation-core/src/v3/chain/controller.js';
import { scripted } from '../../../packages/simulation-core/src/v3/chain/review.js';
import { compare } from './compare.js';
import { gameFor, run, type Game } from './trial.js';

const fields = ['v3_contested_ridge', 'v4_wooded_valley', 'v4_open_steppe', 'v3_mixed_crossing'];
const rivals = ['balanced-v1', 'daring-v1', 'disciplined-v1', 'neural-v2'] as const;
const pin = policyFor('neural-v2').fingerprint;
const dest = process.argv[2];
assert(dest, 'supply a fresh output directory');
mkdirSync(dest, { recursive: true });
type Run = ReturnType<typeof run>;
function ordinary(r: Run) {
  const s = gameFor(r.job);
  const w = new BattleSimulation(s, false);
  const digest = () => {
    if (r.job.opponent === 'neural-v2') return w.getStateDigest();
    const snapshot = w.captureSnapshot();
    const o = snapshot.mission!.generalDecision!.sides[1 - r.job.seat].chain!;
    assert.equal(o.fingerprint, scripted.fingerprint);
    // Only the experimental router stamps both sides with the same name.
    o.fingerprint = pin;
    return digestState({ scenario: w.scenario, maxHp: w.maxHp, snapshot, formations: w.formations });
  };
  while (w.winnerArmyId < 0 && w.tick < w.mission!.spec.seconds * 20) {
    w.step();
    if (w.tick === 919) assert.equal(digest(), r.prefix);
  }
  assert.equal(w.winnerArmyId, r.final.winner);
  assert.equal(digest(), r.final.digest);
  return w.getStateDigest();
}
function trim(r: Run) {
  const { job, final, orders, points, losses } = r;
  return { chosen: r.chosen, final, orders, points, losses, seat: job.seat, changed: r.changed };
}
function pair(g: Game, control: boolean) {
  const a = run({ ...g, arm: 'baseline', legacy: false });
  const b = run({ ...g, arm: 'right', legacy: false });
  const d = compare(a, b);
  let check;
  if (control) {
    const c = run({ ...g, arm: 'twin', legacy: false });
    assert.deepEqual({ ...a, job: c.job }, c);
    check = { live: ordinary(a), twin: c.final.digest };
  }
  return {
    g,
    check,
    prefix: a.prefix,
    menu: a.menu,
    baseline: trim(a),
    right: trim(b),
    sameRoster: d.sameRoster,
    changedWork: d.changedWork,
    marginDeltaTicks: d.marginDeltaTicks,
    motion: d.motion,
    control: d.control,
    losses: d.losses,
    reply: d.reply?.tick ?? null,
    transfer: d.transfer?.tick ?? null,
    enemySight: d.enemySight,
  };
}
const selected = process.argv[3] === undefined ? -1 : Number(process.argv[3]);
assert(Number.isInteger(selected) && selected >= -1 && selected < 4);
for (let offset = 0; offset < 8; offset++)
  for (let i = 0; i < 4; i++) {
    if (selected !== -1 && i !== selected) continue;
    for (const seat of [0, 1] as const) {
      const g = { mapId: fields[i], seed: 53000000 + i * 1000 + offset, seat, opponent: rivals[offset % 4] };
      const path = join(dest, g.seed + '-' + seat + '.json');
      if (existsSync(path)) {
        const c = JSON.parse(readFileSync(path, 'utf8'));
        assert.deepEqual(c.g, g);
        assert(c.baseline.final.reason && c.right.final.reason && c.prefix);
        continue;
      }
      const r = pair(g, offset === 0);
      writeFileSync(path + '.partial', JSON.stringify(r) + '\n');
      renameSync(path + '.partial', path);
      console.log(
        g.seed,
        g.seat,
        r.baseline.chosen,
        r.right.chosen,
        r.baseline.final.winner,
        r.right.final.winner,
        r.marginDeltaTicks,
        r.motion,
        r.reply,
      );
    }
  }
