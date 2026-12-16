import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import type * as ThreeNS from 'three';
const THREE: typeof ThreeNS = createRequire(new URL('../packages/renderer/package.json', import.meta.url))('three');
import { createMission } from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
import { MissionView } from '../packages/renderer/src/MissionView.js';
import { CART_FOOTPRINT, computeWheelSpin, DistrictCartKit } from '../packages/renderer/src/DistrictCartKit.js';

describe('District shuttle cart kit (Issue #32 Delivery 1)', () => {
  it('batches 3 (village), 60 (default), and 120 (expanded) carts in O(1) draw calls without changing simulation state', () => {
    const cases: Array<{ label: string; opts?: Parameters<typeof createMission>[1]; expectedPlatforms: number }> = [
      { label: 'village', opts: { district: 'village' }, expectedPlatforms: 3 },
      { label: 'default', opts: undefined, expectedPlatforms: 60 },
      { label: 'expanded', opts: { district: 'expanded' }, expectedPlatforms: 120 },
    ];

    for (const c of cases) {
      const sim = new BattleSimulation(createMission('district', c.opts), false);
      const digestBefore = sim.getStateDigest();
      const view = new MissionView(sim);

      expect(view.platforms).toBe(c.expectedPlatforms);
      expect(view.cartKit).toBeDefined();
      expect(view.cartKit!.chassis.count).toBe(c.expectedPlatforms);
      expect(view.cartKit!.canopy.count).toBe(c.expectedPlatforms);
      expect(view.cartKit!.status.count).toBe(c.expectedPlatforms);
      expect(view.cartKit!.wheels.count).toBe(c.expectedPlatforms * 4);
      expect(view.cartKit!.activeDrawCalls).toBeLessThanOrEqual(5);
      expect(view.group.children.length).toBe(6);
      expect(sim.getStateDigest()).toBe(digestBefore);

      view.dispose();
    }
  });

  it('allocates no cart kit resources on maps without crewed platforms', () => {
    const sim = new BattleSimulation(createMission('court'), false);
    const view = new MissionView(sim);
    expect(view.platforms).toBe(0);
    expect(view.cartKit).toBeUndefined();
    view.dispose();
  });

  it('keeps shuttle geometry strictly inside the existing transport footprint', () => {
    const kit = new DistrictCartKit(1);
    const meshes = [kit.chassis, kit.canopy, kit.status, kit.passengers];
    for (const m of meshes) {
      const box = m.geometry.boundingBox!;
      expect(box).not.toBeNull();
      expect(Math.max(Math.abs(box.min.x), Math.abs(box.max.x))).toBeLessThanOrEqual(CART_FOOTPRINT.maxHalfWidth);
      expect(Math.max(Math.abs(box.min.z), Math.abs(box.max.z))).toBeLessThanOrEqual(CART_FOOTPRINT.maxHalfLength);
      expect(box.max.y).toBeLessThanOrEqual(CART_FOOTPRINT.maxHeight);
      expect(box.min.y).toBeGreaterThanOrEqual(0);
    }
    kit.dispose();
  });

  it('distinguishes staffed, unstaffed, ready, cooldown, empty, and carrying states and renders each passenger exactly once', () => {
    const sim = new BattleSimulation(createMission('district', { district: 'village' }), false);
    const view = new MissionView(sim);
    const crews = sim.mission!.current.groups.flatMap((g) => g.crews);
    expect(crews.length).toBe(3);

    // State 0: staffed + ready + carrying passenger 0
    crews[0].active = 2;
    crews[0].ready = 20;
    crews[0].availableAt = 0;
    crews[0].passenger = 0;

    // State 1: staffed + cooldown + empty seat
    crews[1].active = 2;
    crews[1].ready = 5;
    crews[1].availableAt = 999;
    crews[1].passenger = -1;

    // State 2: unstaffed + empty seat
    crews[2].active = 0;
    crews[2].ready = 0;
    crews[2].availableAt = 0;
    crews[2].passenger = -1;

    sim.tick = 10;
    view.update(sim, 1, 20);

    const kit = view.cartKit!;
    expect(kit.passengers.count).toBe(1); // passenger appears exactly once
    expect(kit.chassis.count).toBe(3);

    const c0 = new THREE.Color();
    const c1 = new THREE.Color();
    const c2 = new THREE.Color();
    kit.status.getColorAt(0, c0);
    kit.status.getColorAt(1, c1);
    kit.status.getColorAt(2, c2);
    // All three status colors must be distinct (ready vs cooldown vs unstaffed)
    expect(c0.getHex()).not.toBe(c1.getHex());
    expect(c1.getHex()).not.toBe(c2.getHex());
    expect(c0.getHex()).not.toBe(c2.getHex());

    // Unstaffed chassis is desaturated grey while staffed chassis uses team paint
    const body0 = new THREE.Color();
    const body2 = new THREE.Color();
    kit.chassis.getColorAt(0, body0);
    kit.chassis.getColorAt(2, body2);
    expect(body0.getHex()).not.toBe(body2.getHex());

    view.dispose();
  });

  it('derives wheel spin purely from pose (zero travel when still/paused, exact restore on seek) and supports fallback', () => {
    const spinA = computeWheelSpin(10, 20, 0);
    const spinStill = computeWheelSpin(10, 20, 0);
    const spinMoved = computeWheelSpin(10, 21.5, 0);
    expect(spinA).toBe(spinStill);
    expect(spinMoved).not.toBe(spinA);

    const sim = new BattleSimulation(createMission('district', { district: 'village' }), false);
    const view = new MissionView(sim);
    const kit = view.cartKit!;
    const mStart = new THREE.Matrix4();
    kit.wheels.getMatrixAt(0, mStart);

    // Updating again at the same tick/pose produces zero wheel movement
    view.update(sim, 1, 20);
    const mPaused = new THREE.Matrix4();
    kit.wheels.getMatrixAt(0, mPaused);
    expect(mPaused.elements).toEqual(mStart.elements);

    // Move cart forward then seek back to original pose -> exact restoration
    const crew0 = sim.mission!.current.groups.find((g) => g.crews.length > 0)!.crews[0];
    const origX = crew0.x;
    const origZ = crew0.z;
    crew0.x += 2.0 * Math.sin(crew0.angle);
    crew0.z += 2.0 * Math.cos(crew0.angle);
    sim.tick = 1;
    view.update(sim, 1, 20);
    const mMoved = new THREE.Matrix4();
    kit.wheels.getMatrixAt(0, mMoved);
    expect(mMoved.elements).not.toEqual(mStart.elements);

    // Seek back
    crew0.x = origX;
    crew0.z = origZ;
    sim.tick = 0;
    view.update(sim, 1, 20);
    const mRestored = new THREE.Matrix4();
    kit.wheels.getMatrixAt(0, mRestored);
    expect(mRestored.elements).toEqual(mStart.elements);

    // Fallback toggle restores built-in box mesh cleanly
    view.setTransportFallback(true);
    expect((view.transports.material as ThreeNS.Material).visible).toBe(true);
    expect(kit.group.visible).toBe(false);
    view.setTransportFallback(false);
    expect((view.transports.material as ThreeNS.Material).visible).toBe(false);
    expect(kit.group.visible).toBe(true);

    view.dispose();
  });
});
