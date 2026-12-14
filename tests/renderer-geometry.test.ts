import { describe, expect, it } from 'vitest';
import { UNIT_TYPE_IDS } from '@battlelab/scenario-schema';
import { buildUnitGeometry } from '@battlelab/renderer';

describe('Procedural 3D Unit Geometries', () => {
  it('builds valid non-empty articulated geometries with GPU shader attributes for every unit type', () => {
    for (const ut of UNIT_TYPE_IDS) {
      const geo = buildUnitGeometry(ut);
      const pos = geo.getAttribute('position');
      const norm = geo.getAttribute('normal');
      const col = geo.getAttribute('color');
      const partId = geo.getAttribute('aPartId');
      const tintMask = geo.getAttribute('aTintMask');

      expect(pos.count, `Unit ${ut} should have vertices`).toBeGreaterThan(36);
      expect(norm.count).toBe(pos.count);
      expect(col.count).toBe(pos.count);
      expect(partId.count).toBe(pos.count);
      expect(tintMask.count).toBe(pos.count);

      for (let i = 0; i < pos.count; i++) {
        expect(Number.isFinite(pos.getX(i))).toBe(true);
        expect(Number.isFinite(pos.getY(i))).toBe(true);
        expect(Number.isFinite(pos.getZ(i))).toBe(true);
      }
      geo.dispose();
    }
  });
});
