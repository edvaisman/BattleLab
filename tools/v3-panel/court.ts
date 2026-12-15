import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { parseScenarioJson, serializeScenario } from '@battlelab/scenario-schema';
import { fixtures } from '../v3-lab/manifest.js';
import type { Audit } from '../v3-lab/audit.js';
import { paired, median, type Winner } from './inference.js';

const { values: v } = parseArgs({
  options: {
    dir: { type: 'string' },
    out: { type: 'string', default: 'benchmarks/v3/court' },
    revision: { type: 'string', default: '6' },
  },
});
const revision = Number(v.revision);
assert(revision === 5 || revision === 6 || revision === 7);
const [build, source, base] =
  revision === 7
    ? ([
        'd888624a499b4c0746d6a14e01d438bb3ba6f91b',
        '56be6d54bda397f5362bb6c3a1adc84767ad9ccb0ab5ffe0580360f539a08753',
        330901,
      ] as const)
    : revision === 6
      ? ([
          '96ed6214c25f46a70e0c17225fd6d35a46d8a9fc',
          '9ba741d0f2ecd9cbdee6319426aaf1693b4a79cad92d0186222d871dd831705c',
          330901,
        ] as const)
      : ([
          'c72580c1bee2a4c36faa424d27ab927e1af93ac3',
          '96d35a54ec7c71cec463912c7b2c8277af397c86936cf4525d2608b1d4c3fd8c',
          320901,
        ] as const);
const path = join(v.out, 'r' + revision);
const manifest = new Map(fixtures().map(({ id, scene }) => [id, scene]));
const records = v.dir
  ? []
  : readFileSync(path + '.ndjson', 'utf8')
      .trimEnd()
      .split('\n');
const rows: string[] = [];
const series = (arm: string, n: number) =>
  Array.from({ length: n }, (_, i) => {
    const id = 'court-' + (base + i) + '-' + arm;
    const line = v.dir ? readFileSync(join(v.dir, id + '.json'), 'utf8').trimEnd() : records[rows.length];
    const item = JSON.parse(line);
    assert.equal(item.id, id);
    assert.equal(item.version, 1);
    assert.equal(item.series, 'court');
    assert.equal(item.diagnostic, false);
    assert.equal(item.env.build, build);
    assert.equal(item.source, source);
    assert.deepEqual(item.failed, []);
    const s = manifest.get(id)!;
    s.mission!.revision = revision;
    const normalized = parseScenarioJson(serializeScenario(s)).value!;
    assert.equal(item.input, createHash('sha256').update(serializeScenario(normalized)).digest('hex'));
    const r = item.result as ReturnType<Audit['finish']>;
    assert.deepEqual(r.failures, {});
    assert.deepEqual(r.roll.assigned, [24, 24]);
    assert.ok([0, 1, 2].includes(r.outcome.winner) && r.outcome.reason);
    assert(r.tick > 0 && r.tick <= s.mission!.seconds * 20);
    assert.match(r.digest, /^[0-9a-f]{16}$/);
    if (arm === 'sealed') assert.equal(r.outcome.arrived[0], 0);
    rows.push(line);
    return r;
  });
const active = series('contest', 32),
  open = series('open', 32),
  sealed = series('sealed', 4);
const winners = (pool: typeof active) => pool.map((r) => r.outcome.winner as Winner);
const detail = (pool: typeof active) => ({
  medianSeconds: median(pool.map((r) => r.tick / 20)),
  medianArrivals: median(pool.map((r) => r.outcome.arrived[0])),
  entries: pool.filter((r) => r.outcome.arrived[0] > 0).length,
});
const raw = rows.join('\n') + '\n';
const result = {
  revision,
  build,
  source,
  firstSeed: base,
  lastSeed: base + 31,
  records: rows.length,
  sha256: createHash('sha256').update(raw).digest('hex'),
  comparison: paired(winners(active), winners(open)),
  contest: detail(active),
  single: detail(open),
  sealed: detail(sealed),
};
const json = JSON.stringify(result, null, 2) + '\n';
if (v.dir) {
  writeFileSync(path + '.ndjson', raw, { flag: 'wx' });
  writeFileSync(path + '.json', json, { flag: 'wx' });
} else {
  assert.equal(records.length, rows.length);
  assert.equal(readFileSync(path + '.json', 'utf8'), json);
}
console.log(JSON.stringify(result));
