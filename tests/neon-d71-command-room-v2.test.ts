import { describe, expect, it } from 'vitest';
import {
  ASHFORD_ENGAGEMENTS,
  ASHFORD_SECTORS,
  ASHFORD_SUPPLY_ROUTES,
  CommandRoomSession,
  computeResponsiveLayout,
  exportChallengeCode,
  importCampaignToken,
  importChallengeCode,
  renderCommandRoomMarkup,
  SEED_DEFAULT,
  SEED_MAX,
  SEED_MIN,
  SEED_SEALED_MIN,
} from '../apps/web/src/commandRoom/index.js';

const DEV_SEED = SEED_DEFAULT; // 139,100,001
const SEALED_SEED = SEED_SEALED_MIN + 21; // 139,850,021

describe('BattleLab D71 Command Room v2 (4 Live Modes, 320px Mobile + Desktop)', () => {
  it('enforces strict 139M seed range and rejects Astra/D68/D70 seeds', () => {
    expect(() => new CommandRoomSession({ seed: 67_500_000 })).toThrow(RangeError);
    expect(() => new CommandRoomSession({ seed: 136_100_001 })).toThrow(RangeError);
    expect(() => new CommandRoomSession({ seed: 138_850_021 })).toThrow(RangeError);
    expect(() => new CommandRoomSession({ seed: SEED_MIN - 1 })).toThrow(RangeError);
    expect(() => new CommandRoomSession({ seed: SEED_MAX + 1 })).toThrow(RangeError);

    const dev = new CommandRoomSession({ seed: DEV_SEED });
    expect(dev.getState().partition).toBe('dev');

    const sealed = new CommandRoomSession({ seed: SEALED_SEED });
    expect(sealed.getState().partition).toBe('sealed');
  });

  it('computes valid 320px mobile, tablet, and desktop responsive layout metrics', () => {
    const mobile = computeResponsiveLayout(320, 640);
    expect(mobile.mode).toBe('mobile');
    expect(mobile.columns).toBe(1);
    expect(mobile.minTouchTargetPx).toBeGreaterThanOrEqual(44);
    expect(mobile.canvasWidth).toBe(296);
    expect(mobile.allowSidePanels).toBe(false);

    const tablet = computeResponsiveLayout(840, 1024);
    expect(tablet.mode).toBe('tablet');
    expect(tablet.columns).toBe(2);
    expect(tablet.allowSidePanels).toBe(true);

    const desktop = computeResponsiveLayout(1280, 800);
    expect(desktop.mode).toBe('desktop');
    expect(desktop.columns).toBe(3);
    expect(desktop.canvasWidth).toBeGreaterThanOrEqual(520);
    expect(desktop.allowSidePanels).toBe(true);
  });

  it('switches cleanly across all 4 live modes and renders complete markup', () => {
    const session = new CommandRoomSession({ seed: DEV_SEED });

    // Standard
    let html = renderCommandRoomMarkup(session.getState());
    expect(html).toContain('Standard Battle');
    expect(html).toContain('Rescue / Escort');
    expect(html).toContain('Hold Crossing + Reserve');
    expect(html).toContain('Ordered Withdrawal');
    expect(html).toContain('id="cr-map"');

    // Bridge Rescue
    session.setMode('rescue');
    expect(session.getState().mode).toBe('rescue');
    html = renderCommandRoomMarkup(session.getState());
    expect(html).toContain('id="cr-rescue-hud"');
    expect(html).toContain('no_one_left_behind_300');
    expect(html).toContain('Reroute to East Ford');

    // Ashford Valley Campaign
    session.setMode('campaign');
    expect(session.getState().mode).toBe('campaign');
    html = renderCommandRoomMarkup(session.getState(), '', session.exportCampaignForkToken());
    expect(html).toContain('id="cr-campaign-hud"');
    expect(html).toContain('Ashford Valley Campaign');
    expect(html).toContain('Portable Campaign Fork / Save Token');

    // Surprise Puzzles
    session.setMode('puzzle');
    expect(session.getState().mode).toBe('puzzle');
    html = renderCommandRoomMarkup(session.getState());
    expect(html).toContain('id="cr-puzzle-hud"');
    expect(html).toContain('v4 Trimmed Depot-West');
    expect(html).toContain('v5 Report-Cond. Flank');
  });

  it('runs Bridge Rescue live bridge degradation, East Ford reroute, and extraction progress', () => {
    const session = new CommandRoomSession({ mode: 'rescue', seed: DEV_SEED });
    expect(session.getState().rescue.bridgeState).toBe('intact');

    session.applyIntentPlan('rescue-escort');
    session.stepTicks(60); // past bridge lost (50) and report arrival (58)
    const afterLoss = session.getState().rescue;
    expect(afterLoss.bridgeState).toBe('destroyed');
    expect(afterLoss.bridgeIntegrityPct).toBe(0);
    expect(afterLoss.reportArrivedTick).toBe(58);
    expect(afterLoss.rescueProgressPct).toBeGreaterThan(0);

    session.rerouteToEastFord();
    expect(session.getState().rescue.alternateRoute).toBe('east_ford');

    const beforeProgress = session.getState().rescue.rescueProgressPct;
    session.stepTicks(100);
    expect(session.getState().rescue.rescueProgressPct).toBeGreaterThan(beforeProgress);
  });

  it('advances Ashford Valley 8-day campaign with branching recovery paths, carryover, and fork token round-trip', () => {
    expect(ASHFORD_SECTORS.length).toBe(12);
    expect(ASHFORD_SUPPLY_ROUTES.length).toBe(3);
    expect(ASHFORD_ENGAGEMENTS.length).toBe(12);

    const session = new CommandRoomSession({ mode: 'campaign', seed: DEV_SEED });
    expect(session.getState().campaign.day).toBe(1);
    const initialDigest = session.getState().campaign.stateDigest;

    // Day 1 -> Day 2
    session.stepTicks(20);
    session.advanceCampaignEngagement('eng-2-crossroads');
    expect(session.getState().campaign.day).toBe(2);
    expect(session.getState().campaign.completedEngagements.length).toBe(1);
    expect(session.getState().campaign.stateDigest).not.toBe(initialDigest);

    // Day 2 -> Day 3 recovery path (rally mill)
    const nextIds = session.getState().campaign.nextOptions.map((o) => o.id);
    expect(nextIds).toContain('eng-3-fallback-woods');
    expect(nextIds).toContain('eng-3-rally-mill');
    session.advanceCampaignEngagement('eng-3-rally-mill');
    expect(session.getState().campaign.day).toBe(3);

    // Portable fork token export & import round-trip
    const token = session.exportCampaignForkToken();
    const parsed = importCampaignToken(token);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.payload.theaterId).toBe('ashford_valley_theater');
      expect(parsed.payload.day).toBe(3);
      expect(parsed.payload.currentEngagementId).toBe('eng-3-rally-mill');
    }

    // Tampered token rejected
    const tampered = token.replace('"day":3', '"day":7');
    expect(importCampaignToken(tampered).ok).toBe(false);

    // Load into fresh session
    const forked = new CommandRoomSession({ mode: 'standard', seed: DEV_SEED });
    expect(forked.importCampaignForkToken(token).ok).toBe(true);
    expect(forked.getState().mode).toBe('campaign');
    expect(forked.getState().campaign.day).toBe(3);
    expect(forked.getState().campaign.currentEngagement.id).toBe('eng-3-rally-mill');
  });

  it('enforces pause-and-decide and reveals delayed payoff for both D70 puzzles on dev and sealed seeds', () => {
    // Dev partition (4/5 promising_partial)
    const devSession = new CommandRoomSession({ mode: 'puzzle', seed: DEV_SEED, puzzleId: 'd70-v4-trimmed-depot-west' });
    expect(devSession.getState().puzzle.continuationRevealed).toBe(false);
    // Attempting reveal before choosing stays locked
    devSession.revealPuzzleOutcome();
    expect(devSession.getState().puzzle.continuationRevealed).toBe(false);

    devSession.submitPuzzleChoice('candidate');
    expect(devSession.getState().puzzle.decisionLocked).toBe(true);
    expect(devSession.getState().puzzle.playerMatchedBestLine).toBe(true);
    devSession.revealPuzzleOutcome();
    expect(devSession.getState().puzzle.continuationRevealed).toBe(true);
    expect(devSession.getState().puzzle.activeBenchmark.checksPassed).toBe(4);
    expect(devSession.getState().puzzle.activeBenchmark.shortTermDelta).toBe(-264);
    expect(devSession.getState().puzzle.activeBenchmark.terminalDelta).toBe(4385);

    // Sealed partition (5/5 robust_surprise on v5 report-conditioned flank)
    const sealedSession = new CommandRoomSession({
      mode: 'puzzle',
      seed: SEALED_SEED,
      puzzleId: 'd70-v5-report-conditioned-flank',
    });
    expect(sealedSession.getState().puzzle.spec.fogViewOk).toBe(true);
    expect(sealedSession.getState().puzzle.spec.antiExploitClean).toBe(true);
    sealedSession.submitPuzzleChoice('candidate');
    sealedSession.revealPuzzleOutcome();
    const bm = sealedSession.getState().puzzle.activeBenchmark;
    expect(bm.partition).toBe('sealed');
    expect(bm.checksPassed).toBe(5);
    expect(bm.checksTotal).toBe(5);
    expect(bm.verdict).toBe('robust_surprise');
    expect(bm.shortTermDelta).toBe(-300);
    expect(bm.terminalDelta).toBe(1221);
    expect(bm.delayedPayoffSignature).toBe(true);

    const html = renderCommandRoomMarkup(sealedSession.getState());
    expect(html).toContain('id="cr-puzzle-reveal"');
    expect(html).toContain('robust_surprise');
  });

  it('maintains fog-safety by default and tracks Spectator usage across dev and sealed seeds', () => {
    for (const seed of [DEV_SEED, SEALED_SEED]) {
      const session = new CommandRoomSession({ mode: 'standard', seed });
      const fogState = session.getState();
      expect(fogState.snapshot.fogActive).toBe(true);
      expect(fogState.spectator).toBe(false);
      expect(fogState.aar.spectatorUsed).toBe(false);

      // Equal-time comparison works and is deterministic
      const comp = session.computeComparison('hold-crossing', 'rescue-escort', 40);
      expect(comp.seed).toBe(seed);
      expect(comp.ticks).toBe(40);
      expect(comp.baseline.ticks).toBe(40);
      expect(comp.candidate.ticks).toBe(40);

      // Spectator reveals full truth and permanently flags AAR
      session.toggleSpectator();
      expect(session.getState().snapshot.fogActive).toBe(false);
      expect(session.getState().aar.spectatorUsed).toBe(true);
    }
  });

  it('round-trips v2 shareable challenge codes across modes and rejects tampered or out-of-range codes', () => {
    const session = new CommandRoomSession({ mode: 'puzzle', seed: SEALED_SEED, puzzleId: 'd70-v5-report-conditioned-flank' });
    session.addWaypoint(10, -14);
    const code = session.exportChallenge();

    const imported = importChallengeCode(code);
    expect(imported.ok).toBe(true);
    if (imported.ok) {
      expect(imported.payload.v).toBe(2);
      expect(imported.payload.mode).toBe('puzzle');
      expect(imported.payload.seed).toBe(SEALED_SEED);
      expect(imported.payload.partition).toBe('sealed');
      expect(imported.payload.modeContext?.puzzleId).toBe('d70-v5-report-conditioned-flank');
      expect(imported.payload.waypoints.length).toBe(1);
    }

    // Tampered checksum fails
    expect(importChallengeCode(code.replace('"seed":' + SEALED_SEED, '"seed":' + DEV_SEED)).ok).toBe(false);

    // Out-of-range seed rejected at export
    expect(() =>
      exportChallengeCode({
        mode: 'standard',
        seed: 136_100_001,
        missionId: 'court',
        intentPlan: 'hold-crossing',
        activeSide: 0,
        speed: 1,
        waypoints: [],
      }),
    ).toThrow(RangeError);
  });
});
