import { describe, expect, it } from 'vitest';
import { contestedRidge } from '@battlelab/scenario-schema';
import { BattleSimulation } from '../packages/simulation-core/src/BattleSimulation.js';
import { hasDuplicateJsonObjectKey } from '../apps/web/src/commandRoom/challenge.js';
import {
  CommandRoomSession,
  exportChallengeCode,
  fnv1aHex,
  importCampaignToken,
  importChallengeCode,
  renderCommandRoomMarkup,
  SEED_D190_DEFAULT,
  verifyAarJson,
  verifyCheckpointJson,
} from '../apps/web/src/commandRoom/index.js';

describe('Helium Wave 43 Red-Team Hardening Regressions', () => {
  it('restores self-exported checkpoints bit-exactly after mid-battle AI doctrine and refusal gate switches', () => {
    const session = new CommandRoomSession({
      mode: 'standard',
      seed: SEED_D190_DEFAULT,
      missionId: 'court',
    });
    session.stepNextDecision(); // tick 20 under initial scripted + rules gate
    session.setAiDoctrine('theater_meta_router_v4');
    session.setRefusalGateMode('mlp_v4');
    session.stepNextDecision(); // tick 40 under switched doctrine + gate

    const expectedHash = session.getStateHash();
    const cpJson = session.exportCheckpoint();
    const parsed = JSON.parse(cpJson);
    expect(parsed.initialAiDoctrine).toBe('scripted');
    expect(parsed.initialRefusalGateMode).toBe('rules');

    const restored = new CommandRoomSession({
      mode: 'standard',
      seed: SEED_D190_DEFAULT,
      missionId: 'court',
    });
    const res = restored.importCheckpoint(cpJson);
    expect(res.ok).toBe(true);
    expect(restored.getStateHash()).toBe(expectedHash);
    expect(restored.getState().aiDoctrine).toBe('theater_meta_router_v4');
    expect(restored.getState().refusalGateMode).toBe('mlp_v4');
    expect(restored.getState().snapshot.tick).toBe(40);
  });

  it('resets symmetricArenaMode, commandLog, and attentionV2/V3 memories on setMode()', () => {
    const session = new CommandRoomSession({
      mode: 'standard',
      seed: SEED_D190_DEFAULT,
      aiDoctrine: 'attention_memory_v3',
      symmetricArenaMode: true,
      symmetricArenaId: 'v4_true_symmetric_ridge',
    });
    session.stepNextDecision();
    session.stepNextDecision();

    session.setMode('rescue');
    const st = session.getState();
    expect(st.mode).toBe('rescue');
    expect(st.symmetricArenaMode).toBe(false);
    expect(st.decisionsIssued).toBe(0);
    expect(st.symmetryTelemetry.seat0ControlTicks).toBe(0);
    expect(st.symmetryTelemetry.seat1ControlTicks).toBe(0);

    // Export -> import immediately after setMode must succeed bit-exactly
    const cpJson = session.exportCheckpoint();
    const restored = new CommandRoomSession({ mode: 'standard', seed: SEED_D190_DEFAULT });
    const res = restored.importCheckpoint(cpJson);
    expect(res.ok).toBe(true);

    // Verify attentionV3Memory was reset (freshly built session produces identical decision)
    const fresh = new CommandRoomSession({
      mode: 'rescue',
      seed: SEED_D190_DEFAULT,
      aiDoctrine: 'attention_memory_v3',
    });
    session.stepNextDecision();
    fresh.stepNextDecision();
    expect(session.getStateHash()).toBe(fresh.getStateHash());
  });

  it('maps symmetricArenaId to its true theater inside getEnemyFogObservation()', () => {
    const crossing = new CommandRoomSession({
      mode: 'standard',
      seed: SEED_D190_DEFAULT,
      symmetricArenaMode: true,
      symmetricArenaId: 'v4_true_symmetric_crossing',
    });
    const supply = new CommandRoomSession({
      mode: 'standard',
      seed: SEED_D190_DEFAULT,
      symmetricArenaMode: true,
      symmetricArenaId: 'v4_true_symmetric_supply',
    });
    const ridge = new CommandRoomSession({
      mode: 'standard',
      seed: SEED_D190_DEFAULT,
      symmetricArenaMode: true,
      symmetricArenaId: 'v4_true_symmetric_ridge',
    });
    expect(crossing.getEnemyFogObservation().theater).toBe('river_crossing');
    expect(supply.getEnemyFogObservation().theater).toBe('supply_lines');
    expect(ridge.getEnemyFogObservation().theater).toBe('contested_ridge');
  });

  it('rejects spoofed router digests, impossible conservation, and UTF-8 byte overflows in verifyAarJson()', () => {
    const session = new CommandRoomSession({
      mode: 'standard',
      seed: SEED_D190_DEFAULT,
      aiDoctrine: 'theater_meta_router_v4',
    });
    const validRaw = session.exportAarJson();
    expect(verifyAarJson(validRaw).ok).toBe(true);
    const base = JSON.parse(validRaw);

    const signAar = (obj: Record<string, unknown>) => {
      const core = {
        v: obj.v,
        kind: obj.kind,
        mode: obj.mode,
        seed: obj.seed,
        partition: obj.partition,
        missionId: obj.missionId,
        outcome: obj.outcome,
        activeSide: obj.activeSide,
        elapsedTicks: obj.elapsedTicks,
        elapsedSeconds: Math.round((obj.elapsedSeconds as number) * 100) / 100,
        intentPlan: obj.intentPlan,
        spectatorUsed: obj.spectatorUsed,
        decisionsIssued: obj.decisionsIssued,
        stateHash: obj.stateHash,
        fogSafeReplayFrames: obj.fogSafeReplayFrames,
        heatmapSummary: obj.heatmapSummary,
        sides: obj.sides,
        highlights: obj.highlights,
        modeSummary: obj.modeSummary,
        aiDoctrine: obj.aiDoctrine,
        resolvedDoctrine: obj.resolvedDoctrine,
        resolvedWeightDigest: obj.resolvedWeightDigest,
        refusalGateMode: obj.refusalGateMode,
        refusalCount: obj.refusalCount,
      };
      return JSON.stringify({ ...obj, checksum: fnv1aHex(JSON.stringify(core)) });
    };

    // (a) Spoofed router resolution
    const spoofedRouter = {
      ...base,
      aiDoctrine: 'theater_meta_router_v4',
      resolvedDoctrine: 'scripted',
      resolvedWeightDigest: 'scripted_0p',
    };
    expect(verifyAarJson(signAar(spoofedRouter)).ok).toBe(false);

    // (b) Impossible side conservation
    const brokenConservation = {
      ...base,
      sides: [
        { ...base.sides[0], initial: 100, alive: 999, casualties: 999, routing: 5000, withdrawn: 0, kills: 99999 },
        base.sides[1],
      ],
    };
    expect(verifyAarJson(signAar(brokenConservation)).ok).toBe(false);

    // (c) UTF-8 byte cap bypass (>65,536 UTF-8 bytes in <65,536 UTF-16 code units)
    const utf8Overflow = JSON.stringify({ ...base, _pad: '\u2603'.repeat(25_000) });
    expect(utf8Overflow.length).toBeLessThan(65_536);
    expect(new TextEncoder().encode(utf8Overflow).byteLength).toBeGreaterThan(65_536);
    expect(verifyAarJson(utf8Overflow).ok).toBe(false);
  });

  it('rejects duplicate JSON keys (including Unicode escapes), -0 integers, and out-of-range challenge coordinates', () => {
    expect(hasDuplicateJsonObjectKey('{"a":1,"a":2}')).toBe(true);
    expect(hasDuplicateJsonObjectKey('{"a":1,"\\u0061":2}')).toBe(true);
    expect(hasDuplicateJsonObjectKey('{"a":{"b":1},"c":{"b":1}}')).toBe(false);

    const session = new CommandRoomSession({
      mode: 'standard',
      seed: SEED_D190_DEFAULT,
      aiDoctrine: 'theater_meta_router_v4',
    });
    const cpRaw = session.exportCheckpoint();
    const dupCp = cpRaw.replace(
      '"aiDoctrine":"theater_meta_router_v4"',
      '"aiDoctrine":"scripted","aiDoctrine":"theater_meta_router_v4"',
    );
    expect(verifyCheckpointJson(dupCp).ok).toBe(false);

    const negZeroCp = cpRaw.replace('"decisionsIssued":0', '"decisionsIssued":-0');
    expect(verifyCheckpointJson(negZeroCp).ok).toBe(false);

    const chRaw = exportChallengeCode({
      mode: 'standard',
      seed: SEED_D190_DEFAULT,
      missionId: 'court',
      intentPlan: 'hold-crossing',
      activeSide: 0,
      speed: 1,
      waypoints: [{ id: 'wp-1', label: 'WP1', x: 500, z: 0 }],
    });
    expect(importChallengeCode(chRaw).ok).toBe(true);
    expect(importChallengeCode(chRaw.replace('"x":500', '"x":999999')).ok).toBe(false);
    expect(importChallengeCode(chRaw.replace('"mode":"standard"', '"mode":"rescue","mode":"standard"')).ok).toBe(false);

    const tokRaw = session.exportCampaignForkToken();
    expect(importCampaignToken(tokRaw).ok).toBe(true);
    expect(importCampaignToken(tokRaw.replace('"day":1', '"day":2,"day":1')).ok).toBe(false);
  });

  it('places tactical map grid above historical telemetry HUD and updates AAR markdown to v3.16', () => {
    const session = new CommandRoomSession({ mode: 'standard', seed: SEED_D190_DEFAULT });
    const html = renderCommandRoomMarkup(session.getState());
    const mapIdx = html.indexOf('id="cr-map"');
    const symIdx = html.indexOf('id="cr-symmetry-hud"');
    expect(mapIdx).toBeGreaterThan(-1);
    expect(symIdx).toBeGreaterThan(mapIdx);
    expect(html).not.toContain('id="cr-d162-benchmarks" open');
    expect(html).not.toContain('139,000,000–139,999,999 only');

    const md = session.exportAarMarkdown();
    expect(md).toContain('Command Room v3.16');
    expect(md).toContain('Command Room v3.5');
  });

  it('preserves exact V3 default parity digest 261fe2f9743dce02', () => {
    const sim = new BattleSimulation(contestedRidge(133000010), false);
    for (let t = 0; t < 200; t += 1) sim.step(undefined, false);
    expect(sim.getStateDigest()).toBe('261fe2f9743dce02');
  });
});
