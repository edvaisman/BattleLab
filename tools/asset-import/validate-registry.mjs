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
}

console.log(`Asset registry valid: ${registry.assets.length} asset(s) verified against license policy.`);
