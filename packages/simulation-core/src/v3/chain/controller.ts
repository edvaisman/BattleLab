import { isNeon } from '@battlelab/scenario-schema';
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
export function policyFor(mode: CommandMode) {
  if (isNeon(mode)) return neon[mode].council;
  return mode === 'neural-v2' && deployed ? deployed : scripted;
}
