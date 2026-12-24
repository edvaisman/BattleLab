import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  CommandRoomSession,
  INTENT_PLANS,
  PLAYBACK_SPEEDS,
  SEED_DEV_MAX,
  SEED_MAX,
  SEED_MIN,
  SEED_SEALED_MIN,
  classifySeedPartition,
  computeResponsiveLayout,
  createCanvasProjection,
  exportChallengeCode,
  importChallengeCode,
  renderCommandRoomMarkup,
  runEqualTimeComparison,
} from '../apps/web/src/commandRoom/index.js';

const DEV_SEED_A = 139_100_001;
const DEV_SEED_B = 139_250_042;
const SEALED_SEED = 139_900_007;
const ROOM_DIR = join(process.cwd(), 'apps/web/src/commandRoom');
const ROOM_HTML = join(process.cwd(), 'apps/web/command-room.html');

describe('Neon D68 Command Room UI (320px Mobile + Desktop)', () => {
  it('computes responsive layout metrics across mobile (320px), tablet (768px), and desktop (1280px)', () => {
    const mobile = computeResponsiveLayout(320, 640);
    expect(mobile.mode).toBe('mobile');
    expect(mobile.columns).toBe(1);
    expect(mobile.minTouchTargetPx).toBeGreaterThanOrEqual(44);
    expect(mobile.canvasWidth).toBeLessThanOrEqual(320);
    expect(mobile.canvasWidth).toBeGreaterThanOrEqual(296);
    expect(mobile.allowSidePanels).toBe(false);

    const tablet = computeResponsiveLayout(768, 1024);
    expect(tablet.mode).toBe('tablet');
    expect(tablet.columns).toBe(2);
    expect(tablet.minTouchTargetPx).toBeGreaterThanOrEqual(44);
    expect(tablet.allowSidePanels).toBe(true);

    const desktop = computeResponsiveLayout(1280, 800);
    expect(desktop.mode).toBe('desktop');
    expect(desktop.columns).toBe(3);
    expect(desktop.canvasWidth).toBeGreaterThan(mobile.canvasWidth);
    expect(desktop.allowSidePanels).toBe(true);
  });

  it('ships responsive CSS with 320px floor, 44px touch targets, breakpoints, and reduced-motion support', () => {
    const css = readFileSync(join(ROOM_DIR, 'styles.css'), 'utf8');
    expect(css).toContain('min-width: 320px');
    expect(css).toContain('--cr-touch: 44px');
    expect(css).toContain('overflow-x: hidden');
    expect(css).toContain('@media (min-width: 768px)');
    expect(css).toContain('@media (min-width: 1120px)');
    expect(css).toContain('@media (prefers-reduced-motion: reduce)');
    expect(css).toContain('safe-area-inset-left');
  });

  it('renders all required Command Room controls, dated message feed, modals, and challenge UI', () => {
    const session = new CommandRoomSession({ seed: DEV_SEED_A, missionId: 'court' });
    session.applyIntentPlan('rescue-escort');
    session.addWaypoint(4, 12);
    session.setSpeed(0.25);
    session.setAarOpen(true);
    session.setCompareOpen(true);
    session.setChallengeOpen(true);
    const challenge = session.exportChallenge();

    const html = renderCommandRoomMarkup(session.getState(), challenge);

    // 3 one-tap intent plans
    expect(INTENT_PLANS).toHaveLength(3);
    for (const p of INTENT_PLANS) {
      expect(html).toContain(`data-plan="${p.id}"`);
    }
    // Speed buttons 0.25x / 1x / 2x
    for (const spd of PLAYBACK_SPEEDS) {
      expect(html).toContain(`data-speed="${spd}"`);
    }
    // Pause / next-decision / Spectator toggle / canvas map
    expect(html).toContain('data-action="toggle-pause"');
    expect(html).toContain('data-action="next-decision"');
    expect(html).toContain('data-action="toggle-spectator"');
    expect(html).toContain('id="cr-map"');
    // Dated message feed
    expect(html).toContain('Dated Message Feed');
    expect(html).toContain('<time datetime="2026-12-24');
    // AAR modal, equal-time comparison view, and Shareable Challenge import/export
    expect(html).toContain('id="cr-aar-modal"');
    expect(html).toContain('After-Action Review (AAR)');
    expect(html).toContain('id="cr-compare-panel"');
    expect(html).toContain('Equal-Time Comparison');
    expect(html).toContain('id="cr-challenge-modal"');
    expect(html).toContain('data-action="challenge-import"');
    expect(html).toContain('data-action="challenge-export"');
    expect(html).toContain('data-action="challenge-copy"');
  });

  it('supports fog-safe visibility gating and explicit Spectator toggle', () => {
    const session = new CommandRoomSession({ seed: DEV_SEED_A, missionId: 'court' });
    const fogState = session.getState();
    expect(fogState.spectator).toBe(false);
    expect(fogState.snapshot.fogActive).toBe(true);
    expect(fogState.spectatorUsed).toBe(false);

    const friendlyCount = fogState.snapshot.units.filter((u) => u.side === 0).length;
    expect(friendlyCount).toBeGreaterThan(0);

    session.toggleSpectator();
    const specState = session.getState();
    expect(specState.spectator).toBe(true);
    expect(specState.snapshot.fogActive).toBe(false);
    expect(specState.spectatorUsed).toBe(true);
    const allUnitsCount = specState.snapshot.units.length;
    expect(allUnitsCount).toBeGreaterThanOrEqual(fogState.snapshot.units.length);
    expect(specState.snapshot.units.some((u) => u.side === 1)).toBe(true);
  });

  it('supports canvas projection round-trip, drawable waypoint route, and clickable unit hit-testing', () => {
    const session = new CommandRoomSession({ seed: DEV_SEED_B, missionId: 'court' });
    const state = session.getState();
    const proj = createCanvasProjection(state.snapshot, 640, 440);
    const pt = proj.worldToCanvas(15, -20);
    const back = proj.canvasToWorld(pt.x, pt.y);
    expect(back.wx).toBeCloseTo(15, 5);
    expect(back.wz).toBeCloseTo(-20, 5);

    const wp1 = session.addWaypoint(10, 15);
    const wp2 = session.addWaypoint(-5, 25);
    expect(session.getState().snapshot.waypoints).toHaveLength(2);
    expect(wp1.label).toBe('WP1');
    expect(wp2.label).toBe('WP2');

    const firstUnit = session.getState().snapshot.units[0];
    const picked = session.pickUnitAtWorld(firstUnit.x, firstUnit.z, 10);
    expect(picked?.index).toBe(firstUnit.index);
    expect(session.getState().selectedUnitIndex).toBe(firstUnit.index);

    session.clearWaypoints();
    expect(session.getState().snapshot.waypoints).toHaveLength(0);
  });

  it('enforces 136M seed partition boundaries and validates Shareable Challenge import/export', () => {
    expect(classifySeedPartition(SEED_MIN)).toBe('dev');
    expect(classifySeedPartition(SEED_DEV_MAX)).toBe('dev');
    expect(classifySeedPartition(SEED_SEALED_MIN)).toBe('sealed');
    expect(classifySeedPartition(SEED_MAX)).toBe('sealed');

    const code = exportChallengeCode({
      mode: 'standard',
      seed: SEALED_SEED,
      missionId: 'court',
      intentPlan: 'ordered-withdrawal',
      activeSide: 0,
      speed: 2,
      waypoints: [{ id: 'wp-1', x: 3.4, z: -11.2 }],
    });

    const parsed = importChallengeCode(code);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.payload.seed).toBe(SEALED_SEED);
      expect(parsed.payload.partition).toBe('sealed');
      expect(parsed.payload.intentPlan).toBe('ordered-withdrawal');
      expect(parsed.payload.speed).toBe(2);
      expect(parsed.payload.waypoints).toEqual([{ x: 3.4, z: -11.2 }]);
    }

    // Tampered checksum rejected
    const tampered = code.replace('"speed":2', '"speed":1');
    const badHash = importChallengeCode(tampered);
    expect(badHash.ok).toBe(false);

    // Out-of-range Astra seed rejected
    const badSeed = exportChallengeCode({
      mode: 'standard',
      seed: DEV_SEED_A,
      missionId: 'court',
      intentPlan: 'hold-crossing',
      activeSide: 0,
      speed: 1,
      waypoints: [],
    }).replace(String(DEV_SEED_A), '67000001');
    const rejected = importChallengeCode(badSeed);
    expect(rejected.ok).toBe(false);
    expect(() => new CommandRoomSession({ seed: 67_000_001 })).toThrow(RangeError);
  });

  it('produces bit-for-bit deterministic replay hashes and equal-time comparisons on 136M seeds', () => {
    const a = new CommandRoomSession({ seed: DEV_SEED_A, missionId: 'court' });
    const b = new CommandRoomSession({ seed: DEV_SEED_A, missionId: 'court' });

    a.applyIntentPlan('hold-crossing');
    b.applyIntentPlan('hold-crossing');
    a.stepNextDecision();
    b.stepNextDecision();
    a.stepTicks(40);
    b.stepTicks(40);

    expect(a.getState().snapshot.tick).toBe(60);
    expect(a.getStateHash()).toBe(b.getStateHash());

    const cmp1 = runEqualTimeComparison(SEALED_SEED, 'court', 0, 'hold-crossing', 'rescue-escort', 50);
    const cmp2 = runEqualTimeComparison(SEALED_SEED, 'court', 0, 'hold-crossing', 'rescue-escort', 50);
    expect(cmp1.baseline.stateHash).toBe(cmp2.baseline.stateHash);
    expect(cmp1.candidate.stateHash).toBe(cmp2.candidate.stateHash);
    expect(cmp1.partition).toBe('sealed');
  });

  it('contains zero process.env flags and zero Drive links/IDs inside commandRoom artifacts', () => {
    const files = [ROOM_HTML, ...readdirSync(ROOM_DIR).map((f) => join(ROOM_DIR, f))];
    for (const file of files) {
      const content = readFileSync(file, 'utf8');
      expect(content).not.toContain('process.env');
      expect(content).not.toMatch(/drive\.google\.com|docs\.google\.com/i);
    }
  });
});
