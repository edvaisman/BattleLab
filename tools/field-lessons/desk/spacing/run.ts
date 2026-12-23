import { strict as assert } from 'node:assert';
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { agenda, study } from './pair.js';
import { isDeepStrictEqual } from 'node:util';

const folder = process.argv[2];
const worker = Number(process.argv[3] ?? 0),
  count = Number(process.argv[4] ?? 1);
assert(
  folder &&
    Number.isInteger(count) &&
    count >= 1 &&
    count <= 4 &&
    Number.isInteger(worker) &&
    worker >= 0 &&
    worker < count,
);
mkdirSync(folder, { recursive: true });
const jobs = agenda();
assert.equal(jobs.length, 128);
const started = Date.now();
function compress(row: ReturnType<typeof study>) {
  if (!row.eligible) return row;
  const { near, spread, choice, effect } = row;
  function result(x: typeof near) {
    const initial = x.initial![row.job.setup.side];
    return {
      ending: x.ending,
      orders: x.frameDigest,
      digest: x.digest,
      until: x.reassigned ?? x.ending.tick + 1,
      work: initial.find((u) => u.unit === choice.unit),
      leg: x.marks[0].leg,
      intent: x.marks[0].intent,
      why: x.marks[0].reason,
    };
  }
  return {
    job: row.job,
    control: row.control,
    eligible: true,
    duplicate: row.duplicate,
    choice,
    prefix: near.prefix,
    position: near.origin!.position,
    near: result(near),
    spread: result(spread),
    effect: { ...effect, own: effect.own?.tick ?? null, rival: effect.rival?.tick ?? null },
  };
}
// Work by whole map to preserve the first-eligible duplicate across resumes.
for (let map = worker; map < 4; map += count) {
  let checked = false;
  for (let i = 32 * map; i < 32 * (map + 1); i++) {
    const job = jobs[i];
    const file = join(folder, String(i).padStart(3, '0') + '.json');
    let x: ReturnType<typeof compress>;
    if (existsSync(file)) {
      x = JSON.parse(readFileSync(file, 'utf8'));
      assert(isDeepStrictEqual(job, x.job));
    } else {
      x = compress(study(job, !checked));
      const tmp = file + '.partial';
      writeFileSync(tmp, JSON.stringify(x) + '\n', { flag: 'wx' });
      renameSync(tmp, file);
    }
    if (x.eligible) {
      assert.equal(x.duplicate, !checked);
      checked = true;
    }
    console.log(
      i,
      job.setup.field,
      job.setup.side,
      x.eligible
        ? [
            x.choice.tick,
            x.choice.current,
            x.choice.partner,
            x.effect.motion?.tick,
            x.near.ending.winner,
            x.spread.ending.winner,
          ].join('/')
        : 'ineligible',
      Math.round((Date.now() - started) / 1000) + 's',
    );
  }
}
