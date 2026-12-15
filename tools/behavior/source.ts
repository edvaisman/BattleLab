import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

export function studyHash() {
  const hash = createHash('sha256');
  const roots = [
    'packages/simulation-core/src',
    'packages/terrain/src',
    'packages/scenario-schema/src',
    'content',
  ];
  const paths = roots
    .flatMap((root) =>
      readdirSync(root, { recursive: true, encoding: 'utf8' })
        .filter((p) => /\.(ts|json)$/.test(p))
        .map((p) => join(root, p)),
    )
    .sort();
  for (const path of [...paths, 'tools/behavior/release.ts', 'pnpm-lock.yaml'])
    hash.update(path).update(readFileSync(path));
  return hash.digest('hex');
}
