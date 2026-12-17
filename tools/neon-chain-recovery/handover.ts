/** Supplement the five original targets with observed, already deployed
 * transfers in both directions. Use a held-out review within the assigned
 * development panel. No changes are made to gameplay or saved matches. */
import assert from 'node:assert/strict';
import { discoverAuthorityChanges, runRecoveryTriplet } from './study.js';

const map = 'neon_north_market_peer_40v40';
const examples = [];
for (const seed of [17200002, 17200003]) {
  const change = discoverAuthorityChanges(map, seed, 1200).find((c) => c.kind === 'handover');
  assert(change && change.from >= 0 && change.from !== change.to, 'No command transfer at this revision');
  const runs = runRecoveryTriplet(map, seed, change.tick, {
    label: 'active-transfer-' + seed,
    fullCompletion: true,
    checkPortableReplay: true,
  });
  assert.deepEqual(
    runs.map((r) => r.offset),
    [-1, 0, 1],
  );
  for (const r of runs) {
    assert(
      r.fullCompletion &&
        r.typedArraysSurvived &&
        r.digestMatch &&
        r.legsMatch &&
        r.ownershipMatch &&
        r.movementMatch &&
        r.finalScoreMatch,
    );
    assert(r.offset !== 0 || r.portableReplayMatch);
    assert(
      r.transfersAtTarget.some(
        (t) =>
          t.unit === change.unitIndex &&
          t.from === change.from &&
          t.to === change.to &&
          t.side === change.side,
      ),
    );
    assert(
      r.ownerChanges.some(
        (m) =>
          m.unit === change.unitIndex &&
          m.from === 'commander-' + change.from &&
          m.to === 'commander-' + change.to &&
          m.side === change.side,
      ),
    );
  }
  assert(runs.every((r) => r.finalTick === runs[0].finalTick && r.winner === runs[0].winner));
  examples.push({ change, runs });
}
const [a, b] = examples.map((e) => e.change);
assert(a.from === b.to && a.to === b.from, 'Expected transfers in both directions');
console.log(JSON.stringify({ examples }, null, 2));
