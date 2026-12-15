import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { assertMatch, fingerprints, implementation } from './fingerprints.js';
import { nativeSession, version } from './native.js';

const { values } = parseArgs({
  options: {
    out: { type: 'string', default: 'benchmarks/behavior' },
    engine: { type: 'string' },
    record: { type: 'boolean' },
  },
});
const path = join(values.out, 'implementation.json');
const current = implementation();
function native(root: string) {
  function stage(wide: boolean) {
    const run = nativeSession(root, { wide });
    try {
      return run.stagedFiles();
    } finally {
      run.close();
    }
  }
  return {
    version,
    linux: fingerprints(root, ['spring-headless', 'spring', 'doc/LICENSE']),
    court: stage(false),
    passage: stage(true),
  };
}
if (values.record) {
  if (!values.engine) throw Error('Staging a new study needs --engine');
  const proof = { ...current, native: native(values.engine) };
  writeFileSync(path, JSON.stringify(proof, null, 2) + '\n', { flag: 'wx' });
  console.log('Recorded source, adapters, binaries and staged games', current.study.digest);
} else {
  const proof = JSON.parse(readFileSync(path, 'utf8')) as typeof current & {
    native: ReturnType<typeof native>;
  };
  assertMatch(proof.study, current.study);
  if (proof.release !== current.release || proof.native.version !== version)
    throw Error('Wrong release or native revision');
  console.log('Verified source and adapters', current.study.digest);
  if (values.engine) {
    const staged = native(values.engine);
    for (const key of ['linux', 'court', 'passage'] as const) {
      assertMatch(proof.native[key], staged[key]);
      console.log('Verified native', key, staged[key].digest);
    }
  }
}
