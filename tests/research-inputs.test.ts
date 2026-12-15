import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { expect, it } from 'vitest';
import { assertMatch, filesIn, fingerprints } from '../tools/behavior/fingerprints.js';

it('binds measured code to names and bytes independently of checkout and enumeration order', () => {
  const folder = mkdtempSync(join(tmpdir(), 'study-index-'));
  try {
    mkdirSync(join(folder, 'app/cache'), { recursive: true });
    writeFileSync(join(folder, 'app/cache/temp.txt'), 'ignored');
    for (const file of ['app/Lantern Court.smf', 'app/policy.lua', 'app/adapter.ts'])
      writeFileSync(join(folder, file), 'one');
    const files = filesIn(folder, ['app'], new Set(['cache']));
    expect(files).toEqual(['app/Lantern Court.smf', 'app/adapter.ts', 'app/policy.lua']);
    const proof = fingerprints(folder, files);
    expect(() => assertMatch(proof, fingerprints(folder, [...files].reverse()))).not.toThrow();
    expect(() => assertMatch(proof, fingerprints(folder, files.slice(1)))).toThrow('Lantern Court.smf');
    expect(() => fingerprints(folder, ['app/../policy.lua'])).toThrow(/Unexpected/);
    expect(() => fingerprints(folder, [...files, ...files])).toThrow(/Unexpected/);
    writeFileSync(join(folder, 'app/policy.lua'), 'two');
    expect(() => assertMatch(proof, fingerprints(folder, files))).toThrow('policy.lua');
  } finally {
    rmSync(folder, { force: true, recursive: true });
  }
});
