import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BattleSimulation } from '@battlelab/simulation-core';
import { parseScenarioJson, profileGame } from '@battlelab/scenario-schema';
import { runRedTeamAudit } from '../tools/v4-s2-l13/redteam_audit.js';

const REPO_ROOT = path.resolve(__dirname, '..');

describe('V4 Build II · Lane 13: Red Team & Speed', () => {
  it('passes all 9 adversarial red-team attack vectors (seeds 92M-92.99M)', () => {
    const report = runRedTeamAudit(REPO_ROOT);
    expect(report.summary.failedVectors).toBe(0);
    expect(report.summary.passedVectors).toBe(9);
  });

  it('DEF-01 regression: rejects NaN, negative, zero, and Infinity dt in step()', () => {
    const raw = fs.readFileSync(path.join(REPO_ROOT, 'content/scenarios/modern_arena.battlelab.json'), 'utf8');
    const parsed = parseScenarioJson(raw);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok || !parsed.value) return;
    const sim = new BattleSimulation({ ...parsed.value, seed: 92_000_101 }, false);
    const digest = sim.getStateDigest();
    for (const badDt of [Number.NaN, -1, 0, Number.POSITIVE_INFINITY]) {
      expect(() => sim.step(badDt)).toThrow(RangeError);
      expect(sim.getStateDigest()).toBe(digest);
    }
  });

  it('DEF-02 regression: rejects corrupt snapshots atomically in restoreSnapshot()', () => {
    const raw = fs.readFileSync(path.join(REPO_ROOT, 'content/scenarios/modern_arena.battlelab.json'), 'utf8');
    const parsed = parseScenarioJson(raw);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok || !parsed.value) return;
    const sim = new BattleSimulation({ ...parsed.value, seed: 92_000_102 }, false);
    sim.step();
    const digest = sim.getStateDigest();
    const snap = sim.captureSnapshot();

    expect(() => sim.restoreSnapshot({ ...snap, kinematicsA: new Float32Array(2) })).toThrow(RangeError);
    expect(sim.getStateDigest()).toBe(digest);

    expect(() => sim.restoreSnapshot({ ...snap, formations: [] })).toThrow(RangeError);
    expect(sim.getStateDigest()).toBe(digest);

    expect(() => sim.restoreSnapshot({ ...snap, projCount: 999_999 })).toThrow(RangeError);
    expect(sim.getStateDigest()).toBe(digest);

    expect(() => sim.restoreSnapshot({ ...snap, rngState: Number.NaN })).toThrow(RangeError);
    expect(sim.getStateDigest()).toBe(digest);
  });

  it('DEF-03 regression: rejects control characters including null bytes in scenario strings', () => {
    const raw = fs.readFileSync(path.join(REPO_ROOT, 'content/scenarios/modern_arena.battlelab.json'), 'utf8');
    const base = JSON.parse(raw);
    expect(parseScenarioJson(JSON.stringify({ ...base, id: 'bad\u0000id' })).ok).toBe(false);
    expect(parseScenarioJson(JSON.stringify({ ...base, name: 'bad\nname' })).ok).toBe(false);
    expect(
      parseScenarioJson(
        JSON.stringify({
          ...base,
          formations: [{ ...base.formations[0], id: 'fmt\u0007id' }, ...base.formations.slice(1)],
        }),
      ).ok,
    ).toBe(false);
  });

  it('preserves bit-exact v3_contested_ridge baseline digest at tick 60 (seed 92000000)', () => {
    const s = profileGame('v3_contested_ridge', 92_000_000)!;
    const sim = new BattleSimulation(s, false);
    for (let i = 0; i < 60; i++) sim.step();
    expect(sim.getStateDigest()).toBe('6664b78dcf86a718');
  });
});
