import { changes, variation } from './variations.js';
const mode = process.argv.includes('--rules') ? 'command-rules' : 'neural-v2';
for (let seed = 17460000; seed < 17460004; seed++)
  for (const side of [0, 1] as const)
    for (const change of changes) console.log(JSON.stringify(variation(seed, side, change, mode)));
