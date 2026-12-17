import { describe, expect, it } from 'vitest';
import { BattleSimulation } from '@battlelab/simulation-core';
import {
  MOTION_RULES,
  profileGame,
  serializeScenario,
  validateScenario,
  type ProfileRules,
} from '@battlelab/scenario-schema';
import { FormationMovement } from '../packages/simulation-core/src/maneuver.js';
import { guide } from '../packages/simulation-core/src/v3/orders.js';
import { fairGeneralView } from '../packages/simulation-core/src/v3/generalView.js';
import { readLaunch, presetLink } from '../apps/web/src/missionLinks.js';

function game(revision: ProfileRules, id = 'v3_banner_250') {
  const game = profileGame(id)!;
  game.mission!.commandRules = revision;
  const v = validateScenario(game);
  if (!v.ok || !v.value) throw Error(v.errors.join(' '));
  return v.value;
}

// Hold the bodies fixed, but exercise real wayfinding, journal, and reader.
// No enemy coordinates are supplied to command.
function frozen() {
  const w = new BattleSimulation(game(MOTION_RULES, 'v3_contested_ridge'), false);
  const s = w.mission!.current,
    f = w.formations[0],
    g = s.groups[f.index],
    field = g.field!;
  const move = new FormationMovement(w.deployment.formations, w.terrain, true);
  g.intent = 'join';
  g.goalX = 0;
  g.goalZ = 0;
  g.released = true;
  const sample = (tick: number) => {
    w.tick = tick;
    guide(w, s, move, f);
    const row = fairGeneralView(w, f.armyId).groups.find((r) => r.id === f.id);
    expect(row).toMatchObject({ relation: 'own', stalled: g.stuck });
    return field.movementReview!.status;
  };
  return { w, s, f, g, field, sample };
}

describe('Group progress observed by command', () => {
  it('starts the six seconds on release and cannot spend a guide move, incoming hit or order as progress', () => {
    const { g, f, s, field, sample } = frozen();
    g.intent = 'hold';
    expect(sample(1)).toBe('waiting');
    g.intent = 'join';
    expect(sample(120)).toBe('moving');
    field.lastImpact = 238;
    field.stats.contacts += 20;
    g.goalX += 7;
    field.order.tick = 239;
    g.stats.spent++; // One archer cannot vouch for the other 199.
    f.anchorX += 4;
    f.movement.traceTick = 180;
    sample(239);
    expect(g.stuck).toBe(false);
    expect(sample(240)).toBe('blocked');
    expect(g.stuck).toBe(true);
    expect(g.waits).toBe(1);
    expect(f.movement.traceTick).toBe(-1);
    expect(s.entries.at(-1)?.kind).toBe('blocked');
    f.movement.traceTick = 241;
    sample(241);
    expect(f.movement.traceTick).toBe(241);
    f.centroidX += 2;
    expect(sample(242)).toBe('moving');
    expect(g.stuck).toBe(false);
    expect(s.entries.at(-1)?.kind).toBe('recovered');
    expect(g.waits).toBe(1);
  });

  it.each(['close', 'spent', 'blocks'] as const)(
    'recognizes %s, then detects a fresh stall and clears it on resumed work',
    (kind) => {
      const { f, g, sample } = frozen();
      sample(1);
      g.stats[kind] += f.aliveCount;
      expect(sample(121)).toBe('engaged');
      expect(g.waits).toBe(0);
      expect(sample(241)).toBe('blocked');
      g.stats[kind] += f.aliveCount;
      expect(sample(242)).toBe('engaged');
      expect(g.stuck).toBe(false);
      expect(g.waits).toBe(1);
      g.intent = 'return';
      g.homeX += 14;
      g.stats[kind] += f.aliveCount;
      expect(sample(362)).toBe('blocked');
    },
  );

  it('requires an actual gain in readiness for a stationary recovery away from its destination', () => {
    const { f, g, field, sample } = frozen();
    g.intent = 'recover';
    f.avgStamina = 0.2;
    field.stress = 0.7;
    sample(1);
    f.avgStamina += 0.1;
    expect(sample(121)).toBe('recovering');
    field.stress -= 0.1;
    expect(sample(241)).toBe('recovering');
    expect(sample(361)).toBe('blocked');
    g.intent = 'hold';
    expect(sample(362)).toBe('waiting');
    expect(g.stuck).toBe(false);
  });

  it('keeps the selected field through a real preset link and a mid-interval restore', async () => {
    const authored = game(MOTION_RULES);
    const link = presetLink('https://example.org/', authored)!;
    const decoded = (await readLaunch(new URL(link)))!;
    expect(serializeScenario(decoded)).toBe(serializeScenario(authored));
    const w = new BattleSimulation(decoded, false);
    while (w.tick < 119) w.step();
    const checkpoint = w.captureSnapshot();
    expect(w.mission!.current.groups[0].field!.movementReview).toBeDefined();
    while (w.tick < 245) w.step();
    const digest = w.getStateDigest();
    w.restoreSnapshot(checkpoint);
    while (w.tick < 245) w.step();
    expect(w.getStateDigest()).toBe(digest);
  });

  it.each([
    ['profiles-v1', '7af42ec611c7b3af'],
    ['profiles-v2', 'f537c2121dc5f9ea'],
  ] as const)('leaves the %s control at its recorded tick 245 digest', (revision, digest) => {
    const w = new BattleSimulation(game(revision), false);
    while (w.tick < 245) w.step();
    expect(w.mission!.current.groups.some((g) => g.field?.movementReview)).toBe(false);
    expect(w.getStateDigest()).toBe(digest);
  });
});
