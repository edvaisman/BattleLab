import { createInterface } from 'node:readline';
import { small } from './small.js';
import { large } from './large.js';
for await (const line of createInterface({ input: process.stdin })) {
  const job = JSON.parse(line);
  console.log(JSON.stringify(job.rival ? large(job) : small(job)));
}
