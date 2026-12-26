/** Play the Build II teacher itself as well as its student. This Node-only
 * adapter is restricted to the two identified checkpoints. It is never
 * bundled in the UI or used to replace a player's existing team. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { endianness } from 'node:os';
import { observe } from '../../packages/simulation-core/src/v3/chain/features.js';
import type { Observation } from '../../packages/simulation-core/src/v3/neural/network.js';
import type { Council } from '../../packages/simulation-core/src/v3/chain/review.js';
import { council } from '../../packages/simulation-core/src/v3/chain/network.js';
import { policyFor } from '../../packages/simulation-core/src/v3/chain/controller.js';
import { playTrial } from './league.js';
import { scheduleSizes } from './scale.js';

const teacherHash = '1c10ad3d30ab1a4ac5fbfff33b2190803fcc93b7726aa30ffc37fb3ba8ffcc26';
const studentHash = 'a3a36eb661270e47973e9df577a30eafb3d4084b238cc00acbfb06f49d64ee80';
const file = (path: string, hash: string) => {
  const data = readFileSync(path);
  assert.equal(createHash('sha256').update(data).digest('hex'), hash);
  return data;
};
const H = 384,
  D = 256;
function teacher(path: string) {
  assert.equal(endianness(), 'LE');
  const buf = file(join(path, 'teacher.f32'), teacherHash);
  const data = new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4);
  assert.equal(data.length, 2004228);
  assert(data.every(Number.isFinite));
  // Same lexicographic tensor order as large.py. Keep the input immutable.
  let at = 0;
  const take = (n: number) => data.subarray(at, (at += n));
  const actB = take(D),
    actOut = take(1),
    actW = take((H + D) * D),
    actLast = take(D);
  const cb = take(D),
    cw = take(32 * D);
  const weights = (width: number) => ({
    b1: take(D),
    b2: take(D),
    q: take(D),
    qb: take(1),
    w1: take(width * D),
    w2: take(D * D),
  });
  const group = weights(40);
  const bh = take(H * 3),
    bx = take(H * 3),
    wh = take(H * H * 3),
    wx = take(4 * D * H * 3);
  const plan = weights(56);
  const roles = [take(D), take(D)];
  const vb = take(128),
    vout = take(1),
    vw = take(H * 128),
    vlast = take(128);
  assert.equal(at, data.length);
  function linear(x: ArrayLike<number>, w: Float32Array, b: Float32Array, activation = false) {
    const n = b.length;
    assert.equal(n * x.length, w.length);
    const a = new Float64Array(b);
    for (let i = 0; i < x.length; i++) {
      const v = x[i];
      if (!v) continue;
      for (let j = 0, k = n * i; j < n; j++) a[j] += w[k + j] * v;
    }
    return activation ? Float32Array.from(a, Math.tanh) : new Float32Array(a);
  }
  function graph(rows: number[][], f: typeof group) {
    assert(rows.length);
    const nodes = rows.map((row) => {
      const h = linear(row, f.w1, f.b1, true);
      const y = linear(h, f.w2, f.b2, true);
      for (let i = 0; i < D; i++) y[i] += h[i];
      return y;
    });
    const q = nodes.map((x) => linear(x, f.q, f.qb)[0]);
    const max = Math.max(...q);
    const importance = q.map((n) => Math.exp(n - max));
    const total = importance.reduce((a, b) => a + b, 0);
    const pool = new Float32Array(D);
    for (let j = 0; j < nodes.length; j++) {
      const p = importance[j] / total;
      for (let i = 0; i < D; i++) pool[i] += p * nodes[j][i];
    }
    return { nodes, pool };
  }
  const sigmoid = (v: number) => 1 / (1 + Math.exp(-Math.min(30, Math.max(-30, v))));
  function predict(obs: Observation, slot: number, prior?: number[]) {
    const state = prior ?? new Array<number>(H).fill(0);
    assert(state.length === H && state.every((x) => Number.isFinite(x) && Math.abs(x) <= 1));
    const g = graph(obs.groups, group),
      p = graph(obs.plans, plan);
    const board = linear(obs.context, cw, cb, true);
    const x = new Float32Array(4 * D);
    x.set(board);
    x.set(g.pool, D);
    x.set(p.pool, 2 * D);
    x.set(roles[Number(slot >= 0)], 3 * D);
    const a = linear(x, wx, bx),
      b = linear(state, wh, bh);
    const memory = new Array<number>(H);
    for (let i = 0; i < H; i++) {
      const reset = sigmoid(a[i] + b[i]),
        keep = sigmoid(a[H + i] + b[H + i]);
      const candidate = Math.tanh(a[2 * H + i] + reset * b[2 * H + i]);
      memory[i] = Math.fround(keep * state[i] + (1 - keep) * candidate);
    }
    const joint = new Float32Array(D + H);
    joint.set(memory, D);
    const logits = p.nodes.map((node) => {
      joint.set(node);
      return linear(linear(joint, actW, actB, true), actLast, actOut)[0];
    });
    const value = sigmoid(linear(linear(memory, vw, vb, true), vlast, vout)[0]);
    return { memory, logits, value, index: logits.indexOf(Math.max(...logits)) };
  }
  const model: Council = {
    fingerprint: 'neon-l11-' + teacherHash.slice(0, 16),
    pick(b, slot, duty, units, options, previous) {
      return predict(observe(b, slot, duty, units, options), slot, previous);
    },
  };
  return { model, predict };
}
const [path, step = 'verify', workers = '1'] = process.argv.slice(2);
const { model, predict } = teacher(path);
const student = council(JSON.parse(file(join(path, 'student.json'), studentHash).toString('utf8')));
assert.equal(student.fingerprint, '748695c5df80157d');
if (step === 'verify') {
  type Probe = Observation & { slot: number; logits: number[]; value: number; memory: number[] };
  const probes = JSON.parse(readFileSync(join(path, 'reference.json'), 'utf8')) as Probe[];
  assert.equal(probes.length, 24);
  const states = new Map<number, number[]>();
  let worstLogit = 0,
    worstMemory = 0,
    worstValue = 0;
  for (const probe of probes) {
    const result = predict(probe, probe.slot, states.get(probe.slot));
    states.set(probe.slot, result.memory);
    assert.equal(probe.memory.length, H);
    assert.equal(probe.logits.length, result.logits.length);
    assert.equal(result.index, probe.logits.indexOf(Math.max(...probe.logits)));
    worstLogit = Math.max(worstLogit, ...probe.logits.map((x, i) => Math.abs(x - result.logits[i])));
    worstMemory = Math.max(worstMemory, ...probe.memory.map((x, i) => Math.abs(x - result.memory[i])));
    worstValue = Math.max(worstValue, Math.abs(probe.value - result.value));
  }
  assert.equal(states.size, 3);
  assert(Math.max(worstMemory, worstLogit, worstValue) < 0.00005);
  console.log(
    JSON.stringify(
      {
        teacher: model.fingerprint,
        student: student.fingerprint,
        choices: probes.length,
        worstLogit,
        worstMemory,
        worstValue,
      },
      null,
      2,
    ),
  );
} else {
  assert(
    Number.isInteger(+workers) && +workers > 0 && Number.isInteger(+step) && +step >= 0 && +step < +workers,
  );
  if (process.argv[5] === '--supply') {
    // Same starts and opponent as the pilot with the original and 113K officers.
    // A role swap never reuses the other network's recurrent state.
    const original = policyFor('neural-v2');
    assert.equal(original.fingerprint, '9b78151d1ad89335');
    const assignments = [
      ['teacher-19', model, model],
      ['student-19', student, student],
      ['original-school19', original, student],
      ['school19-original', student, original],
    ] as const;
    let i = -1;
    for (let seed = 68640000; seed < 68640008; seed++)
      for (const seat of [0, 1] as const)
        for (const [candidate, hq, line] of assignments) {
          i++;
          if (Math.floor(i / 4) % +workers !== +step) continue;
          let first: { id: string; focus: number; transfers: number[][] } | undefined;
          const pair: Council = {
            fingerprint: hq === line ? hq.fingerprint : 'staff-v1/' + hq.fingerprint + '/' + line.fingerprint,
            pick(...args) {
              const [b, slot, , , menu] = args;
              assert.equal(b.v.supply, 'lines-v1');
              const vote = (slot < 0 ? hq : line).pick(...args);
              if (slot < 0 && b.v.tick === 20) {
                const choice = menu[vote.index];
                assert(!first && 'transfers' in choice);
                first = {
                  id: choice.id,
                  focus: choice.focus,
                  transfers: choice.transfers.map((t) => [t.unit, t.from, t.to]),
                };
              }
              return vote;
            },
          };
          const rec = playTrial({
            series: 'teacherSupply',
            board: 'v4_supply_lines',
            seed,
            candidate,
            rival: 'balanced-v1',
            seat,
            council: pair,
          });
          assert(first);
          console.log(JSON.stringify({ i, ...rec, first }));
        }
    assert.equal(i, 63);
  } else {
    const jobs = scheduleSizes()
      .filter((j) => j.candidate === 'clean360_both')
      .flatMap((j) => (['teacher-19', 'student-19'] as const).map((candidate) => ({ ...j, candidate })));
    for (let i = 0; i < jobs.length; i++) {
      if (Math.floor(i / 2) % +workers !== +step) continue;
      const j = jobs[i];
      const result = playTrial({ ...j, council: j.candidate === 'teacher-19' ? model : student });
      console.log(JSON.stringify({ i, ...result }));
    }
  }
}
