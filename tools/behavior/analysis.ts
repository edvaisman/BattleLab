import { getPresetById } from '@battlelab/scenario-schema';
import { courtDesign, describe } from './court-design.js';
import type { Execution } from './court.js';
import { design, generals, key, presets, seedSet, type ReleaseResult } from './release.js';
import { advantage, median, paired, tally } from './statistics.js';

function ensure(ok: unknown, text: string): asserts ok {
  if (!ok) throw Error(text);
}
function complete<T>(rows: T[], expected: string[], id: (row: T) => string) {
  const byId = new Map(rows.map((r) => [id(r), r]));
  ensure(byId.size === rows.length, 'Duplicate trial');
  ensure(expected.length === rows.length, 'Unexpected trial count');
  return expected.map((k) => {
    const r = byId.get(k);
    ensure(r, 'Missing trial ' + k);
    return r;
  });
}

export function releaseRows(rows: ReleaseResult[], n = 64) {
  const ordered = complete(rows, design(seedSet(n)).map(key), key);
  const inputs = new Map<string, string>();
  for (const r of ordered) {
    const id = key(r);
    const k = [r.preset, r.seed, r.generals].join('/');
    if (!inputs.has(k)) inputs.set(k, r.input);
    ensure(r.input && r.input === inputs.get(k), 'Unmatched initial states ' + id);
    const count = r.preset === 'siege_10k' ? [5000, 5000] : [1130, 900];
    ensure(
      r.sides.length === 2 &&
        r.sides.every(
          (s, k) =>
            s.length === 4 &&
            s.every((x) => Number.isSafeInteger(x) && x >= 0) &&
            s.reduce((a, b) => a + b) === count[k],
        ),
      'Bad accounting ' + id,
    );
    ensure(
      Number.isSafeInteger(r.ticks) &&
        r.ticks >= 10 &&
        r.ticks <= 24000 &&
        (r.winner !== -1 || r.ticks === 24000),
      'Truncated trial ' + id,
    );
    ensure([-1, 0, 1, 2].includes(r.winner) && /^[a-f0-9]{16}$/.test(r.digest), 'Missing state ' + id);
    ensure(
      [r.breach, r.second, r.entry, r.loss].every(
        (x) => x === null || (Number.isSafeInteger(x) && x >= 0 && x <= r.ticks),
      ),
      'Invalid timing ' + id,
    );
    ensure(
      r.front === 'intact' ? r.breach !== 0 && r.second !== 0 : r.breach === 0 && r.second === 0,
      'Wrong front ' + id,
    );
  }
  return ordered;
}

function released(rows: ReleaseResult[]) {
  const times = (k: 'breach' | 'second' | 'entry' | 'loss' | 'ticks') =>
    median(rows.flatMap((r) => (r[k] === null ? [] : [r[k] / 20])));
  const count = (test: (r: ReleaseResult) => boolean) => rows.filter(test).length;
  return {
    ...tally(rows),
    seconds: {
      open: times('breach'),
      second: times('second'),
      entry: times('entry'),
      firstLoss: times('loss'),
      final: times('ticks'),
    },
    beforeLoss: count((r) => r.loss !== null && r.breach !== null && r.breach < r.loss),
    noEntry: count((r) => r.entry === null),
    outsideWin: count((r) => r.winner === 0 && r.inside === 0),
    early: count((r) => r.premature > 0 || (r.entry !== null && (r.breach === null || r.entry < r.breach))),
    peakSeparated: Math.max(...rows.map((r) => r.separated)),
    split: count((r) => r.split > 0),
    edge: count((r) => r.edge > 0),
    longQuiet: count((r) => r.quiet > 1800),
    disordered: count((r) => r.low > 0),
    losses: [0, 1].map((k) => median(rows.map((r) => r.sides[k][3]))),
    withdrawn: [0, 1].map((k) => median(rows.map((r) => r.sides[k][2]))),
    medianPeakInside: median(rows.map((r) => r.peakInside)),
    outsideFraction: median(
      rows.map((r) => r.outward / ((Math.ceil(r.ticks / 20) + 1) * r.sides[1].reduce((a, b) => a + b))),
    ),
  };
}

export function releaseReport(rows: ReleaseResult[], n = 64) {
  const all = releaseRows(rows, n);
  const known = all.filter((r) => r.seed === getPresetById(r.preset)!.seed);
  const trials = all.filter((r) => r.seed !== getPresetById(r.preset)!.seed);
  const results = presets.flatMap((preset) =>
    (preset === 'siege_10k' ? generals : ['original']).map((g) => {
      const set = trials.filter((r) => r.preset === preset && r.generals === g);
      const [intact, gaps, open] = ['intact', 'gaps', 'open'].map((f) => set.filter((r) => r.front === f));
      return {
        preset,
        generals: g,
        intact: released(intact),
        gaps: released(gaps),
        open: released(open),
        intactVsOpen: paired(intact, open),
        intactVsGaps: paired(intact, gaps),
        gapsVsOpen: paired(gaps, open),
      };
    }),
  );
  const grand = (f: string, g: string) =>
    trials.filter((r) => r.preset === 'siege_10k' && r.front === f && r.generals === g);
  const primary = advantage(grand('intact', 'original'), grand('open', 'original'));
  const effects = ['intact', 'gaps', 'open'].map((front) => {
    const [a, b, c, d] = generals.map((g) => grand(front, g));
    return {
      front,
      customVsOriginal: paired(c, a),
      bothVsDisciplined: paired(b, d),
      disciplinedVsOriginal: paired(d, a),
      bothVsCustom: paired(b, c),
      bothVsOriginal: paired(b, a),
    };
  });
  return {
    confirmatory: trials.length,
    known: known.length,
    primary,
    results,
    effects,
    reproductions: known.map(({ preset, generals, front, winner, ticks, hud, digest }) => ({
      preset,
      generals,
      front,
      winner,
      ticks,
      hud,
      digest,
    })),
  };
}

export const trialId = (r: Execution) =>
  describe({ engine: r.engine, input: r, delay: r.delay, repeat: r.repeat });
export function courtRows(rows: Execution[], n = 32) {
  const plan = courtDesign(n);
  const ordered = complete(rows, plan.map(describe), trialId);
  for (const [i, r] of ordered.entries()) {
    const job = plan[i];
    ensure(
      Object.entries(job.input).every(([k, v]) => r[k as keyof Execution] === v),
      'Recipe changed',
    );
    ensure(
      r.counts.end === 1 &&
        r.tick >= 160 &&
        r.tick <= 400 &&
        [0, 1, 2].includes(r.winner) &&
        /^[a-f0-9]{64}$/.test(r.hash),
      'Incomplete court result ' + trialId(r),
    );
    ensure(
      (r.engine === 'recoil') === !!r.animation && r.groupSamples === (r.tick + 1) * 8,
      'Incomplete motion sample',
    );
    if (r.repeat)
      ensure(
        ordered.find((o) => trialId(o) === describe({ ...job, repeat: 0 }))?.hash === r.hash,
        'Repeat diverged',
      );
  }
  return ordered;
}
function court(rows: Execution[]) {
  const occurrence = (name: string) => rows.filter((r) => r.counts[name] > 0).length;
  const sum = (fn: (r: Execution) => number) => rows.reduce((n, r) => n + fn(r), 0);
  return {
    ...tally(rows),
    duration: median(rows.map((r) => r.tick / 5)),
    firstEntry: median(rows.filter((r) => r.first >= 0).map((r) => r.first / 5)),
    allEntered: rows.filter((r) => r.entered === 24).length,
    entered: sum((r) => r.entered),
    late: sum((r) => r.late ?? 0),
    premature: sum((r) => r.early),
    badCrossings: sum((r) => r.wall),
    stalled: sum((r) => r.stalled),
    dispersionFraction: sum((r) => r.split) / sum((r) => r.groupSamples),
    recalled: sum((r) => r.recalled),
    recovered: sum((r) => r.recovered),
    lost: occurrence('lost'),
    regain: occurrence('regain'),
    remember: occurrence('remember'),
    expired: occurrence('expire'),
    empty: occurrence('empty'),
    refilled: occurrence('restored'),
    relay: occurrence('return'),
    light: sum((r) => r.counts.light ?? 0),
    blocks: sum((r) => r.counts.block ?? 0),
    matchesWithBlock: occurrence('block'),
    rawVisibility: rows[0].engine === 'recoil' ? sum((r) => r.visible) : null,
    allJoints:
      rows[0].engine === 'recoil'
        ? rows.filter((r) => r.animation && Object.values(r.animation.joints).every((x) => x > 0)).length
        : null,
  };
}

export function courtReport(rows: Execution[], n = 32) {
  const all = courtRows(rows, n);
  const trials = all.filter((r) => !r.repeat);
  const byEngine = (name: Execution['engine']) => {
    const sub = trials.filter((r) => r.engine === name && r.delay === (name === 'recoil' ? 1 : 0));
    const normal = sub.filter((r) => r.protection && r.interrupt && !r.mirror);
    const [intact, gate, open, sealed] = ['intact', 'gate', 'open', 'sealed'].map((m) =>
      normal.filter((r) => r.mode === m),
    );
    const mirror = sub.filter((r) => r.mirror),
      steady = sub.filter((r) => !r.interrupt),
      noWard = sub.filter((r) => !r.protection);
    return {
      intact: court(intact),
      gate: court(gate),
      open: court(open),
      sealed: court(sealed),
      mirror: court(mirror),
      steady: court(steady),
      noWard: court(noWard),
      intactVsOpen: paired(intact, open),
      intactVsGate: paired(intact, gate),
      intactVsNoWard: paired(intact, noWard),
      intactVsSteady: paired(intact, steady),
      intactVsMirror: paired(intact, mirror),
    };
  };
  const variants = [0, 1, 6].map((delay) => ({
    delay,
    ...court(
      trials.filter(
        (r) =>
          r.engine === 'recoil' &&
          r.delay === delay &&
          r.mode === 'intact' &&
          r.protection &&
          !r.mirror &&
          r.interrupt,
      ),
    ),
  }));
  const native = all.filter((r) => r.engine === 'recoil');
  const between = ['intact', 'gate', 'open', 'sealed'].map((mode) => {
    const sub = trials.filter(
      (r) =>
        r.mode === mode &&
        r.protection &&
        r.interrupt &&
        !r.mirror &&
        r.delay === (r.engine === 'recoil' ? 1 : 0),
    );
    const a = sub.filter((r) => r.engine === 'battlelab');
    const b = sub.filter((r) => r.engine === 'recoil');
    return {
      mode,
      sameWinner: a.filter((r) => b.find((x) => x.seed === r.seed)?.winner === r.winner).length,
      battlelabVsRecoil: paired(a, b),
    };
  });
  return {
    trials: trials.length,
    repeats: all.length - trials.length,
    verifiedNativeFrames: native.reduce((n, r) => n + r.tick + 1, 0),
    headlessAtlas: native.filter((r) => r.atlas).length,
    battlelab: byEngine('battlelab'),
    recoil: byEngine('recoil'),
    variants,
    between,
  };
}
