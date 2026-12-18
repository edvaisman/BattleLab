/** BattleLab V4 Automated Qualification & Regression Gate.
 * Verifies all seven release field-layer & multi-biome invariants in one command:
 *   1. Legacy bit-for-bit invariance (profiles-v4 untouched without opt-in)
 *   2. Mid-match resumeMission determinism (Contested Ridge + Mixed Crossing)
 *   3. Relief handover lift with zero objective coverage gaps
 *   4. Guard-contest thrashing reduction & flank turn-in lift
 *   5. All 6 legacy transfer scenarios parity (Mixed Crossing, 40 vs 250, 40 vs 1,000)
 *   6. New V4 multi-biome transfer (The Wooded Valley + The Open Steppe)
 *   7. Shield withdrawal and movement during panel rest reach the battlefield.
 * Exits 0 on ALL PASS, non-zero on any regression. */
import { BattleSimulation } from '@battlelab/simulation-core';
import { FIELD_RULES, openSteppe, validateScenario, woodedValley } from '@battlelab/scenario-schema';
import { FieldMovement } from '../profiles/fieldMovement.js';
import { name, schedule } from '../profiles/league.js';

interface CheckResult {
  gate: string;
  pass: boolean;
  detail: string;
}

let guardsMoved = 0;
let restsMoved = 0;
const cases: unknown[] = [];

function runFull(game: ReturnType<typeof schedule>[number], optIn: boolean) {
  const cfg = structuredClone(game);
  cfg.mission!.commandRules = optIn ? FIELD_RULES : 'profiles-v4';
  const w = new BattleSimulation(cfg, false);
  const movement = new FieldMovement();

  const prevIntent = w.formations.map(() => '');
  const prevSwitch = w.formations.map(() => -999);
  const prevStage = w.formations.map(() => '');
  const activeRelief = new Map<number, { tick: number; partner: number; done: boolean }>();

  let gcSwitches = 0;
  let reliefOffered = 0;
  let reliefCompleted = 0;
  let coverageGaps = 0;
  let flankTurns = 0;

  while (w.winnerArmyId < 0 && w.tick < cfg.mission!.seconds * 20) {
    w.step();
    movement.sample(w);
    for (const f of w.formations) {
      const i = f.index;
      const g = w.mission!.current.groups[i];
      const v = g.field!;
      if (
        (prevIntent[i] === 'guard' && g.intent === 'contest') ||
        (prevIntent[i] === 'contest' && g.intent === 'guard')
      ) {
        if (w.tick - prevSwitch[i] <= 65) gcSwitches++;
        prevSwitch[i] = w.tick;
      }
      prevIntent[i] = g.intent;

      const stage = v.maneuver?.stage ?? '';
      if (stage === 'turn' && prevStage[i] !== 'turn') flankTurns++;
      prevStage[i] = stage;

      const isRally = v.order.task === 'rally' && v.order.partner >= 0;
      const prevR = activeRelief.get(i);
      if (isRally && (!prevR || prevR.tick !== v.order.tick || prevR.partner !== v.order.partner)) {
        reliefOffered++;
        activeRelief.set(i, { tick: v.order.tick, partner: v.order.partner, done: false });
      }
      const curR = activeRelief.get(i);
      if (curR && !curR.done && v.handedOver) {
        curR.done = true;
        reliefCompleted++;
        const pg = curR.partner >= 0 ? w.mission!.current.groups[curR.partner] : null;
        if (v.inside > 0 && (!pg || pg.field!.inside <= 0)) coverageGaps++;
      }
      if (!isRally && curR) activeRelief.delete(i);
    }
  }

  let alive = 0;
  let kills = 0;
  let wardenKills = 0;
  for (const f of w.formations) {
    alive += f.aliveCount;
    kills += f.kills;
    if (w.mission!.current.groups[f.index].profile.role === 'warden') wardenKills += f.kills;
  }

  const result = {
    win: w.winnerArmyId,
    tick: w.tick,
    alive,
    kills,
    wardenKills,
    gcSwitches,
    reliefOffered,
    reliefCompleted,
    coverageGaps,
    flankTurns,
    ...movement.totals,
    examples: movement.examples,
    digest: w.getStateDigest(),
  };
  if (optIn) {
    guardsMoved += result.guardsMoved;
    restsMoved += result.restsMoved;
  }
  const row = {
    id: cfg.id,
    seed: cfg.seed,
    generals: cfg.mission!.generals,
    field: cfg.mission!.commandRules,
    ...result,
  };
  cases.push(row);
  if (process.argv.includes('--progress')) console.error(JSON.stringify(row));
  return result;
}

function checkResume(game: ReturnType<typeof schedule>[number]): boolean {
  const cfg = structuredClone(game);
  cfg.mission!.commandRules = FIELD_RULES;
  const w1 = new BattleSimulation(structuredClone(cfg), false);
  for (let t = 0; t < 1800 && w1.winnerArmyId < 0; t++) w1.step();
  const d1 = w1.getStateDigest();

  const w2 = new BattleSimulation(structuredClone(cfg), false);
  for (let t = 0; t < 900 && w2.winnerArmyId < 0; t++) w2.step();
  const mid = w2.getStateDigest();
  const snap = structuredClone(w2.captureSnapshot());

  const w3 = new BattleSimulation(structuredClone(cfg), false);
  w3.resumeMission(snap);
  if (w3.getStateDigest() !== mid) return false;
  for (let t = 900; t < 1800 && w3.winnerArmyId < 0; t++) w3.step();
  return w3.getStateDigest() === d1;
}

const checks: CheckResult[] = [];
const ridge0 = schedule('initial')[0];
const transfer = schedule('transfer');

// Gate 1: Legacy bit-for-bit invariance
{
  const cfg = structuredClone(ridge0);
  cfg.mission!.commandRules = 'profiles-v4';
  const w = new BattleSimulation(cfg, false);
  for (let t = 0; t < 1800 && w.winnerArmyId < 0; t++) w.step();
  const d = w.getStateDigest();
  checks.push({
    gate: 'G1_LEGACY_INVARIANCE',
    pass: d === '94724280d21a2ad0',
    detail: `profiles-v4 tick-1800 digest=${d} (expected 94724280d21a2ad0)`,
  });
}

// Gate 2: Resume determinism on Ridge + Mixed Crossing
{
  const okRidge = checkResume(ridge0);
  const okCross = checkResume(transfer[0]);
  checks.push({
    gate: 'G2_RESUME_DETERMINISM',
    pass: okRidge && okCross,
    detail: `Ridge=${okRidge ? 'PASS' : 'FAIL'}, MixedCrossing=${okCross ? 'PASS' : 'FAIL'}`,
  });
}

// Gate 3 & 4: Core Ridge 4-game behavioral invariants
{
  const league = schedule('league');
  const slice = [
    league.find(
      (g) =>
        g.seed === 18100000 &&
        g.mission!.generals![0] === 'maneuvering-v1' &&
        g.mission!.generals![1] === 'balanced-v1',
    )!,
    league.find(
      (g) =>
        g.seed === 18100000 &&
        g.mission!.generals![0] === 'daring-v1' &&
        g.mission!.generals![1] === 'balanced-v1',
    )!,
    league.find(
      (g) =>
        g.seed === 18100000 &&
        g.mission!.generals![0] === 'disciplined-v1' &&
        g.mission!.generals![1] === 'economical-v1',
    )!,
    league.find(
      (g) =>
        g.seed === 18100000 &&
        g.mission!.generals![0] === 'balanced-v1' &&
        g.mission!.generals![1] === 'disciplined-v1',
    )!,
  ];
  let v4Rel = 0,
    sRel = 0,
    sGaps = 0,
    v4Gc = 0,
    sGc = 0,
    v4Flk = 0,
    sFlk = 0;
  for (const g of slice) {
    const b = runFull(g, false);
    const s = runFull(g, true);
    v4Rel += b.reliefCompleted;
    sRel += s.reliefCompleted;
    sGaps += s.coverageGaps;
    v4Gc += b.gcSwitches;
    sGc += s.gcSwitches;
    v4Flk += b.flankTurns;
    sFlk += s.flankTurns;
  }
  checks.push({
    gate: 'G3_RELIEF_SAFETY_AND_LIFT',
    pass: sGaps === 0 && sRel > v4Rel,
    detail: `completed ${v4Rel}->${sRel}, coverageGaps=${sGaps}`,
  });
  checks.push({
    gate: 'G4_GUARD_AND_FLANK_LIFT',
    pass: sGc < v4Gc && sFlk >= v4Flk,
    detail: `gcSwitches ${v4Gc}->${sGc} (${Math.round(((sGc - v4Gc) / Math.max(1, v4Gc)) * 100)}%), flankTurns ${v4Flk}->${sFlk}`,
  });
}

// Gate 5: All 6 Transfer Scenarios parity + terrain-aware cavalry preservation
{
  let sameWin = 0;
  let gaps = 0;
  let v4Wk = 0;
  let sWk = 0;
  const rows: string[] = [];
  for (const g of transfer) {
    const b = runFull(g, false);
    const s = runFull(g, true);
    if (b.win === s.win) sameWin++;
    gaps += s.coverageGaps;
    v4Wk += b.wardenKills;
    sWk += s.wardenKills;
    rows.push(
      `${g.id}(${name(g)}): win ${b.win}->${s.win}, wKills ${b.wardenKills}->${s.wardenKills}, gc ${b.gcSwitches}->${s.gcSwitches}`,
    );
  }
  checks.push({
    gate: 'G5_TRANSFER_6_PARITY',
    pass: sameWin === 6 && gaps === 0 && sWk >= Math.floor(v4Wk * 0.85),
    detail: `sameWin=${sameWin}/6, gaps=${gaps}, crossingWardenKills=${v4Wk}->${sWk} | ${rows.join(' ; ')}`,
  });
}

// Gate 6: New V4 multi-biome transfer (The Wooded Valley + The Open Steppe)
{
  const wv = woodedValley(18120000);
  const os = openSteppe(18130000);
  const wvErrs = validateScenario(wv).errors.length;
  const osErrs = validateScenario(os).errors.length;
  const wvResume = checkResume(wv);
  const osResume = checkResume(os);
  const wvBase = runFull(wv, false);
  const wvSuite = runFull(wv, true);
  const osBase = runFull(os, false);
  const osSuite = runFull(os, true);
  const pass =
    wvErrs === 0 &&
    osErrs === 0 &&
    wvResume &&
    osResume &&
    wvSuite.coverageGaps === 0 &&
    osSuite.coverageGaps === 0 &&
    wvSuite.win === wvBase.win &&
    osSuite.win === osBase.win;
  checks.push({
    gate: 'G6_V4_BIOME_TRANSFER',
    pass,
    detail: `WoodedValley(errs=${wvErrs}, resume=${wvResume}, win=${wvBase.win}->${wvSuite.win}, gc=${wvBase.gcSwitches}->${wvSuite.gcSwitches}, wKills=${wvBase.wardenKills}->${wvSuite.wardenKills}, gaps=${wvSuite.coverageGaps}) ; OpenSteppe(errs=${osErrs}, resume=${osResume}, win=${osBase.win}->${osSuite.win}, gc=${osBase.gcSwitches}->${osSuite.gcSwitches}, wKills=${osBase.wardenKills}->${osSuite.wardenKills}, gaps=${osSuite.coverageGaps})`,
  });
}

checks.push({
  gate: 'G7_PHYSICAL_WITHDRAWAL',
  pass: guardsMoved > 0 && restsMoved > 0,
  detail: `Shielded intervals averaging at least 1 m=${guardsMoved}, unshielded intervals while panels rest=${restsMoved}`,
});

const allPass = checks.every((c) => c.pass);
console.log(JSON.stringify({ status: allPass ? 'PASS' : 'FAIL', checks, cases }, null, 2));
if (!allPass) process.exit(1);
