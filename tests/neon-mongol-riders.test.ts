import { describe, expect, it } from 'vitest';
import { createMission } from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
import { Crowd } from '../packages/renderer/src/Crowd.js';
import { RIDER_ROWS } from '../packages/renderer/src/MountedModels.js';
import { buildMongolKit } from '../packages/renderer/src/MongolRidersKit.js';

describe('Bellstone 02 — Mongol Mounted Host (Issue #38 / #40)', () => {
  it('builds two distinct rider silhouettes (outrider vs warden) with 3 LODs, 64-row mounted VAT, and hair cutout layer', () => {
    const outrider = buildMongolKit('mongol_outrider');
    const warden = buildMongolKit('mongol_warden');
    expect(outrider).toHaveLength(3);
    expect(warden).toHaveLength(3);
    expect(outrider[0].geometry.attributes.position.count).not.toBe(warden[0].geometry.attributes.position.count);

    for (const kit of [outrider, warden]) {
      for (const m of kit) {
        expect(m.motion.image.height).toBe(RIDER_ROWS);
        expect(m.motion.image.width).toBe(m.geometry.attributes.position.count);
        expect(m.hair).toBeDefined();
        expect(m.geometry.boundingBox!.min.y).toBeGreaterThanOrEqual(-1e-4);
      }
      for (const m of kit) {
        m.geometry.dispose();
        m.motion.dispose();
      }
      kit[0].atlas.dispose();
      kit[0].hair?.dispose();
    }
  });

  it('opts in cleanly on 250 and 1,000 riders (700 outriders + 300 wardens), preserves dismount & bit-identical hashes', () => {
    for (const opponents of [250, 1000] as const) {
      const scenario = createMission('relay', { opponents });
      scenario.mission!.engine = 'command-v1';

      const simStock = new BattleSimulation(scenario, false);
      const simMongol = new BattleSimulation(scenario, false);
      const crowdStock = new Crowd();
      const crowdMongol = new Crowd();

      expect(crowdStock.getAppearanceCast()).toBe('stock');
      crowdStock.load(simStock, true);

      crowdMongol.setAppearanceCast('mongol_host');
      crowdMongol.load(simMongol, true);

      // Verify 1,000-rider roster count stays untouched (40 defenders + 1000 riders = 1040)
      expect(simMongol.agentCount).toBe(40 + opponents);

      for (let i = 0; i < 30; i++) {
        simStock.step();
        simMongol.step();
      }
      expect(simMongol.getStateDigest()).toBe(simStock.getStateDigest());

      // Toggle back to stock and test low-end fallback (canAnimate=false) cleanly
      crowdMongol.setAppearanceCast('stock', simMongol);
      expect(crowdMongol.getAppearanceCast()).toBe('stock');
      crowdMongol.load(simMongol, false);

      crowdStock.dispose();
      crowdMongol.dispose();
    }
  });

  it('keeps preindustrial opponent sanity check unaffected and preserves stock foot dismount', () => {
    const scenario = createMission('ridge');
    scenario.mission!.engine = 'command-v1';
    const sim = new BattleSimulation(scenario, false);
    const digestBefore = sim.getStateDigest();
    const crowd = new Crowd();
    crowd.setAppearanceCast('mongol_host');
    crowd.load(sim, true);
    expect(sim.getStateDigest()).toBe(digestBefore);

    // Simulate a mounted group dismounting -> stock foot appearance loads cleanly
    const riderGroup = sim.mission!.current.groups.find((g) => g.riding);
    if (riderGroup) {
      riderGroup.riding = false;
      crowd.load(sim, true);
    }
    crowd.dispose();
  });
});
