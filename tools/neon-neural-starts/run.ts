/** Compare three frozen training starts at the same opening observation. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { greedy, parseModel } from '../../packages/simulation-core/src/v3/neural/network.js';
import { inspectReview } from '../neural/decision.js';
import { sources } from '../../benchmarks/v3/neural/replication.json';
const opening = inspectReview('v3_district', 15_700_000, 0, 20);
assert.equal(opening.kind, 'choice');
for (const start of [173, 174, 175] as const) {
  const path =
    start === 173 ? '../../packages/simulation-core/src/v3/neural/weights.json' : './' + start + '-40.json';
  const bytes = readFileSync(new URL(path, import.meta.url));
  const checksum = createHash('sha256').update(bytes).digest('hex');
  assert.equal(checksum, sources[(start + '-40') as keyof typeof sources]);
  const model = parseModel(JSON.parse(bytes.toString()));
  const decision = greedy(model, opening.obs, opening.previous);
  if (start === 173) assert.equal(decision.index, opening.preferred);
  const option = opening.options[decision.index];
  console.log({
    start,
    checksum,
    opening: option.plan,
    goal: option.goal,
    accepted: option.recipients.filter((r) => r.accepted).map((r) => r.group),
  });
}
