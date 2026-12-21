import { describe, expect, it } from 'vitest';
import { BattleSimulation } from '@battlelab/simulation-core';
import { enableEmptyQuiverClear } from '../packages/simulation-core/src/v3/emptyQuiverClear.js';
import { startConfig } from '../tools/profiles/archer-battles.js';
import {
  ArcherOrderTracker,
  isFootArcherGroup,
  mapOrder,
  readArcherOrderFacts,
  sectorName,
  unitCommand,
} from '../apps/web/src/command/commandTree.js';

describe('Archer commander order vs actual execution display (Issue #144)', () => {
  it(
    'separates ordered advance from sideways movement, empty quiver, and objective presence on Ridge 18100000 side0_4',
    async () => {
      const ridge = startConfig({
        map: 'v3_contested_ridge',
        seed: 18100000,
        generals: ['disciplined-v1', 'balanced-v1'],
      });
      const sim = new BattleSimulation(structuredClone(ridge), false);
      const simRef = new BattleSimulation(structuredClone(ridge), false);
      enableEmptyQuiverClear(sim);
      enableEmptyQuiverClear(simRef);
      const ord = new BattleSimulation(structuredClone(ridge), false);

      const tracker = new ArcherOrderTracker();
      const ordTracker = new ArcherOrderTracker();
      const idx = sim.formations.findIndex((f) => f.id === 'side0_4');
      expect(idx).toBeGreaterThanOrEqual(0);
      const meleeIdx = sim.formations.findIndex(
        (f) => f.armyId === 0 && !isFootArcherGroup(sim, f.index),
      );
      expect(meleeIdx).toBeGreaterThanOrEqual(0);

      let sawForwardAdvance = false;
      const stepAllTo = async (target: number) => {
        while (sim.tick < target) {
          sim.step();
          simRef.step();
          ord.step();
          if (sim.tick < 600) {
            const ordFacts = readArcherOrderFacts(ord, idx, 0, sectorName, ordTracker);
            if (ordFacts?.observedMotion && ordFacts.observedMotion.forwardMeters > 1) {
              sawForwardAdvance = true;
            }
          }
          if (sim.tick >= 5919) {
            readArcherOrderFacts(sim, idx, 0, sectorName, tracker);
            mapOrder(sim, idx, 0, tracker);
            unitCommand(sim, idx, tracker, 0);
          }
          if (sim.tick % 1000 === 0) await new Promise((r) => setTimeout(r, 0));
        }
      };

      await stepAllTo(5919);
      expect(sawForwardAdvance).toBe(true);
      expect(isFootArcherGroup(sim, idx)).toBe(true);
      const f5919 = readArcherOrderFacts(sim, idx, null, sectorName, tracker)!;
      expect(f5919.commanderLabel).toBe('Left commander');
      expect(f5919.orderedTick).toBe(3720);
      expect(f5919.orderedDetail).toContain('Cover');
      expect(f5919.arrowsLeft).toBe(0);
      expect(f5919.inside).toBe(9);
      expect(f5919.alive).toBe(113);

      // Observation limit, non-archer invariance, and player lock boundaries.
      expect(mapOrder(sim, idx, 1)).toBe('');
      expect(unitCommand(sim, idx, tracker, 1)).toBe('');
      expect(readArcherOrderFacts(sim, idx, 1, sectorName)).toBeNull();
      expect(readArcherOrderFacts(sim, meleeIdx, 0, sectorName, tracker)).toBeNull();
      expect(mapOrder(sim, meleeIdx, 0)).not.toContain('Arrows:');

      await stepAllTo(5920);
      // Order switched to Press ahead at 5920 -> tracker resets to this new order tick.
      const f5920 = readArcherOrderFacts(sim, idx, null, sectorName, tracker)!;
      expect(f5920.orderedTick).toBe(5920);
      expect(f5920.orderedSummary).toBe('Ordered to advance');
      expect(f5920.orderedDetail).toBe('Press ahead · tick 5920');
      expect(f5920.arrowsLeft).toBe(0);
      expect(f5920.insideLabel).toBe('9/113 inside');
      expect(f5920.observedMotion).toBeNull();
      // Single-frame map order at 5920 states intent and facts without claiming a successful push.
      const singleMap = mapOrder(sim, idx, 0);
      expect(singleMap).toContain('Ordered to advance');
      expect(singleMap).toContain('Left · Press ahead · tick 5920');
      expect(singleMap).toContain('Arrows: 0');
      expect(singleMap).toContain('Inside: 9/113');
      expect(singleMap).toContain('Phase: advance');
      expect(singleMap).not.toContain('sideways');
      expect(singleMap).not.toMatch(/Now 9 on the objective/);

      // Partial formation inside while advancing keeps both facts visible.
      await stepAllTo(5983);
      const f5983 = readArcherOrderFacts(sim, idx, null, sectorName, tracker)!;
      expect(f5983.insideLabel).toBe('30/113 inside');
      expect(f5983.phaseLabel).toBe('Phase: advance');
      expect(f5983.observedMotion).not.toBeNull();
      expect(f5983.observedMotion!.fromTick).toBe(5920);
      expect(f5983.observedMotion!.toTick).toBe(5983);
      expect(f5983.observedMotion!.lateralMeters).toBeCloseTo(6.93, 1);
      expect(Math.abs(f5983.observedMotion!.forwardMeters)).toBeLessThan(0.05);
      expect(f5983.observedMotion!.label).toBe('Ticks 5920–5983: 6.9 m sideways, 0.0 m forward');
      const trackedInspector = unitCommand(sim, idx, tracker, 0);
      expect(trackedInspector).toContain('Ticks 5920–5983: 6.9 m sideways, 0.0 m forward');
      // Never invent an unrecorded simulation clamp reason.
      expect(trackedInspector.toLowerCase()).not.toContain('empty-quiver rule');

      await stepAllTo(6149);
      const f6149 = readArcherOrderFacts(sim, idx, null, sectorName, tracker)!;
      expect(f6149.insideLabel).toBe('21/113 inside');
      expect(f6149.arrowsLeft).toBe(0);

      // Ordinary Ridge run reports its own Cover order and inside counts honestly.
      const ordFacts = readArcherOrderFacts(ord, idx, null, sectorName)!;
      expect(ordFacts.orderedTick).toBe(3720);
      expect(ordFacts.orderedDetail).toContain('Cover');
      expect(ordFacts.insideLabel).toBe('16/113 inside');
      expect(ordFacts.observedMotion).toBeNull();

      // UI on/off parity through the entire disputed window.
      expect(sim.getStateDigest()).toBe(simRef.getStateDigest());

      // Backward rewind clears observed motion immediately; player lock suspends commander order.
      const freshTracker = new ArcherOrderTracker();
      freshTracker.observe(sim, idx);
      const lockedSnap = sim.captureSnapshot();
      const lockedSim = new BattleSimulation(structuredClone(ridge), false);
      lockedSim.resumeMission(lockedSnap);
      lockedSim.mission!.current.groups[idx].lock = 'hold';
      const lockedFacts = readArcherOrderFacts(lockedSim, idx, 0, sectorName, freshTracker)!;
      expect(lockedFacts.locked).toBe(true);
      expect(lockedFacts.orderedSummary).toBe('Commander orders suspended');
      expect(mapOrder(lockedSim, idx, 0)).toContain('Player control · hold');
      expect(unitCommand(lockedSim, idx, freshTracker, 0)).toContain('Commander orders suspended');

      const earlierSim = new BattleSimulation(structuredClone(ridge), false);
      while (earlierSim.tick < 40) earlierSim.step();
      expect(readArcherOrderFacts(earlierSim, idx, 0, sectorName, tracker)!.observedMotion).toBeNull();
    },
    180000,
  );

  it(
    'keeps waiting visible on Mixed Crossing 18210000 side0_5, never implies movement from target changes, and preserves end-state digest',
    async () => {
      const crossing = startConfig({
        map: 'v3_mixed_crossing',
        seed: 18210000,
        generals: ['economical-v1', 'daring-v1'],
      });
      const prot = new BattleSimulation(structuredClone(crossing), false);
      enableEmptyQuiverClear(prot);
      const ord = new BattleSimulation(structuredClone(crossing), false);
      const idx = prot.formations.findIndex((f) => f.id === 'side0_5');
      const uiTracker = new ArcherOrderTracker();

      while (prot.tick < 4675) {
        prot.step();
        ord.step();
        if (prot.tick % 1000 === 0) await new Promise((r) => setTimeout(r, 0));
      }
      const pFacts = readArcherOrderFacts(prot, idx, null, sectorName)!;
      const oFacts = readArcherOrderFacts(ord, idx, null, sectorName)!;
      expect(pFacts.phaseLabel).toBe('Waiting for space');
      expect(oFacts.phaseLabel).toBe('Waiting for space');
      expect(pFacts.insideLabel).toBe('69/69 inside');
      expect(oFacts.insideLabel).toBe('69/69 inside');
      expect(pFacts.legDestination!.z).not.toBe(oFacts.legDestination!.z);

      // Even when a target leg changes while the group center stays stationary, tracker never reports movement.
      const synthTracker = new ArcherOrderTracker();
      synthTracker.observe(prot, idx);
      const savedTick = (prot as unknown as { tick: number }).tick;
      const savedLegZ = prot.mission!.current.groups[idx].field!.leg!.z;
      (prot as unknown as { tick: number }).tick = savedTick + 1;
      prot.mission!.current.groups[idx].field!.leg!.z = savedLegZ - 12;
      const motionless = synthTracker.observe(prot, idx)!;
      expect(motionless.totalMeters).toBe(0);
      expect(motionless.targetChanged).toBe(true);
      expect(motionless.label).toContain('target shifted, center unchanged');
      expect(motionless.label).not.toContain('m forward');
      expect(motionless.label).not.toContain('m sideways');
      // Restore mutated probe fields cleanly.
      (prot as unknown as { tick: number }).tick = savedTick;
      prot.mission!.current.groups[idx].field!.leg!.z = savedLegZ;

      // Run both full Crossing games (with UI helpers active on prot) to confirm identical final digest.
      while (prot.winnerArmyId < 0) {
        prot.step();
        readArcherOrderFacts(prot, idx, 0, sectorName, uiTracker);
        mapOrder(prot, idx, 0, uiTracker);
        if (prot.tick % 1000 === 0) await new Promise((r) => setTimeout(r, 0));
      }
      while (ord.winnerArmyId < 0) {
        ord.step();
        if (ord.tick % 1000 === 0) await new Promise((r) => setTimeout(r, 0));
      }
      expect(prot.getStateDigest()).toBe('0393fbe4af39b1d8');
      expect(ord.getStateDigest()).toBe('0393fbe4af39b1d8');
    },
    180000,
  );
});
