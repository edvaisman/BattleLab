/** Assess an independently imported model on the same orders with rows reversed too. */
import assert from 'node:assert/strict';
import { createInterface } from 'node:readline';
import { readFileSync } from 'node:fs';
import { choose, compile } from './value.js';
import type { Observation } from '../../../packages/simulation-core/src/v3/neural/network.js';

const predict = compile(Number(process.argv[2]), readFileSync(process.argv[3]), process.argv[4]);
for await (const line of createInterface({ input: process.stdin })) {
  const [x, original]: [[number[], number[][], number[][]], number] = JSON.parse(line);
  const [combined, groups, plans] = x;
  const context = combined.slice(0, 32),
    prior = combined.slice(32);
  const obs: Observation = { context, groups, plans };
  const values = predict(obs, prior);
  const reverse = predict(
    { context, groups: [...groups].reverse(), plans: [...plans].reverse() },
    prior,
  ).reverse();
  values.forEach((v, i) => {
    for (const name of ['chance', 'control', 'strength', 'utility'] as const)
      assert(Math.abs(v[name] - reverse[i][name]) < 1e-9, 'Row-order dependence');
  });
  console.log(
    JSON.stringify([
      values.map((v) => [v.chance, v.control, v.strength]),
      choose(
        values.map((v) => v.utility),
        original,
      ),
    ]),
  );
}
