import { describe, expect, it } from 'vitest';
import {
  exportAarJson,
  verifyAarJson,
} from '../apps/web/src/commandRoom/aarExport.js';
import {
  assertSeedInRange,
  classifySeedPartition,
  isAllowedSeed,
} from '../apps/web/src/commandRoom/challenge.js';
import {
  D108_XSS_PAYLOADS,
  createBaseD108AarReport,
  generateD108FuzzVectors,
  runD108FuzzSuite,
  runD108XssAndTelemetryAudit,
} from '../apps/web/src/commandRoom/d108AuditHarness.js';
import { CommandRoomSession } from '../apps/web/src/commandRoom/engine.js';
import {
  createDistilledV3Memory,
  createNeuralNemesisMemory,
  decideAttentionV2,
  decideDistilledV3,
  decideNeuralNemesis,
} from '../apps/web/src/commandRoom/neuralModels.js';
import {
  createReplayFrame,
} from '../apps/web/src/commandRoom/replay.js';
import {
  SEED_D101_DEFAULT,
  SEED_D104_DEFAULT,
  SEED_D108_DEFAULT,
  SEED_D108_DEV_MAX,
  SEED_D108_MAX,
  SEED_D108_MIN,
  SEED_D108_SEALED_MIN,
  SEED_D78_DEFAULT,
  SEED_D85_DEFAULT,
  SEED_D87_DEFAULT,
  SEED_D91_DEFAULT,
  SEED_D94_DEFAULT,
  SEED_D98_DEFAULT,
  SEED_DEFAULT,
  type AiDoctrine,
  type CommandRoomMode,
  type FogSnapshot,
} from '../apps/web/src/commandRoom/types.js';

const D108_DEV_SEED = SEED_D108_DEFAULT;
const D108_SEALED_SEED = 176_900_007;
const ASTRA_SEEDS = [67_000_000, 68_500_000, 69_999_999];

function mutateUnspottedFriendlyUnits(session: CommandRoomSession, deltaTag: number): number {
  const internalSim = (session as unknown as {
    sim: {
      formations: Array<{
        armyId: number;
        centroidX: number;
        centroidZ: number;
        aliveCount: number;
        routingCount: number;
        engagedCount: number;
        facing: number;
        cohesion?: number;
        unitType: string;
      }>;
    };
  }).sim;

  const enemyFormations = internalSim.formations.filter((f) => f.armyId === 1 && f.aliveCount > 0);
  const enemySightSq = (unitType: string, routing: number, alive: number): number => {
    const base =
      unitType.includes('cavalry') || unitType.includes('rider') || unitType.includes('outrider')
        ? 68
        : unitType.includes('archer') || unitType.includes('relay') || unitType.includes('support')
          ? 60
          : 48;
    const r = routing / Math.max(1, alive) > 0.5 ? base * 0.7 : base;
    return r * r;
  };

  let mutatedCount = 0;
  for (const f of internalSim.formations) {
    if (f.armyId !== 0 || f.aliveCount <= 0) continue;
    const spotted = enemyFormations.some((e) => {
      const dx = f.centroidX - e.centroidX;
      const dz = f.centroidZ - e.centroidZ;
      return dx * dx + dz * dz <= enemySightSq(e.unitType, e.routingCount, e.aliveCount);
    });
    if (spotted) continue;

    f.centroidX = 250 + deltaTag * 10;
    f.centroidZ = -260 - deltaTag * 10;
    f.aliveCount = Math.max(1, Math.min(f.aliveCount, 3 + (deltaTag % 5)));
    f.routingCount = deltaTag % 2 === 0 ? f.aliveCount : 0;
    f.engagedCount = deltaTag % 2 === 0 ? 1 : 0;
    f.facing = (deltaTag * 1.1) % (Math.PI * 2);
    if (typeof f.cohesion === 'number') {
      f.cohesion = deltaTag % 2 === 0 ? 0.05 : 0.99;
    }
    mutatedCount += 1;
  }
  return mutatedCount;
}

describe('BattleLab D108 — Command Room v3.3 Final Adversarial Security, 4-Way Fog-Isolation & Telemetry-Strip Audit', () => {
  it('validates D108 seed partition (176M-176.99M), preserves D71-D104 partitions, and rejects Astra seeds', () => {
    expect(isAllowedSeed(SEED_D108_MIN)).toBe(true);
    expect(isAllowedSeed(SEED_D108_DEV_MAX)).toBe(true);
    expect(isAllowedSeed(SEED_D108_SEALED_MIN)).toBe(true);
    expect(isAllowedSeed(SEED_D108_MAX)).toBe(true);

    expect(classifySeedPartition(SEED_D108_MIN)).toBe('dev');
    expect(classifySeedPartition(SEED_D108_DEV_MAX)).toBe('dev');
    expect(classifySeedPartition(SEED_D108_SEALED_MIN)).toBe('sealed');
    expect(classifySeedPartition(SEED_D108_MAX)).toBe('sealed');

    for (const s of [
      SEED_DEFAULT,
      SEED_D78_DEFAULT,
      SEED_D85_DEFAULT,
      SEED_D87_DEFAULT,
      SEED_D91_DEFAULT,
      SEED_D94_DEFAULT,
      SEED_D98_DEFAULT,
      SEED_D101_DEFAULT,
      SEED_D104_DEFAULT,
    ]) {
      expect(isAllowedSeed(s)).toBe(true);
      expect(classifySeedPartition(s)).toBe('dev');
    }

    expect(isAllowedSeed(SEED_D108_MIN - 1)).toBe(false);
    expect(isAllowedSeed(SEED_D108_MAX + 1)).toBe(false);
    for (const astra of ASTRA_SEEDS) {
      expect(isAllowedSeed(astra)).toBe(false);
      expect(() => assertSeedInRange(astra)).toThrow(RangeError);
    }
  });

  it('proves 4-way doctrine fog-isolation invariance under unspotted friendly mutations and Spectator ON/OFF', () => {
    const modes: CommandRoomMode[] = ['standard', 'rescue', 'campaign', 'puzzle'];
    const seeds = [D108_DEV_SEED, D108_SEALED_SEED];
    const doctrines: AiDoctrine[] = ['scripted', 'neural_nemesis', 'distilled_v3', 'attention_v2'];

    for (const mode of modes) {
      for (const seed of seeds) {
        for (const doctrine of doctrines) {
          const sBase = new CommandRoomSession({ mode, seed, aiDoctrine: doctrine, spectator: false });
          const sMutSpec = new CommandRoomSession({ mode, seed, aiDoctrine: doctrine, spectator: true });

          sBase.stepTicks(20);
          sMutSpec.stepTicks(20);

          const obsBefore = sBase.getEnemyFogObservation();
          const obsSpecBefore = sMutSpec.getEnemyFogObservation();
          expect(obsBefore.fogSafe).toBe(true);
          expect(obsSpecBefore).toEqual(obsBefore);

          // Mutate all unspotted friendly formations on the Spectator-ON session
          mutateUnspottedFriendlyUnits(sMutSpec, 1);
          const obsAfterMutSpecOn = sMutSpec.getEnemyFogObservation();
          expect(JSON.stringify(obsAfterMutSpecOn)).toBe(JSON.stringify(obsBefore));

          // Toggle Spectator OFF and mutate again
          sMutSpec.setSpectator(false);
          mutateUnspottedFriendlyUnits(sMutSpec, 2);
          const obsAfterMutSpecOff = sMutSpec.getEnemyFogObservation();
          expect(JSON.stringify(obsAfterMutSpecOff)).toBe(JSON.stringify(obsBefore));

          // Verify ALL neural doctrine decisions are 100% bit-exact identical
          const nemesisBase = decideNeuralNemesis(obsBefore, createNeuralNemesisMemory());
          const nemesisMut = decideNeuralNemesis(obsAfterMutSpecOn, createNeuralNemesisMemory());
          expect(JSON.stringify(nemesisMut)).toBe(JSON.stringify(nemesisBase));

          const distilledBase = decideDistilledV3(obsBefore, createDistilledV3Memory());
          const distilledMut = decideDistilledV3(obsAfterMutSpecOn, createDistilledV3Memory());
          expect(JSON.stringify(distilledMut)).toBe(JSON.stringify(distilledBase));

          const attnV2Base = decideAttentionV2(obsBefore, createNeuralNemesisMemory());
          const attnV2Mut = decideAttentionV2(obsAfterMutSpecOn, createNeuralNemesisMemory());
          expect(JSON.stringify(attnV2Mut)).toBe(JSON.stringify(attnV2Base));
        }
      }
    }
  });

  it('rejects 100% of 1,260 adversarial fuzz vectors across AAR v3.3, challenge, campaign token, replay, and telemetry strip', () => {
    const session = new CommandRoomSession({
      mode: 'standard',
      seed: D108_DEV_SEED,
      aiDoctrine: 'attention_v2',
      refusalGateMode: 'mlp_v4',
    });
    session.stepTicks(20);
    const vectors = generateD108FuzzVectors(D108_DEV_SEED);
    expect(vectors.length).toBeGreaterThanOrEqual(1200);

    const summary = runD108FuzzSuite(session.getState(), vectors);
    expect(summary.unexpectedlyAccepted).toEqual([]);
    expect(summary.rejectedVectors).toBe(summary.totalVectors);
    expect(summary.byTarget.aar.rejected).toBe(summary.byTarget.aar.total);
    expect(summary.byTarget.challenge.rejected).toBe(summary.byTarget.challenge.total);
    expect(summary.byTarget.campaign_token.rejected).toBe(summary.byTarget.campaign_token.total);
    expect(summary.byTarget.replay.rejected).toBe(summary.byTarget.replay.total);
    expect(summary.byTarget.telemetry_strip.rejected).toBe(summary.byTarget.telemetry_strip.total);
  });

  it('strips unspotted enemy units inside createReplayFrame before hashing fogFrameHash', () => {
    const baseSnap: FogSnapshot = {
      mode: 'standard',
      tick: 20,
      simTime: 1,
      worldHalfW: 100,
      worldHalfD: 100,
      activeSide: 0,
      spectator: true,
      fogActive: false,
      units: [
        {
          index: 0, id: 'f0', name: 'Friendly', side: 0, unitType: 'infantry',
          x: -40, z: 0, facing: 0, width: 4, depth: 2, alive: 50, initial: 50,
          routing: 0, engaged: 0, morale: 90, sightRadius: 30, visible: true, isGhost: false, selected: false,
        },
        {
          index: 1, id: 'e1', name: 'HiddenEnemy', side: 1, unitType: 'infantry',
          x: 80, z: 80, facing: 0, width: 4, depth: 2, alive: 50, initial: 50,
          routing: 0, engaged: 0, morale: 90, sightRadius: 30, visible: false, isGhost: false, selected: false,
        },
      ],
      objectives: [],
      waypoints: [],
    };
    const mutatedHidden: FogSnapshot = {
      ...baseSnap,
      units: [
        baseSnap.units[0],
        { ...baseSnap.units[1], x: -95, z: -95, alive: 1 },
      ],
    };

    const frameA = createReplayFrame(0, baseSnap, baseSnap);
    const frameB = createReplayFrame(0, mutatedHidden, mutatedHidden);
    expect(frameA.fogSnapshot.units.map((u) => u.id)).toEqual(['f0']);
    expect(frameB.fogSnapshot.units.map((u) => u.id)).toEqual(['f0']);
    expect(frameA.fogFrameHash).toBe(frameB.fogFrameHash);
  });

  it('round-trips valid AAR JSON with attention_v2 telemetry fields and escapes all hostile XSS/bidi/non-finite payloads', () => {
    const report = createBaseD108AarReport(D108_SEALED_SEED);
    const json = exportAarJson(report);
    const verified = verifyAarJson(json);
    expect(verified.ok).toBe(true);
    if (verified.ok) {
      expect(verified.bundle.seed).toBe(D108_SEALED_SEED);
      expect(verified.bundle.partition).toBe('sealed');
      expect(verified.bundle.aiDoctrine).toBe('attention_v2');
      expect(verified.bundle.lastAiDecisionLatencyMs).toBe(0.16);
      expect(verified.bundle.estimatedSoldiersSaved).toBe(24);
    }

    const session = new CommandRoomSession({
      mode: 'standard',
      seed: D108_DEV_SEED,
      aiDoctrine: 'attention_v2',
      refusalGateMode: 'mlp_v4',
    });
    const xssAudit = runD108XssAndTelemetryAudit(session.getState());
    expect(xssAudit.payloadCount).toBe(D108_XSS_PAYLOADS.length);
    expect(xssAudit.prototypePolluted).toBe(false);
    expect(xssAudit.failures).toEqual([]);
  });
});
