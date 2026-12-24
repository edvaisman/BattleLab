import { describe, it, expect } from 'vitest';
import {
  CommandRoomController,
  D59_DEV_SEED_MAX,
  D59_SCHEMA_VERSION,
  D59_SEALED_SEED_MIN,
  D59_SEED_MAX,
  D59_SEED_MIN,
  DESKTOP_1280_HEIGHT,
  DESKTOP_1280_WIDTH,
  MIN_TAP_TARGET_PX,
  MOBILE_320_HEIGHT,
  MOBILE_320_WIDTH,
  SHORT_TUTORIAL_STEPS,
  applyEditorUnitUpdate,
  assertValidD59Seed,
  buildScenarioFromEditor,
  clampScrollBounds,
  computeLayoutContract,
  createDefaultEditorConfig,
  decodeShareableChallenge,
  encodeShareableChallenge,
  hitTestTapTarget,
  isSealedD59Seed,
  isValidD59Seed,
  resolveKeyboardShortcut,
  validateEditorConfig,
} from '../packages/simulation-core/src/v4/ch4/d59_command_room/index.js';

// STRICT Neon #164 Delivery 59 seed partition: 127,000,000–127,999,999 ONLY
// Dev/selection split: 127,000,000–127,849,999
const DEV_SEED_PRIMARY = 127_000_101;
const DEV_SEED_BRANCH = 127_000_202;
const DEV_SEED_EDITOR = 127_000_303;
const DEV_SEED_LARGE = 127_000_404;
// Final 15% SEALED split: 127,850,000–127,999,999 (touched once for final check)
const SEALED_SEED_CHECK = 127_850_101;

describe('Neon #164 Delivery 59 — Command Room', () => {
  it('enforces strict 127M–127.99M seed partition and rejects Astra range', () => {
    expect(D59_SEED_MIN).toBe(127_000_000);
    expect(D59_DEV_SEED_MAX).toBe(127_849_999);
    expect(D59_SEALED_SEED_MIN).toBe(127_850_000);
    expect(D59_SEED_MAX).toBe(127_999_999);

    expect(isValidD59Seed(DEV_SEED_PRIMARY)).toBe(true);
    expect(isSealedD59Seed(DEV_SEED_PRIMARY)).toBe(false);
    expect(isValidD59Seed(SEALED_SEED_CHECK)).toBe(true);
    expect(isSealedD59Seed(SEALED_SEED_CHECK)).toBe(true);

    // Reject Astra's 67M–69.99M and out-of-range seeds
    expect(isValidD59Seed(67_110_000)).toBe(false);
    expect(isValidD59Seed(69_999_999)).toBe(false);
    expect(isValidD59Seed(126_999_999)).toBe(false);
    expect(isValidD59Seed(128_000_000)).toBe(false);
    expect(() => assertValidD59Seed(67_110_000)).toThrow(RangeError);
  });

  it('satisfies responsive 320px mobile and 1280px desktop layout contracts with >=44px tap targets', () => {
    const mobile = computeLayoutContract(MOBILE_320_WIDTH, MOBILE_320_HEIGHT, 'map');
    expect(mobile.breakpoint).toBe('mobile-320');
    expect(mobile.horizontalOverflowPx).toBe(0);
    expect(mobile.minTapTargetPx).toBeGreaterThanOrEqual(MIN_TAP_TARGET_PX);
    expect(mobile.safeAreaBottomPx).toBeGreaterThan(0);
    for (const t of mobile.tapTargets) {
      expect(t.rect.width).toBeGreaterThanOrEqual(MIN_TAP_TARGET_PX);
      expect(t.rect.height).toBeGreaterThanOrEqual(MIN_TAP_TARGET_PX);
      expect(t.rect.x + t.rect.width).toBeLessThanOrEqual(MOBILE_320_WIDTH);
      expect(t.rect.y + t.rect.height).toBeLessThanOrEqual(MOBILE_320_HEIGHT);
    }

    const desktop = computeLayoutContract(DESKTOP_1280_WIDTH, DESKTOP_1280_HEIGHT, 'map');
    expect(desktop.breakpoint).toBe('desktop-1280');
    expect(desktop.horizontalOverflowPx).toBe(0);
    expect(desktop.safeAreaBottomPx).toBe(0);
    expect(desktop.regions['map-canvas'].width).toBeGreaterThan(500);
    for (const t of desktop.tapTargets) {
      expect(t.rect.width).toBeGreaterThanOrEqual(MIN_TAP_TARGET_PX);
      expect(t.rect.height).toBeGreaterThanOrEqual(MIN_TAP_TARGET_PX);
    }
  });

  it('supports one-tap start, map orders, clear objectives, dated messages, slow-mo, and backgrounding/pause', () => {
    const ctrl = new CommandRoomController({
      presetId: 'convoy-live-150',
      seed: DEV_SEED_PRIMARY,
      viewportWidthPx: MOBILE_320_WIDTH,
      viewportHeightPx: MOBILE_320_HEIGHT,
    });

    expect(ctrl.currentLifecycle).toBe('idle');
    expect(ctrl.currentViewMode).toBe('army-fog');

    // One-tap start
    ctrl.oneTapStart();
    expect(ctrl.currentLifecycle).toBe('running');

    // Slow motion scales tick rate to 0.25x (4 * 250ms = 1s * 20 tps * 0.25 = 5 ticks)
    ctrl.setSpeedMode('slow');
    const slowTicks =
      ctrl.tickFrame(250) +
      ctrl.tickFrame(250) +
      ctrl.tickFrame(250) +
      ctrl.tickFrame(250);
    expect(slowTicks).toBe(5);

    // Normal speed scales tick rate to 1x
    ctrl.setSpeedMode('normal');
    const normalTicks = ctrl.tickFrame(250); // clamped 250ms * 20 tps * 1 = 5 ticks
    expect(normalTicks).toBe(5);
    expect(ctrl.currentTick).toBe(10);

    // Backgrounding pauses cleanly
    ctrl.handleVisibilityChange('hidden');
    expect(ctrl.currentLifecycle).toBe('backgrounded');
    expect(ctrl.isPausedByBackground).toBe(true);
    expect(ctrl.tickFrame(250)).toBe(0);
    expect(ctrl.currentTick).toBe(10);

    // Foreground resume
    ctrl.handleVisibilityChange('visible');
    expect(ctrl.currentLifecycle).toBe('running');
    expect(ctrl.isPausedByBackground).toBe(false);

    // Map order with out-of-bounds waypoint gets clamped
    const friendlyIdx = ctrl.simulation.formations.find((f) => f.armyId === 0)!.index;
    const clampedOrder = ctrl.issueMapOrder({
      groupIndex: friendlyIdx,
      kind: 'move-route',
      waypoints: [{ x: 999, z: -999 }],
    });
    expect(clampedOrder.status).toBe('clamped');
    expect(clampedOrder.waypoints[0].x).toBe(220);
    expect(clampedOrder.waypoints[0].z).toBe(-220);

    // Illegal order on enemy formation rejected
    const enemyIdx = ctrl.simulation.formations.find((f) => f.armyId === 1)!.index;
    const rejectedOrder = ctrl.issueMapOrder({
      groupIndex: enemyIdx,
      kind: 'hold',
      waypoints: [],
    });
    expect(rejectedOrder.status).toBe('rejected');

    // Clear objectives and dated messages
    const vm = ctrl.getViewModel();
    expect(vm.fogSafe).toBe(true);
    expect(vm.spectatorEnemies).toBeNull();
    expect(vm.objectives.length).toBeGreaterThan(0);
    for (const obj of vm.objectives) {
      expect(obj.enemyInside).toBeNull();
    }
    expect(vm.messages.length).toBeGreaterThanOrEqual(4);
    for (const m of vm.messages) {
      expect(m.simTimeLabel).toMatch(/^T\+\d{2}:\d{2}$/);
      expect(m.isoDateLabel).toMatch(/^2026-10-01T/);
    }
  });

  it('enforces explicit spectator opt-in, next-decision stepping, and brief AAR', () => {
    const ctrl = new CommandRoomController({
      presetId: 'supply-lines',
      seed: DEV_SEED_BRANCH,
      viewportWidthPx: DESKTOP_1280_WIDTH,
      viewportHeightPx: DESKTOP_1280_HEIGHT,
    });
    ctrl.oneTapStart();

    // Default strictly fog-safe
    const fogVm = ctrl.getViewModel();
    expect(fogVm.viewMode).toBe('army-fog');
    expect(fogVm.fogSafe).toBe(true);
    expect(fogVm.spectatorEnemies).toBeNull();
    expect(fogVm.aar.enemyAlive).toBeNull();

    // Step to next decision
    const decision = ctrl.advanceToNextDecision(20);
    expect(decision.tick).toBeGreaterThan(0);
    expect(decision.availableOptions.length).toBeGreaterThan(0);

    // Brief AAR in fog mode
    const fogAar = ctrl.buildAfterActionReport();
    expect(fogAar.fogSafe).toBe(true);
    expect(fogAar.enemyAlive).toBeNull();
    expect(fogAar.friendlySurvivalPct).toBeGreaterThanOrEqual(0);
    expect(fogAar.highlights.length).toBeGreaterThanOrEqual(3);

    // Explicit spectator opt-in lifts fog cleanly
    expect(ctrl.setSpectatorView(true)).toBe('spectator');
    const specVm = ctrl.getViewModel();
    expect(specVm.fogSafe).toBe(false);
    expect(specVm.spectatorEnemies).not.toBeNull();
    expect(specVm.spectatorEnemies!.length).toBeGreaterThan(0);
    expect(specVm.aar.enemyAlive).not.toBeNull();

    // Returning to fog restores safety
    expect(ctrl.setSpectatorView(false)).toBe('army-fog');
    expect(ctrl.getViewModel().spectatorEnemies).toBeNull();
  });

  it('computes equal-time branch comparison showing survivors and remaining options', () => {
    const base = new CommandRoomController({ presetId: 'convoy-live-150', seed: DEV_SEED_PRIMARY });
    const cand = new CommandRoomController({ presetId: 'convoy-live-150', seed: DEV_SEED_PRIMARY });

    base.oneTapStart();
    cand.oneTapStart();

    const fIdx = cand.simulation.formations.find((f) => f.armyId === 0)!.index;
    cand.issueMapOrder({ groupIndex: fIdx, kind: 'hold', waypoints: [] });

    base.stepTicks(30);
    cand.stepTicks(30);

    const bSnap = base.captureEqualTimeSnapshot('baseline-default');
    const cSnap = cand.captureEqualTimeSnapshot('candidate-hold');
    const cmp = CommandRoomController.compareAtEqualTime(bSnap, cSnap);

    expect(cmp.aligned).toBe(true);
    expect(cmp.equalTick).toBe(30);
    expect(cmp.baselineSurvivors.length).toBeGreaterThan(0);
    expect(cmp.candidateSurvivors.length).toBeGreaterThan(0);
    expect(cmp.baselineOptionsRemaining.length).toBeGreaterThan(0);
    expect(cmp.candidateOptionsRemaining.length).toBeGreaterThan(0);
    expect(Number.isFinite(cmp.survivorDelta)).toBe(true);
    expect(Number.isFinite(cmp.optionCountDelta)).toBe(true);
  });

  it('progresses short 5-step tutorial and supports free battle editor validation & apply', () => {
    expect(SHORT_TUTORIAL_STEPS).toHaveLength(5);

    const ctrl = new CommandRoomController({
      presetId: 'contested-ridge',
      seed: DEV_SEED_EDITOR,
      tutorialActive: true,
    });
    expect(ctrl.getViewModel().tutorial.currentStep?.id).toBe('one-tap-start');

    ctrl.oneTapStart();
    expect(ctrl.getViewModel().tutorial.completedStepIds).toContain('one-tap-start');
    ctrl.setActivePanel('objectives');
    expect(ctrl.getViewModel().tutorial.completedStepIds).toContain('read-objectives');
    const fIdx = ctrl.simulation.formations.find((f) => f.armyId === 0)!.index;
    ctrl.issueMapOrder({ groupIndex: fIdx, kind: 'hold', waypoints: [] });
    ctrl.advanceToNextDecision(10);
    ctrl.setActivePanel('aar');

    const finalTut = ctrl.getViewModel().tutorial;
    expect(finalTut.completionPct).toBe(100);
    expect(finalTut.currentStep).toBeNull();

    // Free battle editor
    let ed = createDefaultEditorConfig('contested-ridge', DEV_SEED_EDITOR, 0);
    const targetId = ed.units[0].id;
    ed = applyEditorUnitUpdate(ed, targetId, { count: 95, x: 18, z: -24 }, ctrl.currentTick);
    expect(validateEditorConfig(ed).valid).toBe(true);
    const built = buildScenarioFromEditor(ed);
    expect(built.validation.valid).toBe(true);
    expect(built.scenario.formations[0].count).toBe(95);

    // Invalid seed rejected by editor
    const badEd = { ...ed, seed: 67_110_000 };
    expect(validateEditorConfig(badEd).valid).toBe(false);
    expect(ctrl.applyEditorConfig(badEd).applied).toBe(false);

    // Valid editor applied to controller
    expect(ctrl.applyEditorConfig(ed).applied).toBe(true);
    expect(ctrl.simulation.formations[0].initialCount).toBe(95);
  });

  it('round-trips shareable challenge tokens with bit-exact deterministic replay (dev & sealed seeds)', () => {
    for (const seed of [DEV_SEED_PRIMARY, SEALED_SEED_CHECK]) {
      const ctrl = new CommandRoomController({
        presetId: 'convoy-live-150',
        seed,
        tutorialActive: false,
      });
      ctrl.oneTapStart();
      ctrl.setSpeedMode('slow');
      ctrl.stepTicks(8);
      const fIdx = ctrl.simulation.formations.find((f) => f.armyId === 0)!.index;
      ctrl.issueMapOrder({
        groupIndex: fIdx,
        kind: 'hold',
        waypoints: [{ x: 10, z: -12 }],
      });
      ctrl.stepTicks(12);
      ctrl.handleVisibilityChange('hidden');
      ctrl.handleVisibilityChange('visible');
      ctrl.stepTicks(5);

      const challenge = ctrl.exportShareableChallenge(`Challenge ${seed}`);
      expect(challenge.schemaVersion).toBe(D59_SCHEMA_VERSION);
      const encoded = encodeShareableChallenge(challenge);
      expect(encoded.token.startsWith('bl-d59-')).toBe(true);

      const decoded = decodeShareableChallenge(encoded.token);
      expect(decoded.tapeDigest).toBe(challenge.tapeDigest);
      expect(decoded.outcomeDigest).toBe(challenge.outcomeDigest);

      const replay = CommandRoomController.replayChallenge(decoded);
      expect(replay.matched).toBe(true);
      expect(replay.actualDigest).toBe(replay.expectedDigest);

      // Tampered token must fail checksum
      const tampered = `${encoded.token.slice(0, -2)}AA`;
      expect(() => decodeShareableChallenge(tampered)).toThrow();
    }
  });

  it('handles simulated taps, keyboard shortcuts, scroll bounds, reload, and large-save serialization', () => {
    const ctrl = new CommandRoomController({
      presetId: 'convoy-live-150',
      seed: DEV_SEED_LARGE,
      viewportWidthPx: MOBILE_320_WIDTH,
      viewportHeightPx: MOBILE_320_HEIGHT,
    });

    // Simulated tap on Start button inside 320px bottom bar
    const startTarget = ctrl.getViewModel().layout.tapTargets.find((t) => t.controlId === 'one-tap-start')!;
    const tapRes = ctrl.handleTap(
      startTarget.rect.x + startTarget.rect.width / 2,
      startTarget.rect.y + startTarget.rect.height / 2,
    );
    expect(tapRes.handled).toBe(true);
    expect(tapRes.controlId).toBe('one-tap-start');
    expect(ctrl.currentLifecycle).toBe('running');
    expect(hitTestTapTarget(ctrl.getViewModel().layout, -5, -5)).toBeNull();

    // Keyboard shortcuts
    expect(resolveKeyboardShortcut('s', { ctrlKey: true }).matched).toBe(false);
    expect(ctrl.handleKeyDown('1').action).toBe('speed-slow');
    expect(ctrl.currentSpeedMode).toBe('slow');
    expect(ctrl.handleKeyDown(' ').action).toBe('toggle-pause');
    expect(ctrl.currentLifecycle).toBe('paused');
    expect(ctrl.handleKeyDown(' ').action).toBe('toggle-pause');
    expect(ctrl.currentLifecycle).toBe('running');
    expect(ctrl.handleKeyDown('m').action).toBe('toggle-messages');
    expect(ctrl.getViewModel().activePanel).toBe('messages');
    expect(ctrl.handleKeyDown('Escape').action).toBe('cancel-escape');
    expect(ctrl.getViewModel().activePanel).toBe('map');

    // Scroll bounds clamping
    const overTop = ctrl.handleScroll('messages-drawer', -9999);
    expect(overTop.clamped).toBe(true);
    expect(overTop.atTop).toBe(true);
    expect(overTop.scrollTop).toBe(0);
    const overBottom = ctrl.handleScroll('messages-drawer', 999999);
    expect(overBottom.clamped).toBe(true);
    expect(overBottom.atBottom).toBe(true);
    expect(overBottom.scrollTop).toBe(overBottom.maxScrollTop);

    const directClamp = clampScrollBounds('messages-drawer', 500, 300, 200);
    expect(directClamp.scrollTop).toBe(100);
    expect(directClamp.clamped).toBe(true);

    // Step & large-save serialization (~1.05 MB payload)
    ctrl.stepTicks(15);
    const saved = ctrl.serializeSession({ paddingNotesBytes: 1_048_576 });
    expect(saved.metrics.jsonBytes).toBeGreaterThan(1_000_000);
    expect(saved.metrics.digestMatch).toBe(true);

    // Reload from JSON into a brand new controller
    const reloaded = CommandRoomController.reloadFromJson(saved.json);
    expect(reloaded.currentTick).toBe(ctrl.currentTick);
    expect(reloaded.currentSpeedMode).toBe(ctrl.currentSpeedMode);
    expect(reloaded.getViewModel().stateDigest).toBe(ctrl.getViewModel().stateDigest);

    // Tampered save JSON rejected
    const badJson = saved.json.replace(`"seed":${DEV_SEED_LARGE}`, `"seed":${DEV_SEED_PRIMARY}`);
    expect(() => CommandRoomController.reloadFromJson(badJson)).toThrow();
  });
});
