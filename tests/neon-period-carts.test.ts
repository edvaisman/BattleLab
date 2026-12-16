import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import type * as ThreeNS from 'three';
const THREE: typeof ThreeNS = createRequire(new URL('../packages/renderer/package.json', import.meta.url))('three');
import { createMission } from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
import { MissionView } from '../packages/renderer/src/MissionView.js';
import { CART_FOOTPRINT, computeWheelSpin } from '../packages/renderer/src/DistrictCartKit.js';
import { PeriodCartKit, selectTransportStyle } from '../packages/renderer/src/PeriodCartKit.js';

describe('Period relay/freight cart kit (Issue #32 Delivery 2)', () => {
  it('selects shuttle vs period cart purely from public faction/unit metadata (never scenario name)', () => {
    expect(selectTransportStyle('lumen_club', 'han_archers')).toBe('shuttle');
    expect(selectTransportStyle('cobalt_club', 'han_archers')).toBe('shuttle');
    expect(selectTransportStyle('custom_faction', 'modern_light_infantry')).toBe('shuttle');
    expect(selectTransportStyle('han', 'han_archers')).toBe('period');
    expect(selectTransportStyle('rome', 'sword_cohort')).toBe('period');
    expect(selectTransportStyle('egypt', 'egyptian_infantry')).toBe('period');

    // Junction mission uses historical units -> allocates periodCartKit, not DistrictCartKit
    const junctionSim = new BattleSimulation(createMission('junction'), false);
    const digestBefore = junctionSim.getStateDigest();
    const junctionView = new MissionView(junctionSim);
    expect(junctionView.platforms).toBeGreaterThan(0);
    expect(junctionView.periodCartKit).toBeDefined();
    expect(junctionView.cartKit).toBeUndefined();
    expect(junctionView.periodCartKit!.body.count).toBe(junctionView.platforms);
    expect(junctionView.periodCartKit!.tilt.count).toBe(junctionView.platforms);
    expect(junctionView.periodCartKit!.wheels.count).toBe(junctionView.platforms * 4);
    expect(junctionView.periodCartKit!.activeDrawCalls).toBeLessThanOrEqual(5);
    expect(junctionView.group.children.length).toBe(6);
    expect(junctionSim.getStateDigest()).toBe(digestBefore);
    junctionView.dispose();

    // District mission uses modern club/pulse units -> allocates DistrictCartKit, not PeriodCartKit
    const districtSim = new BattleSimulation(createMission('district', { district: 'village' }), false);
    const districtView = new MissionView(districtSim);
    expect(districtView.cartKit).toBeDefined();
    expect(districtView.periodCartKit).toBeUndefined();
    districtView.dispose();
  });

  it('supports gate with bridge=1 using period carts when crewed platforms are present', () => {
    const sim = new BattleSimulation(createMission('gate', { bridge: true }), false);
    const view = new MissionView(sim);
    if (view.platforms > 0) {
      expect(view.periodCartKit).toBeDefined();
      expect(view.cartKit).toBeUndefined();
      expect(view.periodCartKit!.body.count).toBe(view.platforms);
    } else {
      expect(view.periodCartKit).toBeUndefined();
    }
    expect(view.group.children.length).toBe(6);
    view.dispose();
  });

  it('keeps period wagon geometry strictly inside the existing transport footprint', () => {
    const kit = new PeriodCartKit(1);
    const meshes = [kit.body, kit.tilt, kit.trimStatus, kit.passengers];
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

  it('distinguishes staffed, unstaffed, ready, cooldown, empty, and carrying states and renders passengers once', () => {
    const sim = new BattleSimulation(createMission('junction'), false);
    const view = new MissionView(sim);
    const crews = sim.mission!.current.groups.flatMap((g) => g.crews);
    expect(crews.length).toBeGreaterThanOrEqual(3);

    crews[0].active = 2;
    crews[0].ready = 20;
    crews[0].availableAt = 0;
    crews[0].passenger = 0;

    crews[1].active = 2;
    crews[1].ready = 5;
    crews[1].availableAt = 999;
    crews[1].passenger = -1;

    crews[2].active = 0;
    crews[2].ready = 0;
    crews[2].availableAt = 0;
    crews[2].passenger = -1;

    for (let i = 3; i < crews.length; i++) crews[i].passenger = -1;

    sim.tick = 10;
    view.update(sim, 1, 20);

    const kit = view.periodCartKit!;
    expect(kit.passengers.count).toBe(1);
    expect(kit.body.count).toBe(crews.length);

    const c0 = new THREE.Color();
    const c1 = new THREE.Color();
    const c2 = new THREE.Color();
    kit.trimStatus.getColorAt(0, c0);
    kit.trimStatus.getColorAt(1, c1);
    kit.trimStatus.getColorAt(2, c2);
    expect(c0.getHex()).not.toBe(c1.getHex());
    expect(c1.getHex()).not.toBe(c2.getHex());
    expect(c0.getHex()).not.toBe(c2.getHex());

    const tilt0 = new THREE.Color();
    const tilt2 = new THREE.Color();
    kit.tilt.getColorAt(0, tilt0);
    kit.tilt.getColorAt(2, tilt2);
    expect(tilt0.getHex()).not.toBe(tilt2.getHex());

    view.dispose();
  });

  it('derives wheel spin purely from pose (zero travel when still/paused, exact restore on seek) and supports fallback', () => {
    const sim = new BattleSimulation(createMission('junction'), false);
    const view = new MissionView(sim);
    const kit = view.periodCartKit!;
    const mStart = new THREE.Matrix4();
    kit.wheels.getMatrixAt(0, mStart);

    view.update(sim, 1, 20);
    const mPaused = new THREE.Matrix4();
    kit.wheels.getMatrixAt(0, mPaused);
    expect(mPaused.elements).toEqual(mStart.elements);

    const crew0 = sim.mission!.current.groups.find((g) => g.crews.length > 0)!.crews[0];
    const origX = crew0.x;
    const origZ = crew0.z;
    expect(computeWheelSpin(origX, origZ, crew0.angle)).toBe(computeWheelSpin(origX, origZ, crew0.angle));
    crew0.x += 2.2 * Math.sin(crew0.angle);
    crew0.z += 2.2 * Math.cos(crew0.angle);
    sim.tick = 1;
    view.update(sim, 1, 20);
    const mMoved = new THREE.Matrix4();
    kit.wheels.getMatrixAt(0, mMoved);
    expect(mMoved.elements).not.toEqual(mStart.elements);

    crew0.x = origX;
    crew0.z = origZ;
    sim.tick = 0;
    view.update(sim, 1, 20);
    const mRestored = new THREE.Matrix4();
    kit.wheels.getMatrixAt(0, mRestored);
    expect(mRestored.elements).toEqual(mStart.elements);

    view.setTransportFallback(true);
    expect((view.transports.material as ThreeNS.Material).visible).toBe(true);
    expect(kit.group.visible).toBe(false);
    view.setTransportFallback(false);
    expect((view.transports.material as ThreeNS.Material).visible).toBe(false);
    expect(kit.group.visible).toBe(true);

    view.dispose();
  });
});
