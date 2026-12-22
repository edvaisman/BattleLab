/** Distinguish an available reserve from an active formation changing sector.
 * A single review can offer, or actually include, several types of move. */
import assert from 'node:assert/strict';
import { type ArmyId, type ProfileMode, FIELD_RULES, isProfile } from '@battlelab/scenario-schema';
import { BattleSimulation, digestState } from '@battlelab/simulation-core';
import { loadGame } from '../../apps/web/src/battleSetup.js';
import { policyFor } from '../../packages/simulation-core/src/v3/chain/controller.js';
import { type Council, scripted } from '../../packages/simulation-core/src/v3/chain/review.js';
import type { DirectivePlan, Transfer } from '../../packages/simulation-core/src/v3/chain/types.js';
import { frozen, pins, titan } from './model.js';

type Mode = ProfileMode | 'neural-v2' | 'fair' | 'titan';
type Weights = 'clean00' | 'clean05' | 'clean10' | 'released';
export interface Job {
  board: string;
  seed: number;
  seat0: Mode;
  seat1: Mode;
  rewardSeat: ArmyId;
  candidate: Weights;
}
const released = policyFor('neural-v2');
assert.notEqual(released, scripted);
const models = new Map<Weights, Council>([['released', released]]);
const boards = ['neon_north_market_peer_40v40', 'neon_salt_plain_standard', 'v3_banner_250'];
const classes = ['reserve', 'return', 'active', 'same'] as const;
function category({ from, to }: Transfer) {
  assert(Number.isSafeInteger(from) && from >= -2 && Number.isSafeInteger(to) && to >= 0);
  return from === -1 ? 'reserve' : from === -2 ? 'return' : from === to ? 'same' : 'active';
}
function status() {
  return {
    decisions: 0,
    decisionsMulti: 0,
    pressAvail: 0,
    pressChosen: 0,
    protectAvail: 0,
    protectChosen: 0,
    transferAvail: 0,
    transferChosen: 0,
    directiveCounts: {} as Record<string, number>,
    availCounts: {} as Record<string, number>,
  };
}
const empty = () => ({ offered: 0, chosen: 0, units: 0 });
function breakdown() {
  return { reserve: empty(), return: empty(), active: empty(), same: empty() };
}
export interface Observer {
  general(args: Parameters<Council['pick']>, vote: ReturnType<Council['pick']>): number;
  step(w: BattleSimulation): void;
}
export function episode(job: Job, observer?: Observer) {
  const { board, seed, seat0, seat1, rewardSeat, candidate } = job,
    modes = [seat0, seat1];
  assert(boards.includes(board) && Number.isSafeInteger(seed) && seed > 0);
  assert((rewardSeat === 0 || rewardSeat === 1) && modes[rewardSeat] === 'titan');
  assert(modes.every((m) => isProfile(m) || m === 'neural-v2' || m === 'fair' || m === 'titan'));
  assert(['clean00', 'clean05', 'clean10', 'released'].includes(candidate));
  if (!models.has(candidate) && candidate !== 'released')
    models.set(candidate, titan(frozen(candidate), pins[candidate]));
  const s = loadGame(board);
  assert(s?.mission?.engine === 'command-v1' && FIELD_RULES === 'profiles-v8');
  s.seed = seed;
  s.mission.commandRules = FIELD_RULES;
  const mode = (m: Mode) => (m === 'titan' ? 'neural-v2' : m);
  s.mission.generals = [mode(seat0), mode(seat1)];
  const stats = [status(), status()],
    moves = [breakdown(), breakdown()];
  const dispatches: unknown[][] = [[], []],
    selections: unknown[][] = [[], []];
  const latest: [DirectivePlan | undefined, DirectivePlan | undefined] = [undefined, undefined];
  const council: Council = {
    fingerprint: 'offline-curriculum-' + candidate,
    pick(...args) {
      const [b, slot, , , options] = args;
      const side = b.v.side,
        agent = modes[side];
      assert.equal(b.v.vision, 'fair-reports');
      assert.equal(b.fieldRevision, FIELD_RULES);
      assert.equal(b.profile, isProfile(agent) ? agent : 'balanced-v1');
      const pick = (
        agent === 'titan' ? models.get(candidate)! : agent === 'neural-v2' ? released : scripted
      ).pick(...args);
      if (slot < 0) {
        assert(options.length > 1 && options.every((o) => 'transfers' in o));
        if (observer && side === rewardSeat) pick.index = observer.general(args, pick);
        const plans = options as DirectivePlan[],
          taken = plans[pick.index];
        assert(taken && !latest[side]);
        latest[side] = taken;
        const t = stats[side];
        t.decisions++;
        t.decisionsMulti++;
        const ids = new Set(plans.map((p) => p.id));
        for (const k of ids) t.availCounts[k] = (t.availCounts[k] ?? 0) + 1;
        t.directiveCounts[taken.id] = (t.directiveCounts[taken.id] ?? 0) + 1;
        if (ids.has('press')) t.pressAvail++;
        if (taken.id === 'press') t.pressChosen++;
        if (ids.has('protect')) t.protectAvail++;
        if (taken.id === 'protect') t.protectChosen++;
        const available = plans.flatMap((p) => p.transfers).map(category),
          chosen = taken.transfers.map(category);
        if (available.length) t.transferAvail++;
        if (chosen.length) t.transferChosen++;
        for (const k of classes) {
          const m = moves[side][k];
          if (available.includes(k)) m.offered++;
          if (chosen.includes(k)) m.chosen++;
          m.units += chosen.filter((v) => v === k).length;
        }
        selections[side].push([b.v.tick, taken.id, taken.focus, taken.transfers]);
      }
      return pick;
    },
  };
  const accepted = [0, 0];
  const w = new BattleSimulation(s, false, undefined, undefined, council, () => {
    const m = w.mission!.current;
    for (const side of [0, 1] as const) {
      const a = m.generalDecision!.sides[side],
        c = a.chain;
      if (modes[side] === 'fair') {
        assert(!c);
        continue;
      }
      assert(c && a.vision === 'fair-reports' && !a.neuralFallback && a.lastReviewTick === w.tick);
      const selected = latest[side];
      if (c.choices > 1) {
        assert(selected && c.directive === selected.id);
        assert.deepEqual(c.transfers, selected.transfers);
        latest[side] = undefined;
      } else assert(!selected && !c.transfers.length);
      const work = a.recipients
        .filter((r) => r.accepted)
        .map((r) => {
          const u = m.groups[r.groupIndex],
            o = u.field!.order;
          assert(
            !u.lock &&
              o.issuer &&
              u.assignedAt === w.tick &&
              c.commanders[o.issuer.slot].members.includes(r.groupIndex),
          );
          return [r.groupIndex, u.goalX, u.goalZ, o.task, o.method, o.partner];
        });
      if (work.length) dispatches[side].push([w.tick, work]);
      accepted[side] += work.length;
    }
  });
  while (w.tick < s.mission.seconds * 20 && w.winnerArmyId < 0) {
    w.step();
    observer?.step(w);
  }
  const state = w.mission!.current;
  assert(
    w.winnerArmyId >= 0 && state.score.reason && stats[rewardSeat].decisions > 0 && latest.every((x) => !x),
  );
  return {
    ...job,
    commandRules: FIELD_RULES,
    engine: s.mission.engine,
    winner: w.winnerArmyId,
    reason: state.score.reason,
    ticks: w.tick,
    control: state.score.controlTicks ?? null,
    initial: state.initial,
    casualties: w.getArmySummaries().map((a) => a.casualties),
    telemetry: { seat0: stats[0], seat1: stats[1] },
    moves,
    accepted,
    plans: selections.map((x) => digestState(x)),
    orders: dispatches.map((x) => digestState(x)),
    digest: w.getStateDigest(),
  };
}
