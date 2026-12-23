import { createInterface } from 'node:readline';
import { play } from './match.js';
for await (const line of createInterface({ input: process.stdin })) {
  console.log(JSON.stringify(play(JSON.parse(line))));
}
