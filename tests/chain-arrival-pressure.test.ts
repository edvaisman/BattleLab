import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { atReview, type Edge } from '../tools/command-chain/arrival-edge.js';
import { opportunity, choose, reports, liveRule } from '../tools/command-chain/pressure/rule.js';
import { inspect } from '../tools/command-chain/timing-follow.js';
import { timingMatch, teamFor } from '../tools/command-chain/timing-match.js';
import type { Fixture } from '../tools/command-chain/field-menu.js';
import { council, parseBundle } from '../packages/simulation-core/src/v3/chain/network.js';
import type { Council } from '../packages/simulation-core/src/v3/chain/review.js';
import type { Situation } from '../packages/simulation-core/src/v3/fieldState.js';

const weights = gunzipSync(readFileSync('benchmarks/v3/chain/field-credit/timing/decision-40.json.gz'));
const pair = council(parseBundle(JSON.parse(weights.toString('utf8'))));
const base: Fixture = { id: 'neon_four_bells_standard', seed: 36004003, seat: 1, rival: 'command-rules' };

it('closes a previous goal at exactly twelve metres before replacing it', () => {
  const log: Edge[] = [];
  const f = { id: 'a', centroidX: 10, centroidZ: 5 };
  atReview(log, 120, f, { x: 10, z: 17.001 }, 'replaced');
  expect(log).toHaveLength(0);
  atReview(log, 120, f, { x: 10, z: 17 }, 'replaced');
  expect(log).toEqual([{ tick: 120, unit: 'a', distance: 12, decision: 'replaced' }]);
});
it('marks an actual same-review arrival without changing the recorded end', () => {
  const job = { ...base, seed: 36004031, seat: 0 as const };
  const log: Edge[] = [];
  const result = inspect(job, pair, pair, 'none', undefined, log);
  expect(log).toContainEqual({
    tick: 620,
    unit: 'bell_s2',
    distance: expect.closeTo(11.74526672, 6),
    decision: 'replaced',
  });
  expect(result.match).toEqual(timingMatch(job, teamFor(job, pair, pair)));
  const pressure = liveRule(job, pair, 'any');
  expect(pressure.log.some((x) => x.tick === 620 && x.slot === result.first?.slot)).toBe(false);
}, 60000);

it('keeps the commander restricted to current members and unexpired, delivered reports', () => {
  let checks = 0;
  const policy = teamFor(base, pair, pair);
  const watched: Council = {
    fingerprint: policy.fingerprint,
    pick(...args) {
      const p = policy.pick(...args);
      const [b, slot, duty, units, menu] = args;
      if (b.v.side !== base.seat || slot !== 1 || b.v.tick !== 720) return p;
      checks++;
      expect(duty).toBe('continue');
      const item = opportunity(args, p)!;
      expect(item.mail.map((m) => m.cause)).toEqual(['pressure']);
      expect(item.targets).toHaveLength(1);
      const allowed = b.v.dispatches.find((d) => d.source === item.mail[0].source)!;
      const probe = (patch: Partial<Situation>) => {
        const changed = structuredClone(args);
        changed[0].v.dispatches = [{ ...allowed, ...patch }];
        return reports(changed);
      };
      expect(probe({ source: -1 })).toEqual([]);
      expect(probe({ arrives: 721 })).toEqual([]);
      expect(probe({ observed: 539 })).toEqual([]);
      expect(probe({ observed: 540 })).toHaveLength(1);
      const changed = structuredClone(args);
      changed[3].find((u) => u.index === allowed.source)!.locked = true;
      expect(reports(changed)).toEqual([]);
      expect(choose(item.mail, 'pressure')).toBe(true);
      expect(choose(item.mail, 'losses')).toBe(false);
      expect(choose([...item.mail, ...item.mail], 'pressure')).toBe(false);
      expect(choose([], 'pressure')).toBe(false);
      expect(choose([], 'any')).toBe(true);
      const target = item.targets[0];
      for (const patch of [
        { locked: true },
        { heldBack: true },
        { available: false },
        { retreating: true },
        { lastAssigned: 0 },
        { lastAssigned: b.v.tick },
        { x: target.goal[0], z: target.goal[1] + 12 },
      ]) {
        const alt = structuredClone(args);
        Object.assign(alt[3].find((u) => u.index === target.unit)!, patch);
        expect(opportunity(alt, p)).toBeUndefined();
      }
      expect(opportunity([b, slot, 'press', units, menu, args[5]], p)).toBeUndefined();
      expect(opportunity(args, { ...p, index: item.idx })).toBeUndefined();
      return p;
    },
  };
  const { base: r } = timingMatch(base, watched);
  expect(checks).toBe(1);
  expect(r.margin).toBe(-3356);
}, 60000);
