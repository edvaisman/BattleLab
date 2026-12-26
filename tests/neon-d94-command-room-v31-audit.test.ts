import { describe, expect, it } from 'vitest';
import {
  CommandRoomSession,
  exportAarMarkdown,
  verifyAarJson,
  type CommandRoomMode,
} from '../apps/web/src/commandRoom/index.js';
import {
  generateD94FuzzVectors,
  runD94FuzzSuite,
  runXssAndRefusalBadgeAudit,
} from '../apps/web/src/commandRoom/d94AuditHarness.js';
import {
  COMMAND_ROOM_MODES,
  SEED_D94_DEFAULT,
} from '../apps/web/src/commandRoom/types.js';
import {
  classifySeedPartition,
  importCampaignToken,
  isAllowedSeed,
} from '../apps/web/src/commandRoom/challenge.js';
import { exportAarJson } from '../apps/web/src/commandRoom/aarExport.js';

const DEV_SEED = SEED_D94_DEFAULT; // 162,100,001
const SEALED_SEED = 162_850_001; // final 15% sealed (162,850,000–162,999,999)

function findUnspottedFriendlyIndices(ctrl: CommandRoomSession): number[] {
  const sim = (ctrl as unknown as {
    sim: {
      formations: Array<{
        index: number;
        armyId: number;
        centroidX: number;
        centroidZ: number;
        aliveCount: number;
        routingCount: number;
      }>;
    };
  }).sim;

  const enemySight = sim.formations
    .filter((f) => f.armyId === 1 && f.aliveCount > 0)
    .map((f) => ({ x: f.centroidX, z: f.centroidZ, r: 90 }));

  return sim.formations
    .filter((f) => f.armyId === 0 && f.aliveCount > 0)
    .filter((f) =>
      enemySight.every((c) => {
        const dx = f.centroidX - c.x;
        const dz = f.centroidZ - c.z;
        return dx * dx + dz * dz > c.r * c.r;
      }),
    )
    .map((f) => f.index);
}

describe('BattleLab D94 — Command Room v3.1 Adversarial Security, Neural Fog-Isolation & Refusal-Badge Audit', () => {
  it('enforces D94 seed partition (162M dev / 162.85M sealed) and rejects Astra seeds (67M–69.99M)', () => {
    expect(isAllowedSeed(DEV_SEED)).toBe(true);
    expect(classifySeedPartition(DEV_SEED)).toBe('dev');
    expect(isAllowedSeed(SEALED_SEED)).toBe(true);
    expect(classifySeedPartition(SEALED_SEED)).toBe('sealed');
    expect(isAllowedSeed(162_000_000)).toBe(true);
    expect(isAllowedSeed(162_999_999)).toBe(true);
    expect(isAllowedSeed(67_000_000)).toBe(false);
    expect(isAllowedSeed(68_500_000)).toBe(false);
    expect(isAllowedSeed(69_999_999)).toBe(false);
  });

  it('Neural Nemesis Fog-Isolation Torture Test: 100% bit-exact invariant to unspotted friendly mutations & Spectator ON across all 4 modes on dev/sealed seeds', () => {
    const seeds = [DEV_SEED, SEALED_SEED];
    const modes: CommandRoomMode[] = COMMAND_ROOM_MODES.map((m) => m.id);

    for (const seed of seeds) {
      for (const mode of modes) {
        const ctrlA = new CommandRoomSession({
          seed,
          mode,
          aiDoctrine: 'neural_nemesis',
          refusalGateMode: 'mlp_v4',
          spectator: false,
        });
        const ctrlB = new CommandRoomSession({
          seed,
          mode,
          aiDoctrine: 'neural_nemesis',
          refusalGateMode: 'mlp_v4',
          spectator: true, // Player Spectator ON!
        });

        const simB = (ctrlB as unknown as {
          sim: {
            formations: Array<{
              index: number;
              armyId: number;
              centroidX: number;
              centroidZ: number;
              aliveCount: number;
              routingCount: number;
              morale?: number;
              stamina?: number;
            }>;
          };
        }).sim;

        const enemyForms = simB.formations.filter((item) => item.armyId === 1 && item.aliveCount > 0);
        const hiddenIndices = findUnspottedFriendlyIndices(ctrlB);
        for (const idx of hiddenIndices) {
          const f = simB.formations.find((item) => item.index === idx);
          if (!f) continue;
          let nearest = enemyForms[0];
          let bestDistSq = Infinity;
          for (const e of enemyForms) {
            const dsq = (f.centroidX - e.centroidX) ** 2 + (f.centroidZ - e.centroidZ) ** 2;
            if (dsq < bestDistSq) {
              bestDistSq = dsq;
              nearest = e;
            }
          }
          if (nearest) {
            const vx = f.centroidX - nearest.centroidX;
            const vz = f.centroidZ - nearest.centroidZ;
            const len = Math.hypot(vx, vz) || 1;
            const candX = f.centroidX + (vx / len) * 15;
            const candZ = f.centroidZ + (vz / len) * 15;
            const stillHidden = enemyForms.every(
              (e) => (candX - e.centroidX) ** 2 + (candZ - e.centroidZ) ** 2 > 90 * 90,
            );
            if (stillHidden) {
              f.centroidX = candX;
              f.centroidZ = candZ;
            }
          }
          f.aliveCount = Math.max(1, Math.floor(f.aliveCount * 0.25));
          f.routingCount = Math.floor(f.aliveCount * 0.5);
          if (typeof f.morale === 'number') f.morale = 5;
          if (typeof f.stamina === 'number') f.stamina = 0.05;
        }

        const obsA = ctrlA.getEnemyFogObservation();
        const obsB = ctrlB.getEnemyFogObservation();
        expect(obsB).toEqual(obsA);
        expect(obsA.fogSafe).toBe(true);
        expect(obsB.fogSafe).toBe(true);

        // Advance both to trigger runNeuralNemesisStep() at tick 20
        ctrlA.stepTicks(20);
        ctrlB.stepTicks(20);

        const stateA = ctrlA.getState();
        const stateB = ctrlB.getState();
        expect(stateB.lastNeuralDecision).toEqual(stateA.lastNeuralDecision);
        expect(stateA.lastNeuralDecision?.fogSafe).toBe(true);
        expect(stateB.lastNeuralDecision?.fogSafe).toBe(true);
      }
    }
  });

  it('MLP v4 Refusal-Badge & XSS Audit: zero unescaped HTML, bidi/control chars, NaN/Infinity leaks, or prototype pollution', () => {
    const ctrl = new CommandRoomSession({
      seed: DEV_SEED,
      mode: 'standard',
      aiDoctrine: 'neural_nemesis',
      refusalGateMode: 'mlp_v4',
    });
    const result = runXssAndRefusalBadgeAudit(ctrl.getState());
    expect(result.payloadCount).toBeGreaterThanOrEqual(12);
    expect(result.prototypePolluted).toBe(false);
    expect(result.failures).toEqual([]);

    // Verify non-finite refusalCount is clamped safely during exportAarJson round-trip.
    const report = ctrl.getState().aar;
    const json = exportAarJson({ ...report, refusalCount: Number.NaN });
    const verified = verifyAarJson(json);
    expect(verified.ok).toBe(true);
    if (verified.ok) {
      expect(verified.bundle.refusalCount).toBe(0);
    }
  });

  it('850+ Vector Fuzz Suite: rejects 100% of adversarial vectors across aar, challenge, campaign_token, and replay', () => {
    const vectors = generateD94FuzzVectors(DEV_SEED);
    expect(vectors.length).toBeGreaterThanOrEqual(850);
    const summary = runD94FuzzSuite(vectors);
    expect(summary.unexpectedlyAccepted).toEqual([]);
    expect(summary.rejectedVectors).toBe(summary.totalVectors);
    expect(summary.byTarget.aar.rejected).toBe(summary.byTarget.aar.total);
    expect(summary.byTarget.challenge.rejected).toBe(summary.byTarget.challenge.total);
    expect(summary.byTarget.campaign_token.rejected).toBe(summary.byTarget.campaign_token.total);
    expect(summary.byTarget.replay.rejected).toBe(summary.byTarget.replay.total);
  });

  it('Full 8-Day Ashford Valley Neural Campaign E2E Round-Trip with Neural Nemesis + MLP v4 Gate on dev & sealed seeds', () => {
    for (const seed of [DEV_SEED, SEALED_SEED]) {
      const ctrl = new CommandRoomSession({
        seed,
        mode: 'campaign',
        aiDoctrine: 'neural_nemesis',
        refusalGateMode: 'mlp_v4',
      });
      ctrl.setHeatmapLayer('combined');

      for (let day = 1; day <= 8; day++) {
        ctrl.applyIntentPlan(day % 2 === 0 ? 'hold-crossing' : 'rescue-escort');
        ctrl.stepTicks(20);
        const state = ctrl.getState();
        if (state.campaign.outcome !== 'ongoing') break;
        const nextId = state.campaign.nextOptions[0]?.id;
        ctrl.advanceCampaignEngagement(nextId);
      }

      const finalState = ctrl.getState();
      expect(finalState.aiDoctrine).toBe('neural_nemesis');
      expect(finalState.refusalGateMode).toBe('mlp_v4');
      expect(finalState.campaign.day).toBe(8);
      expect(finalState.replay.frameCount).toBeGreaterThan(0);

      // Replay scrubbing check (fog-safe)
      ctrl.seekReplay(0);
      const scrubbed = ctrl.getState();
      expect(scrubbed.replay.scrubbing).toBe(true);
      expect(scrubbed.replay.fogSafe).toBe(true);
      ctrl.exitReplay();

      // Heatmap fog-isolation check
      const heatmap = ctrl.getHeatmap();
      expect(heatmap.fogSafe).toBe(true);

      // Campaign fork token round-trip
      const token = ctrl.exportCampaignForkToken();
      const imported = importCampaignToken(token);
      expect(imported.ok).toBe(true);

      // AAR JSON & Markdown round-trip
      const aarJson = ctrl.exportAarJson();
      const verified = verifyAarJson(aarJson);
      expect(verified.ok).toBe(true);
      if (verified.ok) {
        expect(verified.bundle.seed).toBe(seed);
        expect(verified.bundle.partition).toBe(seed >= 162_850_000 ? 'sealed' : 'dev');
        expect(verified.bundle.aiDoctrine).toBe('neural_nemesis');
        expect(verified.bundle.refusalGateMode).toBe('mlp_v4');
        expect(typeof verified.bundle.refusalCount).toBe('number');
      }
      const aarMd = exportAarMarkdown(ctrl.getState().aar);
      expect(aarMd).toContain('neural_nemesis');
      expect(aarMd).toContain('mlp_v4');
    }
  });
});
