import { runControl } from './control.js';
const [id = 'neon_reed_crossing', seed = '15000000'] = process.argv.slice(2);
console.log(JSON.stringify(runControl(id, Number(seed)), null, 2));
