/** Weight identifiers are part of a game. A new run must receive a new
 * mode. The worker, local simulation and decision replay use this registry. */
import type { NeonMode } from '@battlelab/scenario-schema';
import { star } from './star.js';
import original from './models/small.json';
import second from './models/small2.json';
import larger from './models/large2.json';

export const neon = {
  'neon-45-v1': star(original, 'b530ba9af2bdd31d'),
  'neon-45-v2': star(second, 'aca5f531cbb7f16c'),
  'neon-113-v2': star(larger, 'a210c18bc298ebb5'),
} satisfies Record<NeonMode, ReturnType<typeof star>>;
