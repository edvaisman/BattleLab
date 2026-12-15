import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { courtDesign, describe, type Run } from './court-design.js';
import { measure, auditNative, browserMatch, type Frame } from './trace.js';
import { trialId } from './analysis.js';
import type { Execution } from './court.js';

export function readLines<T>(file: string): T[] {
  return readFileSync(file, 'utf8')
    .trimEnd()
    .split('\n')
    .map((s) => JSON.parse(s));
}
export const examples = courtDesign(1).filter(
  ({ input, repeat }) => !repeat && input.protection && input.interrupt && !input.mirror,
);
export const firstCourtSeed = examples[0].input.seed;
export function tracePacket(data: string) {
  return gunzipSync(Buffer.from(data, 'base64'), { maxOutputLength: 4 * 1024 * 1024 })
    .toString('utf8')
    .split('\n');
}

export function checkedFrames(job: Run, rows: Execution[], data?: string) {
  const id = describe(job);
  const row = rows.find((r) => trialId(r) === id);
  if (!row) throw Error('Missing summary ' + id);
  const frames =
    job.engine === 'battlelab' ? browserMatch(job.input) : auditNative(job.input, tracePacket(data ?? ''));
  const metrics = measure(job.input, frames);
  for (const [k, v] of Object.entries(metrics)) {
    if (JSON.stringify(row[k as keyof Execution]) !== JSON.stringify(v))
      throw Error('Different ' + k + ' in ' + id);
  }
  return frames;
}

export type NativePacket = { id: string; trace: string };
export function exampleKey(j: Run) {
  return j.engine + '-' + j.input.mode + '-' + j.delay;
}
export function exampleFrames(root: string) {
  const [, ...rows] = readLines<Execution>(join(root, 'court.ndjson'));
  const logs = readLines<NativePacket>(join(root, 'examples.ndjson'));
  const expected = examples.filter((r) => r.engine === 'recoil');
  if (logs.length !== expected.length || expected.some((j, i) => describe(j) !== logs[i].id))
    throw Error('Expected all six native examples at the first seed');
  const out: Record<string, Frame[]> = {};
  for (const job of examples) {
    const data = logs.find((x) => x.id === describe(job))?.trace;
    out[exampleKey(job)] = checkedFrames(job, rows, data);
  }
  return out;
}
