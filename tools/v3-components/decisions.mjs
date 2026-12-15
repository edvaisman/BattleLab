// Bounded library comparison only. No browser imports or wall time in the policy.
import { SeededRng, hashSeed } from '../../packages/simulation-core/src/rng.ts';
import { Think, GoalEvaluator } from 'yuka';
import { BehaviourTree, State } from 'mistreevous';

const choices = ['progress', 'wait', 'reform', 'recall'];
const available = [() => true, (o) => !o.open, (o) => o.split, (o) => o.recall];
function plain(o) {
  for (let i = choices.length - 1; i >= 0; i--) if (available[i](o)) return choices[i];
}
class Option extends GoalEvaluator {
  constructor(index) {
    super();
    this.index = index;
  }
  calculateDesirability(o) {
    return available[this.index](o) ? (this.index + 1) / choices.length : 0;
  }
  setGoal(o) {
    o.result = choices[this.index];
  }
}
function yuka() {
  const brain = new Think();
  for (let i = 0; i < choices.length; i++) brain.addEvaluator(new Option(i));
  return (obs) => {
    brain.owner = obs;
    brain.arbitrate();
    return obs.result;
  };
}
function mistreevous(stats) {
  let input;
  const rng = new SeededRng(10);
  const agent = Object.fromEntries(
    choices.map((choice, index) => [
      choice,
      () => {
        if (!available[index](input)) return State.FAILED;
        input.result = choice;
        return State.SUCCEEDED;
      },
    ]),
  );
  const tree = new BehaviourTree(
    'root { selector { action [recall] action [reform] action [wait] action [progress] } }',
    agent,
    {
      getDeltaTime: () => 0.5,
      random: () => rng.next(),
      onNodeStateChange: () => stats.changes++,
    },
  );
  return (obs) => {
    input = obs;
    tree.step();
    return obs.result;
  };
}

// These are stubs for measuring the scheduling and adapter work, not an attempt
// to benchmark a real encounter. All candidates see the same observation tape.
function exercise(make, count, split, noise, coalesce) {
  const quota = 8,
    ticks = 404;
  let actors = Array.from({ length: count }, (_, i) => new SeededRng('demo/' + i));
  const times = [];
  const stats = {
    uidRandomCalls: 0,
    changes: 0,
    calls: 0,
    updates: 0,
    maxDue: 0,
    maxPending: 0,
    maxWait: 0,
    interruptions: 0,
  };
  const random = Math.random;
  // Count library reads in this diagnostic realm. Never patch globals in the game.
  const ids = new SeededRng(noise);
  Math.random = () => {
    stats.uidRandomCalls++;
    return ids.next();
  };
  const start = performance.now();
  try {
    let actions = Array(count).fill(null);
    let policies = Array.from({ length: count }, () => make(stats));
    const init = performance.now() - start;
    const rows = [];
    let queue = [];
    let pending = new Uint8Array(count);
    stats.merged = 0;
    for (let tick = 0; tick < ticks; tick++) {
      // All leaves here resolve synchronously. No private tree data is needed to resume.
      if (tick === split) {
        const saved = JSON.parse(
          JSON.stringify({
            streams: actors.map((r) => r.getState()),
            actions,
            queue,
            tick,
          }),
        );
        actors = saved.streams.map((s) => {
          const r = new SeededRng(1);
          r.setState(s);
          return r;
        });
        tick = saved.tick;
        actions = saved.actions;
        queue = saved.queue;
        pending = new Uint8Array(count);
        for (const job of queue) pending[job.id] = 1;
        policies = Array.from({ length: count }, () => make(stats));
      }
      const begin = performance.now();
      for (let id = tick % 10; id < count; id += 10) {
        if (coalesce && pending[id]) {
          stats.merged++;
          continue;
        }
        queue.push({ id, due: tick });
        pending[id] = 1;
      }
      stats.maxDue = Math.max(stats.maxDue, queue.length);
      for (let k = 0; k < quota && queue.length; k++) {
        const { id, due } = queue.shift();
        pending[id] = 0;
        stats.maxWait = Math.max(stats.maxWait, tick - due);
        const obs = {
          split: actors[id].next() < 0.21,
          open: tick > 80 && (tick < 270 || tick > 320),
          recall: tick >= 138 && tick < 191,
          result: null,
        };
        const order = policies[id](obs);
        if (order !== plain(obs)) throw Error('adapter misread the order');
        if (order !== actions[id]) {
          stats.updates++;
          if (order === 'recall') stats.interruptions++;
          actions[id] = order;
        }
        rows.push([tick, id, order]);
        stats.calls++;
      }
      stats.maxPending = Math.max(stats.maxPending, queue.length);
      times.push(performance.now() - begin);
    }
    if (stats.interruptions !== count) throw Error('missed interruption');
    times.sort((a, b) => a - b);
    return {
      stats,
      hash: hashSeed(JSON.stringify(rows)).toString(16),
      initMs: init,
      workMs: times.reduce((a, b) => a + b),
      p99Ms: times[Math.floor(times.length * 0.99)],
      maxMs: times.at(-1),
    };
  } finally {
    Math.random = random;
  }
}
export function decisions() {
  const result = [];
  for (const [count, coalesce] of [
    [40, false],
    [80, false],
    [96, false],
    [96, true],
  ]) {
    let reference;
    for (const [name, make] of Object.entries({ plain: () => plain, yuka, mistreevous })) {
      const trial = exercise(make, count, -1, 200, coalesce);
      reference ??= trial.hash;
      if (trial.hash !== reference || trial.hash !== exercise(make, count, 137, 9000, coalesce).hash)
        throw Error('decision mismatch');
      result.push({ count, coalesce, name, ...trial });
    }
  }
  return result;
}
