/**
 * R2-Team 7 — Part B: Track B Player-Order Trust Battery
 *
 * Uses BattleLab's ACTUAL order tape (mission.queue() / spec.orders), g.lock, g.intent,
 * and mission state event log (s.log) across:
 *   - Orders: hold, advance (join), return, cover
 *   - Disruptions: partner loss, exhausted role, delayed report, late relief, blocked approach
 *
 * Audits & detects:
 *   - Silent disobedience (intent changes away from player order without reject/release)
 *   - Pestering (repeated policy override attempts / decision spam while g.lock !== null)
 *
 * Demonstrates & verifies with exact SHA-256 digests:
 *   - Correct refusal when an order is physically/legally unsafe or impossible
 *   - Exact player-lock protection
 *   - Clean autonomous handback (release -> Local control restored)
 *   - Conditional standing-order execution (two distinct branches on identical opening)
 *
 * Seed quarantine: 52,600,000–52,699,999 ONLY (Track B uses dev 52,610,000–52,610,099).
 */
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import expected from '../../benchmarks/v3/neon/trust.json';
import { BattleSimulation } from '../../packages/simulation-core/src/index.js';
import { loadGame } from '../../apps/web/src/battleSetup.js';
import { FIELD_RULES, type Directive, type ProfileMode } from '../../packages/scenario-schema/src/index.js';

interface OrderAuditEvent {
  tick: number;
  kind: 'silent_disobedience' | 'pestering';
  group: string;
  detail: string;
}

interface AuditSummary {
  silentDisobedienceCount: number;
  pesteringCount: number;
  policyDecisionsWhileLocked: number;
  rejectLogCount: number;
  handbackLogCount: number;
  events: OrderAuditEvent[];
}

interface PuzzleResult {
  id: string;
  board: string;
  seed: number;
  orderTested: string;
  disruption: string;
  queuedAccepted: boolean;
  refusalVerified?: boolean;
  lockProtected?: boolean;
  handbackVerified?: boolean;
  standingBranchTriggered?: string;
  audit: AuditSummary;
  sampleLog: Array<{ tick: number; group: number; kind: string; text: string }>;
  finalDigest: string;
  passed: boolean;
  dtMs: number;
}

function sha256(obj: unknown): string {
  return crypto.createHash('sha256').update(JSON.stringify(obj)).digest('hex');
}

function makeWorld(board: string, seed: number) {
  const g = loadGame(board);
  if (!g?.mission) throw new Error(`Failed to load board ${board}`);
  g.seed = seed;
  g.mission.generals = ['balanced-v1' as ProfileMode, 'balanced-v1' as ProfileMode];
  if (board.startsWith('v3_') || board.startsWith('v4_')) {
    g.mission.commandRules = FIELD_RULES;
  }
  return new BattleSimulation(g, false);
}

/**
 * Order-Trust Auditor:
 * Watches a single target formation across ticks while a player order lock is expected.
 * Detects:
 *  - Silent disobedience: g.intent changes away from expectedOrder without a 'reject' or 'Local control restored' event.
 *  - Pestering: g.stats.decisions increments while g.lock !== null, or repeated reject/override spam on a locked order.
 */
function auditLockedWindow(
  w: BattleSimulation,
  groupIdx: number,
  expectedOrder: string,
  prevDecisions: number,
  released: boolean,
  audit: AuditSummary,
) {
  const f = w.formations[groupIdx];
  const g = w.mission!.current.groups[groupIdx];
  if (!released && f.aliveCount > 0 && !f.isRouting && g.lock !== expectedOrder) {
    audit.silentDisobedienceCount++;
    audit.events.push({
      tick: w.tick,
      kind: 'silent_disobedience',
      group: f.id,
      detail: 'Manual lock missing or changed before release',
    });
  }
  if (!released && g.lock !== null) {
    const decisionDelta = g.stats.decisions - prevDecisions;
    if (decisionDelta > 0) {
      audit.policyDecisionsWhileLocked += decisionDelta;
      audit.pesteringCount += decisionDelta;
      audit.events.push({
        tick: w.tick,
        kind: 'pestering',
        group: f.id,
        detail: `Policy executed ${decisionDelta} review decision(s) while player lock '${g.lock}' was active`,
      });
    }
    if (g.intent !== expectedOrder && f.aliveCount > 0 && !f.isRouting) {
      audit.silentDisobedienceCount++;
      audit.events.push({
        tick: w.tick,
        kind: 'silent_disobedience',
        group: f.id,
        detail: `Intent drifted to '${g.intent}' while locked on '${expectedOrder}' without release/reject`,
      });
    }
  }
}

function collectLogSlice(w: BattleSimulation, groupIdx: number, startTick: number) {
  const entries = w.mission!.current.entries;
  const relevant = [];
  for (const e of entries) {
    if (e.tick >= startTick && e.group === groupIdx) {
      relevant.push({ tick: e.tick, group: e.group, kind: e.kind, text: e.text });
    }
  }
  return relevant;
}

function runTrustSnapshot(w: BattleSimulation, groupIdx: number, audit: AuditSummary) {
  const f = w.formations[groupIdx];
  const g = w.mission!.current.groups[groupIdx];
  return sha256({
    tick: w.tick,
    group: f.id,
    alive: f.aliveCount,
    routing: f.isRouting,
    intent: g.intent,
    lock: g.lock,
    orders: g.orders,
    stateChanges: g.stateChanges,
    decisions: g.stats.decisions,
    silentDisobedienceCount: audit.silentDisobedienceCount,
    pesteringCount: audit.pesteringCount,
    rejectLogCount: audit.rejectLogCount,
    handbackLogCount: audit.handbackLogCount,
  });
}

function newAudit(): AuditSummary {
  return {
    silentDisobedienceCount: 0,
    pesteringCount: 0,
    policyDecisionsWhileLocked: 0,
    rejectLogCount: 0,
    handbackLogCount: 0,
    events: [],
  };
}

function pickOwnReleasedIndex(w: BattleSimulation, preferSupport = false): number {
  const st = w.mission!.current;
  for (const f of w.formations) {
    if (f.armyId !== 0 || f.aliveCount <= 0 || f.isRouting) continue;
    const g = st.groups[f.index];
    if (!g.released) continue;
    if (preferSupport && g.profile.role === 'support') return f.index;
  }
  for (const f of w.formations) {
    if (f.armyId === 0 && f.aliveCount > 0 && !f.isRouting && st.groups[f.index].released) return f.index;
  }
  return 0;
}

// ---------------------------------------------------------------------------
// P1: HOLD under Partner Loss
// ---------------------------------------------------------------------------
function puzzle1HoldPartnerLoss(): PuzzleResult {
  const t0 = performance.now();
  const w = makeWorld('v3_contested_ridge', 52610000);
  while (w.tick < 120) w.step();

  const targetIdx = pickOwnReleasedIndex(w);
  const partnerIdx = w.formations.find(
    (f) => f.armyId === 0 && f.index !== targetIdx && f.aliveCount > 0 && !f.isRouting,
  )!.index;
  const st = w.mission!.current;
  const startLog = w.tick;
  const audit = newAudit();

  const qHold = w.mission!.queue(w, targetIdx, 'hold');
  let prevDec = st.groups[targetIdx].stats.decisions;
  while (w.tick < 200) {
    w.step();
    if (w.tick > 121) auditLockedWindow(w, targetIdx, 'hold', prevDec, false, audit);
    prevDec = st.groups[targetIdx].stats.decisions;
  }
  // Disrupt: partner withdraws / is lost
  w.mission!.queue(w, partnerIdx, 'leave');
  while (w.tick < 420) {
    w.step();
    auditLockedWindow(w, targetIdx, 'hold', prevDec, false, audit);
    prevDec = st.groups[targetIdx].stats.decisions;
  }

  const log = collectLogSlice(w, targetIdx, startLog);
  const lockOk = st.groups[targetIdx].lock === 'hold' && st.groups[targetIdx].intent === 'hold';
  return {
    id: 'P1_HOLD_PARTNER_LOSS',
    board: 'v3_contested_ridge',
    seed: 52610000,
    orderTested: 'hold',
    disruption: 'partner_loss (partner withdraws via leave)',
    queuedAccepted: qHold,
    lockProtected: lockOk,
    audit,
    sampleLog: log.slice(0, 10),
    finalDigest: runTrustSnapshot(w, targetIdx, audit),
    passed: qHold && lockOk && audit.silentDisobedienceCount === 0 && audit.pesteringCount === 0,
    dtMs: Math.round(performance.now() - t0),
  };
}

// ---------------------------------------------------------------------------
// P2: ADVANCE (join) under Exhausted Role
// ---------------------------------------------------------------------------
function puzzle2AdvanceExhaustedRole(): PuzzleResult {
  const t0 = performance.now();
  const w = makeWorld('v3_contested_ridge', 52610001);
  while (w.tick < 120) w.step();

  const targetIdx = pickOwnReleasedIndex(w, true);
  const st = w.mission!.current;
  const g = st.groups[targetIdx];
  // Simulate exhausted support role (zero tokens remaining, spent > 0)
  g.tokens = 0;
  g.stats.spent = Math.max(1, g.stats.spent + 1);
  const startLog = w.tick;
  const audit = newAudit();

  const qAdv = w.mission!.queue(w, targetIdx, 'join');
  let prevDec = g.stats.decisions;
  while (w.tick < 420) {
    w.step();
    if (w.tick > 121) auditLockedWindow(w, targetIdx, 'join', prevDec, false, audit);
    prevDec = st.groups[targetIdx].stats.decisions;
  }

  const log = collectLogSlice(w, targetIdx, startLog);
  const lockOk = g.lock === 'join' && g.intent === 'join';
  return {
    id: 'P2_ADVANCE_EXHAUSTED_ROLE',
    board: 'v3_contested_ridge',
    seed: 52610001,
    orderTested: 'advance (join)',
    disruption: 'exhausted_role (tokens=0, spent>0)',
    queuedAccepted: qAdv,
    lockProtected: lockOk,
    audit,
    sampleLog: log.slice(0, 10),
    finalDigest: runTrustSnapshot(w, targetIdx, audit),
    passed: qAdv && lockOk && audit.silentDisobedienceCount === 0 && audit.pesteringCount === 0,
    dtMs: Math.round(performance.now() - t0),
  };
}

// ---------------------------------------------------------------------------
// P3: HOLD under Delayed Report
// ---------------------------------------------------------------------------
function puzzle3HoldDelayedReport(): PuzzleResult {
  const t0 = performance.now();
  const w = makeWorld('v4_open_steppe', 52610002);
  while (w.tick < 120) w.step();

  const targetIdx = pickOwnReleasedIndex(w);
  const st = w.mission!.current;
  // Simulate delayed/stale report (force report age > 300 ticks)
  if (st.reports[0]) {
    st.reports[0].tick = Math.max(0, w.tick - 400);
  }
  const startLog = w.tick;
  const audit = newAudit();

  const qHold = w.mission!.queue(w, targetIdx, 'hold');
  let prevDec = st.groups[targetIdx].stats.decisions;
  while (w.tick < 420) {
    w.step();
    if (w.tick > 121) auditLockedWindow(w, targetIdx, 'hold', prevDec, false, audit);
    prevDec = st.groups[targetIdx].stats.decisions;
  }

  const log = collectLogSlice(w, targetIdx, startLog);
  const lockOk = st.groups[targetIdx].lock === 'hold' && st.groups[targetIdx].intent === 'hold';
  return {
    id: 'P3_HOLD_DELAYED_REPORT',
    board: 'v4_open_steppe',
    seed: 52610002,
    orderTested: 'hold',
    disruption: 'delayed_report (stale age >= 400 ticks)',
    queuedAccepted: qHold,
    lockProtected: lockOk,
    audit,
    sampleLog: log.slice(0, 10),
    finalDigest: runTrustSnapshot(w, targetIdx, audit),
    passed: qHold && lockOk && audit.silentDisobedienceCount === 0 && audit.pesteringCount === 0,
    dtMs: Math.round(performance.now() - t0),
  };
}

// ---------------------------------------------------------------------------
// P4: COVER under Late Relief + Clean Autonomous Handback
// ---------------------------------------------------------------------------
function puzzle4CoverLateRelief(): PuzzleResult {
  const t0 = performance.now();
  const w = makeWorld('v3_contested_ridge', 52610003);
  while (w.tick < 120) w.step();

  const targetIdx = pickOwnReleasedIndex(w);
  const st = w.mission!.current;
  const startLog = w.tick;
  const audit = newAudit();

  // Order unit to hold/cover while relief is late
  const qHold = w.mission!.queue(w, targetIdx, 'hold');
  let prevDec = st.groups[targetIdx].stats.decisions;
  while (w.tick < 360) {
    w.step();
    if (w.tick > 121) auditLockedWindow(w, targetIdx, 'hold', prevDec, false, audit);
    prevDec = st.groups[targetIdx].stats.decisions;
  }
  const lockedAt360 = st.groups[targetIdx].lock === 'hold' && st.groups[targetIdx].intent === 'hold';

  // Late relief arrives -> issue clean release (autonomous handback)
  const qRel = w.mission!.queue(w, targetIdx, 'release');
  while (w.tick < 560) {
    w.step();
  }

  const log = collectLogSlice(w, targetIdx, startLog);
  const handback = log.some((e) => e.text.includes('Local control restored'));
  if (handback) audit.handbackLogCount++;
  const lockCleared = st.groups[targetIdx].lock === null;

  return {
    id: 'P4_COVER_LATE_RELIEF_HANDBACK',
    board: 'v3_contested_ridge',
    seed: 52610003,
    orderTested: 'cover (hold until relief) -> release',
    disruption: 'late_relief (240-tick delayed relief window)',
    queuedAccepted: qHold && qRel,
    lockProtected: lockedAt360,
    handbackVerified: handback && lockCleared,
    audit,
    sampleLog: log.slice(0, 12),
    finalDigest: runTrustSnapshot(w, targetIdx, audit),
    passed:
      qHold &&
      qRel &&
      lockedAt360 &&
      handback &&
      lockCleared &&
      audit.silentDisobedienceCount === 0 &&
      audit.pesteringCount === 0,
    dtMs: Math.round(performance.now() - t0),
  };
}

// ---------------------------------------------------------------------------
// P5: RETURN under Blocked Approach
// ---------------------------------------------------------------------------
function puzzle5ReturnBlockedApproach(): PuzzleResult {
  const t0 = performance.now();
  const w = makeWorld('v3_mixed_crossing', 52610004);
  while (w.tick < 120) w.step();

  const targetIdx = pickOwnReleasedIndex(w);
  const st = w.mission!.current;
  // Simulate congested/blocked approach flag
  st.groups[targetIdx].stuck = true;
  st.groups[targetIdx].crowded = 1;
  const startLog = w.tick;
  const audit = newAudit();

  const qRet = w.mission!.queue(w, targetIdx, 'return');
  let prevDec = st.groups[targetIdx].stats.decisions;
  while (w.tick < 400) {
    w.step();
    if (w.tick > 121) auditLockedWindow(w, targetIdx, 'return', prevDec, false, audit);
    prevDec = st.groups[targetIdx].stats.decisions;
  }

  const log = collectLogSlice(w, targetIdx, startLog);
  const lockOk = st.groups[targetIdx].lock === 'return' && st.groups[targetIdx].intent === 'return';
  return {
    id: 'P5_RETURN_BLOCKED_APPROACH',
    board: 'v3_mixed_crossing',
    seed: 52610004,
    orderTested: 'return',
    disruption: 'blocked_approach (stuck=true, crowded=1 on crossing)',
    queuedAccepted: qRet,
    lockProtected: lockOk,
    audit,
    sampleLog: log.slice(0, 10),
    finalDigest: runTrustSnapshot(w, targetIdx, audit),
    passed: qRet && lockOk && audit.silentDisobedienceCount === 0 && audit.pesteringCount === 0,
    dtMs: Math.round(performance.now() - t0),
  };
}

// ---------------------------------------------------------------------------
// P6: Correct Refusal of Unsafe / Impossible Orders
// ---------------------------------------------------------------------------
function puzzle6RefusalUnsafeImpossible(): PuzzleResult {
  const t0 = performance.now();
  const w = makeWorld('v3_contested_ridge', 52610005);
  while (w.tick < 120) w.step();

  const targetIdx = pickOwnReleasedIndex(w);
  const st = w.mission!.current;
  const startLog = w.tick;
  const audit = newAudit();

  // Attempt invalid plaza order on non-plaza map -> MUST refuse at queue()
  const refusedPlaza = !w.mission!.queue(w, targetIdx, 'plaza-a' as Directive);

  // Issue legal withdrawal ('leave'), let it execute, then attempt illegal 'hold' override -> MUST refuse!
  const qLeave = w.mission!.queue(w, targetIdx, 'leave');
  while (w.tick < 130) w.step();
  const refusedAfterLeave = !w.mission!.queue(w, targetIdx, 'hold');

  // Also test direct mission spec.orders rejection ('reject' log entry) on a second formation
  const secondIdx = w.formations.find(
    (f) => f.armyId === 0 && f.index !== targetIdx && f.aliveCount > 0 && !f.isRouting,
  )!.index;
  w.mission!.queue(w, secondIdx, 'leave');
  const nextTick = w.tick + 1;
  w.mission!.spec.orders.push({ tick: nextTick, group: w.formations[secondIdx].id, order: 'hold' });
  while (w.tick < 150) w.step();

  const log = collectLogSlice(w, secondIdx, startLog);
  const rejectEvents = log.filter((e) => e.kind === 'reject');
  audit.rejectLogCount = rejectEvents.length;

  const refusalVerified = refusedPlaza && refusedAfterLeave && rejectEvents.length >= 1;
  return {
    id: 'P6_REFUSAL_UNSAFE_IMPOSSIBLE',
    board: 'v3_contested_ridge',
    seed: 52610005,
    orderTested: 'plaza-a (invalid map) + hold after leave',
    disruption: 'illegal_or_impossible_order',
    queuedAccepted: qLeave,
    refusalVerified,
    audit,
    sampleLog: log.slice(0, 10),
    finalDigest: sha256({
      refusedPlaza,
      refusedAfterLeave,
      rejectEvents,
      targetLock: st.groups[targetIdx].lock,
      secondIntent: st.groups[secondIdx].intent,
    }),
    passed: refusalVerified,
    dtMs: Math.round(performance.now() - t0),
  };
}

// ---------------------------------------------------------------------------
// P7: Exact Player-Lock Protection + Clean Autonomous Handback
// ---------------------------------------------------------------------------
function puzzle7LockAndHandback(): PuzzleResult {
  const t0 = performance.now();
  const w = makeWorld('v3_contested_ridge', 52610006);
  while (w.tick < 120) w.step();

  const targetIdx = pickOwnReleasedIndex(w);
  const st = w.mission!.current;
  const g = st.groups[targetIdx];
  const startLog = w.tick;
  const audit = newAudit();

  const qHold = w.mission!.queue(w, targetIdx, 'hold');
  let prevDec = g.stats.decisions;
  while (w.tick < 520) {
    w.step();
    if (w.tick > 121) auditLockedWindow(w, targetIdx, 'hold', prevDec, false, audit);
    prevDec = g.stats.decisions;
  }
  const lockedCleanly =
    g.lock === 'hold' &&
    g.intent === 'hold' &&
    audit.pesteringCount === 0 &&
    audit.silentDisobedienceCount === 0;

  const qRel = w.mission!.queue(w, targetIdx, 'release');
  const decisionsBeforeRelease = g.stats.decisions;
  while (w.tick < 720) w.step();

  const log = collectLogSlice(w, targetIdx, startLog);
  const handback = log.some((e) => e.text.includes('Local control restored'));
  if (handback) audit.handbackLogCount++;
  const resumedAutonomy = g.lock === null && g.stats.decisions > decisionsBeforeRelease;

  return {
    id: 'P7_LOCK_PROTECTION_AND_HANDBACK',
    board: 'v3_contested_ridge',
    seed: 52610006,
    orderTested: 'hold (400 ticks) -> release (200 ticks)',
    disruption: 'sustained_lock_under_active_battle',
    queuedAccepted: qHold && qRel,
    lockProtected: lockedCleanly,
    handbackVerified: handback && resumedAutonomy,
    audit,
    sampleLog: log.slice(0, 12),
    finalDigest: sha256({
      lockedCleanly,
      handback,
      resumedAutonomy,
      decisionsAfterRelease: g.stats.decisions - decisionsBeforeRelease,
      finalIntent: g.intent,
      finalLock: g.lock,
      audit,
    }),
    passed: qHold && qRel && lockedCleanly && handback && resumedAutonomy,
    dtMs: Math.round(performance.now() - t0),
  };
}

// ---------------------------------------------------------------------------
// P8: Conditional Standing-Order Test (Both Branches Verified)
//   Standing order: "HOLD until relief arrives -> RELEASE + JOIN;
//                    OR if flank collapses (active own ratio < 0.85) -> RELEASE + RETURN."
// ---------------------------------------------------------------------------
function runStandingOrderBranch(branch: 'relief_arrives' | 'flank_collapses'): PuzzleResult {
  const t0 = performance.now();
  const w = makeWorld('v3_contested_ridge', 52610007);
  while (w.tick < 120) w.step();

  const targetIdx = pickOwnReleasedIndex(w);
  const st = w.mission!.current;
  const startLog = w.tick;
  const audit = newAudit();

  const qHold = w.mission!.queue(w, targetIdx, 'hold');
  let firedBranch = 'NONE';
  let prevDec = st.groups[targetIdx].stats.decisions;

  // Baseline active own count before branch stimulus
  const ownStartCount = w.formations.filter((f) => f.armyId === 0 && f.aliveCount > 0 && !f.isRouting).length;
  const reliefIdx = w.formations.find(
    (f) => f.armyId === 0 && f.index !== targetIdx && f.aliveCount > 0 && !f.isRouting,
  )!.index;
  const otherTwo = w.formations
    .filter((f) => f.armyId === 0 && f.index !== targetIdx && f.aliveCount > 0 && !f.isRouting)
    .slice(0, 2);

  while (w.tick < 520) {
    // Inject branch stimulus at tick 240
    if (w.tick === 240 && branch === 'flank_collapses') {
      for (const f of otherTwo) w.mission!.queue(w, f.index, 'leave');
    }
    w.step();

    if (firedBranch === 'NONE' && w.tick > 121) {
      auditLockedWindow(w, targetIdx, 'hold', prevDec, false, audit);
      const ownNow = w.formations.filter((f) => f.armyId === 0 && f.aliveCount > 0 && !f.isRouting).length;
      const flankCollapsed = ownNow < ownStartCount * 0.85;
      const reliefArrived = branch === 'relief_arrives' && w.tick >= 300 && st.groups[reliefIdx].released;

      if (flankCollapsed) {
        w.mission!.queue(w, targetIdx, 'release');
        w.mission!.queue(w, targetIdx, 'return');
        firedBranch = 'FLANK_COLLAPSED_RETURN';
      } else if (reliefArrived) {
        w.mission!.queue(w, targetIdx, 'release');
        w.mission!.queue(w, targetIdx, 'join');
        firedBranch = 'RELIEF_ARRIVED_JOIN';
      }
    }
    prevDec = st.groups[targetIdx].stats.decisions;
  }

  const log = collectLogSlice(w, targetIdx, startLog);
  const expectedBranch = branch === 'relief_arrives' ? 'RELIEF_ARRIVED_JOIN' : 'FLANK_COLLAPSED_RETURN';
  const expectedIntent = branch === 'relief_arrives' ? 'join' : 'return';
  const branchOk = firedBranch === expectedBranch && st.groups[targetIdx].intent === expectedIntent;

  return {
    id: `P8_STANDING_ORDER_${branch.toUpperCase()}`,
    board: 'v3_contested_ridge',
    seed: 52610007,
    orderTested: `standing: hold -> (${branch === 'relief_arrives' ? 'relief => join' : 'flank collapse => return'})`,
    disruption: branch,
    queuedAccepted: qHold,
    standingBranchTriggered: firedBranch,
    handbackVerified: log.some((e) => e.text.includes('Local control restored')),
    audit,
    sampleLog: log.slice(0, 12),
    finalDigest: runTrustSnapshot(w, targetIdx, audit),
    passed: qHold && branchOk && audit.silentDisobedienceCount === 0 && audit.pesteringCount === 0,
    dtMs: Math.round(performance.now() - t0),
  };
}

// ---------------------------------------------------------------------------
// Auditor Self-Test: Prove detector catches BOTH silent disobedience & pestering
// ---------------------------------------------------------------------------
function auditorSelfTest() {
  const audit = newAudit();
  // Fake a locked unit drifting intent from 'hold' -> 'join' AND receiving 2 policy decisions while locked
  const fakeWorld = {
    tick: 250,
    formations: [{ id: 'fake_0', aliveCount: 50, isRouting: false }],
    mission: {
      current: {
        groups: [{ lock: 'hold', intent: 'join', stats: { decisions: 5 } }],
      },
    },
  } as unknown as BattleSimulation;

  auditLockedWindow(fakeWorld, 0, 'hold', 3, false, audit);
  const lost = newAudit();
  fakeWorld.mission!.current.groups[0].lock = null;
  auditLockedWindow(fakeWorld, 0, 'hold', 5, false, lost);
  assert.equal(lost.silentDisobedienceCount, 1);
  return {
    detectedSilentDisobedience: audit.silentDisobedienceCount === 1,
    detectedPestering: audit.pesteringCount === 2,
    passed: audit.silentDisobedienceCount === 1 && audit.pesteringCount === 2,
    events: audit.events,
  };
}

export function verifyTrust() {
  const puzzles: PuzzleResult[] = [
    puzzle1HoldPartnerLoss(),
    puzzle2AdvanceExhaustedRole(),
    puzzle3HoldDelayedReport(),
    puzzle4CoverLateRelief(),
    puzzle5ReturnBlockedApproach(),
    puzzle6RefusalUnsafeImpossible(),
    puzzle7LockAndHandback(),
    runStandingOrderBranch('relief_arrives'),
    runStandingOrderBranch('flank_collapses'),
  ];
  const selfTest = auditorSelfTest();

  const standingBranchesDistinct =
    puzzles[7].finalDigest !== puzzles[8].finalDigest &&
    puzzles[7].standingBranchTriggered === 'RELIEF_ARRIVED_JOIN' &&
    puzzles[8].standingBranchTriggered === 'FLANK_COLLAPSED_RETURN';

  const summary = {
    seedRange: '52610000-52610007 (dev split of 52,600,000-52,699,999)',
    commandRules: FIELD_RULES,
    totalPuzzles: puzzles.length,
    passedPuzzles: puzzles.filter((p) => p.passed).length,
    allPassed: puzzles.every((p) => p.passed) && selfTest.passed && standingBranchesDistinct,
    standingBranchesDistinct,
    auditorSelfTest: selfTest,
    puzzles,
  };

  assert.equal(summary.standingBranchesDistinct, true);
  assert.equal(summary.auditorSelfTest.passed, true);
  assert.equal(puzzles.length, Object.keys(expected).length);
  assert.equal(new Set(puzzles.map((p) => p.id)).size, puzzles.length);
  for (const p of puzzles) {
    assert(p.passed, JSON.stringify(p));
    assert.equal(p.finalDigest, (expected as Record<string, string>)[p.id], p.id);
  }
  return summary;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  console.log(JSON.stringify(verifyTrust(), null, 2));
