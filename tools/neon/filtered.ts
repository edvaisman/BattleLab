/** Reproduce the delivered 24 games before comparing each of the three
 * equal-size students on the same 32 starts as the main experiment. */
import assert from 'node:assert/strict';
import { match, maps, schedule, type Candidate, type Job } from './league.js';
import championship from '../../benchmarks/v3/neon/r5t7.json';
import original from '../../benchmarks/v3/neon/r5t3.json';
import { pathToFileURL } from 'node:url';

const arms = ['arm_a_unfiltered', 'arm_b_no_banner', 'arm_c_no_banner_win_wt'] as const;
const versions = ['distilled_from_233k_46k', 'baseline_neural_v2', arms[1]] as const;
export function filterSchedule() {
  const jobs: Job[] = [];
  for (let k = 0; k < 32; k++) {
    const board = maps[k % 4];
    if (k < 4)
      for (const candidate of versions)
        for (const seat of [0, 1] as const)
          jobs.push({ series: 'r5t3', board, seed: 57300000 + k, candidate, seat, rival: 'command-rules' });
  }
  for (let k = 0; k < 32; k++) {
    const board = maps[k % 4];
    for (const candidate of arms)
      for (const seat of [0, 1] as const)
        jobs.push({ series: 'filtered', board, seed: 67000000 + k, candidate, seat, rival: 'command-rules' });
  }
  return jobs;
}
export function cleanSchedule() {
  const arms: Candidate[] = ['distilled_v3_unweighted_46k', 'distilled_v3_winwt_46k'];
  const jobs: Job[] = championship.map(
    ({ board, seed, candidate, seat, rival }) =>
      ({ series: 'r5t7', board, seed, candidate, seat, rival }) as Job,
  );
  const held = schedule('fresh').filter((j) => j.candidate === 'distilled_from_233k_46k');
  for (const j of held) for (const candidate of arms) jobs.push({ ...j, series: 'clean', candidate });
  return jobs;
}
export function verifyFilter(r: ReturnType<typeof match>) {
  if (r.series !== 'r5t3' && r.series !== 'r5t7') return;
  const expected = (r.series === 'r5t7' ? championship : original).filter(
    (e) => e.seed === r.seed && e.seat === r.seat && e.candidate === r.candidate && e.rival === r.rival,
  );
  assert.equal(expected.length, 1);
  const { candDecisions, ...expectedFields } = expected[0];
  assert.equal(candDecisions, r.candGeneralDecisions + r.candCommanderDecisions);
  for (const [key, v] of Object.entries(expectedFields)) assert.deepEqual(r[key as keyof typeof r], v, key);
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const jobs = process.argv[4] === 'clean' ? cleanSchedule() : filterSchedule(),
    from = Number(process.argv[2] ?? 0),
    stride = Number(process.argv[3] ?? 1);
  assert(Number.isSafeInteger(from) && from >= 0 && Number.isSafeInteger(stride) && stride > 0);
  const end = process.argv[5] === undefined ? jobs.length : Number(process.argv[5]);
  assert(Number.isSafeInteger(end) && end > from && end <= jobs.length);
  for (let i = from; i < end; i += stride) {
    const { p95ms, ...row } = match(jobs[i]);
    verifyFilter(row);
    console.log(JSON.stringify({ i, ...row }));
  }
}
