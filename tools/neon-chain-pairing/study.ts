/** PR #123 diagnostic: track real partners across natural baselines, labeled
 * tactic interventions (`combine`/`rotate`/`sweep`), and single-partner player
 * hold/release disruptions across Salt Plain, Relay, North Market 40v40, Ridge,
 * and Market District. */
import assert from 'node:assert/strict';
import { BattleSimulation } from '@battlelab/simulation-core';
import type { ArmyId } from '@battlelab/scenario-schema';
import { loadGame } from '../../apps/web/src/battleSetup.js';
import { scripted, type Council } from '../../packages/simulation-core/src/v3/chain/review.js';

export const PAIRING_BOARDS = [
  'neon_salt_plain_standard',
  'neon_lantern_relay',
  'neon_north_market_peer_40v40',
  'v3_ridge',
  'v3_district',
] as const;

export const PAIRING_SEEDS = [17000000, 17000001, 17000002, 17000003] as const;
export const PAIRING_SIDES: readonly ArmyId[] = [0, 1];

export type PartnerDefect = 'dead' | 'routing' | 'locked' | 'recovering' | 'reassigned' | 'detached';

export type ActiveRelianceKind =
  | 'support-gap'
  | 'support-screen'
  | 'wing-offset'
  | 'paired-cover'
  | 'relief-wait'
  | 'none';

export interface PairingTraceEntry {
  tick: number;
  unitId: string;
  unitArmy: ArmyId;
  unitRole: string;
  unitDrill: string;
  unitOwnerSlot: number | null;
  unitLock: string | null;
  unitIntent: string;
  unitReason: string;
  issuedBy?: number | null;
  orderAt?: number;
  task: string;
  method: string | null;
  partnerId: string | null;
  partnerArmy: ArmyId | null;
  partnerAlive: boolean;
  partnerRouting: boolean;
  partnerLock: string | null;
  partnerRecovering: boolean;
  partnerOwnerSlot: number | null;
  partnerDefects: PartnerDefect[];
  activeReliance: ActiveRelianceKind;
  withinFormationPairedActive: boolean;
}

export interface AuditFinding {
  code:
    | 'PLAYER_LOCK_VIOLATED'
    | 'ACTIVE_RELIANCE_ON_LOCKED_PARTNER'
    | 'ACTIVE_RELIANCE_ON_DEAD_OR_ROUTING_PARTNER'
    | 'ACTIVE_RELIANCE_ON_REASSIGNED_PARTNER'
    | 'ACTIVE_RELIANCE_ON_RECOVERING_OR_DETACHED_PARTNER'
    | 'SELF_PARTNER_LINK'
    | 'CROSS_SIDE_PARTNER_LINK';
  tick: number;
  unitId: string;
  partnerId: string | null;
  detail: string;
}

export interface PairingIntervention {
  side: ArmyId;
  tactic: 'combine' | 'rotate' | 'sweep';
  minTick?: number;
}

export interface PairingRunOptions {
  maxTicks?: number;
  intervention?: PairingIntervention;
}

export interface HoldDisruptionResult {
  board: string;
  seed: number;
  side: ArmyId;
  label: string;
  eligible: boolean;
  ineligibleReason?: string;
  holdTick?: number;
  releaseTick?: number;
  heldPartnerId?: string;
  heldPartnerRole?: string;
  dependentIds?: string[];
  dependentRoles?: string[];
  originalOrders?: Array<{ unit: string; issuedBy: number | null; tick: number; method: string | null }>;
  matchedBeforeHold?: string;
  freshLegs?: Array<{
    tick: number;
    unit: string;
    task: string;
    issuedBy: number | null;
    orderAt: number;
    reliance: ActiveRelianceKind;
  }>;
  reacquiredAt?: number | null;
  playerCommandViolated: boolean;
  staleMetadataTicks: number;
  activeStaleRelianceTicks: number;
  firstStaleRelianceTick: number | null;
  lastStaleRelianceTick: number | null;
  firstStaleRelianceUnit: string | null;
  firstStaleRelianceReason: string | null;
  firstPhysicalLegDivergence: {
    tick: number;
    unitId: string;
    role: string;
    heldLeg: unknown;
    baselineLeg: unknown;
  } | null;
  firstPhysicalMotionDivergence: {
    tick: number;
    unitId: string;
    role: string;
    distMeters: number;
  } | null;
  postReleaseReacquired: boolean;
  findings: AuditFinding[];
}

export interface BaselinePairingResult {
  board: string;
  seed: number;
  side: ArmyId;
  label: string;
  ticksRun: number;
  winner: number;
  interventionApplied: boolean;
  interventionTick: number | null;
  interventionSlot: number | null;
  offeredCombineReviews: number;
  oddSlotUnpartneredCount: number;
  oneSidedLinkSamples: number;
  mutualLinkSamples: number;
  handoffCount: number;
  withinFormationPairedTicks: number;
  betweenFormationSupportedTicks: number;
  staleMetadataSamples: number;
  activeStaleRelianceSamples: number;
  delegatedStaleSamples: number;
  delegatedStaleReasons: number;
  staleByDefect: Record<PartnerDefect, number>;
  activeStaleByRole: Record<string, number>;
  firstActiveStale: {
    tick: number;
    unitId: string;
    role: string;
    partnerId: string;
    defects: PartnerDefect[];
    issuedBy: number | null;
    orderAt: number;
    reliance: ActiveRelianceKind;
    reason: string;
  } | null;
  findingsCount: number;
}

export function classifyActiveReliance(reason: string, intent: string): ActiveRelianceKind {
  if (reason.startsWith('Keep a working gap behind ')) return 'support-gap';
  if (reason.startsWith('Support the line beside ')) return 'support-screen';
  if (reason === 'Approach the open side of the linked group') return 'wing-offset';
  if (reason === 'Cover the other team’s advance' || reason === "Cover the other team's advance")
    return 'paired-cover';
  if (reason === 'Cover until relief arrives' && intent === 'hold') return 'relief-wait';
  return 'none';
}

export function auditPairingTrace(entries: PairingTraceEntry[]): AuditFinding[] {
  const findings: AuditFinding[] = [];
  for (const e of entries) {
    if (e.unitLock === 'hold' && e.unitIntent !== 'hold') {
      findings.push({
        code: 'PLAYER_LOCK_VIOLATED',
        tick: e.tick,
        unitId: e.unitId,
        partnerId: e.partnerId,
        detail: `${e.unitId} has player lock=hold but intent=${e.unitIntent}`,
      });
    }
    if (e.partnerId && e.partnerId === e.unitId) {
      findings.push({
        code: 'SELF_PARTNER_LINK',
        tick: e.tick,
        unitId: e.unitId,
        partnerId: e.partnerId,
        detail: `${e.unitId} links to itself as partner`,
      });
    }
    if (e.partnerId && e.partnerArmy !== null && e.partnerArmy !== e.unitArmy) {
      findings.push({
        code: 'CROSS_SIDE_PARTNER_LINK',
        tick: e.tick,
        unitId: e.unitId,
        partnerId: e.partnerId,
        detail: `${e.unitId} (side ${e.unitArmy}) links to enemy ${e.partnerId} (side ${e.partnerArmy})`,
      });
    }
    if (e.partnerId && e.activeReliance !== 'none' && e.partnerDefects.length > 0) {
      if (e.partnerDefects.includes('locked')) {
        findings.push({
          code: 'ACTIVE_RELIANCE_ON_LOCKED_PARTNER',
          tick: e.tick,
          unitId: e.unitId,
          partnerId: e.partnerId,
          detail: `${e.unitId} (${e.unitRole}) actively relies (${e.activeReliance}) on player-locked partner ${e.partnerId}`,
        });
      } else if (e.partnerDefects.includes('dead') || e.partnerDefects.includes('routing')) {
        findings.push({
          code: 'ACTIVE_RELIANCE_ON_DEAD_OR_ROUTING_PARTNER',
          tick: e.tick,
          unitId: e.unitId,
          partnerId: e.partnerId,
          detail: `${e.unitId} (${e.unitRole}) actively relies (${e.activeReliance}) on dead/routing partner ${e.partnerId}`,
        });
      } else if (e.partnerDefects.includes('reassigned')) {
        findings.push({
          code: 'ACTIVE_RELIANCE_ON_REASSIGNED_PARTNER',
          tick: e.tick,
          unitId: e.unitId,
          partnerId: e.partnerId,
          detail: `${e.unitId} (${e.unitRole}, slot ${e.unitOwnerSlot}) actively relies (${e.activeReliance}) on reassigned partner ${e.partnerId} (slot ${e.partnerOwnerSlot})`,
        });
      } else {
        findings.push({
          code: 'ACTIVE_RELIANCE_ON_RECOVERING_OR_DETACHED_PARTNER',
          tick: e.tick,
          unitId: e.unitId,
          partnerId: e.partnerId,
          detail: `${e.unitId} (${e.unitRole}) actively relies (${e.activeReliance}) on recovering/detached partner ${e.partnerId}`,
        });
      }
    }
  }
  return findings;
}

function ownerSlotMap(w: BattleSimulation, side: ArmyId): Map<number, number> {
  const map = new Map<number, number>();
  const chain = w.mission?.current.generalDecision?.sides[side].chain;
  if (!chain) return map;
  for (let slot = 0; slot < chain.commanders.length; slot++) {
    for (const idx of chain.commanders[slot].members) {
      map.set(idx, slot);
    }
  }
  return map;
}

function snapshotEntry(w: BattleSimulation, idx: number, owners: Map<number, number>): PairingTraceEntry {
  const s = w.mission!.current;
  const f = w.formations[idx];
  const g = s.groups[idx];
  const a = g.field!.order;
  const pIdx = a.partner;
  const pf = pIdx >= 0 ? w.formations[pIdx] : undefined;
  const pg = pIdx >= 0 ? s.groups[pIdx] : undefined;
  const uSlot = owners.get(idx) ?? null;
  const pSlot = pIdx >= 0 ? (owners.get(pIdx) ?? null) : null;

  const defects: PartnerDefect[] = [];
  const recovering =
    !!pg && ['retreating', 'recovering', 'reforming', 'withdrawn'].includes(pg.rally?.phase ?? '');
  if (pf && pg) {
    if (pf.aliveCount <= 0) defects.push('dead');
    if (pf.isRouting) defects.push('routing');
    if (pg.lock !== null) defects.push('locked');
    if (recovering) {
      defects.push('recovering');
    }
    if (
      !pg.released ||
      (a.issuer && pSlot === null && pf.aliveCount > 0 && !pf.isRouting && pg.lock === null && !recovering)
    ) {
      defects.push('detached');
    }
    if (a.issuer && pSlot !== null && a.issuer.slot !== pSlot) {
      defects.push('reassigned');
    }
  }

  return {
    tick: w.tick,
    unitId: f.id,
    unitArmy: f.armyId as ArmyId,
    unitRole: g.profile.role,
    unitDrill: g.profile.drill,
    unitOwnerSlot: uSlot,
    unitLock: g.lock,
    unitIntent: g.intent,
    unitReason: g.reason,
    issuedBy: a.issuer?.slot ?? null,
    orderAt: a.tick,
    task: a.task,
    method: a.method ?? null,
    partnerId: pf?.id ?? null,
    partnerArmy: pf ? (pf.armyId as ArmyId) : null,
    partnerAlive: pf ? pf.aliveCount > 0 : false,
    partnerRouting: pf ? pf.isRouting : false,
    partnerLock: pg ? pg.lock : null,
    partnerRecovering: recovering,
    partnerOwnerSlot: pSlot,
    partnerDefects: defects,
    activeReliance: classifyActiveReliance(g.reason, g.intent),
    withinFormationPairedActive:
      g.profile.role === 'team' && g.profile.drill === 'pairs' && g.intent === 'rotate',
  };
}

function makeCouncil(
  side: ArmyId,
  intervention: PairingIntervention | undefined,
  onMeta: {
    offeredCombine: () => void;
    onApplied: (tick: number, slot: number) => void;
  },
): Council {
  let applied = false;
  return {
    fingerprint: scripted.fingerprint,
    pick(b, slot, duty, units, options, memory) {
      const normal = scripted.pick(b, slot, duty, units, options, memory);
      if (b.v.side === side && slot >= 0 && options.some((o) => o.id === 'combine')) {
        onMeta.offeredCombine();
      }
      if (
        intervention &&
        !applied &&
        slot >= 0 &&
        b.v.side === intervention.side &&
        b.v.tick >= (intervention.minTick ?? 20)
      ) {
        const idx = options.findIndex((o) => o.id === intervention.tactic);
        if (idx >= 0) {
          applied = true;
          onMeta.onApplied(b.v.tick, slot);
          return { ...normal, index: idx };
        }
      }
      return normal;
    },
  };
}

export function runPairingBaseline(
  board: string,
  seed: number,
  side: ArmyId,
  opts: PairingRunOptions = {},
): BaselinePairingResult {
  const game = loadGame(board);
  assert(game, `Unknown board: ${board}`);
  game.seed = seed;
  game.mission!.generals = ['command-rules', 'command-rules'];

  let offeredCombineReviews = 0;
  let interventionApplied = false;
  let interventionTick: number | null = null;
  let interventionSlot: number | null = null;

  const council = makeCouncil(side, opts.intervention, {
    offeredCombine: () => {
      offeredCombineReviews++;
    },
    onApplied: (tick, slot) => {
      interventionApplied = true;
      interventionTick = tick;
      interventionSlot = slot;
    },
  });

  const w = new BattleSimulation(game, false, undefined, undefined, council);
  const fullLimit = w.mission!.spec.seconds * 20;
  const limit = opts.maxTicks !== undefined ? Math.min(opts.maxTicks, fullLimit) : fullLimit;

  let oddSlotUnpartneredCount = 0;
  let oneSidedLinkSamples = 0;
  let mutualLinkSamples = 0;
  let handoffCount = 0;
  let withinFormationPairedTicks = 0;
  let staleMetadataSamples = 0;
  let activeStaleRelianceSamples = 0;
  let delegatedStaleSamples = 0,
    delegatedStaleReasons = 0;
  const staleByDefect: Record<PartnerDefect, number> = {
    dead: 0,
    routing: 0,
    locked: 0,
    recovering: 0,
    reassigned: 0,
    detached: 0,
  };
  const activeStaleByRole: Record<string, number> = {};
  let firstActiveStale: BaselinePairingResult['firstActiveStale'] = null;
  const allFindings: AuditFinding[] = [];
  const seenHandoffs = new Set<string>();

  while (w.winnerArmyId < 0 && w.tick < limit) {
    w.step();
    if (w.tick % 5 !== 0) continue;
    const s = w.mission!.current;
    const owners = ownerSlotMap(w, side);
    const chain = s.generalDecision?.sides[side].chain;

    if (w.tick % 100 === 20 && chain) {
      for (const cmd of chain.commanders) {
        if (cmd.members.length % 2 === 1 && cmd.tactic === 'combine') {
          const unpartnered = cmd.members.filter((j) => s.groups[j].field!.order.partner < 0);
          oddSlotUnpartneredCount += unpartnered.length;
        }
      }
    }

    const tickEntries: PairingTraceEntry[] = [];
    for (let i = 0; i < w.formations.length; i++) {
      const f = w.formations[i];
      if (f.armyId !== side || f.aliveCount <= 0) continue;
      const g = s.groups[i];
      const a = g.field!.order;
      if (g.field!.handedOver) {
        const key = `${f.id}@${a.tick}`;
        if (!seenHandoffs.has(key)) {
          seenHandoffs.add(key);
          handoffCount++;
        }
      }
      const entry = snapshotEntry(w, i, owners);
      tickEntries.push(entry);
      if (entry.withinFormationPairedActive) withinFormationPairedTicks++;
      if (a.partner >= 0) {
        const backPartner = s.groups[a.partner]?.field?.order.partner ?? -1;
        if (backPartner === i) mutualLinkSamples++;
        else oneSidedLinkSamples++;
      }
      if (entry.partnerId && entry.partnerDefects.length > 0) {
        staleMetadataSamples++;
        if (a.issuer) delegatedStaleSamples++;
        for (const d of entry.partnerDefects) staleByDefect[d]++;
        if (entry.activeReliance !== 'none') {
          activeStaleRelianceSamples++;
          if (a.issuer) delegatedStaleReasons++;
          activeStaleByRole[entry.unitRole] = (activeStaleByRole[entry.unitRole] ?? 0) + 1;
          if (!firstActiveStale) {
            firstActiveStale = {
              tick: w.tick,
              unitId: entry.unitId,
              role: entry.unitRole,
              partnerId: entry.partnerId,
              defects: [...entry.partnerDefects],
              issuedBy: a.issuer?.slot ?? null,
              orderAt: a.tick,
              reliance: entry.activeReliance,
              reason: entry.unitReason,
            };
          }
        }
      }
    }
    const fnds = auditPairingTrace(tickEntries);
    if (fnds.length) allFindings.push(...fnds);
  }

  let betweenFormationSupportedTicks = 0;
  for (let i = 0; i < w.formations.length; i++) {
    if (w.formations[i].armyId === side) {
      betweenFormationSupportedTicks += w.mission!.current.groups[i].field!.stats.supported;
    }
  }

  return {
    board,
    seed,
    side,
    label: opts.intervention ? `forced-${opts.intervention.tactic}` : 'natural',
    ticksRun: w.tick,
    winner: w.winnerArmyId,
    interventionApplied,
    interventionTick,
    interventionSlot,
    offeredCombineReviews,
    oddSlotUnpartneredCount,
    oneSidedLinkSamples,
    mutualLinkSamples,
    handoffCount,
    withinFormationPairedTicks,
    betweenFormationSupportedTicks,
    staleMetadataSamples,
    activeStaleRelianceSamples,
    delegatedStaleSamples,
    delegatedStaleReasons,
    staleByDefect,
    activeStaleByRole,
    firstActiveStale,
    findingsCount: allFindings.length,
  };
}

export function runPlayerHoldPartnerDisruption(
  board: string,
  seed: number,
  side: ArmyId,
  opts: {
    intervention?: PairingIntervention;
    holdDuration?: number;
    postReleaseTicks?: number;
    searchLimit?: number;
    startTick?: number;
  } = {},
): HoldDisruptionResult {
  const holdDuration = opts.holdDuration ?? 120;
  const postReleaseTicks = opts.postReleaseTicks ?? 120;
  const searchLimit = opts.searchLimit ?? 500;
  const label = opts.intervention ? `hold-after-${opts.intervention.tactic}` : 'hold-natural';

  const makeSim = () => {
    const game = loadGame(board);
    assert(game, `Unknown board: ${board}`);
    game.seed = seed;
    game.mission!.generals = ['command-rules', 'command-rules'];
    const council = makeCouncil(side, opts.intervention, {
      offeredCombine: () => {},
      onApplied: () => {},
    });
    return new BattleSimulation(game, false, undefined, undefined, council);
  };

  const held = makeSim();
  const base = makeSim();

  let partnerIdx = -1;
  let dependentIndices: number[] = [];
  let holdTick = -1;
  let matchedBeforeHold = '';

  // Step both identically until we find a live unit on `side` that is actively referenced as partner by >=1 live ally
  while (held.winnerArmyId < 0 && held.tick < searchLimit && partnerIdx < 0) {
    held.step();
    base.step();
    if (held.tick < (opts.startTick ?? 25)) continue;
    const s = held.mission!.current;
    const refCounts = new Map<number, number[]>();
    for (let i = 0; i < held.formations.length; i++) {
      const f = held.formations[i];
      if (f.armyId !== side || f.aliveCount <= 0 || f.isRouting) continue;
      const g = s.groups[i];
      const p = g.field!.order.partner;
      if (p >= 0 && held.formations[p].aliveCount > 0 && !held.formations[p].isRouting) {
        const list = refCounts.get(p) ?? [];
        list.push(i);
        refCounts.set(p, list);
      }
    }
    if (refCounts.size > 0) {
      matchedBeforeHold = held.getStateDigest();
      assert.equal(matchedBeforeHold, base.getStateDigest(), 'Diverged before the hold');
      // Pick the first partner that can legally accept a player 'hold'
      for (const [p, deps] of refCounts.entries()) {
        if (held.mission!.queue(held, p, 'hold')) {
          partnerIdx = p;
          dependentIndices = deps;
          holdTick = held.tick + 1; // queue schedules at tick + 1
          break;
        }
      }
    }
  }

  if (partnerIdx < 0) {
    return {
      board,
      seed,
      side,
      label,
      eligible: false,
      ineligibleReason: 'no-active-partner-link-found',
      playerCommandViolated: false,
      staleMetadataTicks: 0,
      activeStaleRelianceTicks: 0,
      firstStaleRelianceTick: null,
      lastStaleRelianceTick: null,
      firstStaleRelianceUnit: null,
      firstStaleRelianceReason: null,
      firstPhysicalLegDivergence: null,
      firstPhysicalMotionDivergence: null,
      postReleaseReacquired: false,
      findings: [],
    };
  }

  const releaseTick = holdTick + holdDuration;
  const endTick = Math.min(releaseTick + postReleaseTicks, held.mission!.spec.seconds * 20);
  const heldPartnerId = held.formations[partnerIdx].id;
  const heldPartnerRole = held.mission!.current.groups[partnerIdx].profile.role;
  const dependentIds = dependentIndices.map((i) => held.formations[i].id);
  const dependentRoles = dependentIndices.map((i) => held.mission!.current.groups[i].profile.role);

  const originalOrders = dependentIndices.map((i) => {
    const a = held.mission!.current.groups[i].field!.order;
    return {
      unit: held.formations[i].id,
      issuedBy: a.issuer?.slot ?? null,
      tick: a.tick,
      method: a.method ?? null,
    };
  });
  const freshLegs: NonNullable<HoldDisruptionResult['freshLegs']> = [];
  let reacquiredAt: number | null = null;
  let playerCommandViolated = false;
  let staleMetadataTicks = 0;
  let activeStaleRelianceTicks = 0;
  let firstStaleRelianceTick: number | null = null;
  let lastStaleRelianceTick: number | null = null;
  let firstStaleRelianceUnit: string | null = null;
  let firstStaleRelianceReason: string | null = null;
  let firstPhysicalLegDivergence: HoldDisruptionResult['firstPhysicalLegDivergence'] = null;
  let firstPhysicalMotionDivergence: HoldDisruptionResult['firstPhysicalMotionDivergence'] = null;
  let postReleaseReacquired = false;
  const findings: AuditFinding[] = [];

  while (held.winnerArmyId < 0 && base.winnerArmyId < 0 && held.tick < endTick) {
    if (held.tick === releaseTick - 1) {
      assert(held.mission!.queue(held, partnerIdx, 'release'), 'Release failed');
    }
    const priorLegs = dependentIndices.map((i) => held.mission!.current.groups[i].field!.leg);
    held.step();
    base.step();

    const sH = held.mission!.current;
    const sB = base.mission!.current;
    const owners = ownerSlotMap(held, side);
    const pg = sH.groups[partnerIdx];
    const pf = held.formations[partnerIdx];

    if (held.tick >= holdTick && held.tick < releaseTick) {
      if (pf.aliveCount > 0 && !pf.isRouting && (pg.lock !== 'hold' || pg.intent !== 'hold')) {
        playerCommandViolated = true;
      }
    }

    if (held.tick === holdTick) assert.equal(pg.lock, 'hold');
    if (held.tick === releaseTick) assert.equal(pg.lock, null);
    if (
      held.tick >= releaseTick &&
      pg.lock === null &&
      owners.has(partnerIdx) &&
      (sH.generalDecision?.sides[side].lastReviewTick ?? -1) >= releaseTick
    ) {
      reacquiredAt ??= held.tick;
      postReleaseReacquired = true;
    }

    let anyStaleMetaThisTick = false;
    let anyActiveStaleThisTick = false;

    for (const [ordinal, depIdx] of dependentIndices.entries()) {
      const fH = held.formations[depIdx];
      const fB = base.formations[depIdx];
      if (fH.aliveCount <= 0) continue;
      const gH = sH.groups[depIdx];
      const gB = sB.groups[depIdx];

      const entry = snapshotEntry(held, depIdx, owners);
      if (held.tick >= holdTick && held.tick < releaseTick) {
        if (entry.partnerId === heldPartnerId && entry.partnerDefects.includes('locked')) {
          anyStaleMetaThisTick = true;
          if (entry.activeReliance !== 'none') {
            anyActiveStaleThisTick = true;
            // A remembered string can persist across many ticks. A new leg
            // is stronger evidence of a local plan than a stored label alone.
            const leg = gH.field!.leg;
            const order = gH.field!.order;
            if (leg && leg !== priorLegs[ordinal] && leg.intent === gH.intent && !gH.lock) {
              freshLegs.push({
                tick: held.tick,
                unit: fH.id,
                task: order.task,
                issuedBy: order.issuer?.slot ?? null,
                orderAt: order.tick,
                reliance: entry.activeReliance,
              });
            }
            if (firstStaleRelianceTick === null) {
              firstStaleRelianceTick = held.tick;
              firstStaleRelianceUnit = entry.unitId;
              firstStaleRelianceReason = entry.unitReason;
            }
            lastStaleRelianceTick = held.tick;
          }
        }
        const fnds = auditPairingTrace([entry]);
        if (fnds.length && findings.length < 20) findings.push(...fnds);
      }

      if (!firstPhysicalLegDivergence && held.tick >= holdTick) {
        const legH = gH.field!.leg
          ? [gH.field!.leg.x, gH.field!.leg.z, gH.field!.leg.intent, gH.field!.leg.facing]
          : null;
        const legB = gB.field!.leg
          ? [gB.field!.leg.x, gB.field!.leg.z, gB.field!.leg.intent, gB.field!.leg.facing]
          : null;
        if (JSON.stringify(legH) !== JSON.stringify(legB)) {
          firstPhysicalLegDivergence = {
            tick: held.tick,
            unitId: fH.id,
            role: gH.profile.role,
            heldLeg: legH,
            baselineLeg: legB,
          };
        }
      }

      if (!firstPhysicalMotionDivergence && held.tick >= holdTick) {
        const dist = Math.hypot(fH.centroidX - fB.centroidX, fH.centroidZ - fB.centroidZ);
        if (dist > 0) {
          firstPhysicalMotionDivergence = {
            tick: held.tick,
            unitId: fH.id,
            role: gH.profile.role,
            distMeters: dist,
          };
        }
      }
    }

    if (anyStaleMetaThisTick) staleMetadataTicks++;
    if (anyActiveStaleThisTick) activeStaleRelianceTicks++;
  }

  return {
    board,
    seed,
    side,
    label,
    eligible: true,
    holdTick,
    releaseTick,
    heldPartnerId,
    heldPartnerRole,
    dependentIds,
    dependentRoles,
    matchedBeforeHold,
    originalOrders,
    freshLegs,
    reacquiredAt,
    playerCommandViolated,
    staleMetadataTicks,
    activeStaleRelianceTicks,
    firstStaleRelianceTick,
    lastStaleRelianceTick,
    firstStaleRelianceUnit,
    firstStaleRelianceReason,
    firstPhysicalLegDivergence,
    firstPhysicalMotionDivergence,
    postReleaseReacquired,
    findings,
  };
}
