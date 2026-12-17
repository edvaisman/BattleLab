import { BattleSimulation } from '@battlelab/simulation-core';
import { loadGame } from '../apps/web/src/battleSetup.js';
import { inspectUnitCapabilities } from '../tools/neon-chain-roles/capabilities.js';
import { describe, expect, it } from 'vitest';
import {
  assertCompatibleCommanderJob,
  IncompatibleJobError,
  inventoryBoardRoles,
  runPairedCapabilityTrials,
} from '../tools/neon-chain-roles/study.js';

describe('PR #116: unit capability model and paired physical-action trials', () => {
  it('inventories all expected unit roles across Ridge, District, Salt Plain, and Relay (fixed-forty)', () => {
    const inv = inventoryBoardRoles(15_800_000);
    const byId = new Map(inv.map((b) => [b.boardId, b]));
    expect(byId.get('v3_ridge')!.sides[0].roleCounts).toEqual({ guard: 6, relay: 6, warden: 6 });
    expect(byId.get('v3_ridge')!.sides[1].roleCounts).toEqual({ guard: 10 });
    expect(byId.get('v3_ridge')!.sides[1].drillCounts).toEqual({ close: 10 });
    expect(byId.get('v3_district')!.sides[0].roleCounts).toEqual({ team: 20 });
    expect(byId.get('v3_district')!.sides[0].capabilityCounts['transport-push']).toBe(20);
    expect(byId.get('neon_salt_plain_standard')!.sides[0].roleCounts).toEqual({ team: 4 });
    expect(byId.get('v3_relay')!.sides[0].roleCounts).toEqual({ outrider: 2, warden: 1 });
    expect(byId.get('v3_relay')!.sides[1].roleCounts).toEqual({ team: 4 });
  });

  it('verifies all 5 paired capability trials and incompatible-job rejection on 15800000 both seats', () => {
    for (const side of [0, 1] as const) {
      const trials = runPairedCapabilityTrials(15_800_000, side);
      expect(trials.length).toBe(5);
      const byName = new Map(trials.map((t) => [t.trial, t]));

      const equip = byName.get('equipment-change-fixed-drill')!;
      expect(equip.removedJobs).toContain('volley-support');
      expect(equip.addedJobs).toContain('hold-shield');
      expect(equip.incompatibleJobRejected?.job).toBe('volley-support');
      expect(equip.firstPhysicalDiff).not.toBeNull();

      const drill = byName.get('drill-change-fixed-equipment')!;
      expect(drill.removedJobs).toContain('tight-line');
      expect(drill.incompatibleJobRejected?.job).toBe('tight-line');
      expect(drill.firstPhysicalDiff).not.toBeNull();

      const stock = byName.get('exhausted-stock')!;
      expect(stock.removedJobs).toContain('volley-support');
      expect(stock.incompatibleJobRejected?.job).toBe('volley-support');
      expect(stock.firstPhysicalDiff).not.toBeNull();

      const stam = byName.get('spent-stamina')!;
      expect(stam.removedJobs).toContain('sprint-advance');
      expect(stam.incompatibleJobRejected?.job).toBe('sprint-advance');
      expect(stam.firstPhysicalDiff).not.toBeNull();

      const neg = byName.get('name-only-negative-control')!;
      expect(neg.removedJobs).toEqual([]);
      expect(neg.addedJobs).toEqual([]);
      expect(neg.firstPhysicalDiff).toBeNull();
      expect(neg.finalDigestsEqual).toBe(true);
    }
  });

  it('drops mounted jobs after dismount even if the formation keeps its original rider profile', () => {
    const w = new BattleSimulation(loadGame('v3_relay')!, false);
    const read = () => inspectUnitCapabilities(w, 0);
    const rider = read().find((c) => c.canMountedSkirmish)!;
    expect(rider.rider).toBe(true);
    const g = w.mission!.current.groups[w.formations.find((f) => f.id === rider.id)!.index];
    g.riding = false;
    expect(g.profile.rider).toBe(true);
    expect(read().find((c) => c.id === rider.id)).toMatchObject({
      rider: false,
      canMountedSkirmish: false,
      canShockCharge: false,
    });
  });

  it('throws IncompatibleJobError when a dead unit is assigned any job', () => {
    expect(() =>
      assertCompatibleCommanderJob(
        {
          id: 'dead_1',
          side: 0,
          role: 'guard',
          drill: 'close',
          rider: false,
          panel: true,
          block: 0.45,
          volley: 'none',
          stockPerPerson: 0,
          stockRemaining: 0,
          reach: 1.95,
          close: 1.95,
          momentum: 1.65,
          crew: false,
          avgStamina: 0,
          aliveCount: 0,
          canBraceShield: false,
          canTightPhalanx: false,
          canVolley: false,
          canMountedSkirmish: false,
          canShockCharge: false,
          canSupportCrew: false,
          canSprintEngage: false,
          availableJobs: [],
        },
        'hold-ground',
      ),
    ).toThrow(IncompatibleJobError);
  });
});
