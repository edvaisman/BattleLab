/** A selected near-tie on Salt Plain. Probe each legal response from the same pre-review state. */
import assert from 'node:assert/strict';
import { inspectReview } from '../neural/decision.js';

const report = inspectReview('neon_salt_plain_standard', 15_200_030, 0, 1220);
assert.equal(report.kind, 'choice');
const ranked = report.options.slice().sort((a, b) => b.score - a.score || a.index - b.index);
assert.equal(report.preferred, ranked[0].index);
for (const { index, plan, goal, score, recipients } of ranked) {
  console.log(
    JSON.stringify({
      index,
      plan,
      goal,
      score,
      accepted: recipients.filter((r) => r.accepted).map((r) => r.group),
    }),
  );
}
