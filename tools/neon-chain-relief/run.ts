/** Current Ridge (and optional Crossing) handover checker.
 * Default runs the 52295ed baseline; pass --candidate to test the gated relief
 * rendezvous & recovery candidate, --swap to swap generals, --crossing for
 * v3_mixed_crossing. */
import { PROFILE_RULES, profileGame } from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
import { replacementReady } from '../../packages/simulation-core/src/v3/chain/coordination.js';
import assert from 'node:assert/strict';

interface ReliefRecord {
  old: number;
  relief: number;
  start: number;
  prior: number;
  arrived: number;
  energy: number;
  stress: number;
  startDist: number;
  near: number;
  first?: number;
  end?: number;
  alreadyThere: boolean;
  arrivedByTravel: boolean;
  reliefMovedM: number;
  oldMovedAfterM: number;
  incumbentCoveredTicks: number;
  lossOfContactTicks: number;
  oldEnergyStart: number;
  oldEnergyPeakAfter: number | null;
  oldEnergyEnd?: number;
  oldStressStart: number;
  oldStressEnd?: number;
  outcome?:
    | 'handed_over_already_there'
    | 'handed_over_after_travel'
    | 'interrupted_partner'
    | 'superseded_unreachable';
  _relX0: number;
  _relZ0: number;
  _oldHoX?: number;
  _oldHoZ?: number;
  _interrupted: boolean;
}

const args = process.argv.slice(2);
const seed = Number(args.find((a) => /^\d+$/.test(a)) ?? 18100000);
const swap = args.includes('--swap');
const candidate = args.includes('--candidate');
const crossing = args.includes('--crossing');
const scenarioId = crossing ? 'v3_mixed_crossing' : 'v3_contested_ridge';

const board = profileGame(scenarioId, seed)!;
board.mission!.commandRules = candidate ? PROFILE_RULES : 'profiles-v1';
if (swap) board.mission!.generals!.reverse();
const w = new BattleSimulation(board, false),
  s = w.mission!.current;

const pairs = new Map<number, ReliefRecord>();

function stripInternal(rec: ReliefRecord) {
  const { _relX0, _relZ0, _oldHoX, _oldHoZ, _interrupted, ...pub } = rec;
  return pub;
}

while (w.winnerArmyId < 0 && w.tick < board.mission!.seconds * 20) {
  w.step();
  for (const f of w.formations) {
    const i = f.index,
      g = s.groups[i],
      v = g.field!,
      o = v.order;
    const earlier = pairs.get(i);
    if (earlier && (o.tick !== earlier.start || o.task !== 'rally' || o.partner !== earlier.relief)) {
      earlier.end = w.tick;
      earlier.oldEnergyEnd = Number(f.avgStamina.toFixed(3));
      earlier.oldStressEnd = Number(v.stress.toFixed(3));
      const interrupted =
        !earlier.first &&
        (o.reason.includes('Relief interrupted') || !replacementReady(w, s, earlier.relief));
      earlier.outcome =
        earlier.first !== undefined
          ? earlier.alreadyThere
            ? 'handed_over_already_there'
            : 'handed_over_after_travel'
          : interrupted
            ? 'interrupted_partner'
            : 'superseded_unreachable';
      console.log(JSON.stringify(stripInternal(earlier)));
      pairs.delete(i);
    }
    if (o.task !== 'rally' || !o.issuer || o.partner < 0) continue;
    const j = o.partner,
      p = w.formations[j],
      r = s.groups[j].field!;
    const d = Math.hypot(p.centroidX - f.centroidX, p.centroidZ - f.centroidZ);
    if (!pairs.has(i)) {
      pairs.set(i, {
        old: i,
        relief: j,
        start: o.tick,
        prior: v.inside,
        arrived: r.inside,
        energy: p.avgStamina,
        stress: r.stress,
        startDist: Number(d.toFixed(2)),
        near: Number(d.toFixed(2)),
        alreadyThere: d < 12,
        arrivedByTravel: false,
        reliefMovedM: 0,
        oldMovedAfterM: 0,
        incumbentCoveredTicks: 0,
        lossOfContactTicks: 0,
        oldEnergyStart: Number(f.avgStamina.toFixed(3)),
        oldEnergyPeakAfter: null,
        oldStressStart: Number(v.stress.toFixed(3)),
        _relX0: p.centroidX,
        _relZ0: p.centroidZ,
        _interrupted: false,
      });
    }
    const a = pairs.get(i)!;
    a.near = Math.min(a.near, Number(d.toFixed(2)));
    const moved = Math.hypot(p.centroidX - a._relX0, p.centroidZ - a._relZ0);
    a.reliefMovedM = Math.max(a.reliefMovedM, Number(moved.toFixed(2)));
    if (!v.handedOver) {
      if (v.inside > 0 || g.intent === 'guard' || g.intent === 'hold' || g.intent === 'contest') {
        a.incumbentCoveredTicks++;
      } else {
        a.lossOfContactTicks++;
      }
    } else {
      if (a.first === undefined) {
        a.first = w.tick;
        a.arrivedByTravel = !a.alreadyThere && w.tick > a.start;
        a._oldHoX = f.centroidX;
        a._oldHoZ = f.centroidZ;
      }
      const movedAfter = Math.hypot(f.centroidX - a._oldHoX!, f.centroidZ - a._oldHoZ!);
      a.oldMovedAfterM = Math.max(a.oldMovedAfterM, Number(movedAfter.toFixed(2)));
      a.oldEnergyPeakAfter = Math.max(a.oldEnergyPeakAfter ?? 0, Number(f.avgStamina.toFixed(3)));
    }
  }
}
assert(w.winnerArmyId >= 0);
console.log(
  JSON.stringify({
    scenario: scenarioId,
    candidate,
    field: board.mission!.commandRules,
    seed,
    modes: board.mission!.generals,
    unfinished: [...pairs.values()].map(stripInternal),
    tick: w.tick,
    score: s.score.controlTicks,
    digest: w.getStateDigest(),
  }),
);
