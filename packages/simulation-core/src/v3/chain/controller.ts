import { isMixed, isNeon, SELF_PLAY, type NeonTeam, type NeonMode } from '@battlelab/scenario-schema';
import { neon } from './models.js';
import { council } from './network.js';
import { scripted, type Council } from './review.js';
import type { CommandMode } from './types.js';
import raw from './weights.json';
import firstRound from './models/round1-int8.json';
import { unpackBundleInt8 } from './packed.js';

/** A bad pair must not produce a hybrid game with only one live actor. */
export function loadCommand(source: unknown): Council | undefined {
  try {
    return council(source);
  } catch {
    return undefined;
  }
}

const deployed = loadCommand(raw);
/** Restore both roles together, using the precise policy selected on the
 * development boards. A damaged optional model cannot break other games. */
export function loadSelfPlay(source: unknown) {
  try {
    const model = unpackBundleInt8(source);
    const policy = council(model);
    if (policy.fingerprint === '0c741c84f1aaa105') return { model, policy };
  } catch {
    return undefined;
  }
}
export const selfPlay = loadSelfPlay(firstRound);

/** Keep the active simulation, checkpoint reader and decision replay on the
 * same role assignment. A negative slot always represents the General. */
export function modelAt(
  mode: NeonTeam | 'neural-v2',
  slot: number,
): NeonMode | 'neural-v2' | typeof SELF_PLAY {
  if (mode === 'mix-pair-113-v1') return slot < 0 ? 'neural-v2' : 'neon-113-v2';
  if (mode === 'mix-113-pair-v1') return slot < 0 ? 'neon-113-v2' : 'neural-v2';
  return mode;
}

export function policyFor(mode: CommandMode): Council {
  if (mode === SELF_PLAY) return selfPlay?.policy ?? scripted;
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
