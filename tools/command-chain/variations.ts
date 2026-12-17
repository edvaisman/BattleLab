/** Matched capability controls, using ordinary scenarios with one edited
 * placement field. Policy outputs, actual orders and physical effects are
 * counted separately. No names or differences in metadata count as motion. */
import assert from 'node:assert/strict';
import { BattleSimulation, digestState } from '@battlelab/simulation-core';
import type { ArmyId, GeneralMode, ScenarioV1 } from '@battlelab/scenario-schema';
import { loadGame } from '../../apps/web/src/battleSetup.js';
import type { CommandMode } from '../../packages/simulation-core/src/v3/chain/types.js';
import { inspectUnitCapabilities } from '../neon-chain-roles/capabilities.js';

export const changes = ['label', 'equipment', 'protection', 'drill'] as const;
type Variant = (typeof changes)[number];

function compare(a: ScenarioV1, b: ScenarioV1, j: number, field: string) {
  const left = structuredClone(a),
    right = structuredClone(b);
  const strip = (s: ScenarioV1) => Reflect.deleteProperty(s.formations[j], field);
  strip(left);
  strip(right);
  assert.deepEqual(left, right);
}
function read(w: BattleSimulation, side: ArmyId, j: number) {
  const state = w.mission!.current,
    memory = state.generalDecision!.sides[side],
    c = memory.chain!;
  const owner = c.commanders.find((d) => d.members.includes(j));
  const assigned = memory.recipients.map((r) => {
    const g = state.groups[r.groupIndex],
      o = g.field!.order;
    return [r.groupIndex, r.task, g.post, g.goalX, g.goalZ, o.method, o.partner];
  });
  return {
    army: digestState([c.choices, c.score, c.runnerUp, c.memory]),
    commander: owner
      ? digestState([owner.slot, owner.choices, owner.score, owner.runnerUp, owner.memory])
      : null,
    plan: [c.directive, c.focus],
    local: [owner?.slot, owner?.tactic],
    orders: assigned,
    own: assigned.find((a) => a[0] === j) ?? null,
  };
}
function physical(w: BattleSimulation) {
  const state = w.mission!.current;
  return digestState({
    poses: w.kinematicsA,
    hp: w.hp,
    ammo: w.ammo,
    people: w.formations.map((f) => [f.aliveCount, f.deaths]),
    scores: state.score,
    winner: w.winnerArmyId,
    projectiles: w.projCount,
  });
}
export function variation(
  seed: number,
  side: ArmyId,
  variant: Variant,
  mode: CommandMode & GeneralMode,
  limit = 1200,
) {
  const setup = loadGame('neon_salt_plain_standard')!;
  setup.seed = seed;
  setup.mission!.generals = side === 0 ? [mode, 'fair'] : ['fair', mode];
  const j = setup.formations.findIndex((f) => f.armyId === side);
  const ref = setup.formations[j];
  ref.drill = 'pairs';
  if (variant === 'protection') ref.protection = 'light';
  return comparePlacement(setup, j, variant, limit);
}

/** A matched control can target one placement on any existing command field.
 * Do not normalise its army, equipment or doctrine before making the edit. */
export function comparePlacement(setup: ScenarioV1, j: number, variant: Variant, limit: number) {
  const ref = setup.formations[j];
  const side = ref.armyId,
    seed = setup.seed,
    mode = setup.mission!.generals![side];
  const test = structuredClone(setup),
    alt = test.formations[j];
  if (variant === 'drill') alt.drill = 'bold';
  else if (variant === 'equipment') alt.unitType = 'heavy_infantry';
  else if (variant === 'protection') alt.protection = 'reinforced';
  else alt.name = 'Independent label';
  compare(setup, test, j, variant === 'label' ? 'name' : variant === 'equipment' ? 'unitType' : variant);
  const w = new BattleSimulation(setup, false),
    other = new BattleSimulation(test, false);
  const [f, h] = [w, other].map((x) => x.formations.find((f) => f.id === ref.id)!);
  assert(f.index === h.index && f.armyId === side);
  const k = f.index;
  const a = w.mission!.current.groups[k],
    b = other.mission!.current.groups[k];
  if (variant !== 'drill') assert.equal(a.profile.drill, b.profile.drill);
  if (variant === 'drill' || variant === 'label') assert.deepEqual(a.field!.gear, b.field!.gear);
  const first: Partial<Record<keyof ReturnType<typeof read> | 'motion' | 'combat' | 'posture', number>> = {};
  const evidence: Partial<Record<'orders' | 'plan' | 'local' | 'own', unknown>> = {};
  const relations = ['army', 'commander', 'plan', 'local', 'orders', 'own'] as const;
  let choices = 0;
  const before = [w, other].map((x) => inspectUnitCapabilities(x, side).find((u) => u.id === ref.id)!);
  const changes = before.map((u, i) => {
    const { protection, pace, armor, panel, block, volley, reach, stock } = (i === 0 ? a : b).field!.gear;
    const placement = i === 0 ? ref : alt;
    return {
      name: placement.name,
      type: placement.unitType,
      people: u.aliveCount,
      role: u.role,
      drill: u.drill,
      gear: { protection, pace, armor, panel, block, volley, reach, stock },
    };
  });
  assert.equal(changes[0].people, changes[1].people);
  assert.notDeepEqual(changes[0], changes[1]);
  while (w.tick < limit && w.winnerArmyId < 0 && other.winnerArmyId < 0) {
    w.step();
    other.step();
    if (w.tick % 100 === 20) {
      const original = read(w, side, k),
        changed = read(other, side, k);
      choices++;
      for (const key of relations)
        if (first[key] === undefined && digestState(original[key]) !== digestState(changed[key])) {
          first[key] = w.tick;
          if (key !== 'army' && key !== 'commander') evidence[key] = [original[key], changed[key]];
        }
    }
    if (a.intent !== b.intent || a.field!.leg?.intent !== b.field!.leg?.intent) first.posture ??= w.tick;
    if (f.centroidX !== h.centroidX || f.centroidZ !== h.centroidZ) first.motion ??= w.tick;
    // Initial ammunition and nominal protection are treatments. Count
    // actual use, received damage, death, or damage dealt as responses.
    if (
      a.stats.spent !== b.stats.spent ||
      f.deaths !== h.deaths ||
      a.field!.stats.taken !== b.field!.stats.taken ||
      a.field!.stats.damage !== b.field!.stats.damage
    )
      first.combat ??= w.tick;
  }
  const digests = [physical(w), physical(other)];
  if (variant === 'label') {
    assert.deepEqual(first, {});
    assert.equal(digests[0], digests[1]);
  }
  assert(choices > 0);
  return {
    seed,
    side,
    variant,
    mode,
    group: ref.id,
    changes,
    tick: w.tick,
    choices,
    first,
    evidence,
    digests,
    outcomes: [w, other].map((world) => {
      const u = world.formations[k],
        g = world.mission!.current.groups[k],
        f = g.field!;
      return {
        guardOrders: g.stats.guarded,
        guardTravel: g.stats.guardTravel,
        saved: f.stats.deflected,
        damage: f.stats.damage,
        taken: f.stats.taken,
        ammo: g.stats.spent,
        losses: u.deaths,
        cohesion: u.cohesion,
        energy: u.avgStamina,
        inside: f.inside,
        x: u.centroidX,
        z: u.centroidZ,
      };
    }),
  };
}
