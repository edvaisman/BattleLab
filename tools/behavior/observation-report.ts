import { observationDesign, label, series, type Occupancy } from './occupancy.js';
import { fronts, key, presets, seedSet, type ReleaseResult } from './release.js';
import { median, paired, tally } from './statistics.js';

export function checkReruns(rows: Occupancy[], original: ReleaseResult[]) {
  const known = new Set(seedSet(8, series));
  const expected = rows.filter((r) => !r.hold && !known.has(r.seed));
  if (expected.length !== 10) throw Error('Wrong set of repeat trials');
  for (const r of expected) {
    const a = original.find((t) => key(r) === key(t));
    if (
      !a ||
      a.digest !== r.digest ||
      a.ticks !== r.ticks ||
      a.winner !== r.winner ||
      a.inside !== r.end[0] ||
      a.peakInside !== r.peakVisitors ||
      JSON.stringify(a.sides) !== JSON.stringify(r.sides)
    )
      throw Error('Observer or repeat changed ' + key(r));
  }
  return expected.length;
}
function caseSummary(rows: Occupancy[]) {
  const n = rows[0].preset === 'siege_10k' ? 5000 : 900;
  return {
    ...tally(rows),
    heldByVisitors: rows.filter((r) => r.firstMajority !== null).length,
    medianPeakOutside: median(rows.map((r) => r.maxOutside)),
    medianPeakVisitor: median(rows.map((r) => r.peakVisitors)),
    medianEnd: [0, 1].map((k) => median(rows.map((r) => r.end[k]))),
    majorityOutside: rows.filter((r) => r.maxOutside > n / 2).length,
    winningWithoutEntry: rows.filter((r) => r.winner === 0 && r.peakVisitors === 0).length,
    winningWithoutMajority: rows.filter((r) => r.winner === 0 && r.firstMajority === null).length,
    stopped: rows.filter(
      (r) => r.winner === 2 && r.remaining.length && r.remaining.every((g) => g.idleTicks >= 1800),
    ).length,
    stoppedWithVisitorsOutside: rows.filter((r) => r.winner === 2 && r.end[0] === 0 && r.remaining.length)
      .length,
    terminalVisitorOrders: [
      ...new Set(
        rows.flatMap((r) => r.remaining.filter((g) => r.winner === 2 && g.side === 0).map((g) => g.phase)),
      ),
    ].sort(),
    terminalGarrisonOrders: [
      ...new Set(
        rows.flatMap((r) => r.remaining.filter((g) => r.winner === 2 && g.side === 1).map((g) => g.phase)),
      ),
    ].sort(),
  };
}
export function occupancyReport(rows: Occupancy[]) {
  const list = observationDesign();
  if (
    list.length !== rows.length ||
    rows.some(
      (r, i) =>
        label(r) !== label(list[i]) ||
        !/^[a-f0-9]{16}$/.test(r.digest) ||
        !/^[a-f0-9]{24}$/.test(r.input) ||
        r.end.length !== 2 ||
        r.sides.length !== 2 ||
        r.sides.some(
          (a, k) =>
            a.length !== 4 ||
            a.reduce((s, t) => s + t) !== (r.preset === 'siege_10k' ? 5000 : k === 0 ? 1130 : 900) ||
            r.end[k] < 0 ||
            r.end[k] > a[0] ||
            r.remaining.filter((g) => g.side === k).reduce((s, g) => s + g.active, 0) !== a[0],
        ) ||
        !!r.finish !== r.winner >= 0 ||
        (r.firstMajority !== null) !== r.longest >= 300,
    )
  )
    throw Error('Incomplete occupancy trial');
  for (const r of rows)
    if (r.hold && rows.find((a) => key(r) === key(a) && !a.hold)?.input !== r.input)
      throw Error('Unmatched initial conditions ' + label(r));
  const known = new Set(seedSet(8, series));
  const sub = rows.filter((r) => known.has(r.seed));
  return {
    newRuns: sub.length,
    repeated: rows.filter((r) => !r.hold && !known.has(r.seed)).length,
    comparisons: presets.flatMap((preset) =>
      fronts.map((front) => {
        const set = sub.filter((r) => r.preset === preset && r.front === front);
        const original = set.filter((r) => !r.hold);
        const hold = set.filter((r) => r.hold);
        return {
          preset,
          front,
          original: caseSummary(original),
          hold: hold.length ? caseSummary(hold) : null,
          holdVsOriginal: hold.length ? paired(hold, original) : null,
        };
      }),
    ),
  };
}
