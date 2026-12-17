/** The eligible runs are fixed in benchmarks/v3/chain/protocol.md.
 * Deliberately no globbing, exploratory arms or optional partial results.
 * No held-out results are opened during selection. */
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { readRows } from './results.js';
import { rank } from './selection.js';

const updates = [20, 40, 60] as const;
export const training = {
  mixed: [...updates, 80, 100, 120],
  guided: updates,
  league: updates,
  repeat: updates,
} as const;
export type SeriesName = keyof typeof training;
type Trial = { name: string; weights: string | null; score: number };

export function bestFor(run: SeriesName, trials: Trial[]) {
  const names = training[run].map((i) => run + '-' + i);
  const eligible = trials.filter((t) => names.includes(t.name));
  assert.deepEqual(
    eligible.map((t) => t.name).sort(),
    [...names].sort(),
    'Expected every checkpoint for ' + run,
  );
  for (const t of eligible) assert(t.weights && /^[0-9a-f]{64}$/.test(t.weights));
  return eligible[0];
}

export function chooseFinal(trials: Trial[], finalists: Trial[]) {
  assert.equal(finalists.length, 5);
  const eligible = new Map(finalists.map((t) => [t.name, t.weights]));
  assert.equal(eligible.size, finalists.length);
  const controls = ['rules', 'untrained', 'teacher'];
  const expected = [...eligible.keys(), ...controls];
  assert.deepEqual(trials.map((t) => t.name).sort(), expected.sort(), 'Expected every control and finalist');
  const selected = trials.filter((t) => eligible.has(t.name));
  for (const t of selected)
    assert(t.weights && t.weights === eligible.get(t.name), 'Candidate weights changed');
  return selected[0];
}

const sha = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex');
type Region = 'screen' | 'revised' | 'confirm';

export function evaluate(root: string, stage: Region) {
  const files = new Map<string, string>();
  const reuse: Record<string, string> = {};
  const frozen = (name: string) => join(root, 'frozen', name + '.json');
  const reference = new Map<string, string | null>([
    ['rules', null],
    ['teacher', sha(frozen('guided-0'))],
    ['untrained', sha(frozen('mixed-0'))],
  ]);
  const trialPath = (region: Region, name: string) => {
    const key = region + '-' + name;
    const path = join(root, 'results', key + '.jsonl');
    return existsSync(path) ? path : path + '.gz';
  };
  const weights = (name: string) => {
    if (!reference.has(name)) reference.set(name, sha(frozen(name)));
    return reference.get(name)!;
  };
  function series(region: Region, trials: [string, string][]) {
    const data = new Map<string, ReturnType<typeof readRows>>();
    for (const [name, file] of trials) {
      const fingerprint = weights(name);
      const match = region + '/' + fingerprint;
      const key = region + '-' + file;
      const alias = files.get(match);
      if (alias) {
        data.set(name, data.get(alias)!);
        reuse[key] = alias;
        continue;
      }
      const rows = readRows(trialPath(region, file));
      for (const group of rows.values()) {
        assert.equal(group[0].weights, fingerprint, 'Checkpoint mismatch in ' + key);
        assert.equal(
          group[0].candidate,
          name === 'rules' ? 'command-rules' : 'both',
          'Invalid mode in ' + key,
        );
      }
      files.set(match, name);
      data.set(name, rows);
    }
    return region === 'confirm' ? rank(data, 'rules', 17500000, 2) : rank(data, 'rules');
  }
  function runs(run: SeriesName): [string, string][] {
    return training[run].map((n) => [run + '-' + n, run === 'mixed' ? String(n) : run + '-' + n]);
  }
  const initial = series('screen', [
    ['rules', 'rules'],
    ['untrained', '0'],
    ['teacher', 'guided-0'],
    ...runs('mixed'),
    ...runs('guided'),
    ...runs('league'),
  ]);
  const winners = (['mixed', 'guided', 'league'] as const).map((run) => bestFor(run, initial));
  const earlier = { initial, shortlist: winners.map((t) => t.name) };
  if (stage === 'screen') return earlier;
  const revised = series('revised', [
    ['rules', 'rules'],
    ['guided-20', 'guided-20'],
    ...runs('repeat'),
    ['preference', 'preference'],
  ]);
  winners.push(bestFor('repeat', revised), revised.find((t) => t.name === 'preference')!);
  const short = { ...earlier, revised, shortlist: winners.map((t) => t.name), reuse };
  if (stage === 'revised') return short;
  const confirmation = series('confirm', [
    ['rules', 'rules'],
    ['untrained', 'untrained'],
    ['teacher', 'teacher'],
    ...winners.map<[string, string]>((t) => [t.name, t.name]),
  ]);
  const { name, weights: hash, score } = chooseFinal(confirmation, winners);
  return { ...short, confirmation, selected: { name, weights: hash, score } };
}
