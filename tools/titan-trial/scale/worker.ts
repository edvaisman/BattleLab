import { createInterface } from 'node:readline';
import { makePair } from './pair.js';
import { run, type Match } from './play.js';

const loaded = new Map<string, ReturnType<typeof makePair>>();
for await (const line of createInterface({ input: process.stdin })) {
  const job: Match = JSON.parse(line),
    key = job.model + '/' + job.reset;
  if (!loaded.has(key)) loaded.set(key, makePair(job.model, job.reset));
  console.log(JSON.stringify(run(job, loaded.get(key)!)));
}
