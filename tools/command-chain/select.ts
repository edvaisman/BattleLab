import { parseArgs } from 'node:util';
import assert from 'node:assert/strict';
import { evaluate } from './finalists.js';

const { values } = parseArgs({
  options: { root: { type: 'string' }, stage: { type: 'string', default: 'confirm' } },
});
const { stage, root } = values;
assert(root && (stage === 'screen' || stage === 'revised' || stage === 'confirm'));
console.log(JSON.stringify(evaluate(root, stage), null, 2));
