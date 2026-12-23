import { isMixed, isNeon, type NeonTeam, type NeonMode } from '@battlelab/scenario-schema';
import { neon } from './models.js';
import { council } from './network.js';
import { scripted, type Council } from './review.js';
import type { CommandMode } from './types.js';
import raw from './weights.json';

/** A bad pair must not produce a hybrid game with only one live actor. */
export function loadCommand(source: unknown): Council | undefined {
  try {
    return council(source);
  } catch {
    return undefined;
  }
}

const deployed = loadCommand(raw);
/** Keep the active simulation, checkpoint reader and decision replay on the
 * same role assignment. A negative slot always represents the General. */
export function modelAt(mode: NeonTeam | 'neural-v2', slot: number): NeonMode | 'neural-v2' {
  if (mode === 'mix-pair-113-v1') return slot < 0 ? 'neural-v2' : 'neon-113-v2';
  if (mode === 'mix-113-pair-v1') return slot < 0 ? 'neon-113-v2' : 'neural-v2';
  return mode;
}

export function policyFor(mode: CommandMode): Council {
  if (isNeon(mode)) return neon[mode].council;
  if (isMixed(mode)) {
    if (!deployed) return scripted;
    const general = policyFor(modelAt(mode, -1));
    const commander = policyFor(modelAt(mode, 0));
    return {
      fingerprint: 'staff-v1/' + general.fingerprint + '/' + commander.fingerprint,
      pick: (...args) => (args[1] < 0 ? general : commander).pick(...args),
    };
  }
  return mode === 'neural-v2' && deployed ? deployed : scripted;
}
