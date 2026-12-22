import { createInterface } from 'node:readline';
import { episode } from './curriculum.js';
for await (const line of createInterface({ input: process.stdin }))
  console.log(JSON.stringify(episode(JSON.parse(line))));
