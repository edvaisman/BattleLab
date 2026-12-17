import type { SideGeneralMemory } from '../armyGeneral.js';
import type { MissionState } from '../state.js';
import { directives, tactics, methods, type CommandMode } from './types.js';
import { scripted } from './review.js';

export function compatibleCommand(
  mode: CommandMode,
  mem: SideGeneralMemory | undefined,
  own: number[],
  s: MissionState,
  tick: number,
) {
  if (!mem?.reviewCount) return tick < 20 && !mem?.chain;
  const chain = mem.chain;
  const count =
    s.score.zones.length > 1 ? s.score.zones.length : Math.max(1, Math.min(3, Math.ceil(own.length / 3)));
  if (
    !chain ||
    chain.version !== 1 ||
    mem.mode !== mode ||
    mem.lastReviewTick !== 20 + 100 * Math.floor((tick - 20) / 100) ||
    mem.reviewCount !== 1 + Math.floor((tick - 20) / 100) ||
    chain.fingerprint !== scripted.fingerprint ||
    !Array.isArray(chain.commanders) ||
    chain.commanders.length !== count ||
    !Array.isArray(chain.reserves) ||
    !Array.isArray(chain.unavailable) ||
    !Array.isArray(chain.lastOrders) ||
    chain.lastOrders.length > 12 ||
    !Array.isArray(chain.transfers) ||
    !directives.includes(chain.directive) ||
    chain.memory !== undefined
  )
    return false;
  const all = new Set(own);
  const valid = (i: number) => Number.isInteger(i) && i >= 0 && i < count;
  if (chain.focus !== -1 && !valid(chain.focus)) return false;
  for (const [i, c] of chain.commanders.entries()) {
    if (
      !c ||
      c.slot !== i ||
      !Array.isArray(c.members) ||
      !directives.includes(c.duty) ||
      !tactics.includes(c.tactic) ||
      c.memory !== undefined
    )
      return false;
    for (const j of c.members) if (!all.delete(j)) return false;
  }
  for (const j of [...chain.reserves, ...chain.unavailable]) if (!all.delete(j)) return false;
  const transferred = new Set<number>();
  for (const t of chain.transfers) {
    if (
      !t ||
      !valid(t.to) ||
      (t.from !== -1 && t.from !== -2 && !valid(t.from)) ||
      (t.from === -2 && mem.reviewCount < 2) ||
      (t.reserveSince !== undefined &&
        (t.from !== -1 ||
          !Number.isSafeInteger(t.reserveSince) ||
          t.reserveSince <= 0 ||
          t.reserveSince >= mem.lastReviewTick)) ||
      t.from === t.to ||
      !chain.commanders[t.to].members.includes(t.unit) ||
      transferred.has(t.unit)
    )
      return false;
    transferred.add(t.unit);
  }
  if (
    chain.lastOrders.some(
      (o) =>
        !o || !own.includes(o.groupIndex) || !valid(o.slot) || !Number.isSafeInteger(o.tick) || o.tick > tick,
    )
  )
    return false;
  for (const i of own) {
    const a = s.groups[i]?.field?.order;
    if (
      !a ||
      (a.method !== undefined && !methods.includes(a.method)) ||
      (a.method && !a.issuer) ||
      (a.issuer &&
        (!valid(a.issuer.slot) ||
          !directives.includes(a.issuer.duty) ||
          !tactics.includes(a.issuer.tactic))) ||
      (a.partner !== -1 && !own.includes(a.partner))
    )
      return false;
  }
  return all.size === 0;
}
