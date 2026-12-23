import { createInterface } from 'node:readline';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { duty } from './field-duty.js';

const weights = createHash('sha256').update(readFileSync(process.argv[2])).digest('hex');
for await (const line of createInterface({ input: process.stdin })) {
  console.log(JSON.stringify({ ...duty(JSON.parse(line)), weights }));
}
