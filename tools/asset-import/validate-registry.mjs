import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const registryPath = path.resolve(process.cwd(), 'assets/registry.json');
const raw = fs.readFileSync(registryPath, 'utf8');
const registry = JSON.parse(raw);

if (registry.schemaVersion !== 1) {
  throw new Error(`Unsupported asset registry schemaVersion: ${registry.schemaVersion}`);
}

const allowed = new Set(registry.licensePolicy?.allowedAssetLicenses ?? []);
const rejected = new Set(registry.licensePolicy?.rejectedLicenses ?? []);

if (!Array.isArray(registry.assets) || registry.assets.length === 0) {
  throw new Error('Asset registry must contain at least one asset record');
}

const digest = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const files = new Set();
const seen = new Set();
for (const asset of registry.assets) {
  for (const field of ['id', 'category', 'source', 'author', 'license', 'intendedUse']) {
    if (typeof asset[field] !== 'string' || asset[field].trim().length === 0) {
      throw new Error(`Asset record missing required field "${field}": ${JSON.stringify(asset)}`);
    }
  }
  if (seen.has(asset.id)) {
    throw new Error(`Duplicate asset id "${asset.id}"`);
  }
  seen.add(asset.id);
  if (rejected.has(asset.license) || !allowed.has(asset.license)) {
    throw new Error(`Disallowed license "${asset.license}" on asset "${asset.id}"`);
  }
  if (asset.license.startsWith('CC-BY-SA-')) {
    const packRoot = fs.realpathSync('assets/packs') + path.sep;
    for (const file of [asset.path, asset.sourceManifest]) {
      if (!file || !fs.realpathSync(file).startsWith(packRoot)) {
        throw new Error(`Share-alike content outside assets/packs for ${asset.id}`);
      }
    }
    if (files.has(asset.path) || asset.sha256 !== digest(asset.path)) {
      throw new Error(`Repeated file or SHA-256 mismatch for ${asset.id}`);
    }
    files.add(asset.path);
    const manifest = JSON.parse(fs.readFileSync(asset.sourceManifest, 'utf8'));
    const license = path.join(path.dirname(asset.path), 'LICENSE.txt');
    if (!asset.modifications || !asset.licenseUrl || !/^[a-f0-9]{40}$/.test(manifest.revision) ||
        !asset.source.includes(manifest.revision) || manifest.sha256['LICENSE.txt'] !== digest(license) ||
        !Object.values(manifest.sha256).every(value => /^[a-f0-9]{64}$/.test(value))) {
      throw new Error(`Missing pinned source, license or provenance for ${asset.id}`);
    }
  }
}

for (const file of fs.readdirSync('assets/packs/0ad').filter(name => name.endsWith('.glb'))) {
  if (!files.has(`assets/packs/0ad/${file}`)) throw new Error(`Unregistered 0 A.D. model: ${file}`);
}

console.log(`Asset registry valid: ${registry.assets.length} asset(s) verified against license policy.`);
