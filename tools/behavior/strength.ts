import { createHash } from "node:crypto";
import { getPresetById } from "@battlelab/scenario-schema";
import {
  BattleSimulation,
  LifecycleState,
  unpackLifecycle,
} from "@battlelab/simulation-core";
import { cap, presets, seedSet, type Trial } from "./release.js";
import { median, paired, tally } from "./statistics.js";

export const strengthSeries = "fortress/v1/strength";
export const levels = ["high", "widenHigh", "low", "widenLow", "open"] as const;
export type StrengthJob = Pick<Trial, "preset" | "seed"> & {
  condition: (typeof levels)[number];
};
export const strengthLabel = (j: StrengthJob) =>
  [j.preset, j.seed, j.condition].join("/");
export function strengthDesign(n = 12): StrengthJob[] {
  const draws = seedSet(n, strengthSeries);
  const prior = new Set([...seedSet(), ...seedSet(8, "fortress/v1/occupancy")]);
  if (draws.some((s) => prior.has(s)))
    throw Error("A sensitivity seed was used previously");
  return draws.flatMap((seed) =>
    presets.flatMap((preset) =>
      levels.map((condition) => ({ preset, seed, condition })),
    ),
  );
}

function openFront(sim: BattleSimulation) {
  for (const w of sim.terrain.fortifications)
    if (w.face === "front" && !w.breached)
      sim.terrain.damageFortification(w.id, w.hp);
}
function positions(sim: BattleSimulation) {
  const t = sim.terrain;
  const h = createHash("sha256").update(JSON.stringify(sim.rng.getState()));
  for (const a of [
    sim.kinematicsA,
    sim.kinematicsB,
    sim.identityPacked,
    t.heights,
    t.surfaces,
  ])
    h.update(new Uint8Array(a.buffer, a.byteOffset, a.byteLength));
  return h
    .update(
      JSON.stringify(
        t.fortifications.map((w) => [
          w.id,
          w.face,
          w.x0,
          w.x1,
          w.z0,
          w.z1,
          w.thickness,
        ]),
      ),
    )
    .digest("hex");
}

export function testStrength(job: StrengthJob, limit = cap) {
  const scenario = getPresetById(job.preset)!;
  if (scenario.terrain.fortificationStrength !== 1)
    throw Error("Unexpected preset strength");
  scenario.seed = job.seed;
  const weak = job.condition === "low" || job.condition === "widenLow";
  const widen = job.condition === "widenHigh" || job.condition === "widenLow";
  const strength = weak ? 0.35 : 1;
  scenario.terrain.fortificationStrength = strength;
  const sim = new BattleSimulation(scenario, false);
  const input = positions(sim);
  const front = sim.terrain.fortifications.filter((w) => w.face === "front");
  if (front.length !== 9 || front[4].hp !== Math.round(1450 * strength))
    throw Error("Unexpected front");
  const opened = () => front.filter((w) => w.breached).map((w) => w.id);
  const open = job.condition === "open";
  if (open) openFront(sim);
  let first: number | null = open ? 0 : null,
    second: number | null = open ? 0 : null,
    digestAtChange: string | null = null,
    idsAtChange: number[] = open ? opened() : [];
  let inside = [0, 0],
    peak = 0,
    maxOutside = 0,
    firstEntry: number | null = null;
  function sample() {
    inside = [0, 0];
    let outside = 0;
    for (const f of sim.formations) {
      const next = f.startAgentIdx + f.initialCount;
      for (let i = f.startAgentIdx; i < next; i++) {
        if (unpackLifecycle(sim.identityPacked[i]) !== LifecycleState.ALIVE)
          continue;
        if (
          sim.terrain.insideFort(
            sim.kinematicsA[i * 4],
            sim.kinematicsA[i * 4 + 1],
          )
        )
          inside[f.armyId]++;
        else if (f.armyId === 1) outside++;
      }
    }
    if (firstEntry === null && inside[0]) firstEntry = sim.tick;
    peak = Math.max(peak, inside[0]);
    maxOutside = Math.max(maxOutside, outside);
  }
  sample();
  while (sim.tick < limit && sim.winnerArmyId === -1) {
    sim.step(undefined, false);
    if (sim.recentEvents.length) sim.consumeEvents();
    if (second === null) {
      const ids = opened();
      if (ids.length && first === null) first = sim.tick;
      if (ids.length >= 2) {
        second = sim.tick;
        idsAtChange = ids;
        digestAtChange = sim.getStateDigest();
        if (widen) openFront(sim);
      }
    }
    if (sim.tick % 20 === 0 || sim.winnerArmyId !== -1 || sim.tick === limit)
      sample();
  }
  return {
    ...job,
    input,
    strength,
    first,
    second,
    idsAtChange,
    digestAtChange,
    opened: opened(),
    firstEntry,
    peak,
    maxOutside,
    inside,
    winner: sim.winnerArmyId,
    ticks: sim.tick,
    digest: sim.getStateDigest(),
  };
}
export type StrengthRow = ReturnType<typeof testStrength>;

function describe(rows: StrengthRow[]) {
  const time = (k: "first" | "second" | "firstEntry" | "ticks") =>
    median(rows.flatMap((r) => (r[k] === null ? [] : [r[k] / 20])));
  return {
    ...tally(rows),
    first: time("first"),
    second: time("second"),
    duration: time("ticks"),
    entry: time("firstEntry"),
    noEntry: rows.filter((r) => r.firstEntry === null).length,
    secondNever: rows.filter((r) => r.second === null).length,
    medianPeak: median(rows.map((r) => r.peak)),
    medianOutside: median(rows.map((r) => r.maxOutside)),
    sectionsAtChange: [...new Set(rows.map((r) => r.idsAtChange.join(",")))],
  };
}

export function strengthReport(rows: StrengthRow[], n = 12) {
  const plan = strengthDesign(n);
  if (
    rows.length !== plan.length ||
    rows.some((r, i) => strengthLabel(r) !== strengthLabel(plan[i]))
  )
    throw Error("Wrong strength schedule");
  for (let i = 0; i < rows.length; i += levels.length) {
    const group = rows.slice(i, i + levels.length);
    for (const r of group) {
      if (r.input !== group[0].input || !/^[a-f0-9]{64}$/.test(r.input))
        throw Error("Different initial state " + strengthLabel(r));
      if (
        !Number.isSafeInteger(r.ticks) ||
        r.ticks < 1 ||
        r.ticks > cap ||
        (r.winner === -1 && r.ticks !== cap) ||
        !/^[a-f0-9]{16}$/.test(r.digest) ||
        r.strength !==
          (r.condition === "low" || r.condition === "widenLow" ? 0.35 : 1) ||
        (r.firstEntry === null) !== (r.peak === 0) ||
        r.peak < r.inside[0] ||
        [r.first, r.second, r.firstEntry].some(
          (t) => t !== null && (!Number.isInteger(t) || t < 0 || t > r.ticks),
        ) ||
        (r.second !== null &&
          (r.first === null ||
            r.first > r.second ||
            r.idsAtChange.length < 2)) ||
        (r.condition === "open"
          ? r.second !== 0 || r.opened.length !== 9
          : r.second === 0) ||
        (r.condition !== "open" &&
          r.second !== null &&
          !/^[a-f0-9]{16}$/.test(r.digestAtChange ?? ""))
      )
        throw Error("Invalid strength observation " + strengthLabel(r));
    }
    for (const offset of [0, 2]) {
      const r = group[offset],
        w = group[offset + 1];
      if (
        r.first !== w.first ||
        r.second !== w.second ||
        String(r.idsAtChange) !== String(w.idsAtChange) ||
        r.digestAtChange !== w.digestAtChange ||
        (r.second === null
          ? w.digest !== r.digest ||
            w.winner !== r.winner ||
            r.ticks !== w.ticks
          : w.opened.length !== 9)
      )
        throw Error(
          "The pair diverged before the width intervention " + strengthLabel(w),
        );
    }
  }
  return presets.map((preset) => {
    const sets = levels.map((level) =>
      rows.filter((r) => r.preset === preset && r.condition === level),
    );
    const [high, widenHigh, low, widenLow, open] = sets;
    return {
      preset,
      conditions: sets.map((set, i) => ({
        condition: levels[i],
        ...describe(set),
      })),
      highVsLow: paired(high, low),
      widerAtHigh: paired(widenHigh, high),
      widerAtLow: paired(widenLow, low),
      laterVsImmediate: paired(widenHigh, open),
    };
  });
}
