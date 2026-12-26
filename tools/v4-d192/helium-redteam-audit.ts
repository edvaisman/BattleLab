// Independent 3-Pillar Clean-Room Red-Team & Sanity Audit by Helium (Antigravity)
// Target: Wave 43 (Deliveries 191 + 192, Command Room v3.16, D142/D162/D168/D169/D192)
// Seed Discipline: Uses ONLY Antigravity reserved 202M namespace (202_000_001..202_000_005)
// and D190 Command Room namespace (259_500_001) for Command Room session tests. Zero Astra 67M-69.99M touches.
// Run: node --import tsx tools/v4-d192/helium-redteam-audit.ts

import { contestedRidge, type ArmyId } from '@battlelab/scenario-schema';
import { BattleSimulation } from '../../packages/simulation-core/src/BattleSimulation.js';
import {
  applyDecisionToLiveSim,
  createInitialMemory,
  extractLiveLawfulObservation,
  getD113CommanderProfile,
  mulberry32,
} from '../../packages/simulation-core/src/v4/d113_attention_memory_v3/index.js';
import {
  buildD142ArenaScenario,
  D142_TRUE_SYMMETRIC_ARENAS,
  resolveD142LogicalTheater,
} from '../../packages/simulation-core/src/v4/d142_true_symmetric_trilogy_and_router_v3/arenas.js';
import { checkConservationAndTrueDead } from '../../packages/simulation-core/src/v4/d142_true_symmetric_trilogy_and_router_v3/audit.js';
import { getD158CommanderProfile } from '../../packages/simulation-core/src/v4/d158_24seed_router_v4_confirmation/router.js';
import {
  CommandRoomSession,
  exportChallengeCode,
  fnv1aHex,
  importCampaignToken,
  importChallengeCode,
  renderCommandRoomMarkup,
  SEED_D190_DEFAULT,
  verifyAarJson,
  verifyCheckpointJson,
} from '../../apps/web/src/commandRoom/index.js';

interface Finding {
  pillar: 1 | 2 | 3;
  id: string;
  severity: 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW' | 'INFO' | 'PASS';
  title: string;
  detail: string;
}

const findings: Finding[] = [];
function record(f: Finding): void {
  findings.push(f);
  const tag = `[P${f.pillar}][${f.severity}] ${f.id}`;
  console.log(`${tag} — ${f.title}\n    ${f.detail}`);
}

/* ============================================================================
 * PILLAR 1: ENGINE FAIRNESS, SEAT-BIAS & INVARIANTS (Antigravity 202M seeds)
 * ========================================================================== */

console.log('=== PILLAR 1: ENGINE FAIRNESS, SEAT-BIAS & INVARIANTS ===');

// 1.1 V3 default parity check
{
  const sim = new BattleSimulation(contestedRidge(133000010), false);
  for (let t = 0; t < 200; t++) sim.step(undefined, false);
  const digest = sim.getStateDigest();
  const ok = digest === '261fe2f9743dce02';
  record({
    pillar: 1,
    id: 'P1-V3-PARITY',
    severity: ok ? 'PASS' : 'CRITICAL',
    title: 'V3 default determinism parity (contestedRidge 133000010 @ tick 200)',
    detail: `digest=${digest} expected=261fe2f9743dce02 match=${ok}`,
  });
}

// 1.2 Pure-engine mirror self-play symmetry across all 3 true-symmetric arenas on Antigravity 202M seeds
{
  const seeds = [202_000_001, 202_000_002, 202_000_003];
  const maxTicks = 400;
  let totalViolations = 0;
  const rows: string[] = [];
  let asymmetricArenas = 0;

  for (const arena of D142_TRUE_SYMMETRIC_ARENAS) {
    let exactMatchSeeds = 0;
    let maxCtrlDiff = 0;
    let maxCasDiff = 0;
    let s0Leads = 0;
    let s1Leads = 0;
    for (const seed of seeds) {
      const scenario = buildD142ArenaScenario(arena, seed);
      const sim = new BattleSimulation(scenario, false, undefined, undefined, undefined, undefined, true);
      const prevDeaths = new Array<number>(sim.formations.length).fill(0);
      for (let t = 0; t < maxTicks && sim.winnerArmyId < 0; t++) {
        sim.step(undefined, false);
        if (sim.tick % 40 === 0) {
          const a = checkConservationAndTrueDead(sim, prevDeaths);
          totalViolations += a.conservationViolations + a.trueDeadViolations;
        }
      }
      const fin = checkConservationAndTrueDead(sim, prevDeaths);
      totalViolations += fin.conservationViolations + fin.trueDeadViolations;
      const sums = sim.getArmySummaries();
      const ct = sim.mission?.current.score.controlTicks ?? [0, 0];
      const ctrlDiff = ct[0] - ct[1];
      const casDiff = sums[0].casualties - sums[1].casualties;
      maxCtrlDiff = Math.max(maxCtrlDiff, Math.abs(ctrlDiff));
      maxCasDiff = Math.max(maxCasDiff, Math.abs(casDiff));
      if (ctrlDiff === 0 && casDiff === 0 && sums[0].alive === sums[1].alive) {
        exactMatchSeeds++;
      } else if (ctrlDiff > 0 || (ctrlDiff === 0 && casDiff < 0)) {
        s0Leads++;
      } else {
        s1Leads++;
      }
    }
    if (exactMatchSeeds < seeds.length) asymmetricArenas++;
    rows.push(`${arena}: exactMirror=${exactMatchSeeds}/${seeds.length} s0Leads=${s0Leads} s1Leads=${s1Leads} max|ctrlΔ|=${maxCtrlDiff} max|casΔ|=${maxCasDiff}`);
  }

  record({
    pillar: 1,
    id: 'P1-PURE-ENGINE-MIRROR',
    severity: totalViolations > 0 ? 'CRITICAL' : asymmetricArenas === 0 ? 'PASS' : 'MEDIUM',
    title: 'Pure-engine 180°-rotated mirror self-play (symmetricExecution=true, 202M seeds, 400 ticks)',
    detail: `violations=${totalViolations} | ${rows.join(' ; ')}`,
  });
}

// 1.3 Live mirror probe of D162 runner behavior (`rules_baseline` vs `rules_baseline`) on 202M seeds:
// Comparing (a) identical RNGs + alternating decision order vs (b) D162's actual XOR RNGs + even-tick [1,0] order
{
  const seeds = [202_000_001, 202_000_002, 202_000_003, 202_000_004, 202_000_005];
  const maxTicks = 600;
  const interval = 40;
  const rules = getD113CommanderProfile('rules_baseline');

  function runMirrorVariant(arena: (typeof D142_TRUE_SYMMETRIC_ARENAS)[number], seed: number, identicalRngs: boolean, alternateDecisionOrder: boolean) {
    const logicalTheater = resolveD142LogicalTheater(arena);
    const sim = new BattleSimulation(buildD142ArenaScenario(arena, seed), false, undefined, undefined, undefined, undefined, true);
    const memories = [createInitialMemory(), createInitialMemory()] as const;
    const rngs = identicalRngs
      ? ([mulberry32((seed ^ 0x51a7c3) >>> 0), mulberry32((seed ^ 0x51a7c3) >>> 0)] as const)
      : ([mulberry32((seed ^ 0x51a7c3) >>> 0), mulberry32((seed ^ 0x9b3e1d) >>> 0)] as const);
    let decisionSeq = 0;
    for (let t = 0; t < maxTicks && sim.winnerArmyId < 0; t++) {
      sim.step(undefined, false);
      if (sim.tick === 1 || sim.tick % interval === 0) {
        const sides: readonly (0 | 1)[] = alternateDecisionOrder
          ? decisionSeq % 2 === 0
            ? [0, 1]
            : [1, 0]
          : sim.tick % 2 === 0
            ? [1, 0]
            : [0, 1];
        decisionSeq++;
        for (const side of sides) {
          const ext = extractLiveLawfulObservation(sim, side as ArmyId, logicalTheater, maxTicks);
          const dec = rules.decide(ext.observation, memories[side], rngs[side]);
          applyDecisionToLiveSim(sim, side as ArmyId, dec, ext.frame);
        }
      }
    }
    const ct = sim.mission?.current.score.controlTicks ?? [0, 0];
    const sums = sim.getArmySummaries();
    let winner: 0 | 1 | 'draw' = sim.winnerArmyId === 0 || sim.winnerArmyId === 1 ? sim.winnerArmyId : 'draw';
    if (winner === 'draw') {
      if (ct[0] > ct[1]) winner = 0;
      else if (ct[1] > ct[0]) winner = 1;
    }
    return { winner, ctrlDiff: ct[0] - ct[1], casDiff: sums[0].casualties - sums[1].casualties };
  }

  const d162ModeStats: string[] = [];
  const fixedOrderStats: string[] = [];
  for (const arena of D142_TRUE_SYMMETRIC_ARENAS) {
    let dW0 = 0, dW1 = 0, dD = 0;
    let fW0 = 0, fW1 = 0, fD = 0;
    for (const seed of seeds) {
      const a = runMirrorVariant(arena, seed, false, false);
      if (a.winner === 0) dW0++;
      else if (a.winner === 1) dW1++;
      else dD++;
      const b = runMirrorVariant(arena, seed, true, true);
      if (b.winner === 0) fW0++;
      else if (b.winner === 1) fW1++;
      else fD++;
    }
    d162ModeStats.push(`${arena}(D162-runner)=${dW0}s0/${dD}d/${dW1}s1`);
    fixedOrderStats.push(`${arena}(identicalRNG+alt)=${fW0}s0/${fD}d/${fW1}s1`);
  }

  record({
    pillar: 1,
    id: 'P1-D162-DECISION-ORDER',
    severity: 'LOW',
    title: 'D162/D167/D168 runner decision-order alternation bug on even decisionIntervalTicks',
    detail:
      `d162/runner.ts:129 computes sides = (sim.tick % 2 === 0 ? [1, 0] : [0, 1]), so with interval=40 every tick>1 (40,80,120,...) is EVEN and always executes [1, 0] (seat 1 first), plus rngs[0]/rngs[1] use different XOR masks (0x51a7c3 vs 0x9b3e1d). ` +
      `202M rules-vs-rules mirror probe (5 seeds, 600t): ${d162ModeStats.join(' ; ')} || ${fixedOrderStats.join(' ; ')}`,
  });
}

// 1.4 Seat-swap fairness probe on Antigravity seed 202000001: router_v4 vs rules_baseline on Ridge
{
  const seed = 202_000_001;
  const arena = 'v4_true_symmetric_ridge' as const;
  const logicalTheater = resolveD142LogicalTheater(arena);
  const maxTicks = 400;
  const runPair = (seat0Id: 'theater_meta_router_v4' | 'rules_baseline', seat1Id: 'theater_meta_router_v4' | 'rules_baseline') => {
    const sim = new BattleSimulation(buildD142ArenaScenario(arena, seed), false, undefined, undefined, undefined, undefined, true);
    const profiles = [getD158CommanderProfile(seat0Id), getD158CommanderProfile(seat1Id)] as const;
    const memories = [createInitialMemory(), createInitialMemory()] as const;
    const rngs = [mulberry32((seed ^ 0x51a7c3) >>> 0), mulberry32((seed ^ 0x51a7c3) >>> 0)] as const;
    const prevDeaths = new Array<number>(sim.formations.length).fill(0);
    let viols = 0;
    let fogLeaks = 0;
    for (let t = 0; t < maxTicks && sim.winnerArmyId < 0; t++) {
      sim.step(undefined, false);
      if (sim.tick === 1 || sim.tick % 40 === 0) {
        for (const side of [0, 1] as const) {
          const ext = extractLiveLawfulObservation(sim, side as ArmyId, logicalTheater, maxTicks);
          fogLeaks += ext.fogLeakViolations;
          const dec = profiles[side].decide(ext.observation, memories[side], rngs[side]);
          applyDecisionToLiveSim(sim, side as ArmyId, dec, ext.frame);
        }
        const a = checkConservationAndTrueDead(sim, prevDeaths);
        viols += a.conservationViolations + a.trueDeadViolations;
      }
    }
    const ct = sim.mission?.current.score.controlTicks ?? [0, 0];
    const sums = sim.getArmySummaries();
    return { ct, s0Cas: sums[0].casualties, s1Cas: sums[1].casualties, viols, fogLeaks, digest: sim.getStateDigest() };
  };
  const legA = runPair('theater_meta_router_v4', 'rules_baseline');
  const legB = runPair('rules_baseline', 'theater_meta_router_v4');
  const totalViols = legA.viols + legB.viols + legA.fogLeaks + legB.fogLeaks;
  const v4CtA = legA.ct[0], rulesCtA = legA.ct[1];
  const v4CtB = legB.ct[1], rulesCtB = legB.ct[0];
  record({
    pillar: 1,
    id: 'P1-LIVE-202M-SWAP',
    severity: totalViols === 0 ? 'PASS' : 'CRITICAL',
    title: 'Independent Antigravity 202M live seat-swap check (router_v4 vs rules_baseline on Ridge, 400t)',
    detail: `violations=${totalViols} | LegA(v4=S0): ctrl=${v4CtA}v${rulesCtA} cas=${legA.s0Cas}v${legA.s1Cas} | LegB(v4=S1): ctrl=${v4CtB}v${rulesCtB} cas=${legB.s1Cas}v${legB.s0Cas}`,
  });
}

/* ============================================================================
 * PILLAR 2: COMMAND ROOM v3.16 ADVERSARIAL RED-TEAM (NOVEL VECTORS)
 * ========================================================================== */

console.log('\n=== PILLAR 2: COMMAND ROOM v3.16 ADVERSARIAL RED-TEAM ===');

// 2.1 Prototype pollution vectors across all 4 parsers
{
  const session = new CommandRoomSession({ mode: 'standard', seed: SEED_D190_DEFAULT, aiDoctrine: 'theater_meta_router_v4' });
  const validCp = session.exportCheckpoint();
  const validCh = session.exportChallenge();
  const validAar = session.exportAarJson();
  const validTok = session.exportCampaignForkToken();

  const injectProto = (raw: string) => raw.replace(/^\{/, '{"__proto__":{"heliumPolluted":true},');
  const injectNestedProto = (raw: string) =>
    raw.replace('"subsystems":{', '"subsystems":{"constructor":{"prototype":{"heliumPolluted":true}},');

  const r1 = verifyCheckpointJson(injectProto(validCp));
  const r2 = verifyCheckpointJson(injectNestedProto(validCp));
  const r3 = importChallengeCode(injectProto(validCh));
  const r4 = verifyAarJson(injectProto(validAar));
  const r5 = importCampaignToken(injectProto(validTok));
  const polluted = ({} as Record<string, unknown>).heliumPolluted === true;
  const allRejected = !r1.ok && !r2.ok && !r3.ok && !r4.ok && !r5.ok && !polluted;

  record({
    pillar: 2,
    id: 'P2-PROTO-POLLUTION',
    severity: allRejected ? 'PASS' : 'CRITICAL',
    title: 'Prototype pollution rejection across Checkpoint, Challenge, AAR, and Campaign parsers',
    detail: `cpRoot=${r1.ok} cpNested=${r2.ok} ch=${r3.ok} aar=${r4.ok} camp=${r5.ok} polluted=${polluted}`,
  });
}

// 2.2 Mid-battle AI Doctrine switch breaks self-exported Checkpoint round-trip!
{
  const session = new CommandRoomSession({ mode: 'standard', seed: SEED_D190_DEFAULT, missionId: 'court' }); // default aiDoctrine='scripted', matching main.ts!
  session.stepNextDecision(); // tick 20 under scripted
  session.setAiDoctrine('theater_meta_router_v4'); // switch mid-battle at tick 20
  session.stepNextDecision(); // tick 40 under theater_meta_router_v4
  const cpJson = session.exportCheckpoint();
  const restoreSession = new CommandRoomSession({ mode: 'standard', seed: SEED_D190_DEFAULT, missionId: 'court' });
  const res = restoreSession.importCheckpoint(cpJson);
  record({
    pillar: 2,
    id: 'P2-MIDBATTLE-CHECKPOINT-BREAK',
    severity: res.ok ? 'PASS' : 'HIGH',
    title: 'Self-exported checkpoint round-trip after mid-battle AI doctrine switch (tick 20 -> tick 40)',
    detail: res.ok
      ? 'Restored cleanly'
      : `BROKEN: Command Room REJECTS its own unmodified exported checkpoint! Error: ${res.error} (Root cause: apps/web/src/commandRoom/engine.ts:1852-1855 infers initialAiDoctrine=cp.aiDoctrine when commandLog[0].tick > 0, replaying ticks 0..20 under the new doctrine instead of initial "scripted". Same omission for initialRefusalGateMode.)`,
  });
}

// 2.3 setMode() state desync & recurrent attention memory leak
{
  const session = new CommandRoomSession({
    mode: 'standard',
    seed: SEED_D190_DEFAULT,
    aiDoctrine: 'attention_memory_v3',
    symmetricArenaMode: true,
    symmetricArenaId: 'v4_true_symmetric_ridge',
  });
  session.stepNextDecision();
  session.stepNextDecision();
  session.setMode('rescue'); // switches mode while symmetricArenaMode was true
  const stAfter = session.getState();
  const cpAfter = session.exportCheckpoint();
  const restore = new CommandRoomSession({ mode: 'standard', seed: SEED_D190_DEFAULT });
  const importRes = restore.importCheckpoint(cpAfter);
  const symStillTrue = stAfter.symmetricArenaMode === true;
  const legacySimActive = stAfter.snapshot.units.some((u) => u.name.length > 0) && !importRes.ok;
  record({
    pillar: 2,
    id: 'P2-SETMODE-DESYNC',
    severity: symStillTrue || !importRes.ok ? 'HIGH' : 'PASS',
    title: 'setMode() desynchronizes symmetricArenaMode, leaks commandLog & attentionV2/V3 memory',
    detail:
      `After setMode('rescue') from symmetricArenaMode=true: state.symmetricArenaMode=${stAfter.symmetricArenaMode} (stale true while engine.ts:796 constructed a legacy non-symmetric BattleSimulation!), ` +
      `export->importCheckpoint ok=${importRes.ok}${!importRes.ok ? ` (${importRes.error})` : ''}. ` +
      `Also engine.ts:778-779 resets nemesisMemory/distilledV3Memory but omits attentionV2Memory & attentionV3Memory (legacySimMismatch=${legacySimActive}).`,
  });
}

// 2.4 symmetricArenaMode theater feature mismatch in getEnemyFogObservation()
{
  const session = new CommandRoomSession({
    mode: 'standard',
    seed: SEED_D190_DEFAULT,
    aiDoctrine: 'theater_meta_router_v4',
    symmetricArenaMode: true,
    symmetricArenaId: 'v4_true_symmetric_supply',
  });
  const obs = session.getEnemyFogObservation();
  const mismatch = obs.theater !== 'supply_lines';
  record({
    pillar: 2,
    id: 'P2-SYM-THEATER-OBS-MISMATCH',
    severity: mismatch ? 'MEDIUM' : 'PASS',
    title: 'getEnemyFogObservation() reports wrong theater feature in symmetricArenaMode',
    detail: `symmetricArenaId=v4_true_symmetric_supply (mode=standard) -> obs.theater="${obs.theater}" (expected "supply_lines"; engine.ts:1387 calls mapModeToTheater() instead of mapping symmetricArenaId, so rules_baseline/neural models receive contested_ridge features on Crossing/Supply!).`,
  });
}

// 2.5 AAR Verifier bypasses: spoofed router digest, impossible conservation, UTF-8 byte cap, -0 & rounding smuggling
{
  const session = new CommandRoomSession({ mode: 'standard', seed: SEED_D190_DEFAULT, aiDoctrine: 'theater_meta_router_v4' });
  const baseAar = JSON.parse(session.exportAarJson());

  // Forge impossible conservation + spoofed router resolution + valid FNV-1a checksum via canonical core
  const forged = {
    ...baseAar,
    aiDoctrine: 'theater_meta_router_v4',
    resolvedDoctrine: 'scripted',
    resolvedWeightDigest: 'scripted_0p',
    sides: [
      { ...baseAar.sides[0], initial: 100, alive: 999, casualties: 999, routing: 5000, withdrawn: 0, kills: 99999 },
      baseAar.sides[1],
    ],
  };
  // Compute checksum using exportAarJson's canonical field set
  const canonicalAar = JSON.stringify({
    v: forged.v,
    kind: forged.kind,
    mode: forged.mode,
    seed: forged.seed,
    partition: forged.partition,
    missionId: forged.missionId,
    outcome: forged.outcome,
    activeSide: forged.activeSide,
    elapsedTicks: forged.elapsedTicks,
    elapsedSeconds: Math.round(forged.elapsedSeconds * 100) / 100,
    intentPlan: forged.intentPlan,
    spectatorUsed: forged.spectatorUsed,
    decisionsIssued: forged.decisionsIssued,
    stateHash: forged.stateHash,
    fogSafeReplayFrames: forged.fogSafeReplayFrames,
    heatmapSummary: forged.heatmapSummary,
    sides: forged.sides,
    highlights: forged.highlights,
    modeSummary: forged.modeSummary,
    aiDoctrine: forged.aiDoctrine,
    resolvedDoctrine: forged.resolvedDoctrine,
    resolvedWeightDigest: forged.resolvedWeightDigest,
    refusalGateMode: forged.refusalGateMode,
    refusalCount: forged.refusalCount,
  });
  forged.checksum = fnv1aHex(canonicalAar);
  const forgedRes = verifyAarJson(JSON.stringify(forged));

  // UTF-8 byte length bypass on verifyAarJson (65,536 byte cap checked via UTF-16 .length)
  const utf8Pad = '\u2603'.repeat(25_000); // 25,000 UTF-16 chars (< 65,536), 75,000 UTF-8 bytes (> 65,536)
  const utf8Json = JSON.stringify({ ...baseAar, _pad: utf8Pad });
  const utf8Bytes = new TextEncoder().encode(utf8Json).byteLength;
  const utf8Res = verifyAarJson(utf8Json);
  const utf8BypassedSizeGate = utf8Bytes > 65_536 && utf8Res.ok;

  record({
    pillar: 2,
    id: 'P2-AAR-VERIFIER-GAPS',
    severity: forgedRes.ok || utf8BypassedSizeGate ? 'MEDIUM' : 'PASS',
    title: 'verifyAarJson() lacks conservation bounds, router cross-validation, and UTF-8 byte cap',
    detail:
      `Forged AAR (router_v4->scripted spoof + alive=999/initial=100 + routing=5000 + kills=99999) accepted=${forgedRes.ok} (aarExport.ts:332-359,507-526). ` +
      `UTF-8 byte cap bypass: ${utf8Bytes} UTF-8 bytes (>65,536) in ${utf8Json.length} UTF-16 chars accepted=${utf8BypassedSizeGate} (aarExport.ts:367 checks raw.length instead of UTF-8 byte length, and extra unknown top-level keys like _pad are stripped before checksum).`,
  });
}

// 2.6 Duplicate JSON key smuggling + -0 bypass + extra unknown field smuggling in verifyCheckpointJson
{
  const session = new CommandRoomSession({ mode: 'standard', seed: SEED_D190_DEFAULT, aiDoctrine: 'theater_meta_router_v4' });
  session.stepNextDecision();
  const validRaw = session.exportCheckpoint();
  const parsed = JSON.parse(validRaw);

  // (a) Duplicate JSON key smuggling: inject earlier shadowed key before real key
  const dupKeyRaw = validRaw.replace(
    '"aiDoctrine":"theater_meta_router_v4"',
    '"aiDoctrine":"scripted","aiDoctrine":"theater_meta_router_v4"',
  );
  const dupRes = verifyCheckpointJson(dupKeyRaw);

  // (b) Negative zero (-0) in sides[0].casualties / decisionsIssued (isNonNegativeSafeInteger allows -0!)
  const negZeroRaw = validRaw
    .replace('"decisionsIssued":0', '"decisionsIssued":-0')
    .replace('"casualties":0', '"casualties":-0');
  const negZeroRes = verifyCheckpointJson(negZeroRaw);

  // (c) Oversized commandLog (2,001 entries)
  const overLog = structuredClone(parsed);
  overLog.commandLog = Array.from({ length: 2001 }, () => ({ tick: 0, kind: 'clear_waypoints' }));
  const overLogRes = verifyCheckpointJson(JSON.stringify(overLog));

  // (d) Challenge coordinate clamping smuggling (x=999999 matches checksum of x=500)
  const validChRaw = exportChallengeCode({
    mode: 'standard',
    seed: SEED_D190_DEFAULT,
    missionId: 'court',
    intentPlan: 'hold-crossing',
    activeSide: 0,
    speed: 1,
    waypoints: [{ id: 'wp-1', label: 'WP1', x: 500, z: 0 }],
  });
  const smuggledChRaw = validChRaw.replace('"x":500', '"x":999999');
  const smuggledChRes = importChallengeCode(smuggledChRaw);

  record({
    pillar: 2,
    id: 'P2-PARSER-SMUGGLING',
    severity: dupRes.ok || negZeroRes.ok || smuggledChRes.ok || overLogRes.ok ? 'MEDIUM' : 'PASS',
    title: 'Parser edge-case probe (duplicate JSON keys, -0 integer bypass, coordinate clamping, >2000 cmdLog)',
    detail:
      `dupKeyAccepted=${dupRes.ok} (JSON.parse last-wins silently ignores earlier duplicate keys) | ` +
      `negZeroIntAccepted=${negZeroRes.ok} (challenge.ts:166 isNonNegativeSafeInteger omits !Object.is(v,-0)) | ` +
      `over2000CmdLogRejected=${!overLogRes.ok} | ` +
      `challengeCoordSmuggle999999Accepted=${smuggledChRes.ok} (challenge.ts:491 clamps before checksum)`,
  });
}

// 2.7 Live Fog-of-War isolation test on theater_meta_router_v4 + symmetricArenaMode=true + spectator=true
{
  const sA = new CommandRoomSession({
    mode: 'standard',
    seed: SEED_D190_DEFAULT,
    aiDoctrine: 'theater_meta_router_v4',
    symmetricArenaMode: true,
    symmetricArenaId: 'v4_true_symmetric_ridge',
    spectator: true,
  });
  const sB = new CommandRoomSession({
    mode: 'standard',
    seed: SEED_D190_DEFAULT,
    aiDoctrine: 'theater_meta_router_v4',
    symmetricArenaMode: true,
    symmetricArenaId: 'v4_true_symmetric_ridge',
    spectator: true,
  });

  // Mutate unspotted activeSide (side 0) formations in sB (far away from enemy sight radius)
  const simB = (sB as unknown as { sim: BattleSimulation }).sim;
  const enemyUnitsB = simB.formations.filter((f) => f.armyId === 1);
  let mutatedCount = 0;
  for (const f of simB.formations) {
    if (f.armyId !== 0) continue;
    const minDist = Math.min(...enemyUnitsB.map((e) => Math.hypot(e.centroidX - f.centroidX, e.centroidZ - f.centroidZ)));
    if (minDist > 80) {
      f.aliveCount = Math.max(1, Math.floor(f.aliveCount / 2));
      f.routingCount = Math.floor(f.aliveCount / 2);
      mutatedCount++;
    }
  }
  const obsA = sA.getEnemyFogObservation();
  const obsB = sB.getEnemyFogObservation();
  const identical = JSON.stringify(obsA) === JSON.stringify(obsB);

  record({
    pillar: 2,
    id: 'P2-FOG-ISOLATION-V4',
    severity: identical && mutatedCount > 0 ? 'PASS' : 'CRITICAL',
    title: 'Live fog-of-war isolation for theater_meta_router_v4 with symmetricArenaMode=true & Spectator=ON',
    detail: `mutatedUnspottedFormations=${mutatedCount} obsBitIdentical=${identical} visibleEnemyCount=${obsA.visibleEnemyCount}`,
  });
}

// 2.8 XSS & Unicode bidi control stripping in Command Room markup
{
  const session = new CommandRoomSession({ mode: 'standard', seed: SEED_D190_DEFAULT });
  const xssPayload = `</textarea><script>alert(1)</script><img src=x onerror=alert(2)>\u202eBIDI`;
  const html = renderCommandRoomMarkup(session.getState(), xssPayload, xssPayload, xssPayload, xssPayload);
  const hasRawScript = html.includes('<script>') || html.includes('<img src=x') || html.includes('\u202e');
  record({
    pillar: 2,
    id: 'P2-XSS-BIDI',
    severity: !hasRawScript ? 'PASS' : 'CRITICAL',
    title: 'HTML escaping and Unicode bidi control stripping in renderCommandRoomMarkup()',
    detail: `rawScriptOrBidiFound=${hasRawScript} (escapeHtml strips C0 + U+202A..202E + U+2066..2069 and escapes <>&"')`,
  });
}

// 2.9 Stale version/range strings & UX drift check
{
  const session = new CommandRoomSession({ mode: 'standard', seed: SEED_D190_DEFAULT });
  const md = session.exportAarMarkdown();
  const staleDeskVer = md.includes('Command Room v3.5');
  const drawerHtml = renderCommandRoomMarkup({ ...session.getState(), challengeOpen: true }, '');
  const staleRangeText = drawerHtml.includes('139,000,000–139,999,999 only');
  record({
    pillar: 2,
    id: 'P2-METADATA-DRIFT',
    severity: staleDeskVer || staleRangeText ? 'LOW' : 'PASS',
    title: 'Command Room v3.16 metadata & UI copy drift audit',
    detail:
      `exportAarMarkdown() hardcodes "Command Room v3.5"=${staleDeskVer} (aarExport.ts:279) | ` +
      `Share Challenge modal claims "139,000,000–139,999,999 only"=${staleRangeText} (render.ts:1129) while main.ts:20 boots on SEED_D148_DEFAULT (217M) and isAllowedSeed accepts up to 259M.`,
  });
}

/* ============================================================================
 * PILLAR 3: STATISTICAL, DOSSIER & CI HYGIENE AUDIT
 * ========================================================================== */

console.log('\n=== PILLAR 3: STATISTICAL, DOSSIER & CI HYGIENE AUDIT ===');

// Independent exact BigInt combinatorics two-sided binomial p-value (zero gamma approximation)
function exactTwoSidedBinomialBigInt(wins: number, losses: number): number {
  const n = wins + losses;
  if (n <= 0) return 1;
  const kMin = Math.min(wins, losses);
  // Compute sum_{k=0}^{kMin} C(n, k) exactly with BigInt
  let c = 1n;
  let sum = 1n;
  for (let k = 1; k <= kMin; k++) {
    c = (c * BigInt(n - k + 1)) / BigInt(k);
    sum += c;
  }
  const denom = 1n << BigInt(n);
  // Scale to 10^12 for exact double conversion
  const scaled = (sum * 2n * 1_000_000_000_000n) / denom;
  return Math.min(1, Number(scaled) / 1e12);
}

function exactEloDiff(wins: number, draws: number, losses: number): number {
  const n = wins + draws + losses;
  const p = (wins + 0.5 * draws) / n;
  return Math.round(400 * Math.log10(p / (1 - p)) * 100) / 100;
}

{
  const cases = [
    { label: 'D169/D192 v4 vs rules (60-seed)', w: 176, d: 68, l: 116, claimedP: 0.000533, claimedElo: 1558.45 },
    { label: 'D162 v4 vs rules (24-seed)', w: 74, d: 22, l: 48, claimedP: 0.023216, claimedElo: 1563.43 },
    { label: 'D162 v4 vs rules (48-seed pooled)', w: 147, d: 49, l: 92, claimedP: 0.000453, claimedElo: 1567.18 },
    { label: 'D162 Ridge-only v4 vs rules (24-seed)', w: 35, d: 4, l: 9, claimedP: 0.000106, claimedElo: 1710.72 },
    { label: 'D169 v4_v3 vs rules (48-seed pooled)', w: 127, d: 66, l: 95, claimedP: 0.037233, claimedElo: null },
    { label: 'D169 Ridge H2H v4_v3 vs v4 (60-seed)', w: 48, d: 39, l: 33, claimedP: null, claimedElo: null },
    { label: 'D158 pooled v4 vs rules (24-seed)', w: 73, d: 27, l: 44, claimedP: 0.009341, claimedElo: null },
  ];

  let maxDeltaP = 0;
  let maxDeltaElo = 0;
  const details: string[] = [];
  for (const c of cases) {
    const exactP = exactTwoSidedBinomialBigInt(c.w, c.l);
    const roundedP = Math.round(exactP * 1e6) / 1e6;
    const elo = 1500 + exactEloDiff(c.w, c.d, c.l);
    if (c.claimedP !== null) maxDeltaP = Math.max(maxDeltaP, Math.abs(roundedP - c.claimedP));
    if (c.claimedElo !== null) maxDeltaElo = Math.max(maxDeltaElo, Math.abs(elo - c.claimedElo));
    details.push(
      `${c.label}: exactP=${roundedP.toFixed(6)}${c.claimedP !== null ? ` (claimed ${c.claimedP.toFixed(6)})` : ''} Elo=${elo.toFixed(2)}${c.claimedElo !== null ? ` (claimed ${c.claimedElo.toFixed(2)})` : ''}`,
    );
  }

  record({
    pillar: 3,
    id: 'P3-EXACT-BINOMIAL-ELO',
    severity: maxDeltaP <= 1e-6 && maxDeltaElo <= 0.01 ? 'PASS' : 'HIGH',
    title: 'Independent BigInt exact two-sided binomial p-value & logistic Elo verification',
    detail: `max|Δp|=${maxDeltaP.toExponential(2)} max|ΔElo|=${maxDeltaElo.toFixed(2)} | ${details.join(' ; ')}`,
  });

  record({
    pillar: 3,
    id: 'P3-STATISTICAL-METHODOLOGY-NOTES',
    severity: 'INFO',
    title: 'Statistical methodology caveats on D162/D169/D192 claims',
    detail:
      `(1) Cluster bootstrap in D162/D168/D169 properly resamples whole seed clusters (hybridApproximationUsed=false), which is sound. ` +
      `(2) Match-level exact binomial p ignores intra-seed correlation across paired seat-swaps; primary promotion gate rightly leans on cluster bootstrap CI95 > 1500. ` +
      `(3) router_v4 routes Crossing->rules_baseline and Supply->rules_baseline, so 2/3 of router_v4 vs rules_baseline games are identical mirror matches (50.00% expected); 100% of router_v4's statistical edge over rules_baseline comes from Ridge (attention_memory_v2, 35-4-9 / 1710.72 Elo in D162).`,
  });
}

console.log('\n=== SUMMARY ===');
const counts = findings.reduce<Record<string, number>>((acc, f) => {
  acc[f.severity] = (acc[f.severity] ?? 0) + 1;
  return acc;
}, {});
console.log(JSON.stringify({ total: findings.length, counts }, null, 2));
