import { describe, it, expect } from 'vitest';
import { createMission, SCENARIO_PRESETS, supplyLines } from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
import {
  EffectsAndBanners,
  createStandardClothGeometry,
  createStandardTexture,
  resolveStandardSpec,
  resolveObjectiveFlagPalette,
} from '../packages/renderer/src/index';
import { MissionView } from '../packages/renderer/src/MissionView';

describe('FieldStandardsKit (V3 readable field standards & objective guidon)', () => {
  it('generates distinct cloth silhouettes for Side 0 (swallowtail) vs Side 1 (shield_point)', () => {
    const sw = createStandardClothGeometry('swallowtail');
    const sp = createStandardClothGeometry('shield_point');

    const swPos = sw.attributes.position;
    const spPos = sp.attributes.position;
    expect(swPos.count).toBe(spPos.count);

    // At the bottom center (x ≈ 0), swallowtail is notched UPWARD while shield_point extends DOWNWARD
    let swCenterMinY = Infinity;
    let spCenterMinY = Infinity;
    for (let i = 0; i < swPos.count; i++) {
      if (Math.abs(swPos.getX(i)) < 0.05) swCenterMinY = Math.min(swCenterMinY, swPos.getY(i));
      if (Math.abs(spPos.getX(i)) < 0.05) spCenterMinY = Math.min(spCenterMinY, spPos.getY(i));
    }
    expect(swCenterMinY).toBeGreaterThan(spCenterMinY + 0.5);

    sw.dispose();
    sp.dispose();
  });

  it('produces 3 distinct, deterministic heraldic textures per side (6 total)', () => {
    const side0 = ['side0_chevron', 'side0_cross_pattee', 'side0_bars_lozenge'] as const;
    const side1 = ['side1_saltire', 'side1_pale_annulet', 'side1_bend_lozenges'] as const;

    const tex0 = side0.map((p) => createStandardTexture('#9b1b1b', '#f2d06b', p));
    const tex1 = side1.map((p) => createStandardTexture('#1e3a8a', '#e2e8f0', p));

    // Deterministic repeatability
    const check = createStandardTexture('#9b1b1b', '#f2d06b', 'side0_chevron');
    expect(check.image.data).toEqual(tex0[0].image.data);
    check.dispose();

    // All 3 designs within each side differ substantially in pixel content
    const diffPixels = (a: Uint8Array, b: Uint8Array) => {
      let n = 0;
      for (let i = 0; i < a.length; i += 4) {
        if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 40) n++;
      }
      return n;
    };

    for (const group of [tex0, tex1]) {
      for (let i = 0; i < group.length; i++) {
        for (let j = i + 1; j < group.length; j++) {
          const changed = diffPixels(
            group[i].image.data as Uint8Array,
            group[j].image.data as Uint8Array,
          );
          expect(changed).toBeGreaterThan(1500);
        }
      }
    }

    for (const t of [...tex0, ...tex1]) t.dispose();
  });

  it('assigns all 3 variants per side in Grand Siege, preserves hide/show, morale bars, and V2.1 fallback', () => {
    const grand = createMission('grand');
    const sim = new BattleSimulation(grand, false);
    const fx = new EffectsAndBanners();
    fx.rebuildForScenario(sim, grand);

    expect(fx.banners.length).toBe(sim.formations.length);
    const side0Names = new Set<string>();
    const side1Names = new Set<string>();
    for (const b of fx.banners) {
      const f = sim.formations[b.formationIndex];
      const spec = resolveStandardSpec(f.armyId, f.id, b.formationIndex);
      expect(b.cloth.name).toBe(`standard_${spec.cut}_${spec.pattern}`);
      expect(b.moraleBar).toBeDefined();
      if (f.armyId === 0) side0Names.add(b.cloth.name);
      else side1Names.add(b.cloth.name);
    }
    expect(side0Names.size).toBe(3);
    expect(side1Names.size).toBe(3);

    // Verify hide / show control
    fx.setBannersVisible(false);
    fx.update(0.016, 1.0, sim, 1.0, -1, undefined, 0);
    expect(fx.banners.every((b) => !b.group.visible)).toBe(true);

    fx.setBannersVisible(true);
    fx.update(0.016, 2.0, sim, 1.0, -1, undefined, 0);
    expect(fx.banners.some((b) => b.group.visible)).toBe(true);

    // Repeated rebuilds dispose cleanly without accumulating banners
    fx.rebuildForScenario(sim, grand);
    expect(fx.banners.length).toBe(sim.formations.length);

    // V2.1 scenario (no mission) preserves fallback without V3 standard names
    const v2Scenario = SCENARIO_PRESETS[0];
    const v2Sim = new BattleSimulation(v2Scenario, false);
    fx.rebuildForScenario(v2Sim, v2Scenario);
    expect(fx.banners.every((b) => !b.cloth.name.startsWith('standard_'))).toBe(true);

    fx.dispose();
  });

  it('renders objective flag distinctly from group standards across unclaimed and both team control states', () => {
    const scenario = createMission('ridge');
    const sim = new BattleSimulation(scenario, false);
    const view = new MissionView(sim);
    const zones = sim.mission!.current.score.zones;
    expect(zones.length).toBeGreaterThanOrEqual(1);

    // Unclaimed state (-1)
    zones[0].leader = -1;
    view.update(sim, 1, 20);
    expect(view.flag.count).toBe(zones.length * 3);
    expect(view.flagDetail.count).toBe(zones.length * 5);

    const armyCols = scenario.armies.map((a) => ({ primary: a.primaryColor }));
    expect(armyCols.length).toBe(2);

    const unclaimed = resolveObjectiveFlagPalette(-1, (view as any).colors);
    const side0 = resolveObjectiveFlagPalette(0, (view as any).colors);
    const side1 = resolveObjectiveFlagPalette(1, (view as any).colors);
    expect(unclaimed.clothColor).toBe(0xffcf68);
    expect(side0.clothColor).not.toBe(side1.clothColor);
    expect(unclaimed.trimColor).not.toBe(side0.trimColor);

    // Switch of control: -1 -> 0 -> 1
    zones[0].leader = 0;
    sim.step();
    view.update(sim, 1, 20);
    expect(view.flag.count).toBe(zones.length * 3);
    expect(view.flagDetail.count).toBe(zones.length * 5);

    zones[0].leader = 1;
    sim.step();
    view.update(sim, 1, 20);
    expect(view.flag.count).toBe(zones.length * 3);
    expect(view.flagDetail.count).toBe(zones.length * 5);

    view.dispose();
  });

  it('allocates every matrix and color for all five Supply Lines flags', () => {
    const sim = new BattleSimulation(supplyLines(), false);
    const view = new MissionView(sim);
    const zones = sim.mission!.current.score.zones;
    expect(zones).toHaveLength(5);
    for (const [mesh, pieces] of [[view.flag, 3], [view.flagDetail, 5]] as const) {
      expect(mesh.count).toBe(zones.length * pieces);
      expect(mesh.instanceMatrix.count).toBeGreaterThanOrEqual(mesh.count);
      expect(mesh.instanceColor!.count).toBeGreaterThanOrEqual(mesh.count);
    }
    view.dispose();
  });
});
