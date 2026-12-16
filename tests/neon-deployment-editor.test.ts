import { describe, it, expect } from 'vitest';
import { COMMAND_STYLES, createMission, getPresetById, parseScenarioJson } from '@battlelab/scenario-schema';
import { BattleSimulation, spawnOffsets, visitPlacement } from '@battlelab/simulation-core';
import { DeploymentEditorController } from '../apps/web/src/deployment/DeploymentEditorController.js';
import { createSetupMapProjection } from '../apps/web/src/deployment/DeploymentEditorView.js';

describe('Deployment Editor — drag, rotate, resize & validate formations (Issue #64)', () => {
  it('pins the displayed commander layout and places every seeded member at the previewed point', () => {
    const base = createMission('ridge');
    base.commanders = { version: 1, sides: [COMMAND_STYLES.Daring, COMMAND_STYLES.Cautious] };
    const ed = new DeploymentEditorController(base);
    const before = ed.getPlacements()[0];
    expect(before.x).not.toBe(base.formations[0].x);
    expect(ed.nudgeGroup(0, 7, -4).ok).toBe(true);
    expect(ed.rotateGroup(0, 0.4935).ok).toBe(true);
    expect(ed.resizeFrontage(0, 1.24, 'column').ok).toBe(true);
    const preview = ed.getPlacements()[0];
    expect(preview.x).toBeCloseTo(before.x + 7);
    expect(preview.pinned).toBe(true);
    const game = ed.commit().scenario!;
    game.commanders!.sides[0] = COMMAND_STYLES.Cautious;
    const sim = new BattleSimulation(game, false);
    const expected: number[] = [];
    visitPlacement(preview, spawnOffsets(game)[0], (x, z) => {
      expected.push(Math.fround(x), Math.fround(z));
    });
    const actual: number[] = [];
    for (let i = 0; i < preview.count; i++) {
      const k = 4 * (sim.formations[0].startAgentIdx + i);
      actual.push(sim.kinematicsA[k], sim.kinematicsA[k + 1]);
    }
    expect(actual).toEqual(expected);
  });

  it('rejects a collision between distant formation tips without losing redo history', () => {
    const base = createMission('ridge');
    const first = base.formations[0];
    Object.assign(first, { x: 0, z: 84, shape: 'column', facing: 0 });
    base.formations[1] = { ...first, id: 'neighbour', name: 'Neighbour', z: -84 };
    base.formations.length = 2;
    const ed = new DeploymentEditorController(base);
    const offsets = spawnOffsets(base);
    const points = base.formations.map((f, i) => {
      const members: [number, number][] = [];
      visitPlacement(f, offsets[i], (x, z) => {
        members.push([x, z]);
      });
      return members.sort((a, b) => a[1] - b[1]);
    });
    const a = points[0][0],
      b = points[1].at(-1)!;
    expect(ed.nudgeGroup(0, 1, 0).ok).toBe(true);
    ed.undo();
    const attempted = ed.nudgeGroup(0, b[0] - a[0], b[1] - a[1]);
    expect(attempted.validation.footprint.z - base.formations[1].z).toBeGreaterThan(20);
    expect(attempted.validation.issues.map((i) => i.code)).toContain('overlap');
    expect(ed.moveGroup(0, NaN, 0).ok).toBe(false);
    expect(ed.isDirty).toBe(false);
    expect(ed.redo()).toBe(true);
    expect(ed.getPlacements()[0].x).toBe(1);
  });

  it('moves, rotates, resizes frontage, undoes, commits, and spawns units where previewed', () => {
    const base = createMission('ridge');
    const origX = base.formations[0].x;
    const origZ = base.formations[0].z;

    let committed = false;
    const ed = new DeploymentEditorController(base, {
      onCommit: () => {
        committed = true;
      },
    });

    // No-op edit must not mark dirty or add undo history
    const noop = ed.moveGroup(0, origX, origZ);
    expect(noop.changed).toBe(false);
    expect(ed.isDirty).toBe(false);
    expect(ed.canUndo).toBe(false);

    // Move, rotate, resize frontage
    const moved = ed.nudgeGroup(0, 6, -4);
    expect(moved.ok).toBe(true);
    expect(moved.changed).toBe(true);
    expect(ed.isDirty).toBe(true);

    const rot = ed.rotateGroup(0, Math.PI / 6);
    expect(rot.ok).toBe(true);

    const resized = ed.resizeFrontage(0, 1.25, 'column');
    expect(resized.ok).toBe(true);

    // Undo and redo work cleanly
    expect(ed.undo()).toBe(true);
    expect(ed.redo()).toBe(true);

    // Original scenario was NEVER mutated
    expect(base.formations[0].x).toBe(origX);
    expect(base.formations[0].z).toBe(origZ);

    const result = ed.commit();
    expect(result.ok).toBe(true);
    expect(committed).toBe(true);

    // Spawn BattleSimulation and confirm unit centroid matches preview coordinates
    const sim = new BattleSimulation(result.scenario!, false);
    const f0 = sim.formations[0];
    expect(Math.abs(f0.centroidX - (origX + 6))).toBeLessThan(1.5);
    expect(Math.abs(f0.centroidZ - (origZ - 4))).toBeLessThan(1.5);

    // Exported JSON reloads cleanly and preserves seed + unrelated fields
    const json = ed.exportDraftJson();
    const parsed = parseScenarioJson(json);
    expect(parsed.ok).toBe(true);
    expect(parsed.value!.seed).toBe(base.seed);
    expect(parsed.value!.armies).toEqual(base.armies);
    const simReloaded = new BattleSimulation(parsed.value!, false);
    expect(simReloaded.getStateDigest()).toBe(sim.getStateDigest());
  });

  it('explains invalid placements on Bellstone blocks, river water, and fortress walls, and preserves undo', () => {
    // 1. Bellstone district blocks & out-of-bounds
    const bellstone = createMission('bellstone');
    const bEd = new DeploymentEditorController(bellstone);
    const out = bEd.moveGroup(0, 9999, 9999);
    expect(out.ok).toBe(false);
    expect(out.validation.issues.some((i) => i.code === 'out-of-bounds')).toBe(true);
    expect(bEd.isDirty).toBe(false);

    const block = bEd.getTerrain().blocks[0];
    if (block) {
      const inBlock = bEd.moveGroup(0, block.x, block.z);
      expect(inBlock.ok).toBe(false);
      expect(inBlock.validation.issues.some((i) => i.code === 'building')).toBe(true);
    }

    // 2. River deep water (Granicus)
    const river = getPresetById('granicus_river')!;
    const rEd = new DeploymentEditorController(river);
    const rz = rEd.getTerrain().getRiverCenterZ(0);
    const inWater = rEd.moveGroup(0, 0, rz);
    expect(inWater.ok).toBe(false);
    expect(inWater.validation.issues.some((i) => i.code === 'deep-water')).toBe(true);

    // 3. Enclosed fortress wall (Grand Siege) + 10k footprint performance
    const grand = createMission('grand');
    const gEd = new DeploymentEditorController(grand);
    const t0 = performance.now();
    const onWall = gEd.moveGroup(0, gEd.getTerrain().enclosure!.halfSpan, gEd.getTerrain().fortLineZ);
    const dt = performance.now() - t0;
    expect(onWall.ok).toBe(false);
    expect(onWall.validation.issues.some((i) => i.code === 'wall')).toBe(true);
    expect(dt).toBeLessThan(50);
  });

  it('requires dirty-state confirmation before discarding manual edits and projects coordinates round-trip', () => {
    const base = createMission('ridge');
    const ed = new DeploymentEditorController(base);
    ed.nudgeGroup(0, 4, 0);
    expect(ed.isDirty).toBe(true);

    // Cancel without confirmation is blocked
    const blocked = ed.requestCancel(() => false);
    expect(blocked.cancelled).toBe(false);
    expect(blocked.needsConfirmation).toBe(true);
    expect(ed.isDirty).toBe(true);

    // Cancel with confirmation restores unedited state
    const confirmed = ed.requestCancel(() => true);
    expect(confirmed.cancelled).toBe(true);
    expect(ed.isDirty).toBe(false);

    // Projection round-trip at portrait phone size (390x260)
    const proj = createSetupMapProjection(390, 260, 400, 320);
    const c = proj.worldToCanvas(42, -35);
    const w = proj.canvasToWorld(c.cx, c.cy);
    expect(w.wx).toBeCloseTo(42, 4);
    expect(w.wz).toBeCloseTo(-35, 4);
  });
});
