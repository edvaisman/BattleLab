import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { runSymmetric, symmetryDesign, orderReport, symmetricSeries } from './symmetry.js';
import { studyHash } from './source.js';
const {
  values: { dir },
} = parseArgs({ options: { dir: { type: 'string', default: 'test-results/occupancy' } } });
const rows = symmetryDesign().map(runSymmetric);
const meta = { hash: studyHash(), series: symmetricSeries, node: process.version };
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, 'order.ndjson'), [meta, ...rows].map((r) => JSON.stringify(r)).join('\n') + '\n', {
  flag: 'wx',
});
console.log(JSON.stringify(orderReport(rows)));
