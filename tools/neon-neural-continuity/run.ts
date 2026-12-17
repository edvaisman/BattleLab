import { checkContinuation } from './check.js';
const [id = 'neon_salt_plain_standard', seed = '15000000'] = process.argv.slice(2);
console.log(JSON.stringify(checkContinuation(id, Number(seed)), null, 2));
