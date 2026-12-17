import { expect, it } from 'vitest';
import { BattleSimulation } from '@battlelab/simulation-core';
import { parseScenarioJson, serializeScenario } from '@battlelab/scenario-schema';
import { fieldSetup } from '../tools/command-chain/field.js';
import { journal } from '../tools/command-chain/journal.js';

it('maps each live person, commander and actual order to a replay without affecting play', () => {
  const setup = fieldSetup('neon_salt_plain_standard', 17450000, 'command-rules');
  const text = serializeScenario(setup);
  const log = journal(setup, 45, 124);
  expect(serializeScenario(setup)).toEqual(text);
  expect(log.scenario).toEqual(text);
  expect(log.frames.map((x) => [x.tick, x.review])).toEqual([
    [0, -1],
    [20, 0],
    [45, 0],
    [90, 0],
    [120, 1],
    [124, 1],
  ]);
  expect(log.reviews.map((x) => x.tick)).toEqual([20, 120]);
  const src = parseScenarioJson(log.scenario);
  if (!src.value) throw Error('Invalid portable demo');
  const w = new BattleSimulation(src.value, false);
  for (const frame of log.frames) {
    while (w.tick < frame.tick) w.step();
    const points = Buffer.from(frame.people, 'base64');
    expect(points.length).toBe(4 * w.agentCount);
    expect(frame.units.reduce((n, f) => n + f.shown, 0)).toEqual(w.agentCount);
    expect(points.readInt16LE(0)).toBe(Math.round(w.kinematicsA[0] * 10));
    expect(points.readInt16LE(2)).toBe(Math.round(w.kinematicsA[1] * 10));
    if (frame.review < 0) continue;
    const review = log.reviews[frame.review];
    for (const side of [0, 1] as const) {
      const s = w.mission!.current.generalDecision!.sides[side];
      expect(review.sides[side].commanders.map((k) => k.members)).toEqual(
        s.chain!.commanders.map((k) => k.members),
      );
      for (const o of review.sides[side].issued) {
        expect(review.sides[side].commanders[o.slot].members).toContain(o.j);
        expect(w.formations[o.j].armyId).toBe(side);
        expect(frame.units[o.j].assigned).toBe(review.tick);
      }
    }
  }
  expect(log.digest).toEqual(w.getStateDigest());
});

it('ties the follow-up of a transfer to its receiving commander across sparse frames', () => {
  const log = journal(fieldSetup('peer', 17450000, 'command-rules'), 500);
  expect(log.digest).toBe('cd71487f9ce4a05c');
  const movement = log.membership[1].moves[0];
  expect(movement).toMatchObject({ tick: 1420, moved: 1435, arrived: 1440, startInside: 7 });
  const j = log.units.findIndex((u) => u.id === movement.id);
  const r = log.reviews.find((r) => r.tick === movement.tick)!.sides[1];
  expect(r.commanders[movement.to].members).toContain(j);
  expect(r.issued).toContainEqual(expect.objectContaining({ j, slot: movement.to }));
  expect(log.frames.some((f) => f.tick === movement.moved)).toBe(false);
}, 60000);
