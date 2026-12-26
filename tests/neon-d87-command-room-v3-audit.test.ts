import { describe, expect, it } from 'vitest';
import {
  CommandRoomSession,
  HEATMAP_LAYERS,
  MAX_REPLAY_FRAMES,
  SEED_D87_DEFAULT,
  SEED_D87_DEV_MAX,
  SEED_D87_MAX,
  SEED_D87_MIN,
  SEED_D87_SEALED_MIN,
  classifySeedPartition,
  computeFogSnapshotHash,
  computeTacticalHeatmap,
  exportAarJson,
  exportAarMarkdown,
  getReplayFrameSnapshot,
  verifyAarJson,
  type CommandRoomMode,
  type FogSnapshot,
  type HeatmapLayer,
  type UnitMarker,
} from '../apps/web/src/commandRoom/index.js';
import {
  createBaseAarReport,
  runD87FuzzAudit,
} from '../apps/web/src/commandRoom/d87AuditHarness.js';

const DEV_SEED = SEED_D87_DEFAULT; // 155_100_001
const SEALED_SEED = 155_850_007; // 155_850_000..155_999_999 sealed partition
const ALL_MODES: readonly CommandRoomMode[] = ['standard', 'rescue', 'campaign', 'puzzle'] as const;
const ACTIVE_HEATMAP_LAYERS: readonly HeatmapLayer[] = HEATMAP_LAYERS.filter((l) => l !== 'off');

describe('BattleLab D87 Command Room v3 Adversarial Security, Replay Scrubber & AAR Fuzz Audit', () => {
  it('enforces D87 seed partition (155M-155.99M; final 15% sealed) and rejects Astra/out-of-range seeds', () => {
    expect(classifySeedPartition(SEED_D87_MIN)).toBe('dev');
    expect(classifySeedPartition(SEED_D87_DEV_MAX)).toBe('dev');
    expect(classifySeedPartition(SEED_D87_SEALED_MIN)).toBe('sealed');
    expect(classifySeedPartition(SEED_D87_MAX)).toBe('sealed');

    for (const badSeed of [67_000_000, 68_500_000, 69_999_999, SEED_D87_MIN - 1, SEED_D87_MAX + 1]) {
      expect(() => new CommandRoomSession({ seed: badSeed })).toThrow(RangeError);
    }

    expect(new CommandRoomSession({ seed: DEV_SEED }).getState().partition).toBe('dev');
    expect(new CommandRoomSession({ seed: SEALED_SEED }).getState().partition).toBe('sealed');
  });

  it('guarantees zero fog leakage across 240+ replay frames, all 4 modes, and dev/sealed seeds under live enemy mutation', () => {
    for (const mode of ALL_MODES) {
      for (const seed of [DEV_SEED, SEALED_SEED]) {
        const session = new CommandRoomSession({ mode, seed, spectator: false });
        // Drive battle forward to build frame buffer
        for (let i = 0; i < 6; i++) {
          session.stepTicks(10);
        }
        const framesBefore = session.getReplayFrames();
        const savedHashes = framesBefore.map((f) => f.fogFrameHash);
        expect(framesBefore.length).toBeGreaterThanOrEqual(4);

        // Mutate any live hidden enemy state via session internals (simulate adversarial ground-truth shift)
        const liveInternal = session as unknown as {
          sim: {
            formations: Array<{
              armyId: number;
              centroidX: number;
              centroidZ: number;
              facing: number;
              aliveCount: number;
              routingCount: number;
              engagedCount: number;
            }>;
          };
        };
        for (const f of liveInternal.sim.formations) {
          if (f.armyId !== 0) {
            f.centroidX += 41.25;
            f.centroidZ -= 33.75;
            f.facing = 2.718;
            f.aliveCount = Math.max(0, Math.floor(f.aliveCount * 0.4));
            f.routingCount = Math.min(f.aliveCount, f.routingCount + 7);
            f.engagedCount = Math.min(f.aliveCount, f.engagedCount + 3);
          }
        }

        // Scrub backward and forward across every recorded frame
        for (let idx = framesBefore.length - 1; idx >= 0; idx--) {
          session.seekReplay(idx);
          const st = session.getState();
          expect(st.snapshot.spectator).toBe(false);
          expect(st.snapshot.fogActive).toBe(true);
          expect(computeFogSnapshotHash(st.snapshot)).toBe(savedHashes[idx]);
          for (const u of st.snapshot.units) {
            if (u.side !== st.activeSide) {
              expect(u.visible || u.isGhost).toBe(true);
            }
          }
        }
        for (let idx = 0; idx < framesBefore.length; idx++) {
          session.seekReplay(idx);
          const st = session.getState();
          expect(computeFogSnapshotHash(st.snapshot)).toBe(savedHashes[idx]);
        }
      }
    }

    // Stress-test full 240-frame ring cap with opening frame preserved & zero leakage after tampering
    const longSession = new CommandRoomSession({ mode: 'standard', seed: DEV_SEED, spectator: false });
    for (let i = 0; i < MAX_REPLAY_FRAMES + 25; i++) {
      longSession.stepTicks(1);
    }
    const cappedFrames = longSession.getReplayFrames();
    expect(cappedFrames.length).toBe(MAX_REPLAY_FRAMES);
    expect(cappedFrames[0].tick).toBe(0);
    expect(cappedFrames[cappedFrames.length - 1].tick).toBeGreaterThan(MAX_REPLAY_FRAMES);

    // Defense-in-depth: even if a ReplayFrame.fogSnapshot is mutated with an unspotted non-ghost enemy
    const forgedFrame = {
      ...cappedFrames[5],
      fogSnapshot: {
        ...cappedFrames[5].fogSnapshot,
        spectator: true,
        fogActive: false,
        units: [
          ...cappedFrames[5].fogSnapshot.units,
          {
            index: 999,
            id: 'hidden-enemy',
            name: 'Secret Flank',
            side: 1 as const,
            unitType: 'cavalry',
            x: 88,
            z: 77,
            facing: 1.5,
            width: 10,
            depth: 6,
            alive: 50,
            initial: 50,
            routing: 0,
            engaged: 0,
            morale: 99,
            sightRadius: 68,
            visible: false,
            isGhost: false,
            selected: false,
          },
        ],
      },
    };
    const sanitized = getReplayFrameSnapshot(forgedFrame, false);
    expect(sanitized.spectator).toBe(false);
    expect(sanitized.fogActive).toBe(true);
    expect(sanitized.units.find((u) => u.id === 'hidden-enemy')).toBeUndefined();
  });

  it('audits all 4 heatmap layers for finite bounds, reload determinism, and hidden-enemy invariance', () => {
    const baseEnemy: UnitMarker = {
      index: 10,
      id: 'enemy-vis',
      name: 'Spotted Enemy',
      side: 1,
      unitType: 'infantry',
      x: 15,
      z: 10,
      facing: Math.PI,
      width: 12,
      depth: 6,
      alive: 28,
      initial: 40,
      routing: 4,
      engaged: 6,
      morale: 70,
      sightRadius: 48,
      visible: true,
      isGhost: false,
      selected: false,
    };
    const baseFriendly: UnitMarker = {
      index: 0,
      id: 'friendly-1',
      name: 'Own Guard',
      side: 0,
      unitType: 'infantry',
      x: 0,
      z: 0,
      facing: 0,
      width: 14,
      depth: 6,
      alive: 34,
      initial: 40,
      routing: 0,
      engaged: 6,
      morale: 95,
      sightRadius: 48,
      visible: true,
      isGhost: false,
      selected: false,
    };

    const makeSnap = (extra: UnitMarker[]): FogSnapshot => ({
      mode: 'standard',
      tick: 80,
      simTime: 4,
      worldHalfW: 90,
      worldHalfD: 80,
      activeSide: 0,
      spectator: false,
      fogActive: true,
      units: [baseFriendly, baseEnemy, ...extra],
      objectives: [{ id: 'obj-1', label: 'Center', x: 0, z: 0, radius: 14, kind: 'crossing' }],
      waypoints: [],
    });

    const snapA = makeSnap([]);
    const snapB = makeSnap([]);

    for (const layer of ACTIVE_HEATMAP_LAYERS) {
      const hmA = computeTacticalHeatmap(snapA, { layer });
      const hmB = computeTacticalHeatmap(snapB, { layer });
      expect(hmA.hash).toBe(hmB.hash);
      expect(hmA.fogSafe).toBe(true);
      expect(hmA.cells.length).toBe(16 * 12);

      for (const cell of hmA.cells) {
        expect(Number.isFinite(cell.casualty)).toBe(true);
        expect(Number.isFinite(cell.pressure)).toBe(true);
        expect(Number.isFinite(cell.combined)).toBe(true);
        expect(Number.isFinite(cell.control)).toBe(true);
        expect(cell.casualty).toBeGreaterThanOrEqual(0);
        expect(cell.casualty).toBeLessThanOrEqual(1);
        expect(cell.pressure).toBeGreaterThanOrEqual(0);
        expect(cell.pressure).toBeLessThanOrEqual(1);
        expect(cell.combined).toBeGreaterThanOrEqual(0);
        expect(cell.combined).toBeLessThanOrEqual(1);
        expect(cell.control).toBeGreaterThanOrEqual(-1);
        expect(cell.control).toBeLessThanOrEqual(1);
      }
    }

    // Verify heatmap invariance when live hidden enemy is omitted from FogSnapshot
    const sessionA = new CommandRoomSession({ mode: 'standard', seed: SEALED_SEED, spectator: false });
    sessionA.stepTicks(20);
    const snapBefore = sessionA.getState().snapshot;
    const hmBefore = computeTacticalHeatmap(snapBefore, { layer: 'combined' });

    const internal = sessionA as unknown as {
      sim: {
        formations: Array<{ armyId: number; centroidX: number; centroidZ: number; aliveCount: number }>;
      };
    };
    const visibleEnemyIds = new Set(snapBefore.units.filter((u) => u.side !== 0).map((u) => u.id));
    const friendlies = snapBefore.units.filter((u) => u.side === 0);
    const friendlyZ = friendlies.reduce((acc, u) => acc + u.z, 0) / Math.max(1, friendlies.length);
    let mutatedHidden = 0;
    for (const f of internal.sim.formations as Array<{ id?: string; armyId: number; centroidX: number; centroidZ: number; aliveCount: number }>) {
      if (f.armyId !== 0 && f.id && !visibleEnemyIds.has(f.id)) {
        const dirAway = f.centroidZ >= friendlyZ ? 1 : -1;
        f.centroidX += f.centroidX >= 0 ? 18 : -18;
        f.centroidZ += dirAway * 45;
        f.aliveCount = 1;
        mutatedHidden += 1;
      }
    }
    const snapAfter = sessionA.getState().snapshot;
    const hmAfter = computeTacticalHeatmap(snapAfter, { layer: 'combined' });
    // Only hidden enemies mutated (and remained hidden): hash must stay bit-exact identical
    expect(mutatedHidden).toBeGreaterThan(0);
    expect(snapAfter.units.filter((u) => u.side !== 0).length).toBe(snapBefore.units.filter((u) => u.side !== 0).length);
    expect(hmAfter.hash).toBe(hmBefore.hash);

    // Non-finite unit inputs must never produce NaN/Infinity in heatmap cells
    const toxicSnap = makeSnap([
      {
        ...baseEnemy,
        index: 99,
        id: 'toxic',
        x: Number.NaN,
        z: Number.POSITIVE_INFINITY,
        alive: Number.NaN,
        initial: Number.POSITIVE_INFINITY,
        engaged: Number.NaN,
      },
    ]);
    const hmToxic = computeTacticalHeatmap(toxicSnap, { layer: 'combined' });
    for (const c of hmToxic.cells) {
      expect(Number.isFinite(c.casualty)).toBe(true);
      expect(Number.isFinite(c.pressure)).toBe(true);
      expect(Number.isFinite(c.combined)).toBe(true);
      expect(Number.isFinite(c.control)).toBe(true);
    }
  });

  it('rejects 100% of 600+ adversarial fuzz vectors across AAR, challenge, and campaign token codecs', () => {
    const summary = runD87FuzzAudit();
    expect(summary.totalVectors).toBeGreaterThanOrEqual(600);
    expect(summary.unexpectedlyAccepted).toEqual([]);
    expect(summary.rejectedVectors).toBe(summary.totalVectors);
    expect(summary.byTarget.aar.rejected).toBe(summary.byTarget.aar.total);
    expect(summary.byTarget.challenge.rejected).toBe(summary.byTarget.challenge.total);
    expect(summary.byTarget.campaign_token.rejected).toBe(summary.byTarget.campaign_token.total);
  });

  it('neutralizes XSS, HTML injection, backticks, newlines, and bidi/control chars in Markdown AAR export', () => {
    const report = createBaseAarReport(DEV_SEED);
    report.modeSummary = '<script>alert(1)</script> Summary\u0000\u202e line2';
    report.stateHash = 'deadbeef<img src=x onerror=alert(1)>';
    report.highlights = [
      {
        id: 2,
        tick: 40,
        simTimeLabel: '00:02\n# FAKE',
        dateStamp: '2026-12-24 08:00:02Z',
        severity: 'intel',
        source: '<b>HQ</b>`x`',
        text: '<svg onload=alert(1)> & "quote" \'apos\' \u001b[31m',
      },
    ];

    const md = exportAarMarkdown(report);
    expect(md).not.toContain('<script>');
    expect(md).not.toContain('<img ');
    expect(md).not.toContain('<svg ');
    expect(md).not.toContain('<b>');
    expect(md).not.toContain('\u0000');
    expect(md).not.toContain('\u202e');
    expect(md).not.toContain('\u001b');
    expect(md).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(md).toContain('&lt;svg onload=alert(1)&gt;');
    expect(md).toContain('&quot;quote&quot;');
    expect(md).toContain('&#39;apos&#39;');
    expect(md).not.toContain('\n# FAKE');
  });

  it('plays full 8-day Ashford Valley campaigns E2E with replay, campaign token, and AAR JSON/Markdown round-trips', () => {
    for (const seed of [DEV_SEED, SEALED_SEED]) {
      const session = new CommandRoomSession({ mode: 'campaign', seed, spectator: false });
      let steps = 0;
      while (session.getState().campaign.day < 8 && session.getState().campaign.outcome === 'ongoing' && steps < 10) {
        session.stepTicks(10);
        const st = session.getState();
        const nextOpt = st.campaign.nextOptions[0];
        if (!nextOpt) break;
        session.advanceCampaignEngagement(nextOpt.id);
        steps += 1;
      }

      const finalState = session.getState();
      expect(finalState.campaign.day).toBe(8);
      expect(finalState.campaign.completedEngagements.length).toBeGreaterThanOrEqual(7);
      expect(finalState.partition).toBe(seed === SEALED_SEED ? 'sealed' : 'dev');

      // Campaign fork/save token round-trip
      const exportedToken = session.exportCampaignForkToken();
      const importedToken = session.importCampaignForkToken(exportedToken);
      expect(importedToken.ok).toBe(true);

      // Replay scrubber works on finished campaign
      const frames = session.getReplayFrames();
      expect(frames.length).toBeGreaterThanOrEqual(1);
      session.seekReplay(0);
      expect(session.getState().replay.scrubbing).toBe(true);
      expect(session.getState().snapshot.fogActive).toBe(true);
      session.exitReplay();

      // AAR JSON export + checksum verification + round-trip
      const aarJson = session.exportAarJson();
      const verified = verifyAarJson(aarJson);
      expect(verified.ok).toBe(true);
      if (verified.ok) {
        expect(verified.bundle.mode).toBe('campaign');
        expect(verified.bundle.seed).toBe(seed);
        expect(verified.bundle.partition).toBe(finalState.partition);
        expect(verified.bundle.checksum).toMatch(/^[0-9a-f]{8}$/);
      }

      // Direct exportAarJson / exportAarMarkdown consistency
      const directJson = exportAarJson(finalState.aar, {
        replayFrameCount: frames.length,
        heatmap: finalState.heatmap,
      });
      expect(verifyAarJson(directJson).ok).toBe(true);

      const md = session.exportAarMarkdown();
      expect(md).toContain('# BattleLab Command Room v3 — After-Action Report');
      expect(md).toContain(String(seed));
      expect(md).toContain('FNV-1a Checksum');
    }
  });
});
