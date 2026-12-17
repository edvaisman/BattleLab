import { describe, expect, it } from 'vitest';
import {
  auditPairingTrace,
  runPairingBaseline,
  runPlayerHoldPartnerDisruption,
  type PairingTraceEntry,
} from '../tools/neon-chain-pairing/study.js';

describe('neon-chain-pairing partner tracking and hold disruption audit', () => {
  it('reproduces active stale reliance on a player-locked partner on v3_ridge without breaking the player hold', () => {
    const res = runPlayerHoldPartnerDisruption('v3_ridge', 17000000, 0, {
      holdDuration: 120,
      postReleaseTicks: 100,
      searchLimit: 200,
    });
    expect(res.eligible).toBe(true);
    // Player command itself is respected (not violated), while the uncommanded partner continues to plan joint legs
    expect(res.playerCommandViolated).toBe(false);
    expect(res.staleMetadataTicks).toBeGreaterThan(0);
    expect(res.activeStaleRelianceTicks).toBeGreaterThan(0);
    expect(res.originalOrders).toEqual([{ unit: 'side0_3', issuedBy: 0, tick: 20, method: 'sweep' }]);
    expect(res.freshLegs?.map((a) => [a.tick, a.reliance, a.issuedBy])).toEqual([
      [73, 'wing-offset', 0],
      [123, 'wing-offset', 0],
    ]);
    expect(res.matchedBeforeHold).toBeTruthy();
    expect(res.reacquiredAt).toBe(220);
    expect(res.findings.some((f) => f.code === 'ACTIVE_RELIANCE_ON_LOCKED_PARTNER')).toBe(true);
  });

  it('contrasts paired team lock-awareness on Salt Plain against Ridge and tracks odd-group unpartnered units', () => {
    const salt = runPlayerHoldPartnerDisruption('neon_salt_plain_standard', 17000000, 0, {
      intervention: { side: 0, tactic: 'combine', minTick: 20 },
      holdDuration: 120,
      postReleaseTicks: 80,
      searchLimit: 200,
    });
    expect(salt.eligible).toBe(true);
    expect(salt.playerCommandViolated).toBe(false);
    // tactics.ts:374 checks !s.groups[a.partner].lock for paired teams, so active paired-cover reliance on a locked partner is 0
    expect(salt.activeStaleRelianceTicks).toBe(0);
    expect(salt.freshLegs).toEqual([]);

    // Odd group size (3 units on Relay) under forced combine leaves 1 unpartnered unit
    const relay = runPairingBaseline('neon_lantern_relay', 17000000, 0, {
      maxTicks: 220,
      intervention: { side: 0, tactic: 'combine', minTick: 20 },
    });
    expect(relay.interventionApplied).toBe(true);
    expect(relay.oddSlotUnpartneredCount).toBeGreaterThan(0);
  });

  it('catches all deliberately injected broken-trace partner and lock defects', () => {
    const broken: PairingTraceEntry[] = [
      {
        tick: 10,
        unitId: 'a',
        unitArmy: 0,
        unitRole: 'guard',
        unitDrill: 'flexible',
        unitOwnerSlot: null,
        unitLock: 'hold',
        unitIntent: 'join',
        unitReason: 'Advance',
        task: 'secure',
        method: 'push',
        partnerId: null,
        partnerArmy: null,
        partnerAlive: false,
        partnerRouting: false,
        partnerLock: null,
        partnerRecovering: false,
        partnerOwnerSlot: null,
        partnerDefects: [],
        activeReliance: 'none',
        withinFormationPairedActive: false,
      },
      {
        tick: 20,
        unitId: 'b',
        unitArmy: 0,
        unitRole: 'relay',
        unitDrill: 'flexible',
        unitOwnerSlot: 0,
        unitLock: null,
        unitIntent: 'join',
        unitReason: 'Keep a working gap behind A',
        task: 'support',
        method: 'cover',
        partnerId: 'a',
        partnerArmy: 0,
        partnerAlive: true,
        partnerRouting: false,
        partnerLock: 'hold',
        partnerRecovering: false,
        partnerOwnerSlot: null,
        partnerDefects: ['locked'],
        activeReliance: 'support-gap',
        withinFormationPairedActive: false,
      },
      {
        tick: 30,
        unitId: 'c',
        unitArmy: 0,
        unitRole: 'team',
        unitDrill: 'pairs',
        unitOwnerSlot: 0,
        unitLock: null,
        unitIntent: 'rotate',
        unitReason: 'Cover the other team’s advance',
        task: 'secure',
        method: 'paired',
        partnerId: 'c',
        partnerArmy: 0,
        partnerAlive: true,
        partnerRouting: false,
        partnerLock: null,
        partnerRecovering: false,
        partnerOwnerSlot: 0,
        partnerDefects: [],
        activeReliance: 'paired-cover',
        withinFormationPairedActive: true,
      },
      {
        tick: 40,
        unitId: 'd',
        unitArmy: 0,
        unitRole: 'warden',
        unitDrill: 'flexible',
        unitOwnerSlot: 0,
        unitLock: null,
        unitIntent: 'join',
        unitReason: 'Approach the open side of the linked group',
        task: 'wing',
        method: 'sweep',
        partnerId: 'e_enemy',
        partnerArmy: 1,
        partnerAlive: false,
        partnerRouting: false,
        partnerLock: null,
        partnerRecovering: false,
        partnerOwnerSlot: null,
        partnerDefects: ['dead'],
        activeReliance: 'wing-offset',
        withinFormationPairedActive: false,
      },
    ];
    const codes = new Set(auditPairingTrace(broken).map((f) => f.code));
    expect(codes.has('PLAYER_LOCK_VIOLATED')).toBe(true);
    expect(codes.has('ACTIVE_RELIANCE_ON_LOCKED_PARTNER')).toBe(true);
    expect(codes.has('SELF_PARTNER_LINK')).toBe(true);
    expect(codes.has('CROSS_SIDE_PARTNER_LINK')).toBe(true);
    expect(codes.has('ACTIVE_RELIANCE_ON_DEAD_OR_ROUTING_PARTNER')).toBe(true);
  });
});
