/** Selective, private state interventions. The selector never sees the
 * final score, enemy trajectory, hidden world or opponent's memory. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { observe } from '../../../packages/simulation-core/src/v3/chain/features.js';
import type { Council } from '../../../packages/simulation-core/src/v3/chain/review.js';
import { run, type Match } from './play.js';
import { live, loadScale, directory, makePair, infer, type Pair } from './pair.js';

export const teams = [
  'released',
  'small',
  'noSmall',
  'large',
  'empty',
  'armyEmpty',
  'fieldEmpty',
  'largeArmy',
  'largeField',
  'twin',
] as const;
export type Treatment = (typeof teams)[number];
export type Trial = Match & { arm: Treatment };
type Component = 'small' | 'large';
const hashes = JSON.parse(readFileSync(directory + 'files.json', 'utf8'));
const loaded = new Map<Component, Pair>();
function model(name: Component) {
  if (!loaded.has(name)) loaded.set(name, loadScale(name));
  return loaded.get(name)!;
}
export function level(arm: Treatment, slot: number) {
  assert(teams.includes(arm) && slot >= -1 && slot <= 2 && Number.isInteger(slot));
  const army = slot < 0;
  const mode: Component =
    arm === 'small' || arm === 'noSmall' || (arm === 'largeArmy' && !army) || (arm === 'largeField' && army)
      ? 'small'
      : 'large';
  const reset =
    arm === 'empty' || arm === 'noSmall' || (arm === 'armyEmpty' && army) || (arm === 'fieldEmpty' && !army);
  return { mode, reset };
}
type Mark = { tick: number; slot: number; duty: string; before: string; after: string };
function monitor() {
  return { calls: 0, withPrevious: 0, sensitive: 0, first: null as null | Mark };
}

export function trial(job: Trial) {
  const { arm } = job,
    checks = { army: monitor(), field: monitor() };
  const streams = new Map<number, number[]>();
  const army = level(arm, -1),
    field = level(arm, 0);
  assert.equal(job.model, arm === 'released' ? 'released' : army.mode);
  assert.equal(job.reset, army.reset && field.reset);
  const pin =
    army.mode === field.mode && army.reset === field.reset
      ? 'scale-' + hashes[army.mode].hash + (army.reset ? '-reset' : '')
      : [army, field].map((x) => hashes[x.mode].hash + (x.reset ? '-reset' : '')).join('/');
  const routed: Council = {
    fingerprint: pin,
    pick(...args) {
      const [b, slot, duty, units, options, prior] = args;
      const stream = slot < 0 ? checks.army : checks.field;
      const { mode, reset } = level(arm, slot);
      const pair = model(mode);
      assert(
        b.v.side === job.seat &&
          b.fieldRevision === 'profiles-v8' &&
          b.profile === 'balanced-v1' &&
          b.v.vision === 'fair-reports',
      );
      assert.deepEqual(prior, streams.get(slot));
      const obs = observe(b, slot, duty, units, options);
      const vote = infer(pair, obs, slot, reset ? undefined : prior);
      stream.calls++;
      // Inspect only the ranking on an identical request. The alternate
      // result is discarded. No action, hidden state or cost is sent to play.
      if (prior) {
        stream.withPrevious++;
        const other = infer(pair, obs, slot, reset ? prior : undefined);
        const [old, next] = reset ? [vote, other] : [other, vote];
        if (old.index !== next.index) {
          stream.sensitive++;
          stream.first ??= {
            tick: b.v.tick,
            slot,
            duty,
            before: options[old.index].id,
            after: options[next.index].id,
          };
        }
      }
      streams.set(slot, [...vote.memory]);
      return vote;
    },
  };
  const controller = arm === 'released' ? live : arm === 'twin' ? makePair('large', false) : routed;
  const row = run(job, controller, (w) => {
    const sides = w.mission!.current.generalDecision!.sides;
    for (const side of sides) {
      assert(
        !side.neuralFallback &&
          side.vision === 'fair-reports' &&
          side.chain &&
          side.lastReviewTick === w.tick,
      );
      assert(side.recipients.every((r) => r.accepted));
    }
  });
  if (arm === 'twin' || arm === 'released') return row;
  assert.equal(checks.army.calls, row.counts.general);
  assert.equal(checks.field.calls, row.counts.commander);
  return { ...row, checks };
}
