import { checkContinuation, checkFullContinuity } from './check.js';

const args = process.argv.slice(2);

if (args[0] === '--full') {
  let maps = ['neon_salt_plain_standard', 'v3_district'];
  let seed = 15_000_000;
  for (let i = 1; i < args.length; i++) {
    if (args[i] === '--maps' && args[i + 1]) maps = args[++i].split(',');
    else if (args[i] === '--seed' && args[i + 1]) seed = Number(args[++i]);
  }
  const results = maps.map((id) => checkFullContinuity(id, seed));
  console.log(JSON.stringify({ seed, results }, null, 2));
} else {
  const [id = 'neon_salt_plain_standard', seed = '15000000'] = args;
  console.log(JSON.stringify(checkContinuation(id, Number(seed)), null, 2));
}
