import { describe, expect, it } from 'vitest';
import { runD142V3ParityCheck } from '../packages/simulation-core/src/v4/d142_true_symmetric_trilogy_and_router_v3/audit.js';
import {
  assertSeedInRange,
  classifySeedPartition,
  isAllowedSeed,
} from '../apps/web/src/commandRoom/challenge.js';
import { verifyCheckpointJson } from '../apps/web/src/commandRoom/checkpoint.js';
import { CommandRoomSession } from '../apps/web/src/commandRoom/engine.js';
import {
  renderCommandRoomMarkup,
  renderSymmetryHud,
} from '../apps/web/src/commandRoom/render.js';
import {
  D184_ALL_GATES_PASS,
  D184_ARENA,
  D184_CHALLENGER_ROUTER_DIGEST,
  D184_CHALLENGER_ROUTER_ID,
  D184_CHALLENGER_WINS,
  D184_CHAMPION_ROUTER_DIGEST,
  D184_CHAMPION_ROUTER_ID,
  D184_CHAMPION_WINS,
  D184_CHECKPOINT_LEGS_LABEL,
  D184_CHECKPOINT_LEGS_PASSED,
  D184_CHECKPOINT_LEGS_TOTAL,
  D184_CHECKPOINT_TICKS,
  D184_DRAWS,
  D184_MARATHON_DIGEST,
  D184_MATCH1_CASUALTIES,
  D184_MATCH1_CASUALTY_PCT,
  D184_MATCH1_FINAL_DIGEST,
  D184_MATCH1_FIRST_KILL_TICK,
  D184_MATCH2_CASUALTIES,
  D184_MATCH2_CASUALTY_PCT,
  D184_MATCH2_FINAL_DIGEST,
  D184_MATCH2_FIRST_KILL_TICK,
  D184_MAX_HEAP_DELTA_MB,
  D184_MAX_HEAP_DELTA_MB_EXACT,
  D184_MAX_RSS_DELTA_MB,
  D184_MAX_RSS_DELTA_MB_EXACT,
  D184_MEAN_TICK_MS,
  D184_MEAN_TICK_MS_EXACT,
  D184_P95_TICK_MS,
  D184_P95_TICK_MS_EXACT,
  D184_Q4_MEAN_TICK_MS,
  D184_Q4_MEAN_TICK_MS_EXACT,
  D184_REPORT_DIGEST,
  D184_ROUTER_V4_INFERENCE_MEAN_MS,
  D184_ROUTER_V4_INFERENCE_MEAN_MS_EXACT,
  D184_ROUTER_V4_V3_INFERENCE_MEAN_MS,
  D184_ROUTER_V4_V3_INFERENCE_MEAN_MS_EXACT,
  D184_SEED,
  D184_SERIES_LABEL,
  D184_SOLDIERS_PER_MATCH,
  D184_TICKS_PER_MATCH,
  D184_TOTAL_ALL_TICKS_SIMULATED,
  D184_TOTAL_CASUALTIES,
  D184_TOTAL_CHAINED_RESUME_TICKS,
  D184_TOTAL_MATCHES,
  D184_TOTAL_TICKS_SIMULATED,
  D184_TOTAL_VIOLATIONS,
  D184_V3_PARITY_DIGEST,
  D184_VIOLATIONS,
  SEED_D186_DEFAULT,
  SEED_D186_DEV_MAX,
  SEED_D186_MAX,
  SEED_D186_MIN,
  SEED_D186_SEALED_MIN,
} from '../apps/web/src/commandRoom/types.js';

describe('BattleLab D186 — Command Room v3.15 (D184 4,800-Tick Marathon Endurance Combat Soak Badge)', () => {
  it('enforces the isolated 255M seed namespace with dev/sealed partitions and checkpoint schema compatibility', () => {
    expect(SEED_D186_MIN).toBe(255_000_000);
    expect(SEED_D186_DEV_MAX).toBe(255_849_999);
    expect(SEED_D186_SEALED_MIN).toBe(255_850_000);
    expect(SEED_D186_MAX).toBe(255_999_999);
    expect(SEED_D186_DEFAULT).toBe(255_500_001);

    expect(isAllowedSeed(SEED_D186_DEFAULT)).toBe(true);
    expect(isAllowedSeed(SEED_D186_MIN)).toBe(true);
    expect(isAllowedSeed(SEED_D186_MAX)).toBe(true);
    expect(assertSeedInRange(SEED_D186_DEFAULT)).toBe(SEED_D186_DEFAULT);
    expect(classifySeedPartition(SEED_D186_DEFAULT)).toBe('dev');
    expect(classifySeedPartition(SEED_D186_DEV_MAX)).toBe('dev');
    expect(classifySeedPartition(SEED_D186_SEALED_MIN)).toBe('sealed');
    expect(classifySeedPartition(SEED_D186_MAX)).toBe('sealed');

    expect(isAllowedSeed(SEED_D186_MIN - 1)).toBe(false);
    expect(isAllowedSeed(SEED_D186_MAX + 1)).toBe(false);
    expect(() => assertSeedInRange(SEED_D186_MAX + 1)).toThrow(/D186 \[255000000, 255999999\]/);

    // Checkpoint v1 round-trip compatibility with 255M seed
    const session = new CommandRoomSession({
      mode: 'standard',
      seed: SEED_D186_DEFAULT,
      symmetricArenaMode: true,
      symmetricArenaId: 'v4_true_symmetric_ridge',
      aiDoctrine: 'theater_meta_router_v4',
    });
    session.stepTicks(10);
    const json = session.exportCheckpoint();
    const validated = verifyCheckpointJson(json);
    expect(validated.ok).toBe(true);
    if (validated.ok) {
      expect(validated.payload.v).toBe(1);
      expect(validated.payload.kind).toBe('battlelab-command-room-v35-checkpoint');
      expect(validated.payload.seed).toBe(SEED_D186_DEFAULT);
      expect(validated.payload.partition).toBe('dev');
    }
  });

  it('locks verified D184 4,800-tick marathon endurance constants and canonical digest', () => {
    expect(D184_REPORT_DIGEST).toBe('24a6ec8c02964f7c');
    expect(D184_MARATHON_DIGEST).toBe('24a6ec8c02964f7c');
    expect(D184_ARENA).toBe('v4_true_symmetric_ridge');
    expect(D184_SEED).toBe(253_000_001);
    expect(D184_CHAMPION_ROUTER_ID).toBe('theater_meta_router_v4');
    expect(D184_CHAMPION_ROUTER_DIGEST).toBe('d62f8badd72b860a');
    expect(D184_CHALLENGER_ROUTER_ID).toBe('theater_meta_router_v4_v3');
    expect(D184_CHALLENGER_ROUTER_DIGEST).toBe('4e694aabcb43368f');
    expect(D184_V3_PARITY_DIGEST).toBe('261fe2f9743dce02');
    expect(D184_SOLDIERS_PER_MATCH).toBe(10_000);
    expect(D184_TOTAL_MATCHES).toBe(2);
    expect(D184_TICKS_PER_MATCH).toBe(4_800);
    expect(D184_TOTAL_TICKS_SIMULATED).toBe(9_600);
    expect(D184_TOTAL_CHAINED_RESUME_TICKS).toBe(7_200);
    expect(D184_TOTAL_ALL_TICKS_SIMULATED).toBe(16_800);
    expect(D184_SERIES_LABEL).toBe('router_v4 2–0 vs router_v4_v3');
    expect(D184_CHAMPION_WINS).toBe(2);
    expect(D184_CHALLENGER_WINS).toBe(0);
    expect(D184_DRAWS).toBe(0);
    expect(D184_TOTAL_CASUALTIES).toBe(7_879);
    expect(D184_MATCH1_CASUALTIES + D184_MATCH2_CASUALTIES).toBe(D184_TOTAL_CASUALTIES);
    expect(D184_MATCH1_CASUALTIES).toBe(3_972);
    expect(D184_MATCH2_CASUALTIES).toBe(3_907);
    expect(D184_MATCH1_CASUALTY_PCT).toBe(39.72);
    expect(D184_MATCH2_CASUALTY_PCT).toBe(39.07);
    expect(D184_MATCH1_FIRST_KILL_TICK).toBe(513);
    expect(D184_MATCH2_FIRST_KILL_TICK).toBe(512);
    expect(D184_MATCH1_FINAL_DIGEST).toBe('5dfebb37c6643ff4');
    expect(D184_MATCH2_FINAL_DIGEST).toBe('94a3e5269fdf67dc');
    expect(D184_CHECKPOINT_LEGS_PASSED).toBe(6);
    expect(D184_CHECKPOINT_LEGS_TOTAL).toBe(6);
    expect(D184_CHECKPOINT_LEGS_LABEL).toBe('6/6');
    expect(D184_CHECKPOINT_TICKS).toEqual([0, 1_200, 2_400, 3_600, 4_800]);
    expect(D184_TOTAL_VIOLATIONS).toBe(0);
    expect(D184_VIOLATIONS).toEqual({ conservation: 0, trueDead: 0, fogLeak: 0, nanInfinity: 0 });
    expect(D184_MAX_RSS_DELTA_MB).toBe(22.66);
    expect(D184_MAX_RSS_DELTA_MB_EXACT).toBe(22.6602);
    expect(D184_MAX_HEAP_DELTA_MB).toBe(15.03);
    expect(D184_MAX_HEAP_DELTA_MB_EXACT).toBe(15.0334);
    expect(D184_MEAN_TICK_MS).toBe(10.97);
    expect(D184_MEAN_TICK_MS_EXACT).toBe(10.9685);
    expect(D184_P95_TICK_MS).toBe(18.79);
    expect(D184_P95_TICK_MS_EXACT).toBe(18.7911);
    expect(D184_Q4_MEAN_TICK_MS).toBe(8.75);
    expect(D184_Q4_MEAN_TICK_MS_EXACT).toBe(8.7503);
    expect(D184_ROUTER_V4_INFERENCE_MEAN_MS).toBe(0.050);
    expect(D184_ROUTER_V4_INFERENCE_MEAN_MS_EXACT).toBe(0.0499);
    expect(D184_ROUTER_V4_V3_INFERENCE_MEAN_MS).toBe(0.041);
    expect(D184_ROUTER_V4_V3_INFERENCE_MEAN_MS_EXACT).toBe(0.0405);
    expect(D184_ALL_GATES_PASS).toBe(true);
  });

  it('renders #cr-d184-marathon-soak-badge inside #cr-symmetry-hud while preserving ALL prior HUD elements', () => {
    const s = new CommandRoomSession({
      mode: 'standard',
      seed: SEED_D186_DEFAULT,
      symmetricArenaMode: true,
      symmetricArenaId: 'v4_true_symmetric_ridge',
      aiDoctrine: 'theater_meta_router_v4',
    });
    s.stepTicks(10);
    const st = s.getState();

    const hud = renderSymmetryHud(st);
    expect(hud).toContain('id="cr-symmetry-hud"');
    expect(hud).toContain('True-Symmetric Arena &amp; Promotion Telemetry (v3.16)');

    // D184 marathon badge assertions
    expect(hud).toContain('id="cr-d184-marathon-soak-badge"');
    expect(hud).toContain('id="cr-d184-pill"');
    expect(hud).toContain('router_v4 2–0 vs router_v4_v3');
    expect(hud).toContain('v4_true_symmetric_ridge');
    expect(hud).toContain('253000001');
    expect(hud).toContain('4,800');
    expect(hud).toContain('7,879');
    expect(hud).toContain('3,972');
    expect(hud).toContain('39.72%');
    expect(hud).toContain('3,907');
    expect(hud).toContain('39.07%');
    expect(hud).toContain('513');
    expect(hud).toContain('512');
    expect(hud).toContain('6/6');
    expect(hud).toContain('5dfebb37c6643ff4');
    expect(hud).toContain('94a3e5269fdf67dc');
    expect(hud).toContain('+22.66 MB');
    expect(hud).toContain('+15.03 MB');
    expect(hud).toContain('10.97 ms');
    expect(hud).toContain('18.79 ms');
    expect(hud).toContain('8.75 ms');
    expect(hud).toContain('0.050 ms');
    expect(hud).toContain('0.041 ms');
    expect(hud).toContain('24a6ec8c02964f7c');

    // Preserved prior badges
    expect(hud).toContain('id="cr-d180-triad-soak-badge"');
    expect(hud).toContain('id="cr-d176-combat-soak-badge"');
    expect(hud).toContain('id="cr-d174-challenger-soak-badge"');
    expect(hud).toContain('id="cr-d170-division-badge"');
    expect(hud).toContain('id="cr-d169-dossier-badge"');
    expect(hud).toContain('id="cr-d162-scorecard"');
    expect(hud).toContain('id="cr-d162-pooled-48"');
    expect(hud).toContain('id="cr-d162-verdict"');
    expect(hud).toContain('id="cr-d158-champion-badge"');
    expect(hud).toContain('id="cr-d158-verdict"');
    expect(hud).toContain('id="cr-d155-verdict"');
    expect(hud).toContain('id="cr-d157-verdict"');
    expect(hud).toContain('id="cr-d151-verdict"');
    expect(hud).toContain('id="cr-d145-verdict"');

    const markup = renderCommandRoomMarkup(st);
    expect(markup).toContain('Command Room v3.16');
    expect(markup).toContain('cr-d184-marathon-soak-badge');
    expect(markup).toContain('cr-d180-triad-soak-badge');
    expect(markup).toContain('cr-d176-combat-soak-badge');
    expect(markup).toContain('cr-d174-challenger-soak-badge');
  });

  it('preserves exact V3 parity (contestedRidge 133000010 tick 200 digest 261fe2f9743dce02)', () => {
    const parity = runD142V3ParityCheck();
    expect(parity.pass).toBe(true);
    expect(parity.digest).toBe('261fe2f9743dce02');
  });
});
