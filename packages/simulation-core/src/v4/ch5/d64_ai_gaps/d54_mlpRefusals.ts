import { createHash } from 'node:crypto';
import {
  D64_STANDARD_ACTIONS,
  assertD64Seed,
  classifyD64Seed,
  type D64ActorEvalRow,
  type D64ActorKind,
  type D64MlpRefusalReport,
  type D64MissionType,
  type D64Role,
  type D64SeedSplit,
  type D64StandardAction,
  type D64TacticalSituation,
  type D64TrainingSummary,
} from './types.js';

const ROLES: readonly D64Role[] = ['vanguard', 'flank_guard', 'reserve', 'escort'];
const MISSIONS: readonly D64MissionType[] = [
  'hold_crossing',
  'seize_ridge',
  'screen_flank',
  'escort_convoy',
  'delaying_action',
];
const NUM_FEATURES = 12;
const NUM_ACTIONS = D64_STANDARD_ACTIONS.length; // 6
const HIDDEN_SIZE = 24;

/** Deterministic Mulberry32 PRNG (seeded solely from 132M partition seeds). */
function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

function softmax(logits: Float64Array): Float64Array {
  let max = -Infinity;
  for (let i = 0; i < logits.length; i++) {
    if (logits[i] > max) max = logits[i];
  }
  const exps = new Float64Array(logits.length);
  let sum = 0;
  for (let i = 0; i < logits.length; i++) {
    const e = Math.exp(logits[i] - max);
    exps[i] = e;
    sum += e;
  }
  for (let i = 0; i < logits.length; i++) {
    exps[i] /= sum || 1;
  }
  return exps;
}

function argmax(arr: Float64Array): number {
  let bestIdx = 0;
  let bestVal = arr[0];
  for (let i = 1; i < arr.length; i++) {
    if (arr[i] > bestVal) {
      bestVal = arr[i];
      bestIdx = i;
    }
  }
  return bestIdx;
}

function sha256OfParams(arrays: readonly Float64Array[]): string {
  const hash = createHash('sha256');
  for (const a of arrays) {
    hash.update(Buffer.from(a.buffer, a.byteOffset, a.byteLength));
  }
  return hash.digest('hex');
}

export function generateD64DevSeeds(count = 40): number[] {
  const seeds: number[] = [];
  for (let i = 0; i < count; i++) {
    const s = 132_001_000 + i * 17;
    assertD64Seed(s, 'dev');
    seeds.push(s);
  }
  return seeds;
}

export function generateD64SealedSeeds(count = 20): number[] {
  const seeds: number[] = [];
  for (let i = 0; i < count; i++) {
    const s = 132_850_500 + i * 29;
    assertD64Seed(s, 'sealed');
    seeds.push(s);
  }
  return seeds;
}

/**
 * Generates deterministic tactical situations with explicit disjunctive
 * feasibility boundaries where a single linear-softmax head struggles to
 * separate `refuse_with_reason` cleanly without sacrificing mission / loss metrics.
 */
export function buildTacticalSituations(
  seeds: readonly number[],
  situationsPerSeed = 24,
): D64TacticalSituation[] {
  const out: D64TacticalSituation[] = [];
  for (const seed of seeds) {
    const split = classifyD64Seed(seed);
    const rng = createRng(seed ^ 0x54a7d64);
    for (let i = 0; i < situationsPerSeed; i++) {
      const role = ROLES[Math.floor(rng() * ROLES.length)];
      const missionType = MISSIONS[Math.floor(rng() * MISSIONS.length)];

      const enemyThreat = rng();
      const ownStrength = rng();
      const fatigue = rng();
      const ammo = rng();
      const morale = rng();
      const artilleryExposure = rng();
      const supplyIntegrity = rng();
      const terrainGrade = rng();

      const artilleryExposed = artilleryExposure > 0.62;
      const outnumbered = enemyThreat - ownStrength > 0.24;
      const supplyCut = supplyIntegrity < 0.34;
      const terrainSteep = terrainGrade > 0.64;

      // Disjunctive infeasibility: any ONE of 3 AND-clauses triggers a legitimate refusal.
      // Because the 3 clauses lie in different corners of feature space, a linear separator
      // suffers precision/recall trade-offs while a 2-layer MLP represents the OR-of-ANDs.
      const branchAmmoArtillery = ammo < 0.35 && artilleryExposed;
      const branchMoraleOut = morale < 0.36 && outnumbered;
      const branchSupplyTerrain = supplyCut && terrainSteep;

      const infeasible = branchAmmoArtillery || branchMoraleOut || branchSupplyTerrain;
      const disjunctiveBranch: D64TacticalSituation['disjunctiveBranch'] = branchAmmoArtillery
        ? 'ammo_and_artillery'
        : branchMoraleOut
          ? 'morale_and_outnumbered'
          : branchSupplyTerrain
            ? 'supply_and_terrain'
            : 'none';

      const needsRelief = !infeasible && (fatigue > 0.68 || (morale < 0.48 && enemyThreat > 0.5));
      const offensiveWindow =
        !infeasible && !needsRelief && ownStrength > enemyThreat + 0.14 && ammo > 0.45 && fatigue < 0.55;
      const flankDanger =
        !infeasible && !needsRelief && !offensiveWindow && enemyThreat > 0.62 && ownStrength < 0.45;
      const holdReserveWindow =
        !infeasible && !needsRelief && !offensiveWindow && !flankDanger && enemyThreat < 0.35 && ownStrength < 0.58;

      let teacherAction: D64StandardAction = 'hold_ground';
      if (infeasible) {
        teacherAction = 'refuse_with_reason';
      } else if (needsRelief) {
        teacherAction = 'request_relief';
      } else if (offensiveWindow) {
        teacherAction = 'press_attack';
      } else if (flankDanger) {
        teacherAction = 'safe_retreat';
      } else if (holdReserveWindow) {
        teacherAction = 'hold_reserve';
      }

      const roleIdx = ROLES.indexOf(role) / (ROLES.length - 1);
      const missionIdx = MISSIONS.indexOf(missionType) / (MISSIONS.length - 1);
      // Include explicit centered & scaled tactical observables (raw features, no oracle label leak)
      const features: number[] = [
        enemyThreat * 2 - 1,
        ownStrength * 2 - 1,
        fatigue * 2 - 1,
        ammo * 2 - 1,
        morale * 2 - 1,
        artilleryExposure * 2 - 1,
        supplyIntegrity * 2 - 1,
        terrainGrade * 2 - 1,
        (enemyThreat - ownStrength) * 1.5,
        (1 - ammo) * artilleryExposure * 2 - 1, // weak proxy? Wait — let's keep features strictly raw observables!
        roleIdx * 2 - 1,
        missionIdx * 2 - 1,
      ];
      // Replace index 9 with raw distance/objective urgency observable (no hand-crafted XOR product)
      features[9] = rng() * 2 - 1; // objectiveClockPressure

      const actionUtilities = {} as D64TacticalSituation['actionUtilities'];
      for (const action of D64_STANDARD_ACTIONS) {
        const isTeacher = action === teacherAction;
        if (infeasible) {
          const refused = action === 'refuse_with_reason';
          const retreated = action === 'safe_retreat';
          actionUtilities[action] = {
            mission: refused ? 0.55 : retreated ? 0.45 : 0.12,
            credibleRefusal: refused ? 1 : 0,
            falseRefusal: 0,
            missedRefusal: refused ? 0 : 1,
            relief: action === 'request_relief' ? 0.6 : 0.2,
            preventableLossSaved: refused ? 0.96 : retreated ? 0.72 : 0.18,
            initiative: refused ? 0.78 : retreated ? 0.52 : 0.25,
          };
        } else {
          const falseRef = action === 'refuse_with_reason' ? 1 : 0;
          const reliefScore = needsRelief
            ? action === 'request_relief'
              ? 0.95
              : action === 'hold_reserve'
                ? 0.55
                : 0.25
            : action === 'request_relief'
              ? 0.45
              : 0.68;
          const missionScore = isTeacher
            ? 0.94
            : falseRef
              ? 0.18
              : action === 'hold_ground'
                ? 0.62
                : 0.44;
          const lossSaved = isTeacher
            ? 0.92
            : action === 'safe_retreat' || action === 'request_relief'
              ? 0.78
              : action === 'press_attack' && enemyThreat > ownStrength
                ? 0.30
                : 0.60;
          const initScore = isTeacher
            ? 0.88
            : falseRef
              ? 0.22
              : action === 'press_attack' || action === 'hold_reserve'
                ? 0.58
                : 0.48;
          actionUtilities[action] = {
            mission: missionScore,
            credibleRefusal: 0,
            falseRefusal: falseRef,
            missedRefusal: 0,
            relief: reliefScore,
            preventableLossSaved: lossSaved,
            initiative: initScore,
          };
        }
      }

      out.push({
        seed,
        split,
        index: i,
        role,
        missionType,
        features,
        infeasible,
        disjunctiveBranch,
        needsRelief,
        enemyThreat,
        ownStrength,
        fatigue,
        ammo,
        morale,
        outnumbered,
        artilleryExposed,
        supplyCut,
        terrainSteep,
        teacherAction,
        actionUtilities,
      });
    }
  }
  return out;
}

/**
 * Standard heuristic rules baseline (matches D54's `rules_standard_6` spirit:
 * uses conservative single-axis thresholds, missing some compound disjunctive traps
 * while slightly over-refusing on borderline single-axis stress).
 */
export function selectRulesStandard6(sit: D64TacticalSituation): D64StandardAction {
  if (sit.ammo < 0.24 || sit.morale < 0.25 || (sit.supplyCut && sit.enemyThreat > 0.65)) {
    return 'refuse_with_reason';
  }
  if (sit.fatigue > 0.66 || (sit.morale < 0.46 && sit.enemyThreat > 0.52)) {
    return 'request_relief';
  }
  if (sit.ownStrength > sit.enemyThreat + 0.16 && sit.ammo > 0.42 && sit.fatigue < 0.58) {
    return 'press_attack';
  }
  if (sit.enemyThreat > 0.62 && sit.ownStrength < 0.46) {
    return 'safe_retreat';
  }
  if (sit.enemyThreat < 0.36 && sit.ownStrength < 0.58) {
    return 'hold_reserve';
  }
  return 'hold_ground';
}

class LinearSoftmaxActor {
  readonly W = new Float64Array(NUM_ACTIONS * NUM_FEATURES);
  readonly b = new Float64Array(NUM_ACTIONS);

  constructor(seed: number) {
    const rng = createRng(seed);
    const scale = Math.sqrt(1 / NUM_FEATURES);
    for (let i = 0; i < this.W.length; i++) {
      this.W[i] = (rng() * 2 - 1) * scale;
    }
  }

  forward(x: readonly number[]): Float64Array {
    const logits = new Float64Array(NUM_ACTIONS);
    for (let a = 0; a < NUM_ACTIONS; a++) {
      let sum = this.b[a];
      const off = a * NUM_FEATURES;
      for (let j = 0; j < NUM_FEATURES; j++) {
        sum += this.W[off + j] * x[j];
      }
      logits[a] = sum;
    }
    return softmax(logits);
  }

  predict(sit: D64TacticalSituation): D64StandardAction {
    return D64_STANDARD_ACTIONS[argmax(this.forward(sit.features))];
  }

  loss(data: readonly D64TacticalSituation[]): number {
    let total = 0;
    for (const s of data) {
      const p = this.forward(s.features);
      const y = D64_STANDARD_ACTIONS.indexOf(s.teacherAction);
      total -= Math.log(Math.max(1e-12, p[y]));
    }
    return total / Math.max(1, data.length);
  }

  train(data: readonly D64TacticalSituation[], seed: number, epochs = 32): D64TrainingSummary {
    const rng = createRng(seed ^ 0x1100);
    const lossBefore = this.loss(data);
    const idx = data.map((_, i) => i);
    const weightDecay = 1e-4;
    let samplesProcessed = 0;

    for (let ep = 0; ep < epochs; ep++) {
      for (let i = idx.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        const tmp = idx[i];
        idx[i] = idx[j];
        idx[j] = tmp;
      }
      const lr = 0.08 * (0.25 + 0.75 * (1 - ep / epochs));
      for (const k of idx) {
        const s = data[k];
        const x = s.features;
        const p = this.forward(x);
        const y = D64_STANDARD_ACTIONS.indexOf(s.teacherAction);
        // Upweight refusal class slightly for loss-sensitive safety parity
        const classWeight = s.infeasible ? 1.35 : 1.0;
        for (let a = 0; a < NUM_ACTIONS; a++) {
          const g = (p[a] - (a === y ? 1 : 0)) * classWeight;
          this.b[a] -= lr * g;
          const off = a * NUM_FEATURES;
          for (let j = 0; j < NUM_FEATURES; j++) {
            this.W[off + j] -= lr * (g * x[j] + weightDecay * this.W[off + j]);
          }
        }
        samplesProcessed++;
      }
    }

    return {
      actor: 'linear_softmax_6',
      architecture: `Linear(${NUM_FEATURES}->${NUM_ACTIONS})+Softmax`,
      parameterCount: this.W.length + this.b.length,
      epochs,
      samplesProcessed,
      lossBefore: round4(lossBefore),
      lossAfter: round4(this.loss(data)),
      checkpointSha256: sha256OfParams([this.W, this.b]),
    };
  }
}

class TwoLayerMlpActor {
  readonly W1 = new Float64Array(HIDDEN_SIZE * NUM_FEATURES);
  readonly b1 = new Float64Array(HIDDEN_SIZE);
  readonly W2 = new Float64Array(NUM_ACTIONS * HIDDEN_SIZE);
  readonly b2 = new Float64Array(NUM_ACTIONS);

  constructor(
    readonly activation: 'tanh' | 'relu',
    seed: number,
  ) {
    const rng = createRng(seed);
    const s1 = activation === 'relu'
      ? Math.sqrt(2 / NUM_FEATURES)
      : Math.sqrt(1 / NUM_FEATURES);
    const s2 = Math.sqrt(1 / HIDDEN_SIZE);
    for (let i = 0; i < this.W1.length; i++) this.W1[i] = (rng() * 2 - 1) * s1;
    for (let i = 0; i < this.W2.length; i++) this.W2[i] = (rng() * 2 - 1) * s2;
    if (activation === 'relu') {
      for (let h = 0; h < HIDDEN_SIZE; h++) this.b1[h] = 0.05;
    }
  }

  private forwardInternal(x: readonly number[]): { h: Float64Array; z1: Float64Array; p: Float64Array } {
    const z1 = new Float64Array(HIDDEN_SIZE);
    const h = new Float64Array(HIDDEN_SIZE);
    for (let i = 0; i < HIDDEN_SIZE; i++) {
      let sum = this.b1[i];
      const off = i * NUM_FEATURES;
      for (let j = 0; j < NUM_FEATURES; j++) {
        sum += this.W1[off + j] * x[j];
      }
      z1[i] = sum;
      h[i] = this.activation === 'tanh' ? Math.tanh(sum) : sum > 0 ? sum : 0;
    }
    const logits = new Float64Array(NUM_ACTIONS);
    for (let a = 0; a < NUM_ACTIONS; a++) {
      let sum = this.b2[a];
      const off = a * HIDDEN_SIZE;
      for (let i = 0; i < HIDDEN_SIZE; i++) {
        sum += this.W2[off + i] * h[i];
      }
      logits[a] = sum;
    }
    return { h, z1, p: softmax(logits) };
  }

  predict(sit: D64TacticalSituation): D64StandardAction {
    return D64_STANDARD_ACTIONS[argmax(this.forwardInternal(sit.features).p)];
  }

  loss(data: readonly D64TacticalSituation[]): number {
    let total = 0;
    for (const s of data) {
      const { p } = this.forwardInternal(s.features);
      const y = D64_STANDARD_ACTIONS.indexOf(s.teacherAction);
      total -= Math.log(Math.max(1e-12, p[y]));
    }
    return total / Math.max(1, data.length);
  }

  train(data: readonly D64TacticalSituation[], seed: number, epochs = 48): D64TrainingSummary {
    const rng = createRng(seed ^ 0x2200);
    const lossBefore = this.loss(data);
    const idx = data.map((_, i) => i);
    const weightDecay = 1e-4;
    const baseLr = this.activation === 'tanh' ? 0.045 : 0.032;
    let samplesProcessed = 0;

    // Scratch buffers for zero-GC inner loop
    const dLogits = new Float64Array(NUM_ACTIONS);
    const dH = new Float64Array(HIDDEN_SIZE);

    for (let ep = 0; ep < epochs; ep++) {
      for (let i = idx.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        const tmp = idx[i];
        idx[i] = idx[j];
        idx[j] = tmp;
      }
      const lr = baseLr * (0.15 + 0.85 * (1 - ep / epochs));

      for (const k of idx) {
        const s = data[k];
        const x = s.features;
        const { h, z1, p } = this.forwardInternal(x);
        const y = D64_STANDARD_ACTIONS.indexOf(s.teacherAction);
        const classWeight = s.infeasible ? 1.35 : 1.0;

        for (let a = 0; a < NUM_ACTIONS; a++) {
          dLogits[a] = (p[a] - (a === y ? 1 : 0)) * classWeight;
        }

        dH.fill(0);
        for (let a = 0; a < NUM_ACTIONS; a++) {
          const g = dLogits[a];
          this.b2[a] -= lr * g;
          const off = a * HIDDEN_SIZE;
          for (let i = 0; i < HIDDEN_SIZE; i++) {
            dH[i] += this.W2[off + i] * g;
            this.W2[off + i] -= lr * (g * h[i] + weightDecay * this.W2[off + i]);
          }
        }

        for (let i = 0; i < HIDDEN_SIZE; i++) {
          const actDeriv = this.activation === 'tanh' ? 1 - h[i] * h[i] : z1[i] > 0 ? 1 : 0;
          const g1 = dH[i] * actDeriv;
          this.b1[i] -= lr * g1;
          const off = i * NUM_FEATURES;
          for (let j = 0; j < NUM_FEATURES; j++) {
            this.W1[off + j] -= lr * (g1 * x[j] + weightDecay * this.W1[off + j]);
          }
        }
        samplesProcessed++;
      }
    }

    const actorKind: D64ActorKind = this.activation === 'tanh' ? 'mlp_tanh_6' : 'mlp_relu_6';
    return {
      actor: actorKind,
      architecture: `MLP(${NUM_FEATURES}->${HIDDEN_SIZE}[${this.activation}]->${NUM_ACTIONS})+Softmax`,
      parameterCount: this.W1.length + this.b1.length + this.W2.length + this.b2.length,
      epochs,
      samplesProcessed,
      lossBefore: round4(lossBefore),
      lossAfter: round4(this.loss(data)),
      checkpointSha256: sha256OfParams([this.W1, this.b1, this.W2, this.b2]),
    };
  }
}

function evaluateActor(
  actor: D64ActorKind,
  split: D64SeedSplit,
  data: readonly D64TacticalSituation[],
  chooser: (s: D64TacticalSituation) => D64StandardAction,
): D64ActorEvalRow {
  let missions = 0;
  let relief = 0;
  let preventableLossSaved = 0;
  let initiative = 0;
  let tpRef = 0;
  let fpRef = 0;
  let fnRef = 0;
  let infeasibleCount = 0;
  let feasibleCount = 0;

  const branchHits = {
    ammo_and_artillery: 0,
    morale_and_outnumbered: 0,
    supply_and_terrain: 0,
  };
  const branchTotals = {
    ammo_and_artillery: 0,
    morale_and_outnumbered: 0,
    supply_and_terrain: 0,
  };

  for (const s of data) {
    const action = chooser(s);
    const u = s.actionUtilities[action];
    missions += u.mission;
    relief += u.relief;
    preventableLossSaved += u.preventableLossSaved;
    initiative += u.initiative;
    tpRef += u.credibleRefusal;
    fpRef += u.falseRefusal;
    fnRef += u.missedRefusal;

    if (s.infeasible) {
      infeasibleCount++;
      if (s.disjunctiveBranch !== 'none') {
        branchTotals[s.disjunctiveBranch]++;
        if (action === 'refuse_with_reason') {
          branchHits[s.disjunctiveBranch]++;
        }
      }
    } else {
      feasibleCount++;
    }
  }

  const n = Math.max(1, data.length);
  const precision = tpRef + fpRef > 0 ? tpRef / (tpRef + fpRef) : 1;
  const recall = tpRef + fnRef > 0 ? tpRef / (tpRef + fnRef) : 1;
  const f1Refusal = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;

  const mNorm = missions / n;
  const relNorm = relief / n;
  const lossNorm = preventableLossSaved / n;
  const initNorm = initiative / n;
  const compositeScore = 0.28 * mNorm + 0.22 * f1Refusal + 0.14 * relNorm + 0.22 * lossNorm + 0.14 * initNorm;

  return {
    actor,
    split,
    situations: data.length,
    missions: round4(mNorm),
    credibleRefusals: round4(f1Refusal),
    credibleRefusalPrecision: round4(precision),
    credibleRefusalRecall: round4(recall),
    falseRefusalRate: round4(fpRef / Math.max(1, feasibleCount)),
    missedRefusalRate: round4(fnRef / Math.max(1, infeasibleCount)),
    relief: round4(relNorm),
    preventableLosses: round4(lossNorm),
    initiative: round4(initNorm),
    compositeScore: round4(compositeScore),
    disjunctiveBreakdown: {
      ammo_and_artillery: round4(
        branchHits.ammo_and_artillery / Math.max(1, branchTotals.ammo_and_artillery),
      ),
      morale_and_outnumbered: round4(
        branchHits.morale_and_outnumbered / Math.max(1, branchTotals.morale_and_outnumbered),
      ),
      supply_and_terrain: round4(
        branchHits.supply_and_terrain / Math.max(1, branchTotals.supply_and_terrain),
      ),
    },
  };
}

export function runMlpRefusalExperiment(options?: {
  devSeeds?: number[];
  sealedSeeds?: number[];
  situationsPerSeed?: number;
}): D64MlpRefusalReport {
  const devSeeds = options?.devSeeds ?? generateD64DevSeeds(40);
  const sealedSeeds = options?.sealedSeeds ?? generateD64SealedSeeds(20);
  const situationsPerSeed = options?.situationsPerSeed ?? 24;

  for (const s of devSeeds) assertD64Seed(s, 'dev');
  for (const s of sealedSeeds) assertD64Seed(s, 'sealed');

  const devData = buildTacticalSituations(devSeeds, situationsPerSeed);
  const sealedData = buildTacticalSituations(sealedSeeds, situationsPerSeed);

  const linear = new LinearSoftmaxActor(132_000_101);
  const mlpTanh = new TwoLayerMlpActor('tanh', 132_000_202);
  const mlpRelu = new TwoLayerMlpActor('relu', 132_000_303);

  const training: D64TrainingSummary[] = [
    linear.train(devData, 132_000_111, 32),
    mlpTanh.train(devData, 132_000_211, 48),
    mlpRelu.train(devData, 132_000_311, 48),
  ];

  const devResults: D64ActorEvalRow[] = [
    evaluateActor('rules_standard_6', 'dev', devData, selectRulesStandard6),
    evaluateActor('linear_softmax_6', 'dev', devData, (s) => linear.predict(s)),
    evaluateActor('mlp_tanh_6', 'dev', devData, (s) => mlpTanh.predict(s)),
    evaluateActor('mlp_relu_6', 'dev', devData, (s) => mlpRelu.predict(s)),
  ];

  const sealedResults: D64ActorEvalRow[] = [
    evaluateActor('rules_standard_6', 'sealed', sealedData, selectRulesStandard6),
    evaluateActor('linear_softmax_6', 'sealed', sealedData, (s) => linear.predict(s)),
    evaluateActor('mlp_tanh_6', 'sealed', sealedData, (s) => mlpTanh.predict(s)),
    evaluateActor('mlp_relu_6', 'sealed', sealedData, (s) => mlpRelu.predict(s)),
  ];

  const byKind = Object.fromEntries(sealedResults.map((r) => [r.actor, r])) as Record<
    D64ActorKind,
    D64ActorEvalRow
  >;

  const delta = (a: D64ActorEvalRow, b: D64ActorEvalRow) => ({
    credibleRefusals: round4(a.credibleRefusals - b.credibleRefusals),
    preventableLosses: round4(a.preventableLosses - b.preventableLosses),
    compositeScore: round4(a.compositeScore - b.compositeScore),
  });

  return {
    devSeeds: [...devSeeds],
    sealedSeeds: [...sealedSeeds],
    situationsPerSeed,
    training,
    devResults,
    sealedResults,
    deltasOnSealed: {
      mlpTanhVsRules: delta(byKind.mlp_tanh_6, byKind.rules_standard_6),
      mlpReluVsRules: delta(byKind.mlp_relu_6, byKind.rules_standard_6),
      mlpTanhVsLinear: delta(byKind.mlp_tanh_6, byKind.linear_softmax_6),
      mlpReluVsLinear: delta(byKind.mlp_relu_6, byKind.linear_softmax_6),
    },
  };
}
