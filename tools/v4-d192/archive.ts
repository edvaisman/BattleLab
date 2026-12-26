/** Archived simulation reports only. Never loaded by the browser or the policy. */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';

const folder = new URL('../../benchmarks/v4/command-room/', import.meta.url);
const index = JSON.parse(readFileSync(new URL('evidence.json', folder), 'utf8')) as {
  file: string; delivery: number; bytes: number; sha256: string;
}[];
const raw = JSON.parse(gunzipSync(readFileSync(new URL('evidence.json.gz', folder))).toString()) as Record<string,string>;
if (index.length !== 15 || Object.keys(raw).length !== index.length ||
    new Set(index.map(r => r.file)).size !== index.length) throw Error('Incomplete command room evidence');
for (const { file, bytes, sha256 } of index) {
  const body = raw[file];
  if (!body || Buffer.byteLength(body) !== bytes || createHash('sha256').update(body).digest('hex') !== sha256)
    throw Error('Missing or changed command room evidence ' + file);
}

/** Use a fresh copy, since corruption controls deliberately change inputs. */
export function archivedReport<T>(file: string): T {
  if (!Object.hasOwn(raw, file)) throw Error('Unknown report ' + file);
  return JSON.parse(raw[file]) as T;
}
