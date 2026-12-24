import { describe, expect, it } from 'vitest';
import {
  CommandRoomSession,
  MAX_AAR_EXPORT_BYTES,
  SEED_D85_DEFAULT,
  SEED_D85_DEV_MAX,
  SEED_D85_MAX,
  SEED_D85_MIN,
  SEED_D85_SEALED_MIN,
  classifySeedPartition,
  computeFogSnapshotHash,
  computeResponsiveLayout,
  computeTacticalHeatmap,
  fnv1aHex,
  renderCommandRoomMarkup,
  verifyAarJson,
  type AarExportBundle,
  type CommandRoomMode,
  type FogSnapshot,
  type HeatmapLayer,
  type UnitMarker,
} from '../apps/web/src/commandRoom/index.js';

const DEV_SEED = SEED_D85_DEFAULT; // 153_100_001
const SEALED_SEED = 153_850_007; // sealed partition (153_850_000..153_999_999)

function recomputeAarChecksum(bundle: Omit<AarExportBundle, 'checksum'>): string {
  const core = JSON.stringify({
    v: bundle.v,
    kind: bundle.kind,
    mode: bundle.mode,
    seed: bundle.seed,
    partition: bundle.partition,
    missionId: bundle.missionId,
    outcome: bundle.outcome,
    activeSide: bundle.activeSide,
    elapsedTicks: bundle.elapsedTicks,
    elapsedSeconds: Math.round(bundle.elapsedSeconds * 100) / 100,
    intentPlan: bundle.intentPlan,
    spectatorUsed: bundle.spectatorUsed,
    decisionsIssued: bundle.decisionsIssued,
    stateHash: bundle.stateHash,
    fogSafeReplayFrames: bundle.fogSafeReplayFrames,
    heatmapSummary: {
      layer: bundle.heatmapSummary.layer,
      contestedCells: bundle.heatmapSummary.contestedCells,
      friendlyControlledCells: bundle.heatmapSummary.friendlyControlledCells,
      enemyControlledCells: bundle.heatmapSummary.enemyControlledCells,
      hash: bundle.heatmapSummary.hash,
    },
    sides: bundle.sides.map((s) => ({
      side: s.side,
      initial: s.initial,
      alive: s.alive,
      casualties: s.casualties,
      routing: s.routing,
      withdrawn: s.withdrawn,
      kills: s.kills,
      avgMorale: Math.round(s.avgMorale * 10) / 10,
      avgCohesion: Math.round(s.avgCohesion * 1000) / 1000,
    })),
    highlights: bundle.highlights.map((h) => ({
      tick: h.tick,
      simTimeLabel: h.simTimeLabel,
      severity: h.severity,
      source: h.source,
      text: h.text,
    })),
    modeSummary: bundle.modeSummary,
  });
  return fnv1aHex(core);
}

describe('BattleLab D85 Command Room v3 (Replay Scrubber, Heatmap Overlay & Portable AAR)', () => {
  it('enforces D85 seed partition (153M-153.99M; final 15% sealed) and rejects Astra/out-of-range seeds', () => {
    expect(classifySeedPartition(SEED_D85_MIN)).toBe('dev');
    expect(classifySeedPartition(SEED_D85_DEV_MAX)).toBe('dev');
    expect(classifySeedPartition(SEED_D85_SEALED_MIN)).toBe('sealed');
    expect(classifySeedPartition(SEED_D85_MAX)).toBe('sealed');

    expect(() => new CommandRoomSession({ seed: 67_500_000 })).toThrow(RangeError);
    expect(() => new CommandRoomSession({ seed: 69_999_999 })).toThrow(RangeError);
    expect(() => new CommandRoomSession({ seed: SEED_D85_MIN - 1 })).toThrow(RangeError);
    expect(() => new CommandRoomSession({ seed: SEED_D85_MAX + 1 })).toThrow(RangeError);

    const dev = new CommandRoomSession({ seed: DEV_SEED });
    const sealed = new CommandRoomSession({ seed: SEALED_SEED });
    expect(dev.getState().partition).toBe('dev');
    expect(sealed.getState().partition).toBe('sealed');
  });

  it('records deterministic fog-safe replay frames and supports scrubbing backward/forward across dev and sealed seeds', () => {
    for (const seed of [DEV_SEED, SEALED_SEED]) {
      const a = new CommandRoomSession({ mode: 'standard', seed, missionId: 'court' });
      const b = new CommandRoomSession({ mode: 'standard', seed, missionId: 'court' });

      a.stepNextDecision();
      a.applyIntentPlan('rescue-escort');
      a.stepTicks(40);
      a.stepNextDecision();

      b.stepNextDecision();
      b.applyIntentPlan('rescue-escort');
      b.stepTicks(40);
      b.stepNextDecision();

      const framesA = a.getReplayFrames();
      const framesB = b.getReplayFrames();
      expect(framesA.length).toBeGreaterThanOrEqual(4);
      expect(framesA.length).toBe(framesB.length);
      expect(framesA.map((f) => f.fogFrameHash)).toEqual(framesB.map((f) => f.fogFrameHash));

      // Scrub backward to frame 0 and confirm state matches opening frame
      a.seekReplay(0);
      const st0 = a.getState();
      expect(st0.paused).toBe(true);
      expect(st0.replay.scrubbing).toBe(true);
      expect(st0.replay.currentIndex).toBe(0);
      expect(st0.snapshot.tick).toBe(0);
      expect(computeFogSnapshotHash(st0.snapshot)).toBe(framesA[0].fogFrameHash);

      // Step forward by 2 frames
      a.stepReplay(2);
      const st2 = a.getState();
      expect(st2.replay.currentIndex).toBe(2);
      expect(computeFogSnapshotHash(st2.snapshot)).toBe(framesA[2].fogFrameHash);

      // Exit replay returns to live view
      a.exitReplay();
      const stLive = a.getState();
      expect(stLive.replay.scrubbing).toBe(false);
      expect(stLive.snapshot.tick).toBe(stLive.replay.latestTick);
    }
  });

  it('prevents live enemy leakage during replay scrubbing (frozen ghosts) unless Spectator is explicitly toggled', () => {
    for (const seed of [DEV_SEED, SEALED_SEED]) {
      const session = new CommandRoomSession({ mode: 'standard', seed, missionId: 'court', spectator: false });
      const sim = (session as unknown as {
        sim: {
          formations: Array<{
            index: number;
            armyId: number;
            centroidX: number;
            centroidZ: number;
            facing: number;
            aliveCount: number;
            routingCount: number;
            engagedCount: number;
          }>;
        };
      }).sim;

      const friendly = sim.formations.find((f) => f.armyId === 0)!;
      const enemy = sim.formations.find((f) => f.armyId === 1)!;

      const simObj = sim as unknown as {
        tick: number;
        formations: Array<{
          index: number;
          armyId: number;
          centroidX: number;
          centroidZ: number;
          facing: number;
          aliveCount: number;
          routingCount: number;
          engagedCount: number;
        }>;
      };
      const recordFrame = (note?: string) =>
        (session as unknown as { recordReplayFrame: (n?: string) => void }).recordReplayFrame(note);

      // Bring enemy into sight and capture replay frame with sighting
      enemy.centroidX = friendly.centroidX;
      enemy.centroidZ = friendly.centroidZ + 10;
      enemy.facing = 0.5;
      enemy.aliveCount = 44;
      enemy.routingCount = 2;
      enemy.engagedCount = 5;
      simObj.tick = 1;
      recordFrame('Enemy sighted');
      const sightedFrameIdx = session.getReplayFrames().length - 1;

      // Move enemy far out of sight and mutate ALL live attributes
      enemy.centroidX = friendly.centroidX + 260;
      enemy.centroidZ = friendly.centroidZ + 260;
      enemy.facing = 2.4;
      enemy.aliveCount = 7;
      enemy.routingCount = 6;
      enemy.engagedCount = 0;
      simObj.tick = 2;
      recordFrame('Enemy lost to fog');
      const ghostFrameIdx = session.getReplayFrames().length - 1;

      // Scrub to ghost frame while Spectator is OFF: ghost must stay frozen at sighted values
      session.seekReplay(ghostFrameIdx);
      const ghostSnap = session.getState().snapshot;
      const ghost = ghostSnap.units.find((u) => u.index === enemy.index);
      expect(ghostSnap.fogActive).toBe(true);
      expect(ghost).toBeDefined();
      expect(ghost?.isGhost).toBe(true);
      expect(ghost?.alive).toBe(44);
      expect(ghost?.routing).toBe(2);
      expect(ghost?.engaged).toBe(5);
      expect(ghost?.facing).toBe(0.5);

      // Mutate live sim again and re-scrub: replay frame hash must remain immutable
      const hashBefore = computeFogSnapshotHash(ghostSnap);
      enemy.aliveCount = 1;
      enemy.centroidX = -190;
      session.seekReplay(sightedFrameIdx);
      session.seekReplay(ghostFrameIdx);
      expect(computeFogSnapshotHash(session.getState().snapshot)).toBe(hashBefore);

      // Only when Spectator is explicitly toggled ON does the replay frame reveal live ground truth
      session.setSpectator(true);
      const specSnap = session.getState().snapshot;
      const specEnemy = specSnap.units.find((u) => u.index === enemy.index);
      expect(specSnap.spectator).toBe(true);
      expect(specEnemy?.isGhost).toBe(false);
      expect(specEnemy?.alive).toBe(7);
      expect(specEnemy?.routing).toBe(6);
    }
  });

  it('computes deterministic, fog-safe tactical heatmaps across all layers without leaking hidden enemy stats', () => {
    for (const seed of [DEV_SEED, SEALED_SEED]) {
      const session = new CommandRoomSession({ mode: 'standard', seed, missionId: 'court', spectator: false });
      const sim = (session as unknown as {
        sim: {
          formations: Array<{
            index: number;
            armyId: number;
            centroidX: number;
            centroidZ: number;
            aliveCount: number;
            engagedCount: number;
          }>;
        };
      }).sim;

      const friendly = sim.formations.find((f) => f.armyId === 0)!;
      const enemy = sim.formations.find((f) => f.armyId === 1)!;

      // Ensure enemy is completely hidden far outside sight radius
      enemy.centroidX = friendly.centroidX + 240;
      enemy.centroidZ = friendly.centroidZ + 240;
      enemy.aliveCount = 50;
      enemy.engagedCount = 0;

      session.setHeatmapLayer('combined');
      const fogHeat1 = session.getHeatmap();
      expect(fogHeat1.fogSafe).toBe(true);
      expect(fogHeat1.cells.length).toBe(fogHeat1.cols * fogHeat1.rows);

      // Mutate hidden enemy massively (casualties, engaged, moved) -> fog-safe heatmap MUST NOT change
      enemy.aliveCount = 2;
      enemy.engagedCount = 20;
      enemy.centroidX = friendly.centroidX + 180;
      enemy.centroidZ = friendly.centroidZ + 180;
      const fogHeat2 = session.getHeatmap();
      expect(fogHeat2.hash).toBe(fogHeat1.hash);
      expect(fogHeat2.maxCasualty).toBe(fogHeat1.maxCasualty);
      expect(fogHeat2.maxPressure).toBe(fogHeat1.maxPressure);

      // All layers produce valid deterministic grids
      const layers: HeatmapLayer[] = ['off', 'combined', 'casualty', 'control', 'pressure'];
      for (const layer of layers) {
        session.setHeatmapLayer(layer);
        const hA = session.getHeatmap();
        const hB = session.getHeatmap();
        expect(hA.layer).toBe(layer);
        expect(hA.hash).toBe(hB.hash);
      }

      // Direct unit-test: visible snapshot vs hidden snapshot differs when enemy is added
      const baseSnap: FogSnapshot = session.getState().snapshot;
      const extraEnemy: UnitMarker = {
        index: 999,
        id: 'hidden-test',
        name: 'Hidden Enemy',
        side: 1,
        unitType: 'infantry',
        x: 0,
        z: 0,
        facing: 0,
        width: 10,
        depth: 6,
        alive: 10,
        initial: 60,
        routing: 2,
        engaged: 12,
        morale: 40,
        sightRadius: 48,
        visible: true,
        isGhost: false,
        selected: false,
      };
      const withEnemyHeat = computeTacticalHeatmap(
        { ...baseSnap, spectator: true, fogActive: false, units: [...baseSnap.units, extraEnemy] },
        { layer: 'casualty' },
      );
      const withoutEnemyHeat = computeTacticalHeatmap(baseSnap, { layer: 'casualty' });
      expect(withEnemyHeat.hash).not.toBe(withoutEnemyHeat.hash);
      expect(withEnemyHeat.maxCasualty).toBeGreaterThanOrEqual(withoutEnemyHeat.maxCasualty);
    }
  });

  it('round-trips portable AAR JSON and Markdown exports across all 4 modes on dev and sealed seeds', () => {
    const modes: CommandRoomMode[] = ['standard', 'rescue', 'campaign', 'puzzle'];
    for (const seed of [DEV_SEED, SEALED_SEED]) {
      for (const mode of modes) {
        const session = new CommandRoomSession({ mode, seed });
        session.setHeatmapLayer('pressure');
        session.stepTicks(10);

        const json = session.exportAarJson();
        const verified = session.verifyAarImport(json);
        expect(verified.ok).toBe(true);
        if (!verified.ok) continue;

        expect(verified.bundle.v).toBe(1);
        expect(verified.bundle.mode).toBe(mode);
        expect(verified.bundle.seed).toBe(seed);
        expect(verified.bundle.partition).toBe(classifySeedPartition(seed));
        expect(verified.bundle.fogSafeReplayFrames).toBeGreaterThanOrEqual(2);
        expect(verified.bundle.heatmapSummary.layer).toBe('pressure');

        const md = session.exportAarMarkdown();
        expect(md).toContain('# BattleLab Command Room v3 — After-Action Report');
        expect(md).toContain(verified.bundle.checksum);
        expect(md).toContain(`\`${seed}\``);
        expect(md).toContain('## Force Summary');
        expect(md).toContain('## Tactical Heatmap Summary');
      }
    }
  });

  it('strictly rejects tampered, oversized, __proto__, Astra-seed, and non-finite AAR JSON payloads', () => {
    const session = new CommandRoomSession({ mode: 'standard', seed: DEV_SEED });
    session.setHeatmapLayer('combined');
    session.stepTicks(5);
    const validRaw = session.exportAarJson();
    const validObj = JSON.parse(validRaw) as AarExportBundle;

    // 1. Empty / invalid JSON / non-object
    expect(verifyAarJson('').ok).toBe(false);
    expect(verifyAarJson('   ').ok).toBe(false);
    expect(verifyAarJson('{bad json').ok).toBe(false);
    expect(verifyAarJson('[]').ok).toBe(false);
    expect(verifyAarJson('"hello"').ok).toBe(false);

    // 2. Oversized including whitespace-padded oversized
    expect(verifyAarJson(' '.repeat(MAX_AAR_EXPORT_BYTES + 1) + validRaw).ok).toBe(false);
    expect(verifyAarJson(validRaw + ' '.repeat(MAX_AAR_EXPORT_BYTES)).ok).toBe(false);

    // 3. Checksum mismatch (tampered elapsedTicks)
    const tampered = { ...validObj, elapsedTicks: validObj.elapsedTicks + 1 };
    expect(verifyAarJson(JSON.stringify(tampered)).ok).toBe(false);

    // 4. Astra seed rejected even with valid recomputed checksum
    const { checksum: _c1, ...coreBase } = validObj;
    const astraCore: Omit<AarExportBundle, 'checksum'> = { ...coreBase, seed: 67_500_000, partition: 'dev' };
    expect(verifyAarJson(JSON.stringify({ ...astraCore, checksum: recomputeAarChecksum(astraCore) })).ok).toBe(false);

    // 5. Prototype pollution keys rejected without polluting Object.prototype
    const protoRaw = validRaw.replace('{', '{"__proto__":{"pollutedD85":true},');
    expect(verifyAarJson(protoRaw).ok).toBe(false);
    expect(({} as Record<string, unknown>).pollutedD85).toBeUndefined();

    const ctorRaw = validRaw.replace('{', '{"constructor":{"pollutedD85":true},');
    expect(verifyAarJson(ctorRaw).ok).toBe(false);

    const prototypeRaw = validRaw.replace('{', '{"prototype":{"pollutedD85":true},');
    expect(verifyAarJson(prototypeRaw).ok).toBe(false);

    // 6. Negative / float / NaN-serialized numeric stats rejected even with valid checksum
    const negTicksCore = { ...coreBase, elapsedTicks: -3 };
    expect(verifyAarJson(JSON.stringify({ ...negTicksCore, checksum: recomputeAarChecksum(negTicksCore) })).ok).toBe(false);

    const floatTicksCore = { ...coreBase, elapsedTicks: 2.5 };
    expect(verifyAarJson(JSON.stringify({ ...floatTicksCore, checksum: recomputeAarChecksum(floatTicksCore) })).ok).toBe(false);

    const badSideCore = {
      ...coreBase,
      sides: [
        { ...coreBase.sides[0], casualties: -1 },
        { ...coreBase.sides[1] },
      ] as [AarExportBundle['sides'][0], AarExportBundle['sides'][1]],
    };
    expect(verifyAarJson(JSON.stringify({ ...badSideCore, checksum: recomputeAarChecksum(badSideCore) })).ok).toBe(false);

    // 7. Wrong version / kind / bad heatmap hash
    const wrongVer = { ...coreBase, v: 2 };
    expect(verifyAarJson(JSON.stringify({ ...wrongVer, checksum: validObj.checksum })).ok).toBe(false);

    const badHeatCore = {
      ...coreBase,
      heatmapSummary: { ...coreBase.heatmapSummary, hash: 'NOT-HEX!' },
    };
    expect(verifyAarJson(JSON.stringify({ ...badHeatCore, checksum: recomputeAarChecksum(badHeatCore) })).ok).toBe(false);

    // 8. 200 deterministic fuzz mutations: zero uncaught exceptions, zero false accepts
    let state = 0x5d85a11f;
    const nextRand = (): number => {
      state ^= state << 13;
      state ^= state >>> 17;
      state ^= state << 5;
      return (state >>> 0) / 0x100000000;
    };
    for (let i = 0; i < 200; i++) {
      let mutated: string;
      const mode = i % 4;
      if (mode === 0) {
        const cut = Math.floor(nextRand() * validRaw.length);
        mutated = validRaw.slice(0, cut);
      } else if (mode === 1) {
        const pos = Math.floor(nextRand() * validRaw.length);
        const chars = 'x9!?{}[]":-0';
        const ch = chars[Math.floor(nextRand() * chars.length)];
        mutated = validRaw.slice(0, pos) + ch + validRaw.slice(pos + 1);
      } else if (mode === 2) {
        mutated = validRaw.replace(String(DEV_SEED), String(67_000_000 + Math.floor(nextRand() * 2_999_999)));
      } else {
        mutated = `{"v":1,"kind":"battlelab-command-room-v3-aar","seed":${138_000_000 + i},"checksum":"00000000"}`;
      }
      if (mutated === validRaw) continue;
      expect(verifyAarJson(mutated).ok).toBe(false);
    }
  });

  it('renders v3 replay scrubber, heatmap controls, and AAR export UI while keeping 320px mobile layout valid', () => {
    const mobile = computeResponsiveLayout(320, 640);
    expect(mobile.mode).toBe('mobile');
    expect(mobile.minTouchTargetPx).toBeGreaterThanOrEqual(44);
    expect(mobile.canvasWidth).toBe(296);

    const session = new CommandRoomSession({ mode: 'standard', seed: DEV_SEED });
    session.setHeatmapLayer('casualty');
    session.setAarOpen(true);
    session.stepTicks(10);

    const html = renderCommandRoomMarkup(session.getState(), session.exportChallenge(), '', session.exportAarJson());
    expect(html).toContain('Command Room v3');
    expect(html).toContain('id="cr-replay-bar"');
    expect(html).toContain('id="cr-replay-slider"');
    expect(html).toContain('data-action="heatmap-layer"');
    expect(html).toContain('data-action="aar-export-json"');
    expect(html).toContain('data-action="aar-export-md"');
    expect(html).toContain('data-action="aar-verify-json"');
    expect(html).toContain('id="cr-aar-io"');
  });
});
