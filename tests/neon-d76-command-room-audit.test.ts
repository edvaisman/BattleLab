import { describe, expect, it } from 'vitest';
import {
  ASHFORD_ENGAGEMENTS,
  ASTRA_SEED_MAX,
  ASTRA_SEED_MIN,
  D76_DEV_SEEDS,
  D76_SEALED_SEEDS,
  D76_SEED_DEV_MAX,
  D76_SEED_MAX,
  D76_SEED_MIN,
  D76_SEED_SEALED_MIN,
  assertD76SeedInRange,
  classifyD76SeedPartition,
  exportCampaignToken,
  exportChallengeCode,
  importCampaignToken,
  importChallengeCode,
  runAshfordCampaignE2EAudit,
  runCommandRoomFuzzAudit,
  runFogLeakAudit,
} from '../packages/simulation-core/src/v4/ch4/d76_command_room_audit/index.js';

describe('BattleLab Delivery 76 — Command Room v2 Fuzz, Fog-Leak Audit & Ashford Campaign E2E', () => {
  it('enforces strict D76 seed partition (144,000,000–144,999,999; final 15% sealed) and rejects Astra seeds', () => {
    expect(D76_SEED_MIN).toBe(144_000_000);
    expect(D76_SEED_DEV_MAX).toBe(144_849_999);
    expect(D76_SEED_SEALED_MIN).toBe(144_850_000);
    expect(D76_SEED_MAX).toBe(144_999_999);

    for (const s of D76_DEV_SEEDS) expect(classifyD76SeedPartition(s)).toBe('dev');
    for (const s of D76_SEALED_SEEDS) expect(classifyD76SeedPartition(s)).toBe('sealed');

    expect(() => assertD76SeedInRange(ASTRA_SEED_MIN)).toThrow(RangeError);
    expect(() => assertD76SeedInRange(ASTRA_SEED_MAX)).toThrow(RangeError);
    expect(() => assertD76SeedInRange(139_100_001)).toThrow(RangeError);
    expect(() => assertD76SeedInRange(D76_SEED_MIN - 1)).toThrow(RangeError);
    expect(() => assertD76SeedInRange(D76_SEED_MAX + 1)).toThrow(RangeError);
  });

  it('fuzzes >= 500 malformed, truncated, bit-flipped, out-of-range, oversized & prototype-pollution tokens with 100% clean rejection', () => {
    const report = runCommandRoomFuzzAudit(144_760_001);
    expect(report.totalCases).toBe(640);
    expect(report.totalCases).toBeGreaterThanOrEqual(500);
    expect(report.challengeCases).toBe(320);
    expect(report.campaignCases).toBe(320);
    expect(report.cleanRejections).toBe(report.totalCases);
    expect(report.uncaughtExceptions).toBe(0);
    expect(report.falseAccepts).toBe(0);
    expect(report.prototypePolluted).toBe(false);
    expect(report.rejectionRatePct).toBe(100);
    expect(report.validRoundTrips.passed).toBe(report.validRoundTrips.total);
    expect(report.validRoundTrips.total).toBe(10);
  });

  it('explicitly rejects prototype-pollution keys and negative/NaN campaign carryover counters', () => {
    const valid = exportChallengeCode({
      mode: 'standard',
      seed: D76_DEV_SEEDS[0],
      missionId: 'court',
      intentPlan: 'hold-crossing',
      activeSide: 0,
      speed: 1,
      waypoints: [],
    });
    expect(importChallengeCode(`{"__proto__":{"polluted":true},${valid.slice(1)}`).ok).toBe(false);
    expect(importChallengeCode(`{"constructor":{"prototype":{"x":1}},${valid.slice(1)}`).ok).toBe(false);
    expect(({} as Record<string, unknown>)['polluted']).toBeUndefined();

    const camp = exportCampaignToken({
      seed: D76_SEALED_SEEDS[0],
      day: 3,
      currentEngagementId: 'eng-3-rally-mill',
      completedEngagementIds: ['eng-1-bridgehead', 'eng-2-crossroads'],
      suppliesRemaining: 180,
      totalFriendlyLosses: 20,
      totalEnemyLosses: 40,
      consecutiveDefeats: 0,
      sectorControl: { 'sec-home-keep': 'friendly' },
    });
    const parsed = JSON.parse(camp) as Record<string, unknown>;
    parsed.suppliesRemaining = -10;
    expect(importCampaignToken(JSON.stringify(parsed)).ok).toBe(false);
    parsed.suppliesRemaining = 'NaN';
    expect(importCampaignToken(JSON.stringify(parsed)).ok).toBe(false);
  });

  it('audits fog-of-war snapshot redaction across all 4 modes on dev & sealed seeds with zero leaks', () => {
    const report = runFogLeakAudit();
    expect(report.modesChecked).toEqual(['standard', 'rescue', 'campaign', 'puzzle']);
    expect(report.snapshotsAudited).toBe(96);
    expect(report.spectatorSnapshotsVerified).toBe(96);
    expect(report.violationsCount).toBe(0);
    expect(report.unspottedLeaks).toBe(0);
    expect(report.ghostLiveHealthLeaks).toBe(0);
    expect(report.ghostLiveCoordLeaks).toBe(0);
    expect(report.orderTargetLeaks).toBe(0);
    expect(report.sightRadiusLeaks).toBe(0);
    expect(report.d71RegressionDetected).toBe(true);
  });

  it('executes full 8-day / 12-engagement Ashford Valley E2E playthroughs with fork & replay parity', () => {
    const report = runAshfordCampaignE2EAudit();
    expect(report.totalEngagementsDefined).toBe(12);
    expect(ASHFORD_ENGAGEMENTS.length).toBe(12);
    expect(report.all12EngagementsCovered).toBe(true);

    for (const run of report.runs) {
      expect(run.replayParityExact).toBe(true);
      if (run.branch === 'win_streak') {
        expect(run.finalOutcome).toBe('victory');
        expect(run.daysReached).toBe(8);
        expect(run.engagementsCompleted).toBe(8);
      } else if (run.branch === 'defeat_recovery') {
        expect(run.finalOutcome).toBe('victory');
        expect(run.daysReached).toBe(8);
        expect(run.engagementsCompleted).toBe(8);
      } else {
        expect(run.finalOutcome).toBe('defeat');
        expect(run.lossReason).toBe('consec_defeats_home_lost');
      }
    }

    const fork = report.midCampaignForkVerification;
    expect(fork.dayForked).toBe(4);
    expect(fork.tokenRoundTripOk).toBe(true);
    expect(fork.branchesDiverged).toBe(true);
    expect(fork.replayParityExact).toBe(true);
  });

  it('contains zero process.env flags across D76 audit sources', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const dir = path.resolve(process.cwd(), 'packages/simulation-core/src/v4/ch4/d76_command_room_audit');
    for (const file of fs.readdirSync(dir)) {
      if (!file.endsWith('.ts')) continue;
      const content = fs.readFileSync(path.join(dir, file), 'utf8');
      expect(content.includes('process.env')).toBe(false);
    }
  });
});
