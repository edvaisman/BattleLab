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
  D184_CHECKPOINT_LEGS_PASSED,
  D184_CHECKPOINT_LEGS_TOTAL,
  D184_TOTAL_CASUALTIES,
  D188_ALL_GATES_PASS,
  D188_CHALLENGER_ROUTER_DIGEST,
  D188_CHALLENGER_ROUTER_ID,
  D188_CHALLENGER_WINS,
  D188_CHAMPION_ROUTER_DIGEST,
  D188_CHAMPION_ROUTER_ID,
  D188_CHAMPION_WINS,
  D188_CHECKPOINT_LEGS_LABEL,
  D188_CHECKPOINT_LEGS_PASSED,
  D188_CHECKPOINT_LEGS_TOTAL,
  D188_CROSSING_ARENA,
  D188_CROSSING_CASUALTIES_PER_MATCH,
  D188_CROSSING_CASUALTIES_TOTAL,
  D188_CROSSING_CASUALTY_PCT,
  D188_CROSSING_CHECKPOINT_LEGS_LABEL,
  D188_CROSSING_CHECKPOINT_LEGS_PASSED,
  D188_CROSSING_CHECKPOINT_LEGS_TOTAL,
  D188_CROSSING_DECISIVE_TICK,
  D188_CROSSING_FIRST_KILL_TICK,
  D188_CROSSING_PEAK_ROUTING,
  D188_CROSSING_SEED,
  D188_CROSSING_SYMMETRY_DIGEST,
  D188_DRAWS,
  D188_MARATHON_DIGEST,
  D188_MAX_HEAP_DELTA_MB,
  D188_MAX_HEAP_DELTA_MB_EXACT,
  D188_MAX_RSS_DELTA_MB,
  D188_MAX_RSS_DELTA_MB_EXACT,
  D188_MEAN_TICK_MS,
  D188_MEAN_TICK_MS_EXACT,
  D188_P95_TICK_MS,
  D188_P95_TICK_MS_EXACT,
  D188_RECORD_LABEL,
  D188_REPORT_DIGEST,
  D188_SOLDIERS_PER_MATCH,
  D188_SUPPLY_ARENA,
  D188_SUPPLY_CASUALTIES_PER_MATCH,
  D188_SUPPLY_CASUALTIES_TOTAL,
  D188_SUPPLY_CASUALTY_PCT,
  D188_SUPPLY_CHECKPOINT_LEGS_LABEL,
  D188_SUPPLY_CHECKPOINT_LEGS_PASSED,
  D188_SUPPLY_CHECKPOINT_LEGS_TOTAL,
  D188_SUPPLY_DECISIVE_TICK,
  D188_SUPPLY_FIRST_KILL_TICK,
  D188_SUPPLY_PEAK_ROUTING,
  D188_SUPPLY_SEED,
  D188_SUPPLY_SYMMETRY_DIGEST,
  D188_SYMMETRY_CHECKED,
  D188_SYMMETRY_LABEL,
  D188_SYMMETRY_MATCHED,
  D188_TOTAL_ARENAS,
  D188_TOTAL_CASUALTIES,
  D188_TOTAL_CHAINED_RESUME_TICKS,
  D188_TOTAL_MATCHES,
  D188_TOTAL_TICKS_SIMULATED,
  D188_TOTAL_VIOLATIONS,
  D188_TRIAD_CHECKPOINT_LEGS_LABEL,
  D188_TRIAD_CHECKPOINT_LEGS_PASSED,
  D188_TRIAD_CHECKPOINT_LEGS_TOTAL,
  D188_TRIAD_TOTAL_CASUALTIES,
  D188_V3_PARITY_DIGEST,
  D188_VIOLATIONS,
  SEED_D190_DEFAULT,
  SEED_D190_DEV_MAX,
  SEED_D190_MAX,
  SEED_D190_MIN,
  SEED_D190_SEALED_MIN,
} from '../apps/web/src/commandRoom/types.js';

describe('BattleLab D190 — Command Room v3.16 (D188 Full 3-Arena 10,000-Soldier Marathon Triad HUD)', () => {
  it('enforces the isolated 259M seed namespace with dev/sealed partitions and checkpoint schema compatibility', () => {
    expect(SEED_D190_MIN).toBe(259_000_000);
    expect(SEED_D190_DEV_MAX).toBe(259_849_999);
    expect(SEED_D190_SEALED_MIN).toBe(259_850_000);
    expect(SEED_D190_MAX).toBe(259_999_999);
    expect(SEED_D190_DEFAULT).toBe(259_500_001);

    expect(isAllowedSeed(SEED_D190_DEFAULT)).toBe(true);
    expect(isAllowedSeed(SEED_D190_MIN)).toBe(true);
    expect(isAllowedSeed(SEED_D190_MAX)).toBe(true);
    expect(assertSeedInRange(SEED_D190_DEFAULT)).toBe(SEED_D190_DEFAULT);
    expect(classifySeedPartition(SEED_D190_DEFAULT)).toBe('dev');
    expect(classifySeedPartition(SEED_D190_DEV_MAX)).toBe('dev');
    expect(classifySeedPartition(SEED_D190_SEALED_MIN)).toBe('sealed');
    expect(classifySeedPartition(SEED_D190_MAX)).toBe('sealed');

    expect(isAllowedSeed(SEED_D190_MIN - 1)).toBe(false);
    expect(isAllowedSeed(SEED_D190_MAX + 1)).toBe(false);
    expect(() => assertSeedInRange(SEED_D190_MAX + 1)).toThrow(/D190 \[259000000, 259999999\]/);

    // Checkpoint v1 round-trip compatibility with 259M seed
    const session = new CommandRoomSession({
      mode: 'standard',
      seed: SEED_D190_DEFAULT,
      symmetricArenaMode: true,
      symmetricArenaId: 'v4_true_symmetric_crossing',
      aiDoctrine: 'theater_meta_router_v4',
    });
    session.stepTicks(10);
    const json = session.exportCheckpoint();
    const validated = verifyCheckpointJson(json);
    expect(validated.ok).toBe(true);
    if (validated.ok) {
      expect(validated.payload.v).toBe(1);
      expect(validated.payload.kind).toBe('battlelab-command-room-v35-checkpoint');
      expect(validated.payload.seed).toBe(SEED_D190_DEFAULT);
      expect(validated.payload.partition).toBe('dev');
    }
  });

  it('locks verified D188 Crossing & Supply marathon triad constants and canonical digest', () => {
    expect(D188_REPORT_DIGEST).toBe('4b1417ef3e18c821');
    expect(D188_MARATHON_DIGEST).toBe('4b1417ef3e18c821');
    expect(D188_CHAMPION_ROUTER_ID).toBe('theater_meta_router_v4');
    expect(D188_CHAMPION_ROUTER_DIGEST).toBe('d62f8badd72b860a');
    expect(D188_CHALLENGER_ROUTER_ID).toBe('theater_meta_router_v4_v3');
    expect(D188_CHALLENGER_ROUTER_DIGEST).toBe('4e694aabcb43368f');
    expect(D188_V3_PARITY_DIGEST).toBe('261fe2f9743dce02');
    expect(D188_SOLDIERS_PER_MATCH).toBe(10_000);
    expect(D188_TOTAL_MATCHES).toBe(4);
    expect(D188_TOTAL_ARENAS).toBe(2);
    expect(D188_TOTAL_TICKS_SIMULATED).toBe(15_032);
    expect(D188_TOTAL_CHAINED_RESUME_TICKS).toBe(10_232);
    expect(D188_RECORD_LABEL).toBe('router_v4 2–2 vs router_v4_v3');
    expect(D188_CHAMPION_WINS).toBe(2);
    expect(D188_CHALLENGER_WINS).toBe(2);
    expect(D188_DRAWS).toBe(0);

    // Crossing
    expect(D188_CROSSING_ARENA).toBe('v4_true_symmetric_crossing');
    expect(D188_CROSSING_SEED).toBe(257_000_001);
    expect(D188_CROSSING_DECISIVE_TICK).toBe(4_029);
    expect(D188_CROSSING_CASUALTIES_PER_MATCH).toBe(2_805);
    expect(D188_CROSSING_CASUALTIES_TOTAL).toBe(5_610);
    expect(D188_CROSSING_CASUALTY_PCT).toBe(28.05);
    expect(D188_CROSSING_PEAK_ROUTING).toBe(1_626);
    expect(D188_CROSSING_FIRST_KILL_TICK).toBe(503);
    expect(D188_CROSSING_CHECKPOINT_LEGS_PASSED).toBe(6);
    expect(D188_CROSSING_CHECKPOINT_LEGS_TOTAL).toBe(6);
    expect(D188_CROSSING_CHECKPOINT_LEGS_LABEL).toBe('6/6');
    expect(D188_CROSSING_SYMMETRY_DIGEST).toBe('fa4659e3f9f06207');

    // Supply
    expect(D188_SUPPLY_ARENA).toBe('v4_true_symmetric_supply');
    expect(D188_SUPPLY_SEED).toBe(257_000_002);
    expect(D188_SUPPLY_DECISIVE_TICK).toBe(3_487);
    expect(D188_SUPPLY_CASUALTIES_PER_MATCH).toBe(3_565);
    expect(D188_SUPPLY_CASUALTIES_TOTAL).toBe(7_130);
    expect(D188_SUPPLY_CASUALTY_PCT).toBe(35.65);
    expect(D188_SUPPLY_PEAK_ROUTING).toBe(488);
    expect(D188_SUPPLY_FIRST_KILL_TICK).toBe(499);
    expect(D188_SUPPLY_CHECKPOINT_LEGS_PASSED).toBe(4);
    expect(D188_SUPPLY_CHECKPOINT_LEGS_TOTAL).toBe(4);
    expect(D188_SUPPLY_CHECKPOINT_LEGS_LABEL).toBe('4/4');
    expect(D188_SUPPLY_SYMMETRY_DIGEST).toBe('f1210317b345e817');

    // Aggregate D188 & full 3-arena triad (D184 + D188)
    expect(D188_CROSSING_CASUALTIES_TOTAL + D188_SUPPLY_CASUALTIES_TOTAL).toBe(D188_TOTAL_CASUALTIES);
    expect(D188_TOTAL_CASUALTIES).toBe(12_740);
    expect(D184_TOTAL_CASUALTIES + D188_TOTAL_CASUALTIES).toBe(D188_TRIAD_TOTAL_CASUALTIES);
    expect(D188_TRIAD_TOTAL_CASUALTIES).toBe(20_619);
    expect(D188_CROSSING_CHECKPOINT_LEGS_PASSED + D188_SUPPLY_CHECKPOINT_LEGS_PASSED).toBe(D188_CHECKPOINT_LEGS_PASSED);
    expect(D188_CHECKPOINT_LEGS_PASSED).toBe(10);
    expect(D188_CHECKPOINT_LEGS_TOTAL).toBe(10);
    expect(D188_CHECKPOINT_LEGS_LABEL).toBe('10/10');
    expect(D184_CHECKPOINT_LEGS_PASSED + D188_CHECKPOINT_LEGS_PASSED).toBe(D188_TRIAD_CHECKPOINT_LEGS_PASSED);
    expect(D184_CHECKPOINT_LEGS_TOTAL + D188_CHECKPOINT_LEGS_TOTAL).toBe(D188_TRIAD_CHECKPOINT_LEGS_TOTAL);
    expect(D188_TRIAD_CHECKPOINT_LEGS_LABEL).toBe('16/16');
    expect(D188_SYMMETRY_CHECKED).toBe(2);
    expect(D188_SYMMETRY_MATCHED).toBe(2);
    expect(D188_SYMMETRY_LABEL).toBe('2/2');
    expect(D188_TOTAL_VIOLATIONS).toBe(0);
    expect(D188_VIOLATIONS).toEqual({ conservation: 0, trueDead: 0, fogLeak: 0, nanInfinity: 0 });
    expect(D188_MAX_RSS_DELTA_MB).toBe(15.66);
    expect(D188_MAX_RSS_DELTA_MB_EXACT).toBe(15.664);
    expect(D188_MAX_HEAP_DELTA_MB).toBe(14.45);
    expect(D188_MAX_HEAP_DELTA_MB_EXACT).toBe(14.447);
    expect(D188_MEAN_TICK_MS).toBe(12.37);
    expect(D188_MEAN_TICK_MS_EXACT).toBe(12.3659);
    expect(D188_P95_TICK_MS).toBe(21.64);
    expect(D188_P95_TICK_MS_EXACT).toBe(21.6409);
    expect(D188_ALL_GATES_PASS).toBe(true);
  });

  it('renders #cr-d188-marathon-triad-badge inside #cr-symmetry-hud while preserving ALL prior HUD badges', () => {
    const s = new CommandRoomSession({
      mode: 'standard',
      seed: SEED_D190_DEFAULT,
      symmetricArenaMode: true,
      symmetricArenaId: 'v4_true_symmetric_crossing',
      aiDoctrine: 'theater_meta_router_v4',
    });
    s.stepTicks(10);
    const st = s.getState();

    const hud = renderSymmetryHud(st);
    expect(hud).toContain('id="cr-symmetry-hud"');
    expect(hud).toContain('True-Symmetric Arena &amp; Promotion Telemetry (v3.16)');

    // D188 marathon triad badge assertions
    expect(hud).toContain('id="cr-d188-marathon-triad-badge"');
    expect(hud).toContain('id="cr-d188-pill"');
    expect(hud).toContain('v4_true_symmetric_crossing');
    expect(hud).toContain('257000001');
    expect(hud).toContain('4,029');
    expect(hud).toContain('2,805');
    expect(hud).toContain('28.05%');
    expect(hud).toContain('1,626');
    expect(hud).toContain('fa4659e3f9f06207');
    expect(hud).toContain('v4_true_symmetric_supply');
    expect(hud).toContain('257000002');
    expect(hud).toContain('3,487');
    expect(hud).toContain('3,565');
    expect(hud).toContain('35.65%');
    expect(hud).toContain('488');
    expect(hud).toContain('4/4');
    expect(hud).toContain('f1210317b345e817');
    expect(hud).toContain('12,740');
    expect(hud).toContain('20,619');
    expect(hud).toContain('10/10');
    expect(hud).toContain('16/16');
    expect(hud).toContain('2/2');
    expect(hud).toContain('+15.66 MB');
    expect(hud).toContain('12.37 ms');
    expect(hud).toContain('4b1417ef3e18c821');

    // Preserved prior badges
    expect(hud).toContain('id="cr-d184-marathon-soak-badge"');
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
    expect(markup).toContain('cr-d188-marathon-triad-badge');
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
