import { createInterface } from 'node:readline';
import { branches } from './response.js';

for await (const line of createInterface({ input: process.stdin }))
  console.log(JSON.stringify(branches(JSON.parse(line))));
