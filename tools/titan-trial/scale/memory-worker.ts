import { createInterface } from 'node:readline';
import { trial } from './memory.js';
for await (const line of createInterface({ input: process.stdin })) {
  const result = trial(JSON.parse(line));
  console.log(JSON.stringify(result));
}
