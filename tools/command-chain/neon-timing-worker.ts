import { createInterface } from 'node:readline';
import { team, type Name } from './neon-timing.js';
const play = team(process.argv[2] as Name);
for await (const line of createInterface({ input: process.stdin })) {
  console.log(JSON.stringify(play(JSON.parse(line))));
}
