import { describe, expect, it } from 'vitest';
import {
  adoptOrphanPersons,
  advanceSuccessionTick,
  auditSuccessionInvariants,
  BattleSimulation,
  beginRetreat,
  clearManualLock,
  createSuccessionState,
  deserializeSuccessionState,
  detectOrphans,
  digestState,
  digestSuccessionState,
  dissolveGroup,
  formGroup,
  joinGroups,
  reassignGroup,
  recordDatedReport,
  recordPrivateMemory,
  registerOfficer,
  registerPerson,
  replaceIncapacitatedOfficer,
  replaceSimultaneousOfficers,
  seedSuccessionFromSimulation,
  serializeSuccessionState,
  setManualLock,
  splitGroup,
  stepPersonPosition,
  SUCCESSION_GROUP_ROLES,
  type SuccessionState,
} from '@battlelab/simulation-core';
import { profileGame, type ScenarioV1 } from '@battlelab/scenario-schema';

// Seed range: 115,000,000–115,999,999 ONLY (dev/selection: 115,000,000–115,849,999)
const DEV_SEEDS = {
  lifecycle: 115_000_101,
  reportsMemories: 115_000_202,
  manualLock: 115_000_303,
  simultaneousReplace: 115_000_404,
  separation: 115_000_505,
  retreat: 115_000_606,
  orphan: 115_000_707,
  saveLoad: 115_000_808,
  beforeAfter: 115_000_909,
  failureCase: 115_001_010,
  control: 115_001_111,
  v3Determinism: 115_001_212,
} as const;

function buildBaseForce(seed: number): SuccessionState {
  const s = createSuccessionState(seed, { maxStepDistance: 8 });
  registerOfficer(s, {
    id: 'off-alpha',
    name: 'Capt. Alpha',
    rank: 'Captain',
    armyId: 0,
    successorId: 'off-beta',
  });
  registerOfficer(s, {
    id: 'off-beta',
    name: 'Lt. Beta',
    rank: 'Lieutenant',
    armyId: 0,
    successorId: 'off-gamma',
  });
  registerOfficer(s, {
    id: 'off-gamma',
    name: 'Lt. Gamma',
    rank: 'Lieutenant',
    armyId: 0,
  });
  registerOfficer(s, {
    id: 'off-delta',
    name: 'Sgt. Delta',
    rank: 'Sergeant',
    armyId: 0,
    successorId: 'off-epsilon',
  });
  registerOfficer(s, {
    id: 'off-epsilon',
    name: 'Cpl. Epsilon',
    rank: 'Corporal',
    armyId: 0,
  });

  for (let i = 0; i < 12; i++) {
    registerPerson(s, {
      personId: i,
      armyId: 0,
      x: i * 1.5,
      z: 0,
    });
  }
  return s;
}

function makeMinimalV3Scenario(seed: number): ScenarioV1 {
  const scenario = profileGame('v3_contested_ridge', seed);
  if (!scenario) throw new Error(`Missing scenario v3_contested_ridge for seed ${seed}`);
  return scenario;
}

describe('Neon #164 Delivery 47 — Real Command Succession', () => {
  it('forms and dissolves groups of different sizes for escort, pursuit, relief, and reserve', () => {
    const s = buildBaseForce(DEV_SEEDS.lifecycle);

    // Different sizes: escort(4), pursuit(2), relief(3), reserve(3) => 12 total
    const escort = formGroup(s, {
      id: 'g-escort',
      role: 'escort',
      armyId: 0,
      officerId: 'off-alpha',
      memberIds: [0, 1, 2, 3],
      mission: { objective: 'Escort supply column', deadlineTick: 60, targetX: 40, targetZ: 0 },
    });
    const pursuit = formGroup(s, {
      id: 'g-pursuit',
      role: 'pursuit',
      armyId: 0,
      officerId: 'off-beta',
      memberIds: [4, 5],
      mission: { objective: 'Pursue screening riders', deadlineTick: 50, targetX: 60, targetZ: 10 },
    });
    const relief = formGroup(s, {
      id: 'g-relief',
      role: 'relief',
      armyId: 0,
      officerId: 'off-gamma',
      memberIds: [6, 7, 8],
      mission: { objective: 'Relieve bridge guard', deadlineTick: 70, targetX: 25, targetZ: -10 },
    });
    const reserve = formGroup(s, {
      id: 'g-reserve',
      role: 'reserve',
      armyId: 0,
      officerId: 'off-delta',
      memberIds: [9, 10, 11],
      mission: { objective: 'Hold rear reserve', deadlineTick: 100, targetX: -10, targetZ: 0 },
    });

    expect([escort.role, pursuit.role, relief.role, reserve.role]).toEqual([
      ...SUCCESSION_GROUP_ROLES,
    ]);
    expect([
      escort.memberIds.length,
      pursuit.memberIds.length,
      relief.memberIds.length,
      reserve.memberIds.length,
    ]).toEqual([4, 2, 3, 3]);

    const auditBefore = auditSuccessionInvariants(s);
    expect(auditBefore.ok).toBe(true);
    expect(auditBefore.activeGroupCount).toBe(4);
    expect(auditBefore.personCount).toBe(12);

    // Dissolve pursuit into escort (no orphans, no dropped/duplicated persons)
    dissolveGroup(s, 'g-pursuit', { absorbIntoGroupId: 'g-escort' });
    const auditAfter = auditSuccessionInvariants(s);
    expect(auditAfter.ok).toBe(true);
    expect(auditAfter.activeGroupCount).toBe(3);
    expect(auditAfter.dissolvedGroupCount).toBe(1);
    expect(s.groups['g-escort'].memberIds).toEqual([0, 1, 2, 3, 4, 5]);
    expect(s.groups['g-pursuit'].status).toBe('dissolved');
  });

  it('transfers mission and relevant dated reports while keeping private memories officer-bound', () => {
    const s = buildBaseForce(DEV_SEEDS.reportsMemories);
    formGroup(s, {
      id: 'g-escort',
      role: 'escort',
      armyId: 0,
      officerId: 'off-alpha',
      memberIds: [0, 1, 2, 3, 4, 5],
      mission: { objective: 'Hold north ford', deadlineTick: 80, targetX: 30, targetZ: 20 },
    });
    formGroup(s, {
      id: 'g-reserve',
      role: 'reserve',
      armyId: 0,
      officerId: 'off-delta',
      memberIds: [6, 7, 8, 9, 10, 11],
      mission: { objective: 'Guard baggage camp', deadlineTick: 120, targetX: -20, targetZ: -10 },
    });

    // Relevant report for g-escort
    const relevantRpt = recordDatedReport(s, 'off-alpha', {
      id: 'rpt-ford-sighting',
      observedTick: 0,
      receivedTick: 0,
      topic: 'contact',
      summary: 'Two enemy squadrons spotted near north ford',
      relevantGroupIds: ['g-escort'],
      payload: { enemyCount: 2 },
    });
    // Unrelated report (for g-reserve only)
    recordDatedReport(s, 'off-alpha', {
      id: 'rpt-camp-supply',
      observedTick: 0,
      receivedTick: 0,
      topic: 'supply',
      summary: 'Reserve camp rations down 10%',
      relevantGroupIds: ['g-reserve'],
    });

    // Private memories of off-alpha (must NEVER transfer to off-beta)
    const alphaMem = recordPrivateMemory(s, 'off-alpha', {
      id: 'mem-alpha-fear',
      kind: 'fear',
      note: 'Distrusts crossing muddy fords at dusk',
      salience: 0.9,
    });
    const betaMem = recordPrivateMemory(s, 'off-beta', {
      id: 'mem-beta-habit',
      kind: 'habit',
      note: 'Checks flank pickets before advancing',
      salience: 0.6,
    });

    advanceSuccessionTick(s, 2);
    const tr = replaceIncapacitatedOfficer(s, 'off-alpha', 'off-beta');

    expect(tr.status).toBe('completed');
    expect(s.groups['g-escort'].officerId).toBe('off-beta');
    expect(s.groups['g-escort'].mission?.currentOfficerId).toBe('off-beta');
    expect(s.groups['g-escort'].mission?.objective).toBe('Hold north ford');

    // Relevant report transferred; unrelated report did not pollute off-beta
    expect(s.officers['off-beta'].knownReports.map((r) => r.id)).toEqual([relevantRpt.id]);
    expect(s.officers['off-alpha'].privateMemories.map((m) => m.id)).toEqual([alphaMem.id]);
    expect(s.officers['off-beta'].privateMemories.map((m) => m.id)).toEqual([betaMem.id]);

    const audit = auditSuccessionInvariants(s);
    expect(audit.ok).toBe(true);
    expect(audit.privateMemoryIntegrity).toBe(true);
  });

  it('edge case: respects manual lock during transfer and reassignment', () => {
    const s = buildBaseForce(DEV_SEEDS.manualLock);
    formGroup(s, {
      id: 'g-relief',
      role: 'relief',
      armyId: 0,
      officerId: 'off-alpha',
      memberIds: [0, 1, 2, 3, 4, 5],
      mission: { objective: 'Hold bridge abutment', deadlineTick: 90, targetX: 10, targetZ: 0 },
    });
    formGroup(s, {
      id: 'g-reserve',
      role: 'reserve',
      armyId: 0,
      officerId: 'off-delta',
      memberIds: [6, 7, 8, 9, 10, 11],
      mission: { objective: 'Screen road', deadlineTick: 90, targetX: -5, targetZ: 0 },
    });

    setManualLock(s, 'g-relief', 'hold', 'Player pinned relief at bridge');
    advanceSuccessionTick(s, 1);

    // Attempt to overwrite objective during reassignment
    const trReassign = reassignGroup(s, 'g-relief', 'off-beta', {
      newObjective: 'Abandon bridge and chase',
    });
    expect(trReassign.preservedLock).toBe(true);
    expect(s.groups['g-relief'].manualLock?.orderKind).toBe('hold');
    expect(s.groups['g-relief'].mission?.objective).toBe('Hold bridge abutment');
    expect(s.groups['g-relief'].officerId).toBe('off-beta');

    // Join reserve into locked relief — lock still preserved
    const joined = joinGroups(s, 'g-reserve', 'g-relief');
    expect(joined.transition.preservedLock).toBe(true);
    expect(s.groups['g-relief'].mission?.objective).toBe('Hold bridge abutment');

    const audit = auditSuccessionInvariants(s);
    expect(audit.ok).toBe(true);
    expect(audit.manualLockPreserved).toBe(true);

    // Explicit player unlock clears lock cleanly
    clearManualLock(s, 'g-relief');
    expect(s.groups['g-relief'].manualLock).toBeNull();
    expect(auditSuccessionInvariants(s).ok).toBe(true);
  });

  it('edge case: handles two simultaneous officer replacements deterministically', () => {
    const s = buildBaseForce(DEV_SEEDS.simultaneousReplace);
    formGroup(s, {
      id: 'g-escort',
      role: 'escort',
      armyId: 0,
      officerId: 'off-alpha',
      memberIds: [0, 1, 2, 3, 4, 5],
      mission: { objective: 'Escort convoy', deadlineTick: 80, targetX: 20, targetZ: 0 },
    });
    formGroup(s, {
      id: 'g-reserve',
      role: 'reserve',
      armyId: 0,
      officerId: 'off-delta',
      memberIds: [6, 7, 8, 9, 10, 11],
      mission: { objective: 'Hold reserve', deadlineTick: 100, targetX: -10, targetZ: 0 },
    });

    recordPrivateMemory(s, 'off-alpha', {
      id: 'mem-a',
      kind: 'note',
      note: 'Alpha personal note',
      salience: 0.5,
    });
    recordPrivateMemory(s, 'off-delta', {
      id: 'mem-d',
      kind: 'note',
      note: 'Delta personal note',
      salience: 0.5,
    });

    advanceSuccessionTick(s, 3);
    const transitions = replaceSimultaneousOfficers(s, [
      { officerId: 'off-delta', successorId: 'off-epsilon' },
      { officerId: 'off-alpha', successorId: 'off-beta' },
    ]);

    expect(transitions).toHaveLength(2);
    // Deterministic sorted order by officerId: off-alpha then off-delta
    expect(transitions.map((t) => t.officerFromId)).toEqual(['off-alpha', 'off-delta']);
    expect(s.groups['g-escort'].officerId).toBe('off-beta');
    expect(s.groups['g-reserve'].officerId).toBe('off-epsilon');
    expect(s.officers['off-alpha'].privateMemories.map((m) => m.id)).toEqual(['mem-a']);
    expect(s.officers['off-delta'].privateMemories.map((m) => m.id)).toEqual(['mem-d']);
    expect(s.officers['off-beta'].privateMemories).toHaveLength(0);
    expect(s.officers['off-epsilon'].privateMemories).toHaveLength(0);

    const audit = auditSuccessionInvariants(s);
    expect(audit.ok).toBe(true);
    expect(audit.uniqueAuthorities).toBe(true);
    expect(audit.noOrphans).toBe(true);
  });

  it('edge case: separation splits a sub-group with distinct authority and no memory leak', () => {
    const s = buildBaseForce(DEV_SEEDS.separation);
    formGroup(s, {
      id: 'g-main',
      role: 'escort',
      armyId: 0,
      officerId: 'off-alpha',
      memberIds: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
      mission: { objective: 'Escort wagons', deadlineTick: 100, targetX: 40, targetZ: 0 },
    });
    recordDatedReport(s, 'off-alpha', {
      id: 'rpt-road-open',
      observedTick: 0,
      receivedTick: 0,
      topic: 'route',
      summary: 'East road is passable',
      relevantGroupIds: ['g-main'],
    });
    recordPrivateMemory(s, 'off-alpha', {
      id: 'mem-alpha-only',
      kind: 'bias',
      note: 'Prefers ridge roads',
      salience: 0.7,
    });

    const { source, child } = splitGroup(s, 'g-main', [8, 9, 10, 11], {
      id: 'g-pursuit-det',
      role: 'pursuit',
      officerId: 'off-gamma',
      mission: { objective: 'Chase enemy scouts', deadlineTick: 60, targetX: 70, targetZ: 15 },
    });

    expect(source.officerId).toBe('off-alpha');
    expect(child.officerId).toBe('off-gamma');
    expect(source.memberIds).toHaveLength(8);
    expect(child.memberIds).toEqual([8, 9, 10, 11]);
    expect(child.datedReports.map((r) => r.id)).toEqual(['rpt-road-open']);
    expect(s.officers['off-gamma'].privateMemories).toHaveLength(0);
    expect(s.officers['off-alpha'].privateMemories.map((m) => m.id)).toEqual(['mem-alpha-only']);
    expect(auditSuccessionInvariants(s).ok).toBe(true);
  });

  it('edge case: retreat preserves continuous command authority and physical history', () => {
    const s = buildBaseForce(DEV_SEEDS.retreat);
    formGroup(s, {
      id: 'g-escort',
      role: 'escort',
      armyId: 0,
      officerId: 'off-alpha',
      memberIds: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
      mission: { objective: 'Hold ridge', deadlineTick: 90, targetX: 30, targetZ: 0 },
    });

    beginRetreat(s, 'g-escort', { x: -40, z: 0 });
    expect(s.groups['g-escort'].status).toBe('retreating');
    expect(s.groups['g-escort'].officerId).toBe('off-alpha');

    // Step persons backward smoothly over 3 ticks during withdrawal
    for (let t = 1; t <= 3; t++) {
      advanceSuccessionTick(s, 1);
      for (let pid = 0; pid < 12; pid++) {
        stepPersonPosition(s, pid, s.persons[pid].x - 3, s.persons[pid].z, 'retreat_step');
      }
      if (t === 2) {
        // Officer incapacitated mid-retreat; successor assumes continuous command
        replaceIncapacitatedOfficer(s, 'off-alpha', 'off-beta');
      }
    }

    expect(s.groups['g-escort'].status).toBe('retreating');
    expect(s.groups['g-escort'].officerId).toBe('off-beta');
    const audit = auditSuccessionInvariants(s);
    expect(audit.ok).toBe(true);
    expect(audit.continuousHistory).toBe(true);
    expect(audit.uniqueAuthorities).toBe(true);
  });

  it('edge case: detects orphan unit and adopts cleanly with unambiguous authority', () => {
    const s = buildBaseForce(DEV_SEEDS.orphan);
    formGroup(s, {
      id: 'g-escort',
      role: 'escort',
      armyId: 0,
      officerId: 'off-alpha',
      memberIds: [0, 1, 2, 3, 4, 5, 6, 7, 8],
    });
    formGroup(s, {
      id: 'g-detached',
      role: 'reserve',
      armyId: 0,
      officerId: 'off-delta',
      memberIds: [9, 10, 11],
    });

    // Deliberately dissolve leaving orphans
    dissolveGroup(s, 'g-detached', { leaveOrphans: true });
    const orphans = detectOrphans(s);
    expect(orphans).toEqual([9, 10, 11]);
    expect(auditSuccessionInvariants(s).noOrphans).toBe(false);
    expect(auditSuccessionInvariants(s).ok).toBe(false);

    // Adopt orphans cleanly
    const { adopted } = adoptOrphanPersons(s, 'g-escort');
    expect(adopted).toEqual([9, 10, 11]);
    expect(detectOrphans(s)).toEqual([]);
    const audit = auditSuccessionInvariants(s);
    expect(audit.ok).toBe(true);
    expect(audit.noOrphans).toBe(true);
    expect(audit.uniqueAuthorities).toBe(true);
  });

  it('edge case: save/load mid-transition produces exact digest and state parity', () => {
    const s1 = buildBaseForce(DEV_SEEDS.saveLoad);
    formGroup(s1, {
      id: 'g-escort',
      role: 'escort',
      armyId: 0,
      officerId: 'off-alpha',
      memberIds: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
      mission: { objective: 'Secure supply ford', deadlineTick: 100, targetX: 25, targetZ: 5 },
    });
    recordDatedReport(s1, 'off-alpha', {
      id: 'rpt-mid-transition',
      observedTick: 0,
      receivedTick: 0,
      topic: 'intel',
      summary: 'Enemy moving on west flank',
      relevantGroupIds: ['g-escort'],
    });
    recordPrivateMemory(s1, 'off-alpha', {
      id: 'mem-mid-transition',
      kind: 'observation',
      note: 'Alpha private recollection',
      salience: 0.8,
    });

    // Stage a 3-tick delayed replacement transition
    replaceIncapacitatedOfficer(s1, 'off-alpha', 'off-beta', { delayTicks: 3 });
    advanceSuccessionTick(s1, 1); // Mid-transition at tick 1 (completes at tick 3)

    // Save & reload mid-transition
    const json = serializeSuccessionState(s1);
    const s2 = deserializeSuccessionState(json);
    expect(digestSuccessionState(s2)).toBe(digestSuccessionState(s1));
    expect(s2.transitions.some((t) => t.status === 'in_progress')).toBe(true);

    // Advance both to completion
    advanceSuccessionTick(s1, 4);
    advanceSuccessionTick(s2, 4);

    expect(digestSuccessionState(s2)).toBe(digestSuccessionState(s1));
    expect(s2.groups['g-escort'].officerId).toBe('off-beta');
    expect(s2.officers['off-alpha'].privateMemories.map((m) => m.id)).toEqual(['mem-mid-transition']);
    expect(s2.officers['off-beta'].knownReports.map((r) => r.id)).toEqual(['rpt-mid-transition']);
    expect(auditSuccessionInvariants(s2).ok).toBe(true);
  });

  it('delivers before/after pair, failure case, and control that changes nothing', () => {
    // 1. Before/After pair
    const before = buildBaseForce(DEV_SEEDS.beforeAfter);
    formGroup(before, {
      id: 'g-main',
      role: 'escort',
      armyId: 0,
      officerId: 'off-alpha',
      memberIds: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
      mission: { objective: 'Escort baggage', deadlineTick: 90, targetX: 20, targetZ: 0 },
    });
    const beforeDigest = digestSuccessionState(before);
    const after = deserializeSuccessionState(serializeSuccessionState(before));
    replaceIncapacitatedOfficer(after, 'off-alpha', 'off-beta');
    const afterDigest = digestSuccessionState(after);
    expect(afterDigest).not.toBe(beforeDigest);
    expect(auditSuccessionInvariants(after).ok).toBe(true);

    // 2. Control that changes nothing (exact digest preserved)
    const control = buildBaseForce(DEV_SEEDS.control);
    formGroup(control, {
      id: 'g-main',
      role: 'reserve',
      armyId: 0,
      officerId: 'off-alpha',
      memberIds: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
    });
    const controlBefore = digestSuccessionState(control);
    const controlRoundTrip = deserializeSuccessionState(serializeSuccessionState(control));
    const controlAfter = digestSuccessionState(controlRoundTrip);
    expect(controlAfter).toBe(controlBefore);
    expect(auditSuccessionInvariants(controlRoundTrip).ok).toBe(true);

    // 3. Failure case: auditor catches deliberate teleport + private memory leak + dual authority
    const broken = buildBaseForce(DEV_SEEDS.failureCase);
    formGroup(broken, {
      id: 'g-a',
      role: 'escort',
      armyId: 0,
      officerId: 'off-alpha',
      memberIds: [0, 1, 2, 3, 4, 5],
    });
    formGroup(broken, {
      id: 'g-b',
      role: 'relief',
      armyId: 0,
      officerId: 'off-beta',
      memberIds: [6, 7, 8, 9, 10, 11],
    });
    recordPrivateMemory(broken, 'off-alpha', {
      id: 'mem-leak',
      kind: 'fear',
      note: 'Secret fear',
      salience: 1,
    });
    // Inject violations deliberately to prove auditor detects them:
    broken.groups['g-b'].memberIds.push(0); // dual authority on person 0
    stepPersonPosition(broken, 1, 999, 999, 'illegal_teleport'); // teleport
    broken.officers['off-beta'].privateMemories.push({
      ...broken.officers['off-alpha'].privateMemories[0],
    }); // leaked memory

    const brokenAudit = auditSuccessionInvariants(broken);
    expect(brokenAudit.ok).toBe(false);
    expect(brokenAudit.uniqueAuthorities).toBe(false);
    expect(brokenAudit.continuousHistory).toBe(false);
    expect(brokenAudit.privateMemoryIntegrity).toBe(false);
    expect(brokenAudit.violations.length).toBeGreaterThanOrEqual(3);
  });

  it('preserves V3 BattleSimulation determinism when seeding succession read-only', () => {
    const scenarioA = makeMinimalV3Scenario(DEV_SEEDS.v3Determinism);
    const scenarioB = makeMinimalV3Scenario(DEV_SEEDS.v3Determinism);
    const simA = new BattleSimulation(scenarioA, false);
    const simB = new BattleSimulation(scenarioB, false);

    // Seed succession read-only from simA only
    const succ = seedSuccessionFromSimulation(simA);
    expect(auditSuccessionInvariants(succ).ok).toBe(true);

    // Step both simulations identically
    for (let i = 0; i < 10; i++) {
      simA.step();
      simB.step();
    }

    expect(digestState(simA.captureSnapshot())).toBe(digestState(simB.captureSnapshot()));
  });
});
