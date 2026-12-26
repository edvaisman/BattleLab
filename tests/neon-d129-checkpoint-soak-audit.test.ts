import { describe, expect, it } from 'vitest';
import {
  buildCheckpointPayload,
  MAX_CHECKPOINT_BYTES,
  verifyCheckpointJson,
} from '../apps/web/src/commandRoom/checkpoint.js';
import {
  classifySeedPartition,
  isAllowedSeed,
} from '../apps/web/src/commandRoom/challenge.js';
import {
  runD129DoctrineTenHopSoak,
  runD129FuzzAudit,
  runD129TenHopSoak,
} from '../apps/web/src/commandRoom/d129CheckpointSoakAudit.js';
import { CommandRoomSession } from '../apps/web/src/commandRoom/engine.js';
import {
  SEED_D129_DEFAULT,
  SEED_D129_DEV_MAX,
  SEED_D129_MAX,
  SEED_D129_MIN,
  SEED_D129_SEALED_MIN,
} from '../apps/web/src/commandRoom/types.js';

describe('BattleLab D129 — Command Room v3.5 Multi-Cycle Checkpoint Soak & Security Audit', () => {
  it('enforces D129 seed partition (197,000,000–197,999,999) and blocks Astra seeds', () => {
    expect(isAllowedSeed(SEED_D129_MIN)).toBe(true);
    expect(isAllowedSeed(SEED_D129_DEV_MAX)).toBe(true);
    expect(isAllowedSeed(SEED_D129_SEALED_MIN)).toBe(true);
    expect(isAllowedSeed(SEED_D129_MAX)).toBe(true);
    expect(classifySeedPartition(SEED_D129_MIN)).toBe('dev');
    expect(classifySeedPartition(SEED_D129_DEV_MAX)).toBe('dev');
    expect(classifySeedPartition(SEED_D129_SEALED_MIN)).toBe('sealed');
    expect(classifySeedPartition(SEED_D129_MAX)).toBe('sealed');
    expect(isAllowedSeed(196_999_999)).toBe(false);
    expect(isAllowedSeed(198_000_000)).toBe(false);
    expect(isAllowedSeed(67_000_000)).toBe(false);
    expect(isAllowedSeed(69_999_999)).toBe(false);
  });

  it('rejects re-signed cross-doctrine and meta-router digest spoofing in verifyCheckpointJson', () => {
    const forgedDirect = buildCheckpointPayload({
      mode: 'standard',
      seed: SEED_D129_DEFAULT,
      missionId: 'court',
      activeSide: 0,
      intentPlan: 'hold-crossing',
      aiDoctrine: 'neural_nemesis',
      resolvedDoctrine: 'attention_v2',
      resolvedWeightDigest: '03471acd56ab9389',
      refusalGateMode: 'rules',
      speed: 1,
      spectator: false,
      spectatorUsed: false,
      decisionStepTicks: 20,
      decisionsIssued: 0,
      tick: 0,
      simTime: 0,
      stateHash: 'abcd1234',
      sides: [
        { side: 0, initial: 100, alive: 100, casualties: 0, routing: 0, withdrawn: 0, kills: 0, avgMorale: 100, avgCohesion: 1 },
        { side: 1, initial: 100, alive: 100, casualties: 0, routing: 0, withdrawn: 0, kills: 0, avgMorale: 100, avgCohesion: 1 },
      ],
      waypoints: [],
      commandLog: [],
    });
    expect(verifyCheckpointJson(JSON.stringify(forgedDirect)).ok).toBe(false);

    const forgedRouter = buildCheckpointPayload({
      mode: 'standard',
      seed: SEED_D129_DEFAULT,
      missionId: 'court',
      activeSide: 0,
      intentPlan: 'hold-crossing',
      aiDoctrine: 'theater_meta_router_v1',
      resolvedDoctrine: 'rules_baseline',
      resolvedWeightDigest: 'rules_baseline_0p',
      refusalGateMode: 'rules',
      speed: 1,
      spectator: false,
      spectatorUsed: false,
      decisionStepTicks: 20,
      decisionsIssued: 0,
      tick: 0,
      simTime: 0,
      stateHash: 'abcd1234',
      sides: [
        { side: 0, initial: 100, alive: 100, casualties: 0, routing: 0, withdrawn: 0, kills: 0, avgMorale: 100, avgCohesion: 1 },
        { side: 1, initial: 100, alive: 100, casualties: 0, routing: 0, withdrawn: 0, kills: 0, avgMorale: 100, avgCohesion: 1 },
      ],
      waypoints: [],
      commandLog: [],
    });
    expect(verifyCheckpointJson(JSON.stringify(forgedRouter)).ok).toBe(false);
  });

  it('rejects multi-byte UTF-8 payloads that bypass raw string.length cap', () => {
    // 70,000 CJK chars = 70,000 UTF-16 code units (< 131,072), ~210,000 UTF-8 bytes (> 131,072)
    const multiByte = `{"pad":"${'界'.repeat(70_000)}"}`;
    expect(multiByte.length).toBeLessThan(MAX_CHECKPOINT_BYTES);
    expect(verifyCheckpointJson(multiByte).ok).toBe(false);
  });

  it('rejects puzzleId injected into non-puzzle mode checkpoints', () => {
    const sess = new CommandRoomSession({
      mode: 'standard',
      seed: SEED_D129_DEFAULT,
      aiDoctrine: 'theater_meta_router_v1',
    });
    sess.stepTicks(20);
    const cp = JSON.parse(sess.exportCheckpoint()) as Record<string, unknown>;
    const forged = buildCheckpointPayload({
      mode: 'standard',
      seed: SEED_D129_DEFAULT,
      missionId: cp.missionId as string,
      activeSide: 0,
      intentPlan: cp.intentPlan as 'hold-crossing',
      aiDoctrine: 'theater_meta_router_v1',
      resolvedDoctrine: 'neural_nemesis',
      resolvedWeightDigest: 'e308baf28fcbdb1f',
      refusalGateMode: 'rules',
      speed: 1,
      spectator: false,
      spectatorUsed: false,
      decisionStepTicks: 20,
      decisionsIssued: 0,
      tick: cp.tick as number,
      simTime: cp.simTime as number,
      stateHash: cp.stateHash as string,
      sides: cp.sides as [never, never],
      waypoints: [],
      puzzleId: 'd70-v4-trimmed-depot-west',
      commandLog: [],
    });
    expect(verifyCheckpointJson(JSON.stringify(forged)).ok).toBe(false);
  });

  it('achieves 100% bit-exact 10-hop soak parity (tick 200 state hash & AAR checksum) across all 6 doctrines', () => {
    const report = runD129TenHopSoak(SEED_D129_DEFAULT, 'standard');
    expect(report.doctrinesTested).toBe(6);
    expect(report.doctrinesPassed).toBe(6);
    expect(report.totalHopsExecuted).toBe(60);
    expect(report.allBitExact).toBe(true);
    expect(report.unboundedMemoryGrowth).toBe(false);
    expect(report.globalMaxPayloadBytes).toBeLessThanOrEqual(MAX_CHECKPOINT_BYTES);
    for (const r of report.results) {
      expect(r.pass).toBe(true);
      expect(r.stateHashMatch).toBe(true);
      expect(r.aarChecksumMatch).toBe(true);
      expect(r.routeMatch).toBe(true);
      expect(r.conservationOk).toBe(true);
      expect(r.hopsCompleted).toBe(10);
      expect(r.finalTick).toBe(200);
    }
  });

  it('maintains bit-exact 10-hop soak parity for theater_meta_router_v1 in rescue mode (river_crossing -> attention_v2)', () => {
    const res = runD129DoctrineTenHopSoak('theater_meta_router_v1', SEED_D129_SEALED_MIN + 7, 'rescue');
    expect(res.pass).toBe(true);
    expect(res.resolvedDoctrine).toBe('attention_v2');
    expect(res.resolvedWeightDigest).toBe('03471acd56ab9389');
    expect(res.stateHashMatch).toBe(true);
    expect(res.aarChecksumMatch).toBe(true);
  });

  it('rejects >= 250 adversarial fuzz vectors with 0 silent accepts and 0 uncaught crashes', () => {
    const summary = runD129FuzzAudit(SEED_D129_DEFAULT + 100);
    expect(summary.totalVectors).toBeGreaterThanOrEqual(250);
    expect(summary.unexpectedlyAccepted).toBe(0);
    expect(summary.uncaughtCrashes).toBe(0);
    expect(summary.rejectedVectors).toBe(summary.totalVectors);
    expect(summary.failures).toEqual([]);
  });
});
