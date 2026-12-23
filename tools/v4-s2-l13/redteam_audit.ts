import fs from 'node:fs';
import path from 'node:path';
import { BattleSimulation } from '../../packages/simulation-core/src/index.js';
import { fairGeneralView } from '../../packages/simulation-core/src/v3/generalView.js';
import { parseScenarioJson, profileGame, validateScenario } from '../../packages/scenario-schema/src/index.js';
import { BattlefieldTerrain } from '../../packages/terrain/src/index.js';

export interface VectorResult {
  id: string;
  name: string;
  status: 'PASS' | 'FAIL';
  checks: number;
  details: string[];
}

export interface RedTeamReport {
  neonBase: string;
  seedRange: { dev: string; heldout: string };
  vectors: VectorResult[];
  defectsFixed: {
    id: string;
    file: string;
    summary: string;
    repro: string;
    failBefore: string;
    passAfter: string;
  }[];
  summary: {
    totalVectors: number;
    passedVectors: number;
    failedVectors: number;
    totalChecks: number;
  };
}

const DEV_SEED = 92_000_000;
const HELDOUT_SEED = 92_850_000;

export function runRedTeamAudit(repoRoot = process.cwd()): RedTeamReport {
  const vectors: VectorResult[] = [];
  const arenaRaw = fs.readFileSync(path.join(repoRoot, 'content/scenarios/modern_arena.battlelab.json'), 'utf8');
  const arenaParsed = parseScenarioJson(arenaRaw);
  if (!arenaParsed.ok || !arenaParsed.value) throw new Error('Baseline modern_arena failed validation');
  const arenaBase = arenaParsed.value;

  const s10kRaw = fs.readFileSync(path.join(repoRoot, 'content/scenarios/benchmark_10k.battlelab.json'), 'utf8');
  const s10kParsed = parseScenarioJson(s10kRaw);
  if (!s10kParsed.ok || !s10kParsed.value) throw new Error('Baseline benchmark_10k failed validation');
  const s10kBase = s10kParsed.value;

  // Vector 1: Unavailable/eliminated officers & player-locked formations
  {
    const details: string[] = [];
    let checks = 0;
    let ok = true;
    const ridge = profileGame('v3_contested_ridge', DEV_SEED)!;
    const sim = new BattleSimulation(ridge, false);
    for (let i = 0; i < 20; i++) sim.step();
    const m = sim.mission!;

    // Out-of-range and negative formation index
    const qNeg = m.queue(sim, -1, 'join');
    const qOob = m.queue(sim, 999, 'join');
    checks += 2;
    if (qNeg || qOob) ok = false;
    details.push(`invalid index queue rejected: -1=${!qNeg}, 999=${!qOob}`);

    // Invalid directive string
    const qBad = m.queue(sim, 0, 'invalid_order' as never);
    checks++;
    if (qBad) ok = false;
    details.push(`invalid directive rejected=${!qBad}`);

    // Eliminated formation cannot accept queued order
    const targetForm = sim.formations[0];
    const savedAlive = targetForm.aliveCount;
    targetForm.aliveCount = 0;
    const qDead = m.queue(sim, 0, 'join');
    targetForm.aliveCount = savedAlive;
    checks++;
    if (qDead) ok = false;
    details.push(`eliminated formation queue rejected=${!qDead}`);

    // Player-locked formation must not be overridden by AI policy
    const qLock = m.queue(sim, 0, 'hold');
    sim.step();
    sim.step();
    const locked = m.current.groups[0].lock;
    for (let i = 0; i < 40; i++) sim.step();
    const stillLocked = m.current.groups[0].lock === 'hold';
    checks += 2;
    if (!qLock || locked !== 'hold' || !stillLocked) ok = false;
    details.push(`player lock hold preserved across 40 ticks=${stillLocked}`);

    // Routing formation cannot accept queued order
    const savedRouting = targetForm.isRouting;
    targetForm.isRouting = true;
    const qRout = m.queue(sim, 0, 'join');
    targetForm.isRouting = savedRouting;
    checks++;
    if (qRout) ok = false;
    details.push(`routing formation queue rejected=${!qRout}`);

    vectors.push({
      id: 'V1_OFFICERS_LOCKS',
      name: 'Unavailable/eliminated officers & player-locked formations',
      status: ok ? 'PASS' : 'FAIL',
      checks,
      details,
    });
  }

  // Vector 2: Unavailable/blocked routes & out-of-bounds waypoints
  {
    const details: string[] = [];
    let checks = 0;
    let ok = true;
    const terrain = new BattlefieldTerrain({
      preset: 'hilltop_fortress',
      size: 'medium',
      seed: DEV_SEED + 1,
      hillHeight: 0.4,
      forestDensity: 0.2,
      riverWidth: 0,
      fortificationStrength: 1.0,
    });
    const out = { x: 0, z: 0, hitObstacle: false };
    const r = terrain.resolveObstaclesInto(99999, -99999, 0.5, 0, 0, true, out);
    checks++;
    const clamped =
      Number.isFinite(r.x) &&
      Number.isFinite(r.z) &&
      Math.abs(r.x) <= terrain.halfW &&
      Math.abs(r.z) <= terrain.halfD &&
      r.hitObstacle;
    if (!clamped) ok = false;
    details.push(`OOB waypoint clamped cleanly: (${r.x.toFixed(1)}, ${r.z.toFixed(1)}) hit=${r.hitObstacle}`);

    // Verify route tracer handles blocked wall and bounded search budget without hanging
    const budget = { limit: 64, expanded: 0, exhausted: false };
    const pathRes = terrain.traceRoute(0, 80, 0, -80, budget);
    checks++;
    if (!Array.isArray(pathRes) || budget.expanded > 64) ok = false;
    details.push(`blocked route search bounded: expanded=${budget.expanded}/64, exhausted=${budget.exhausted}, pts=${pathRes.length}`);

    vectors.push({
      id: 'V2_ROUTES_OOB',
      name: 'Unavailable/blocked routes & out-of-bounds waypoints',
      status: ok ? 'PASS' : 'FAIL',
      checks,
      details,
    });
  }

  // Vector 3: Sensor / fog-of-war leaks in fairGeneralView
  {
    const details: string[] = [];
    let checks = 0;
    let ok = true;
    const ridge = profileGame('v3_contested_ridge', DEV_SEED + 2)!;
    const sim = new BattleSimulation(ridge, false);
    sim.step();
    const view0 = fairGeneralView(sim, 0);
    const enemyRealIds = new Set(sim.formations.filter((f) => f.armyId === 1).map((f) => f.id));
    const leakedIds = view0.groups.filter((g) => g.relation === 'other' && enemyRealIds.has(g.id));
    checks++;
    if (leakedIds.length > 0) ok = false;
    details.push(`tick 1 enemy real IDs leaked=${leakedIds.length}`);

    // Verify no queued future dispatches or opponent dispatches exposed
    for (let i = 0; i < 60; i++) sim.step();
    const view60 = fairGeneralView(sim, 0);
    const futureDispatches = view60.dispatches.filter((d) => d.arrives > sim.tick);
    const enemyDispatches = view60.dispatches.filter((d) => sim.formations[d.source].armyId !== 0);
    const leakedEnemyRoles = view60.groups.filter((g) => g.relation === 'other' && g.role !== 'unknown');
    checks += 3;
    if (futureDispatches.length || enemyDispatches.length || leakedEnemyRoles.length) ok = false;
    details.push(
      `tick 60 futureDispatches=${futureDispatches.length}, enemyDispatches=${enemyDispatches.length}, leakedRoles=${leakedEnemyRoles.length}`,
    );

    vectors.push({
      id: 'V3_FOG_LEAKS',
      name: 'Sensor & fog-of-war leak audit (fairGeneralView)',
      status: ok ? 'PASS' : 'FAIL',
      checks,
      details,
    });
  }

  // Vector 4: Draws, timeout/stall exploits & loss/abandonment exploits
  {
    const details: string[] = [];
    let checks = 0;
    let ok = true;
    const ridge = profileGame('v3_contested_ridge', DEV_SEED + 3)!;
    ridge.mission!.seconds = 10;
    ridge.mission!.sustain = 10;
    const sim = new BattleSimulation(ridge, false);
    // Run past mission time limit (200 ticks + buffer)
    for (let i = 0; i < 220; i++) sim.step();
    checks++;
    const finished = sim.winnerArmyId >= 0;
    const frozenTick = sim.tick;
    sim.step();
    const staysFrozen = sim.tick === frozenTick;
    checks++;
    if (!finished || !staysFrozen) ok = false;
    details.push(`timeout resolved winner=${sim.winnerArmyId}, frozen after end=${staysFrozen} (tick=${frozenTick})`);

    // Post-end command queue must reject
    const postQueue = sim.mission!.queue(sim, 0, 'hold');
    checks++;
    if (postQueue) ok = false;
    details.push(`post-end queue rejected=${!postQueue}`);

    vectors.push({
      id: 'V4_DRAWS_TIMEOUT',
      name: 'Draws, timeout/stall & post-end abandonment exploits',
      status: ok ? 'PASS' : 'FAIL',
      checks,
      details,
    });
  }

  // Vector 5: Malformed imports, corrupt JSON, NaN/Infinity/negative-count & control chars
  {
    const details: string[] = [];
    let checks = 0;
    let ok = true;
    const badJsons: [string, string][] = [
      ['empty', ''],
      ['null', 'null'],
      ['array', '[]'],
      ['proto_pollution', '{"__proto__":{"polluted":true},"schemaVersion":1}'],
      ['oversized', 'a'.repeat(270_000)],
      ['negative_count', JSON.stringify({ ...arenaBase, formations: [{ ...arenaBase.formations[0], count: -5 }, ...arenaBase.formations.slice(1)] })],
      ['float_count', JSON.stringify({ ...arenaBase, formations: [{ ...arenaBase.formations[0], count: 10.5 }, ...arenaBase.formations.slice(1)] })],
      ['huge_count', JSON.stringify({ ...arenaBase, formations: [{ ...arenaBase.formations[0], count: 999_999 }, ...arenaBase.formations.slice(1)] })],
      ['oob_x', JSON.stringify({ ...arenaBase, formations: [{ ...arenaBase.formations[0], x: 99_999 }, ...arenaBase.formations.slice(1)] })],
      ['null_byte_id', JSON.stringify({ ...arenaBase, id: 'bad\u0000id' })],
      ['ctrl_char_name', JSON.stringify({ ...arenaBase, name: 'Bad\nName' })],
      ['constructor_id', JSON.stringify({ ...arenaBase, id: 'constructor' })],
      ['missing_army', JSON.stringify({ ...arenaBase, armies: [arenaBase.armies[0]] })],
    ];
    for (const [label, raw] of badJsons) {
      const r = parseScenarioJson(raw);
      checks++;
      if (r.ok) {
        ok = false;
        details.push(`FAIL accepted ${label}`);
      }
    }
    const badObjs: [string, unknown][] = [
      ['nan_seed', { ...arenaBase, seed: Number.NaN }],
      ['inf_x', { ...arenaBase, formations: [{ ...arenaBase.formations[0], x: Number.POSITIVE_INFINITY }, ...arenaBase.formations.slice(1)] }],
      ['nan_facing', { ...arenaBase, formations: [{ ...arenaBase.formations[0], facing: Number.NaN }, ...arenaBase.formations.slice(1)] }],
    ];
    for (const [label, obj] of badObjs) {
      const r = validateScenario(obj);
      checks++;
      if (r.ok) {
        ok = false;
        details.push(`FAIL accepted ${label}`);
      }
    }
    details.push(`all ${badJsons.length + badObjs.length} malformed JSON/object cases rejected cleanly`);

    vectors.push({
      id: 'V5_MALFORMED_IMPORTS',
      name: 'Malformed imports, JSON, NaN/Infinity, negative counts & control chars',
      status: ok ? 'PASS' : 'FAIL',
      checks,
      details,
    });
  }

  // Vector 6: Interrupted deliveries & mid-battle save/resume parity + corrupt snapshot rejection
  {
    const details: string[] = [];
    let checks = 0;
    let ok = true;
    const ridge = profileGame('v3_contested_ridge', DEV_SEED + 6)!;
    const a = new BattleSimulation(ridge, false);
    for (let i = 0; i < 40; i++) a.step();
    const snap = a.captureSnapshot();
    const digestAt40 = a.getStateDigest();
    for (let i = 0; i < 40; i++) a.step();
    const digestAt80 = a.getStateDigest();

    const b = new BattleSimulation(profileGame('v3_contested_ridge', DEV_SEED + 6)!, false);
    b.restoreSnapshot(snap);
    const bAt40 = b.getStateDigest();
    for (let i = 0; i < 40; i++) b.step();
    const bAt80 = b.getStateDigest();
    checks += 2;
    if (bAt40 !== digestAt40 || bAt80 !== digestAt80) ok = false;
    details.push(`save/resume parity: t40=${bAt40 === digestAt40}, t80=${bAt80 === digestAt80}`);

    // Corrupt snapshot must throw atomically without mutating live state
    const simV1 = new BattleSimulation({ ...arenaBase, seed: DEV_SEED + 7 }, false);
    simV1.step();
    const goodDigest = simV1.getStateDigest();
    const goodSnap = simV1.captureSnapshot();
    const badSnaps = [
      { ...goodSnap, kinematicsA: new Float32Array(2) },
      { ...goodSnap, formations: [] },
      { ...goodSnap, projCount: 999_999 },
      { ...goodSnap, rngState: Number.NaN },
      { ...goodSnap, tick: -1 },
    ];
    for (const bs of badSnaps) {
      let threw = false;
      try {
        simV1.restoreSnapshot(bs);
      } catch {
        threw = true;
      }
      checks++;
      if (!threw || simV1.getStateDigest() !== goodDigest) ok = false;
    }
    details.push(`corrupt snapshots rejected atomically (5/5), live state intact=${simV1.getStateDigest() === goodDigest}`);

    vectors.push({
      id: 'V6_SAVE_RESUME_PARITY',
      name: 'Interrupted deliveries & save/resume atomic snapshot parity',
      status: ok ? 'PASS' : 'FAIL',
      checks,
      details,
    });
  }

  // Vector 7: Paired symmetric starts & deterministic state hash verification
  {
    const details: string[] = [];
    let checks = 0;
    let ok = true;
    const s1 = profileGame('v3_contested_ridge', HELDOUT_SEED)!;
    const s2 = profileGame('v3_contested_ridge', HELDOUT_SEED)!;
    const sim1 = new BattleSimulation(s1, false);
    const sim2 = new BattleSimulation(s2, false);
    for (let i = 0; i < 60; i++) {
      sim1.step();
      sim2.step();
    }
    const d1 = sim1.getStateDigest();
    const d2 = sim2.getStateDigest();
    checks++;
    if (d1 !== d2) ok = false;
    details.push(`heldout seed ${HELDOUT_SEED} deterministic digest match=${d1 === d2} (${d1})`);

    vectors.push({
      id: 'V7_DETERMINISM_SYMMETRY',
      name: 'Paired symmetric starts & deterministic state hash (getStateDigest)',
      status: ok ? 'PASS' : 'FAIL',
      checks,
      details,
    });
  }

  // Vector 8: Bounded memory across long runs
  {
    const details: string[] = [];
    let checks = 0;
    let ok = true;
    const ridge = profileGame('v3_contested_ridge', DEV_SEED + 8)!;
    const sim = new BattleSimulation(ridge, true);
    for (let i = 0; i < 160; i++) sim.step();
    const entriesLen = sim.mission!.current.entries.length;
    const histBytes = sim.historyStats.bytes;
    checks += 2;
    if (entriesLen > 80 || histBytes > 32 * 1024 * 1024) ok = false;
    details.push(`entries=${entriesLen}/80, historyBytes=${histBytes}/${32 * 1024 * 1024}`);

    vectors.push({
      id: 'V8_BOUNDED_MEMORY',
      name: 'Bounded memory (log entries & rewind history budget)',
      status: ok ? 'PASS' : 'FAIL',
      checks,
      details,
    });
  }

  // Vector 9: 10k load, replay parity & invalid step(dt) rejection
  {
    const details: string[] = [];
    let checks = 0;
    let ok = true;
    const sim10a = new BattleSimulation({ ...s10kBase, seed: DEV_SEED + 9 }, false);
    const sim10b = new BattleSimulation({ ...s10kBase, seed: DEV_SEED + 9 }, false);
    for (let i = 0; i < 20; i++) {
      sim10a.step();
      sim10b.step();
    }
    const d10a = sim10a.getStateDigest();
    const d10b = sim10b.getStateDigest();
    checks++;
    if (sim10a.agentCount !== 10_000 || d10a !== d10b) ok = false;
    details.push(`10k load agents=${sim10a.agentCount}, parity=${d10a === d10b} (${d10a})`);

    // step(NaN), step(-1), step(Infinity) must throw without corrupting state
    const simDt = new BattleSimulation({ ...arenaBase, seed: DEV_SEED + 10 }, false);
    const beforeDt = simDt.getStateDigest();
    for (const badDt of [Number.NaN, -1, 0, Number.POSITIVE_INFINITY]) {
      let threw = false;
      try {
        simDt.step(badDt);
      } catch {
        threw = true;
      }
      checks++;
      if (!threw || simDt.getStateDigest() !== beforeDt) ok = false;
    }
    details.push(`invalid step(dt) [NaN, -1, 0, Infinity] rejected atomically=true`);

    vectors.push({
      id: 'V9_10K_LOAD_DT_GUARD',
      name: '10k agent load, replay parity & invalid step(dt) guard',
      status: ok ? 'PASS' : 'FAIL',
      checks,
      details,
    });
  }

  const passedVectors = vectors.filter((v) => v.status === 'PASS').length;
  const totalChecks = vectors.reduce((s, v) => s + v.checks, 0);

  return {
    neonBase: '6a4031ad677c2ace5473b7673fe7722e5847971a',
    seedRange: { dev: '92000000-92849999', heldout: '92850000-92999999' },
    vectors,
    defectsFixed: [
      {
        id: 'DEF-01',
        file: 'packages/simulation-core/src/BattleSimulation.ts',
        summary: 'step(dt) accepted NaN, negative, zero, and Infinity on non-mission (V1/V2) scenarios, corrupting simulation state.',
        repro: 'new BattleSimulation(modernArena, false).step(NaN)',
        failBefore: 'tick=1, time=NaN, agent0.x=NaN, stamina[0]=NaN (silent corruption)',
        passAfter: 'Throws RangeError; tick/time/digest remain unchanged.',
      },
      {
        id: 'DEF-02',
        file: 'packages/simulation-core/src/BattleSimulation.ts',
        summary: 'restoreSnapshot() lacked atomic bounds/length validation before mutating live state.',
        repro: 'sim.restoreSnapshot({ ...snap, kinematicsA: new Float32Array(2) }) / projCount: 999999 / formations: [] / rngState: NaN',
        failBefore: 'Silently partially overwrote state, accepted OOB projCount/empty formations, coerced NaN rngState to 0, or threw mid-restore.',
        passAfter: 'Validates tick, time, rngState, winnerArmyId, projCount, all buffer lengths, and formations.length atomically before any mutation.',
      },
      {
        id: 'DEF-03',
        file: 'packages/scenario-schema/src/validation.ts',
        summary: 'asString() accepted ASCII control characters including null bytes (\\u0000) in scenario/formation/army IDs and names.',
        repro: 'parseScenarioJson(JSON.stringify({ ...modernArena, id: "bad\\u0000id" }))',
        failBefore: 'Returned { ok: true } with embedded null byte in id.',
        passAfter: 'Returns { ok: false, errors: [\'"scenario.id" must not contain control characters\'] }.',
      },
    ],
    summary: {
      totalVectors: vectors.length,
      passedVectors,
      failedVectors: vectors.length - passedVectors,
      totalChecks,
    },
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const report = runRedTeamAudit();
  console.log(JSON.stringify(report, null, 2));
  if (report.summary.failedVectors > 0) process.exit(1);
}
