import { describe, it, expect } from 'vitest';
import { convoyLive150, supplyLines, type ArmyId } from '@battlelab/scenario-schema';
import {
  BattleSimulation,
  commandPostView,
  deliveredContact,
  digestState,
  type Report,
} from '@battlelab/simulation-core';
import { fairGeneralView } from '../packages/simulation-core/src/v3/generalView.js';
import { createLiveMapProjection, LiveMapController } from '../apps/web/src/livemap/LiveMapController.js';
import { headquartersText } from '../apps/web/src/livemap/headquarters.js';

function at(side: ArmyId, large = false) {
  const w = new BattleSimulation(large ? supplyLines(67110000) : convoyLive150(80000000), false);
  while (w.tick < 25) w.step();
  const s = w.mission!.current;
  const friendly =
    w.formations.find((f) => f.armyId === side && !!s.groups[f.index].field?.order.issuer) ??
    w.formations.find((f) => f.armyId === side)!;
  const other = w.formations.find((f) => f.armyId !== side)!;
  const sample: Report = {
    tick: 3,
    received: 23,
    source: friendly.index,
    post: 0,
    army: side,
    x: 15,
    z: 4,
    front: { facing: 1, span: 7, x: 2, z: 8, engaged: true },
  };
  s.reports[side] = null;
  return { w, s, friendly, other, sample };
}

for (const side of [0, 1] as const)
  describe('Headquarters map for army ' + side, () => {
    it('admits only the point delivered to the General and ages it from observation time', () => {
      const { w, s, sample, friendly, other } = at(side);
      s.pendingReports[side] = sample;
      expect(deliveredContact(w, side)).toBeNull();
      for (const corrupt of [
        { received: w.tick + 1 },
        { tick: w.tick + 1 },
        { tick: -1 },
        { received: sample.tick - 1 },
        { source: other.index },
        { army: other.armyId },
        { source: 99 },
      ]) {
        s.reports[side] = { ...sample, ...corrupt };
        expect(deliveredContact(w, side)).toBeNull();
      }
      s.reports[side] = sample;
      const atArrival = deliveredContact(w, side)!;
      const general = fairGeneralView(w, side).groups.find((g) => g.relation === 'other')!;
      expect(atArrival).toMatchObject({
        x: general.x,
        z: general.z,
        sourceName: friendly.name,
        observedTick: 3,
        receivedTick: 23,
        ageTicks: 22,
        frontEngaged: true,
      });
      expect(atArrival).not.toHaveProperty('reportedEnemyGroupIndex');
      w.tick = 122;
      const stale = deliveredContact(w, side)!;
      expect(stale.ageTicks).toBe(119);
      expect(stale.uncertaintyRadiusM).toBeGreaterThan(atArrival.uncertaintyRadiusM);
      w.tick++;
      expect(deliveredContact(w, side)).toBeNull();
    });
    it('cannot locate an unreported enemy via markers, the camera, team size, selection, taps or contested shading', () => {
      const { w, s, friendly, other, sample } = at(side, true);
      const h = new LiveMapController();
      h.setViewFootprint({ centerX: other.centroidX, centerZ: other.centroidZ, halfW: 75, halfD: 45 });
      h.syncSelection(other.index, other.index);
      s.reports[side] = sample;
      const filtered = () => [commandPostView(w, side), h.buildSnapshot(w, side, side)];
      const snapshot = h.buildSnapshot(w, side, side);
      expect(snapshot.viewFootprint).toBeNull();
      expect(snapshot.selectedGroupIndex).toBeNull();
      expect(snapshot.followingGroupIndex).toBeNull();
      expect(snapshot.groups.every((g) => g.armyId === side)).toBe(true);
      const before = digestState(filtered()),
        all = digestState(h.buildSnapshot(w));
      other.centroidX = 113;
      other.centroidZ = 32;
      other.aliveCount -= 2;
      other.movement.goalX = -213;
      s.groups[other.index].goalX = -314;
      s.reports[other.armyId] = { ...sample, source: other.index, army: other.armyId, x: -37 };
      s.pendingReports[side] = { ...sample, received: w.tick + 1, x: 219 };
      // The owner can see the flag, not the enemy headcount contesting it.
      s.score.zones[0].inside[0]++;
      s.score.zones[0].inside[1]++;
      expect(digestState(filtered())).toBe(before);
      expect(digestState(h.buildSnapshot(w))).not.toBe(all);
      const v = { width: 500, height: 500, dpr: 1 };
      const proj = createLiveMapProjection(w.terrain.width, w.terrain.depth, v);
      const rival = proj.worldToScreen(other.centroidX, other.centroidZ);
      expect(h.tapAtScreen(w, v, rival.sx, rival.sy, side, 1).hit).toBe(false);
      const own = proj.worldToScreen(friendly.centroidX, friendly.centroidZ);
      expect(h.tapAtScreen(w, v, own.sx, own.sy, side, 1).group?.armyId).toBe(side);
    });
    it('traces an actual issuing commander, removes a player-locked formation and leaves replay state untouched', () => {
      const { w, s, sample, friendly } = at(side);
      s.reports[side] = sample;
      const prior = digestState(w.captureSnapshot());
      const post = commandPostView(w, side);
      const leader = post.slots.find((c) => c.members.includes(friendly.index));
      expect(leader).toBeDefined();
      expect(post.lastReviewTick).toBe(20);
      expect(post.accepted).toBeGreaterThan(0);
      const brief = headquartersText(w, post, friendly.index);
      expect(brief.command).toContain('group');
      expect(brief.intel).toContain(friendly.name);
      expect(brief.intel).toContain('0.15s');
      expect(digestState(w.captureSnapshot())).toBe(prior);
      expect(w.mission!.queue(w, friendly.index, 'hold')).toBe(true);
      w.step();
      expect(commandPostView(w, side).slots.some((c) => c.members.includes(friendly.index))).toBe(false);
    });
  });
