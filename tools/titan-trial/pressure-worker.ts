import { createInterface } from 'node:readline';
import { pressure } from './pressure.js';
for await (const line of createInterface({ input: process.stdin })) {
  const { job, expected } = JSON.parse(line);
  console.log(JSON.stringify(pressure(job, expected)));
}
