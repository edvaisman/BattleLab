import assert from 'node:assert/strict';
import { createInterface } from 'node:readline';
import { readFileSync } from 'node:fs';
import { choose } from '../forecast/value.js';
import { compile, THRESHOLD } from './value.js';
import type { Features } from './input.js';

const predict = compile(Number(process.argv[2]), readFileSync(process.argv[3]), process.argv[4]);
const reverse = <T>(a: T[]) => [...a].reverse();
for await (const line of createInterface({ input: process.stdin })) {
  const [f, normal]: [Features, number] = JSON.parse(line);
  const pred = predict(f);
  const plans = reverse(predict({ ...f, plans: reverse(f.plans) }));
  const units = predict({ ...f, members: reverse(f.members), plans: f.plans.map(reverse) });
  for (const other of [plans, units])
    for (let i = 0; i < pred.length; i++) {
      for (let j = 0; j < 8; j++) assert(Math.abs(pred[i].y[j] - other[i].y[j]) < 1e-10);
    }
  const values = pred.map((p) => p.utility);
  console.log(JSON.stringify([pred.map((p) => p.y), choose(values, normal, THRESHOLD)]));
}
