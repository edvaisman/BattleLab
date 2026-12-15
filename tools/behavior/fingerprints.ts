import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { studyHash } from './source.js';

const hash = (input: Buffer | string) => createHash('sha256').update(input).digest('hex');

export function filesIn(root: string, dirs: string[], skip = new Set<string>()) {
  const out: string[] = [];
  for (const folder of dirs) {
    for (const item of readdirSync(join(root, folder), { withFileTypes: true })) {
      if (skip.has(item.name)) continue;
      const path = folder + '/' + item.name;
      if (item.isDirectory()) out.push(...filesIn(root, [path], skip));
      else if (item.isFile()) out.push(path);
      else throw Error('Expected regular file ' + path);
    }
  }
  return out.sort();
}

// The index binds both relative names and bytes. It is independent of
// checkout path, timestamps, filesystem traversal order and local caches.
export function fingerprints(root: string, files: string[]) {
  const sha256: Record<string, string> = {};
  for (const name of [...files].sort()) {
    if (
      Object.hasOwn(sha256, name) ||
      !/^[a-zA-Z0-9_./ -]+$/.test(name) ||
      name.includes('..') ||
      name.startsWith('/')
    )
      throw Error('Unexpected study member ' + name);
    sha256[name] = hash(readFileSync(join(root, name)));
  }
  return { digest: hash(JSON.stringify(sha256)), files: sha256 };
}

export function implementation() {
  const sources = filesIn(
    '.',
    ['tools/behavior'],
    new Set(['node_modules', 'build', '__pycache__', '.gitignore']),
  );
  return {
    release: studyHash(),
    study: fingerprints('.', ['LICENSE', 'package.json', 'tsconfig.json', 'pnpm-lock.yaml', ...sources]),
  };
}

export function assertMatch(
  expected: ReturnType<typeof fingerprints>,
  actual: ReturnType<typeof fingerprints>,
) {
  const paths = new Set([...Object.keys(expected.files), ...Object.keys(actual.files)]);
  for (const path of paths) {
    if (expected.files[path] !== actual.files[path]) throw Error('Study input changed ' + path);
  }
  if (expected.digest !== actual.digest) throw Error('Invalid source index');
}
