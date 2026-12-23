/**
 * Deterministic discrete-tick engine for small-unit initiative scenarios
 * with exact conservation accounting and bit-exact SHA-256 save/resume.
 */

import { SeededRng } from '../../../rng.js';
import {
  distance2D,
  EPSILON,
  evaluateAndBoundAction,
  filterVisibleContacts,
  isInsideCrossing,
  verifyConservation,
} from './bounds.js';
import { planUnitInitiative } from './planner.js';
import type {
  ConservationLedger,
  CoverFeature,
  CrossingZone,
  EnemyUnitState,
  FormationInitiativeState,
  InitiativeBattleSummary,
  InitiativeConfig,
  InitiativeMode,
  InitiativeWorldState,
  OfficerCommand,
  OfficerMandate,
  SerializedInitiativeState,
} from './types.js';

// Pure-JS FIPS 180-4 SHA-256 (zero Node-only imports, safe in browser/worker/Node).
const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function sha256Hex(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);
  for (let i = 0; i < paddedLen; i += 64) {
    for (let j = 0; j < 16; j++) {
      w[j] = view.getUint32(i + j * 4, false);
    }
    for (let j = 16; j < 64; j++) {
      const s0 =
        ((w[j - 15] >>> 7) | (w[j - 15] << 25)) ^
        ((w[j - 15] >>> 18) | (w[j - 15] << 14)) ^
        (w[j - 15] >>> 3);
      const s1 =
        ((w[j - 2] >>> 17) | (w[j - 2] << 15)) ^
        ((w[j - 2] >>> 19) | (w[j - 2] << 13)) ^
        (w[j - 2] >>> 10);
      w[j] = (w[j - 16] + s0 + w[j - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let j = 0; j < 64; j++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[j] + w[j]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((n) => n.toString(16).padStart(8, '0'))
    .join('');
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((v) => canonicalJson(v)).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`).join(',')}}`;
}

export function computeInitiativeSha256(state: InitiativeWorldState): string {
  return sha256Hex(canonicalJson(state));
}

export function serializeInitiativeState(
  state: InitiativeWorldState,
): SerializedInitiativeState {
  const payload = JSON.parse(canonicalJson(state)) as InitiativeWorldState;
  const sha256 = sha256Hex(canonicalJson(payload));
  return {
    version: 1,
    sha256,
    payload,
  };
}

export function deserializeInitiativeState(
  snapshot: SerializedInitiativeState,
): InitiativeWorldState {
  if (snapshot.version !== 1) {
    throw new Error(`Unsupported initiative snapshot version: ${String(snapshot.version)}`);
  }
  const actualSha = sha256Hex(canonicalJson(snapshot.payload));
  if (actualSha !== snapshot.sha256) {
    throw new Error(
      `Initiative snapshot SHA-256 mismatch: expected ${snapshot.sha256}, got ${actualSha}`,
    );
  }
  return JSON.parse(canonicalJson(snapshot.payload)) as InitiativeWorldState;
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

export function createInitiativeScenario(
  seed: number,
  mode: InitiativeMode,
  config: InitiativeConfig = {},
): InitiativeWorldState {
  const rng = new SeededRng(seed);
  const visionRangeM = config.visionRangeM ?? 140;
  const fogEnabled = config.fogEnabled ?? true;
  const dt = config.dt ?? 1.0;

  const crossingZones: CrossingZone[] = [
    {
      id: 'crossing_ford_a',
      center: { x: 100, y: 100 },
      radiusM: 22,
      name: 'Stone Ford Crossing',
    },
  ];

  const coverFeatures: CoverFeature[] = [
    { id: 'cover_ridge_nw', position: { x: 89, y: 109 }, radiusM: 7, protectionFactor: 0.35 },
    { id: 'cover_hedge_flank', position: { x: 89, y: 139 }, radiusM: 8, protectionFactor: 0.32 },
    { id: 'cover_boulders_arch', position: { x: 58, y: 94 }, radiusM: 7, protectionFactor: 0.38 },
  ];

  // Friendly platoon: 1 crossing guard infantry, 1 flank screen infantry, 1 archer unit
  const units: FormationInitiativeState[] = [
    {
      id: 'friendly_ford_guard',
      side: 0,
      unitClass: 'infantry',
      position: { x: 100, y: 100 },
      homeAnchor: { x: 100, y: 100 },
      crossingZoneId: 'crossing_ford_a',
      aliveCount: 40,
      totalCount: 40,
      hp: 400,
      maxHp: 400,
      ammo: 0,
      maxAmmo: 0,
      stamina: 100,
      maxStamina: 100,
      morale: 90,
      inCover: false,
      coverFactor: 0,
      engaged: false,
      facingRad: 0,
      speedMps: 4.0,
      attackRangeM: 32,
      baseDamage: 16,
    },
    {
      id: 'friendly_flank_screen',
      side: 0,
      unitClass: 'infantry',
      position: { x: 100, y: 130 },
      homeAnchor: { x: 100, y: 130 },
      aliveCount: 30,
      totalCount: 30,
      hp: 300,
      maxHp: 300,
      ammo: 0,
      maxAmmo: 0,
      stamina: 100,
      maxStamina: 100,
      morale: 88,
      inCover: false,
      coverFactor: 0,
      engaged: false,
      facingRad: 0,
      speedMps: 4.6,
      attackRangeM: 32,
      baseDamage: 14,
    },
    {
      id: 'friendly_archers',
      side: 0,
      unitClass: 'archers',
      position: { x: 70, y: 100 },
      homeAnchor: { x: 70, y: 100 },
      aliveCount: 25,
      totalCount: 25,
      hp: 200,
      maxHp: 200,
      ammo: 180,
      maxAmmo: 180,
      stamina: 100,
      maxStamina: 100,
      morale: 85,
      inCover: false,
      coverFactor: 0,
      engaged: false,
      facingRad: 0,
      speedMps: 4.2,
      attackRangeM: 120,
      baseDamage: 20,
    },
  ];

  // Seeded variation in enemy strength, approach angle, and retreat timing
  const frontJitter = rng.range(-10, 10);
  const flankJitter = rng.range(-8, 12);
  const frontCount = 34 + rng.int(0, 10);
  const flankCount = 22 + rng.int(0, 10);
  const skirmCount = 16 + rng.int(0, 8);

  const enemies: EnemyUnitState[] = [
    {
      id: 'enemy_center_push',
      position: { x: 162 + frontJitter, y: 100 + rng.range(-6, 6) },
      aliveCount: frontCount,
      totalCount: frontCount,
      hp: frontCount * 10,
      maxHp: frontCount * 10,
      threatVector: 'front',
      retreating: false,
      attackRangeM: 30,
      baseDamage: 16,
      speedMps: 3.1,
      hiddenByFog: false,
    },
    {
      id: 'enemy_left_flanker',
      position: { x: 150 + flankJitter, y: 152 + rng.range(-6, 6) },
      aliveCount: flankCount,
      totalCount: flankCount,
      hp: flankCount * 10,
      maxHp: flankCount * 10,
      threatVector: 'left_flank',
      retreating: false,
      attackRangeM: 30,
      baseDamage: 19,
      speedMps: 3.9,
      hiddenByFog: false,
    },
    {
      id: 'enemy_bait_skirmisher',
      position: { x: 138 + rng.range(-6, 6), y: 84 + rng.range(-6, 6) },
      aliveCount: skirmCount,
      totalCount: skirmCount,
      hp: skirmCount * 9,
      maxHp: skirmCount * 9,
      threatVector: 'right_flank',
      retreating: false,
      attackRangeM: 50,
      baseDamage: 11,
      speedMps: 3.6,
      hiddenByFog: false,
    },
    {
      id: 'enemy_hidden_reserve',
      position: { x: 340, y: 240 },
      aliveCount: 20,
      totalCount: 20,
      hp: 200,
      maxHp: 200,
      threatVector: 'rear',
      retreating: false,
      attackRangeM: 30,
      baseDamage: 14,
      speedMps: 0,
      hiddenByFog: true,
    },
  ];

  const mandates: OfficerMandate[] = [
    {
      id: 'mandate_hold_ford',
      issuerId: 'officer_hq',
      unitId: 'friendly_ford_guard',
      issuedTick: 0,
      type: 'hold_crossing',
      anchor: { x: 100, y: 100 },
      crossingZoneId: 'crossing_ford_a',
      bounds: {
        maxDisplacementM: 20,
        allowCrossingAbandonment: false,
        allowUnapprovedAmmoDump: false,
        maxSafeVolleyPerTick: 0,
        maxVolleyRateMultiplier: 1.0,
        minPreserveStamina: 20,
        maxPursuitDistanceM: 12,
        allowFlankPullback: false,
        maxPullbackDistanceM: 0,
        officerOverrideActive: false,
      },
    },
    {
      id: 'mandate_screen_flank',
      issuerId: 'officer_hq',
      unitId: 'friendly_flank_screen',
      issuedTick: 0,
      type: 'screen_flank',
      anchor: { x: 100, y: 130 },
      bounds: {
        maxDisplacementM: 24,
        allowCrossingAbandonment: false,
        allowUnapprovedAmmoDump: false,
        maxSafeVolleyPerTick: 0,
        maxVolleyRateMultiplier: 1.0,
        minPreserveStamina: 20,
        maxPursuitDistanceM: 14,
        allowFlankPullback: true,
        maxPullbackDistanceM: 18,
        officerOverrideActive: false,
      },
    },
    {
      id: 'mandate_preserve_archers',
      issuerId: 'officer_hq',
      unitId: 'friendly_archers',
      issuedTick: 0,
      type: 'preserve_archers',
      anchor: { x: 70, y: 100 },
      bounds: {
        maxDisplacementM: 22,
        allowCrossingAbandonment: false,
        allowUnapprovedAmmoDump: false,
        maxSafeVolleyPerTick: 4,
        maxVolleyRateMultiplier: 1.0,
        minPreserveStamina: 25,
        maxPursuitDistanceM: 8,
        allowFlankPullback: true,
        maxPullbackDistanceM: 16,
        officerOverrideActive: false,
      },
    },
  ];

  const baseline = {
    initialFriendlyTroops: units.reduce((s, u) => s + u.aliveCount, 0),
    initialFriendlyHp: units.reduce((s, u) => s + u.hp, 0),
    initialFriendlyAmmo: units.reduce((s, u) => s + u.ammo, 0),
    initialFriendlyStamina: units.reduce((s, u) => s + u.stamina, 0),
    initialEnemyTroops: enemies.reduce((s, e) => s + e.aliveCount, 0),
    initialEnemyHp: enemies.reduce((s, e) => s + e.hp, 0),
  };

  const state: InitiativeWorldState = {
    version: 1,
    seed,
    rngState: rng.getState(),
    tick: 0,
    mode,
    visionRangeM,
    fogEnabled,
    dt,
    units,
    enemies,
    visibleContacts: [],
    mandates,
    activeOverrides: {},
    officerCommandHistory: [],
    coverFeatures,
    crossingZones,
    actionLog: [],
    nextActionSeq: 1,
    stats: {
      totalActions: 0,
      approvedWithinBound: 0,
      clampedToBound: 0,
      rejectedOutOfBound: 0,
      overriddenByOfficer: 0,
      ticksCrossingHeld: 0,
      ticksObserved: 0,
      ticksInCover: 0,
      focusFireTicks: 0,
      overPursuitAvoidedCount: 0,
      flankPullbackCount: 0,
      maxDisplacementObservedM: 0,
    },
    baseline,
    counters: {
      friendlyCasualties: 0,
      friendlyDamageTaken: 0,
      friendlyAmmoSpent: 0,
      friendlyStaminaSpent: 0,
      friendlyStaminaRecovered: 0,
      enemyCasualties: 0,
      enemyDamageTaken: 0,
      teleportViolations: 0,
      crossingViolations: 0,
      fogLeakViolations: 0,
    },
    done: false,
    winner: null,
  };

  state.visibleContacts = filterVisibleContacts(
    state.enemies,
    state.units,
    state.visionRangeM,
    state.fogEnabled,
    0,
  );
  return state;
}

/**
 * Issues an explicit officer command. Immediately preempts any deputy
 * or platoon-level initiative on the targeted unit(s) with zero silent abandonment.
 */
export function issueOfficerCommand(
  state: InitiativeWorldState,
  command: OfficerCommand,
): void {
  state.officerCommandHistory.push({ ...command });
  if (command.type === 'resume_mandate') {
    delete state.activeOverrides[command.unitId];
    return;
  }
  state.activeOverrides[command.unitId] = {
    commandId: command.commandId,
    issuedTick: command.tick,
    type: command.type,
    targetPos: command.targetPos ? { ...command.targetPos } : undefined,
    reason: command.reason,
  };
}

function updateUnitCover(unit: FormationInitiativeState, coverFeatures: CoverFeature[]): void {
  let bestFactor = 0;
  for (const c of coverFeatures) {
    if (distance2D(unit.position, c.position) <= c.radiusM + EPSILON) {
      if (c.protectionFactor > bestFactor) bestFactor = c.protectionFactor;
    }
  }
  unit.coverFactor = bestFactor;
  unit.inCover = bestFactor > 0;
}

function applyDamageToEnemy(
  state: InitiativeWorldState,
  enemy: EnemyUnitState,
  rawDamage: number,
): void {
  if (enemy.aliveCount <= 0 || rawDamage <= 0) return;
  const dmg = Math.min(enemy.hp, round4(rawDamage));
  enemy.hp = round4(enemy.hp - dmg);
  state.counters.enemyDamageTaken = round4(state.counters.enemyDamageTaken + dmg);
  const newAlive = enemy.hp <= 0.0001 ? 0 : Math.ceil((enemy.hp / enemy.maxHp) * enemy.totalCount);
  const clampedAlive = Math.min(enemy.aliveCount, Math.max(0, newAlive));
  const casualties = enemy.aliveCount - clampedAlive;
  enemy.aliveCount = clampedAlive;
  state.counters.enemyCasualties += casualties;
}

function applyDamageToFriendly(
  state: InitiativeWorldState,
  unit: FormationInitiativeState,
  rawDamage: number,
): void {
  if (unit.aliveCount <= 0 || rawDamage <= 0) return;
  const mitigated = rawDamage * (1 - unit.coverFactor);
  const dmg = Math.min(unit.hp, round4(mitigated));
  unit.hp = round4(unit.hp - dmg);
  state.counters.friendlyDamageTaken = round4(state.counters.friendlyDamageTaken + dmg);
  const newAlive = unit.hp <= 0.0001 ? 0 : Math.ceil((unit.hp / unit.maxHp) * unit.totalCount);
  const clampedAlive = Math.min(unit.aliveCount, Math.max(0, newAlive));
  const casualties = unit.aliveCount - clampedAlive;
  unit.aliveCount = clampedAlive;
  state.counters.friendlyCasualties += casualties;
}

export function stepInitiative(state: InitiativeWorldState): void {
  if (state.done) return;

  const rng = new SeededRng(state.seed);
  rng.setState(state.rngState);
  state.tick += 1;

  // 1) Refresh strictly fog-of-war-filtered contacts
  state.visibleContacts = filterVisibleContacts(
    state.enemies,
    state.units,
    state.visionRangeM,
    state.fogEnabled,
    state.tick,
  );
  const visibleIdSet = new Set(state.visibleContacts.map((c) => c.enemyId));

  // Verify no hidden enemy leaked into visibleContacts
  for (const contact of state.visibleContacts) {
    const raw = state.enemies.find((e) => e.id === contact.enemyId);
    if (!raw || (state.fogEnabled && raw.hiddenByFog)) {
      state.counters.fogLeakViolations += 1;
    }
  }

  // 2) Plan, bound-check, and apply friendly unit actions
  for (const unit of state.units) {
    if (unit.aliveCount <= 0) continue;
    const mandate = state.mandates.find((m) => m.unitId === unit.id);
    if (!mandate) continue;

    updateUnitCover(unit, state.coverFeatures);
    const activeOverride = state.activeOverrides[unit.id];
    const proposed = planUnitInitiative(
      state.mode,
      unit,
      mandate,
      state.visibleContacts,
      state.coverFeatures,
      state.crossingZones,
      state.dt,
    );

    const evalRes = evaluateAndBoundAction(
      unit,
      mandate,
      proposed,
      state.crossingZones,
      state.visibleContacts,
      activeOverride,
      state.dt,
    );

    // Log every action with trigger, checks, and outcome
    state.actionLog.push({
      id: `act_${state.nextActionSeq++}`,
      tick: state.tick,
      mode: state.mode,
      unitId: unit.id,
      mandateId: mandate.id,
      trigger: activeOverride ? 'officer_override' : proposed.trigger,
      proposedAction: proposed.proposedAction,
      proposedDeltaPos: {
        x: round4(proposed.proposedDeltaPos.x),
        y: round4(proposed.proposedDeltaPos.y),
      },
      appliedDeltaPos: {
        x: round4(evalRes.appliedDeltaPos.x),
        y: round4(evalRes.appliedDeltaPos.y),
      },
      proposedAmmoSpend: proposed.proposedAmmoSpend,
      appliedAmmoSpend: evalRes.appliedAmmoSpend,
      outcome: evalRes.outcome,
      reason: evalRes.reason,
      officerOverrideTick: evalRes.officerOverrideTick,
      boundChecked: evalRes.boundChecked,
    });

    state.stats.totalActions += 1;
    if (evalRes.outcome === 'approved_within_bound') state.stats.approvedWithinBound += 1;
    else if (evalRes.outcome === 'clamped_to_bound') state.stats.clampedToBound += 1;
    else if (evalRes.outcome === 'rejected_out_of_bound') state.stats.rejectedOutOfBound += 1;
    else if (evalRes.outcome === 'overridden_by_officer') state.stats.overriddenByOfficer += 1;

    if (proposed.isPullback && evalRes.outcome !== 'overridden_by_officer' && evalRes.outcome !== 'rejected_out_of_bound') {
      state.stats.flankPullbackCount += 1;
    }
    if (proposed.proposedAction === 'avoid_over_pursuit_reanchor') {
      state.stats.overPursuitAvoidedCount += 1;
    }

    // Apply movement (bounded by speed cap)
    const moveDist = Math.hypot(evalRes.appliedDeltaPos.x, evalRes.appliedDeltaPos.y);
    if (moveDist > unit.speedMps * state.dt + 1e-4) {
      state.counters.teleportViolations += 1;
    }
    unit.position.x = round4(unit.position.x + evalRes.appliedDeltaPos.x);
    unit.position.y = round4(unit.position.y + evalRes.appliedDeltaPos.y);

    // Check crossing invariant for hold_crossing mandate
    if (
      mandate.type === 'hold_crossing' &&
      !mandate.bounds.allowCrossingAbandonment &&
      mandate.crossingZoneId
    ) {
      const zone = state.crossingZones.find((z) => z.id === mandate.crossingZoneId);
      if (zone && !isInsideCrossing(unit.position, zone)) {
        state.counters.crossingViolations += 1;
      }
    }

    // Track max displacement from anchor
    const disp = distance2D(unit.position, mandate.anchor);
    if (disp > state.stats.maxDisplacementObservedM) {
      state.stats.maxDisplacementObservedM = round4(disp);
    }

    // Exact stamina conservation accounting
    const stamSpend = Math.min(unit.stamina, round4(moveDist * 0.4));
    if (stamSpend > 0) {
      unit.stamina = round4(unit.stamina - stamSpend);
      state.counters.friendlyStaminaSpent = round4(
        state.counters.friendlyStaminaSpent + stamSpend,
      );
    } else if (unit.stamina < unit.maxStamina) {
      const recover = Math.min(unit.maxStamina - unit.stamina, 0.5);
      unit.stamina = round4(unit.stamina + recover);
      state.counters.friendlyStaminaRecovered = round4(
        state.counters.friendlyStaminaRecovered + recover,
      );
    }

    updateUnitCover(unit, state.coverFeatures);
    if (unit.inCover) state.stats.ticksInCover += 1;

    // Apply ranged attack if archers fired
    unit.focusTargetId = evalRes.appliedFocusTargetId;
    if (evalRes.appliedAmmoSpend > 0 && evalRes.appliedFocusTargetId) {
      if (!visibleIdSet.has(evalRes.appliedFocusTargetId)) {
        state.counters.fogLeakViolations += 1;
      } else {
        const target = state.enemies.find((e) => e.id === evalRes.appliedFocusTargetId);
        if (target && target.aliveCount > 0) {
          const ammoUsed = Math.min(unit.ammo, evalRes.appliedAmmoSpend);
          unit.ammo -= ammoUsed;
          state.counters.friendlyAmmoSpent += ammoUsed;
          const focusBonus = state.mode === 'platoon_trial' ? 1.22 : 1.0;
          if (state.mode === 'platoon_trial') state.stats.focusFireTicks += 1;
          const variance = rng.range(0.9, 1.1);
          const damage = ammoUsed * (unit.baseDamage / 5.2) * focusBonus * variance;
          applyDamageToEnemy(state, target, damage);
        }
      }
    }

    // Apply close melee attack for infantry units
    if (unit.unitClass === 'infantry' && evalRes.outcome !== 'overridden_by_officer') {
      const nearEnemies = state.enemies.filter(
        (e) =>
          !e.hiddenByFog &&
          e.aliveCount > 0 &&
          distance2D(unit.position, e.position) <= unit.attackRangeM,
      );
      if (nearEnemies.length > 0) {
        unit.engaged = true;
        const target =
          state.mode === 'platoon_trial'
            ? [...nearEnemies].sort((a, b) => a.aliveCount - b.aliveCount)[0]
            : nearEnemies[0];
        const variance = rng.range(0.9, 1.1);
        const strengthFactor = unit.aliveCount / unit.totalCount;
        const coverBonus = unit.inCover ? 1.1 : 1.0;
        const damage = unit.baseDamage * 0.48 * strengthFactor * coverBonus * variance;
        applyDamageToEnemy(state, target, damage);
      } else {
        unit.engaged = false;
      }
    }
  }

  // 3) Advance enemies deterministically (except hidden rear reserve)
  for (const enemy of state.enemies) {
    if (enemy.aliveCount <= 0 || enemy.hiddenByFog) continue;

    // Bait skirmisher begins retreating at tick 18 to test over-pursuit discipline
    if (enemy.id === 'enemy_bait_skirmisher' && state.tick >= 18) {
      enemy.retreating = true;
    }

    const livingFriendly = state.units.filter((u) => u.aliveCount > 0);
    if (livingFriendly.length === 0) break;

    let target = livingFriendly[0];
    let minD = distance2D(enemy.position, target.position);
    for (const f of livingFriendly) {
      const d = distance2D(enemy.position, f.position);
      if (d < minD) {
        minD = d;
        target = f;
      }
    }

    if (enemy.retreating) {
      enemy.position.x = round4(enemy.position.x + enemy.speedMps * state.dt * 0.7);
      continue;
    }

    if (minD > enemy.attackRangeM * 0.75) {
      const dx = target.position.x - enemy.position.x;
      const dy = target.position.y - enemy.position.y;
      const len = Math.hypot(dx, dy);
      if (len > 0) {
        const move = Math.min(enemy.speedMps * state.dt, len);
        enemy.position.x = round4(enemy.position.x + (dx / len) * move);
        enemy.position.y = round4(enemy.position.y + (dy / len) * move);
      }
    }

    // Enemy attacks if in range
    const updatedDist = distance2D(enemy.position, target.position);
    if (updatedDist <= enemy.attackRangeM) {
      const variance = rng.range(0.9, 1.1);
      const strengthFactor = enemy.aliveCount / enemy.totalCount;
      const damage = enemy.baseDamage * 0.48 * strengthFactor * variance;
      applyDamageToFriendly(state, target, damage);
    }
  }

  // 4) Track crossing hold status
  const fordGuard = state.units.find((u) => u.id === 'friendly_ford_guard');
  const zone = state.crossingZones.find((z) => z.id === 'crossing_ford_a');
  state.stats.ticksObserved += 1;
  if (fordGuard && fordGuard.aliveCount > 0 && zone && isInsideCrossing(fordGuard.position, zone)) {
    state.stats.ticksCrossingHeld += 1;
  }

  // 5) Check battle end
  const friendlyAlive = state.units.reduce((s, u) => s + u.aliveCount, 0);
  const activeEnemyAlive = state.enemies
    .filter((e) => !e.hiddenByFog)
    .reduce((s, e) => s + e.aliveCount, 0);
  if (friendlyAlive === 0) {
    state.done = true;
    state.winner = 'enemy';
  } else if (activeEnemyAlive === 0) {
    state.done = true;
    state.winner = 'friendly';
  }

  state.rngState = rng.getState();
}

export function summarizeInitiativeBattle(
  state: InitiativeWorldState,
): InitiativeBattleSummary {
  const conservation = verifyConservation(state);
  const friendlyAlive = state.units.reduce((s, u) => s + u.aliveCount, 0);
  const enemyAlive = state.enemies
    .filter((e) => !e.hiddenByFog)
    .reduce((s, e) => s + e.aliveCount, 0);
  const friendlyHpRemaining = round4(state.units.reduce((s, u) => s + u.hp, 0));
  const enemyHpRemaining = round4(
    state.enemies.filter((e) => !e.hiddenByFog).reduce((s, e) => s + e.hp, 0),
  );
  const friendlyStaminaRemaining = round4(state.units.reduce((s, u) => s + u.stamina, 0));
  const winner: 'friendly' | 'enemy' | 'draw' =
    state.winner ??
    (enemyAlive === 0 && friendlyAlive > 0
      ? 'friendly'
      : friendlyAlive === 0 && enemyAlive > 0
        ? 'enemy'
        : friendlyHpRemaining > enemyHpRemaining
          ? 'friendly'
          : enemyHpRemaining > friendlyHpRemaining
            ? 'enemy'
            : 'draw');

  const livingTickUnits = Math.max(1, state.stats.ticksObserved * state.units.length);
  return {
    seed: state.seed,
    mode: state.mode,
    ticks: state.tick,
    winner,
    friendlyAlive,
    friendlyCasualties: state.counters.friendlyCasualties,
    enemyAlive,
    enemyCasualties: state.counters.enemyCasualties,
    friendlyHpRemaining,
    enemyHpRemaining,
    friendlyAmmoSpent: state.counters.friendlyAmmoSpent,
    friendlyStaminaRemaining,
    crossingHoldRate:
      state.stats.ticksObserved > 0
        ? round4(state.stats.ticksCrossingHeld / state.stats.ticksObserved)
        : 0,
    coverUtilizationRate: round4(state.stats.ticksInCover / livingTickUnits),
    focusFireTicks: state.stats.focusFireTicks,
    overPursuitAvoidedCount: state.stats.overPursuitAvoidedCount,
    flankPullbackCount: state.stats.flankPullbackCount,
    approvedWithinBound: state.stats.approvedWithinBound,
    clampedToBound: state.stats.clampedToBound,
    rejectedOutOfBound: state.stats.rejectedOutOfBound,
    overriddenByOfficer: state.stats.overriddenByOfficer,
    fogLeakViolations: state.counters.fogLeakViolations,
    teleportViolations: state.counters.teleportViolations,
    crossingViolations: state.counters.crossingViolations,
    conservationPassed: conservation.allPassed,
    maxDisplacementObservedM: state.stats.maxDisplacementObservedM,
    finalSha256: computeInitiativeSha256(state),
  };
}

export function runInitiativeBattle(
  seed: number,
  mode: InitiativeMode,
  ticks = 80,
  config: InitiativeConfig = {},
): {
  state: InitiativeWorldState;
  summary: InitiativeBattleSummary;
  conservation: ConservationLedger;
} {
  const state = createInitiativeScenario(seed, mode, config);
  for (let i = 0; i < ticks; i++) {
    stepInitiative(state);
    if (state.done) break;
  }
  const conservation = verifyConservation(state);
  const summary = summarizeInitiativeBattle(state);
  return { state, summary, conservation };
}
