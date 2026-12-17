/** Frozen, offline reference for the original matched decisions and independent
 * investigations. No connection to browser policy selection or scoring. */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { council } from '../../packages/simulation-core/src/v3/chain/network.js';

export const guidedSHA = '89f00783e781d3bcd96eaea600789e1e873f37b4236959823f79439192cdaa5a';

export function guided(
  file: URL | string = new URL('../../benchmarks/v3/chain/fixtures/guided-20.json', import.meta.url),
) {
  const raw = readFileSync(file);
  if (createHash('sha256').update(raw).digest('hex') !== guidedSHA)
    throw new Error('Expected the original guided update 20 actor pair');
  return council(JSON.parse(raw.toString()));
}
