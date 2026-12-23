import { isNeonTeam } from '@battlelab/scenario-schema';
import { neon } from './models.js';
import type { SideGeneralMemory } from '../armyGeneral.js';
import type { MissionState } from '../state.js';
import { directives, tactics, methods, type CommandMode } from './types.js';
import { modelAt, policyFor } from './controller.js';
import { width } from './network.js';
import { scripted } from './review.js';

export function compatibleCommand(
  mode: CommandMode,
  mem: SideGeneralMemory | undefined,
  own: number[],
  s: MissionState,
  tick: number,
  formations: readonly { id: string }[],
) {
  if (
    mem &&
    (mem.mode !== mode ||
      mem.vision !== 'fair-reports' ||
      mem.neuralMemory !== undefined ||
      mem.neuralProposal !== undefined ||
      mem.neuralFingerprint !== undefined)
  )
    return false;
  if (!mem?.reviewCount)
    return (
      tick < 20 &&
      !mem?.chain &&
      mem?.neuralFallback === undefined &&
      own.every((i) => {
        const order = s.groups[i]?.field?.order;
        return (
          order &&
          order.issuer === undefined &&
          order.method === undefined &&
          order.partner !== i &&
          (order.partner === -1 || own.includes(order.partner))
        );
      })
    );
  const policy = policyFor(mode),
    learned = policy !== scripted;
  const team = isNeonTeam(mode) || mode === 'neural-v2' ? mode : undefined;
  if (mem.neuralFallback !== (team ? !learned : undefined)) return false;
  function validState(
    record: { updates: number; choices: number; memory?: number[]; score: number; runnerUp: number },
    slot: number,
  ) {
    const { updates, choices, memory, score, runnerUp } = record;
    if (
      !Number.isSafeInteger(updates) ||
      updates < 0 ||
      updates > mem!.reviewCount ||
      !Number.isSafeInteger(choices) ||
      choices < 1 ||
      (choices > 1 && updates === 0) ||
      !Number.isFinite(score) ||
      !Number.isFinite(runnerUp)
    )
      return false;
    if (!learned || !updates) return memory === undefined;
    if (!team) return false;
    // Only the original pair rounds its state. Mixed teams have different
    // memory widths and precision in the army and field slots.
    const actor = modelAt(team, slot);
    const size = actor === 'neural-v2' ? width(slot) : neon[actor].width;
    return (
      Array.isArray(memory) &&
      memory.length === size &&
      Array.from(memory).every(
        (x) =>
          Number.isFinite(x) &&
          Math.abs(x) <= 1 &&
          (actor !== 'neural-v2' || Math.round(x * 1e6) / 1e6 === x),
      )
    );
  }
  const chain = mem.chain;
  const count =
    s.score.zones.length > 1 ? s.score.zones.length : Math.max(1, Math.min(3, Math.ceil(own.length / 3)));
  if (
    !chain ||
    chain.version !== 1 ||
    mem.mode !== mode ||
    mem.lastReviewTick !== 20 + 100 * Math.floor((tick - 20) / 100) ||
    mem.reviewCount !== 1 + Math.floor((tick - 20) / 100) ||
    chain.fingerprint !== policy.fingerprint ||
    !Array.isArray(chain.commanders) ||
    chain.commanders.length !== count ||
    !Array.isArray(chain.reserves) ||
    !Array.isArray(chain.unavailable) ||
    !Array.isArray(chain.lastOrders) ||
    chain.lastOrders.length > 12 ||
    !Array.isArray(chain.transfers) ||
    !directives.includes(chain.directive) ||
    mem.planId !== chain.directive ||
    !validState(chain, -1) ||
    !Array.isArray(mem.recipients) ||
    !Number.isSafeInteger(chain.changes) ||
    chain.changes < 0 ||
    chain.changes < mem.recipients.length ||
    chain.lastOrders.length !== Math.min(chain.changes, 12) ||
    !Number.isSafeInteger(chain.reformed) ||
    chain.reformed < 0
  )
    return false;
  const all = new Set(own);
  const valid = (i: number) => Number.isInteger(i) && i >= 0 && i < count;
  if (chain.focus !== -1 && !valid(chain.focus)) return false;
  const whole = ['continue', 'deploy', 'search'].includes(chain.directive);
  if (whole !== (chain.focus === -1)) return false;
  if (
    chain.directive === 'deploy'
      ? !chain.transfers.length
      : chain.transfers.length !==
        (chain.directive === 'regroup' ? 2 : chain.directive === 'reinforce' ? 1 : 0)
  )
    return false;
  for (const [i, c] of chain.commanders.entries()) {
    if (
      !c ||
      c.slot !== i ||
      !Array.isArray(c.members) ||
      !directives.includes(c.duty) ||
      !tactics.includes(c.tactic) ||
      c.post !== (s.score.zones.length > 1 ? i : 0) ||
      c.duty !== (chain.focus === -1 || chain.focus === i ? chain.directive : 'continue') ||
      !validState(c, 0) ||
      !Number.isSafeInteger(c.accepted) ||
      c.accepted < 0 ||
      c.accepted > c.members.length
    )
      return false;
    // The roster describes the last review. On that tick manual orders
    // have already been applied. A new lock between reviews is legitimate.
    for (const j of c.members)
      if (!all.delete(j) || (mem.lastReviewTick === tick && s.groups[j]?.lock)) return false;
  }
  for (const j of chain.reserves)
    if (!all.delete(j) || (mem.lastReviewTick === tick && s.groups[j]?.lock)) return false;
  for (const j of chain.unavailable) if (!all.delete(j)) return false;
  const issued = new Set<number>();
  for (const order of mem.recipients) {
    if (
      order?.accepted !== true ||
      order.groupId !== formations[order.groupIndex]?.id ||
      issued.has(order.groupIndex) ||
      !chain.commanders.some((c) => c.members.includes(order.groupIndex) && c.post === order.post)
    )
      return false;
    issued.add(order.groupIndex);
  }
  if (chain.commanders.some((c) => c.accepted !== c.members.filter((i) => issued.has(i)).length))
    return false;
  if (
    chain.report &&
    (!own.includes(chain.report.source) ||
      chain.report.arrives > mem.lastReviewTick ||
      chain.report.observed > chain.report.arrives)
  )
    return false;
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
      (chain.directive === 'deploy' ? t.from !== -1 : t.to !== chain.focus) ||
      t.from === t.to ||
      !chain.commanders[t.to].members.includes(t.unit) ||
      !issued.has(t.unit) ||
      transferred.has(t.unit)
    )
      return false;
    transferred.add(t.unit);
  }
  // The trail is historical. Require an authentic suffix for the last
  // dispatch, but do not treat a previous recipient as a current member.
  let previous = 0;
  const latest = mem.recipients.slice(-12);
  let k = 0;
  for (const entry of chain.lastOrders) {
    if (
      !entry ||
      entry.accepted !== true ||
      !own.includes(entry.groupIndex) ||
      entry.groupId !== formations[entry.groupIndex]?.id ||
      !valid(entry.slot) ||
      chain.commanders[entry.slot].post !== entry.post ||
      !Number.isSafeInteger(entry.tick) ||
      entry.tick < previous ||
      entry.tick < 20 ||
      entry.tick > mem.lastReviewTick ||
      (entry.tick - 20) % 100 !== 0
    )
      return false;
    previous = entry.tick;
    if (entry.tick === mem.lastReviewTick) {
      const receipt = latest[k++];
      if (
        receipt?.groupIndex !== entry.groupIndex ||
        receipt.task !== entry.task ||
        receipt.reason !== entry.reason ||
        !chain.commanders[entry.slot].members.includes(entry.groupIndex)
      )
        return false;
    }
  }
  if (k !== latest.length) return false;
  for (const i of own) {
    const a = s.groups[i]?.field?.order;
    if (
      !a ||
      a.partner === i ||
      (a.issuer !== undefined && (!a.issuer || !!s.groups[i].lock)) ||
      (a.method !== undefined && !methods.includes(a.method)) ||
      (a.method && !a.issuer) ||
      (a.issuer &&
        (!valid(a.issuer.slot) ||
          !directives.includes(a.issuer.duty) ||
          !tactics.includes(a.issuer.tactic) ||
          !Number.isSafeInteger(a.tick) ||
          a.tick < 20 ||
          a.tick > tick ||
          a.tick % 100 !== 20 ||
          (!chain.unavailable.includes(i) && !chain.commanders[a.issuer.slot].members.includes(i)) ||
          (a.tick === mem.lastReviewTick &&
            (!issued.has(i) ||
              chain.commanders[a.issuer.slot].duty !== a.issuer.duty ||
              chain.commanders[a.issuer.slot].tactic !== a.issuer.tactic)))) ||
      (a.partner !== -1 && !own.includes(a.partner))
    )
      return false;
  }
  return all.size === 0;
}
