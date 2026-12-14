import { digestState } from './digest.js';
import {
  FORMATION_TEMPLATES,
  validateScenario,
  UNIT_BY_NUMERIC_ID,
  UNIT_CATALOG,
  type ArmyId,
  type ScenarioV1,
  type SimulationAssumptions,
} from '@battlelab/scenario-schema';
import { BattlefieldTerrain, SurfaceType } from '@battlelab/terrain';
import { placementSlots, resolveDeployment, SpawnRoll, type Deployment } from './deployment.js';
import { copyOrders, nextOrder, type OrderHistory } from './command.js';
import { normalizeAngle, stepAngleToward } from './formationMath.js';
import { SeededRng } from './rng.js';
import { SpatialGrid } from './spatialGrid.js';
import {
  AnimClipId,
  FIXED_DT,
  LifecycleState,
  MAX_PROJECTILES,
  ProjectileKind,
  packIdentity,
  unpackArmyId,
  unpackFormationIdx,
  unpackLifecycle,
  unpackUnitNumericId,
  withLifecycle,
  type AgentInspection,
  type ArmySummary,
  type BattleEvent,
  type FormationRuntimeState,
  type MoraleBand,
  type PopulationCounts,
  type SimSnapshot,
} from './types.js';

export const GRAVITY = 9.81;
const CORR_GAIN = 0.15; // < 1/6 prevents 6-neighbor hexagonal packing oscillation (inspired by FLANKS)
const INFANTRY_TURN_RATE = Math.PI; // rad/s
const CAVALRY_TURN_RATE = 2.25; // rad/s
const DEATH_DURATION = 0.85; // seconds for non-graphic fall animation
// Mean planted-foot displacement per full march cycle across the two baked rigs.
// This only advances the animation clock. Movement is owned by the simulation.
export const FOOT_STRIDE_METRES = 1.65;
const SNAPSHOT_INTERVAL_TICKS = 40; // every 2.0 seconds of sim time
export const DEFAULT_HISTORY_BYTES = 32 * 1024 * 1024;

export class BattleSimulation {
  readonly scenario: ScenarioV1;
  readonly terrain: BattlefieldTerrain;
  readonly deployment: Deployment;
  orders: OrderHistory = [[], []];
  readonly grid: SpatialGrid;
  readonly rng: SeededRng;
  readonly agentCount: number;
  readonly formations: FormationRuntimeState[] = [];
  readonly assumptions: SimulationAssumptions;

  // --- Tier 1: WGSL-aligned 16-byte (vec4f) Hot Kinematics ---
  readonly kinematicsA: Float32Array; // [posX, posZ, velX, velZ]
  readonly kinematicsB: Float32Array; // [posY, yaw, radius, maxSpeed]
  readonly prevPose: Float32Array; // [prevX, prevZ, prevYaw, pad]

  // --- Tier 2: Tactical Steering & Bit-Packed Identity ---
  readonly steeringMeta: Float32Array; // [goalX, goalZ, desiredSpeed, stateFlags]
  readonly identityPacked: Uint32Array; // packed army/unit/formation/variant/lifecycle

  // --- Tier 3: Combat, Fatigue & AI ---
  readonly hp: Float32Array;
  readonly maxHp: Float32Array;
  readonly stamina: Float32Array;
  readonly attackCooldown: Float32Array;
  readonly chargeTimer: Float32Array;
  readonly deathTimer: Float32Array;
  readonly targetId: Int32Array;
  readonly slotIndex: Int32Array;
  readonly ammo: Uint16Array;
  readonly agentKills: Uint16Array;

  // --- Tier 4: Clock-Based GPU Animation State (V2 VAT / V3 Storage Ready) ---
  readonly animLive: Float32Array; // [clipId, phase, rate, deathProgress]

  // --- SoA Ballistic Projectile Pool ---
  projCount = 0;
  readonly projPos = new Float32Array(MAX_PROJECTILES * 3); // x, y, z
  readonly projPrev = new Float32Array(MAX_PROJECTILES * 3); // prevX, prevY, prevZ
  readonly projVel = new Float32Array(MAX_PROJECTILES * 3); // vx, vy, vz
  readonly projMeta = new Float32Array(MAX_PROJECTILES * 4); // age, maxAge, damage, splashRadius
  readonly projFlags = new Uint32Array(MAX_PROJECTILES); // bits 0..1 army, 2..3 kind, 4..15 wallDmg, 16..27 formIdx, 28..31 pierce

  tick = 0;
  time = 0;
  winnerArmyId = -1; // -1 running, 0 or 1 winner, 2 draw
  readonly recentEvents: BattleEvent[] = [];
  readonly snapshots: SimSnapshot[] = [];

  private formationScratchCentroidX: Float64Array;
  private formationScratchCentroidZ: Float64Array;
  private formationScratchAlive: Int32Array;
  private formationScratchRouting: Int32Array;
  private formationScratchEngaged: Int32Array;
  private formationScratchStamina: Float64Array;
  private formationScratchSlotErr: Float64Array;

  private readonly checkpointBytes: number[] = [];
  private retainedBytes = 0;
  private latestTick = 0;

  constructor(scenario: ScenarioV1, private readonly recordHistory = true, readonly historyBudget = DEFAULT_HISTORY_BYTES) {
    const result = validateScenario(scenario);
    if (!result.ok || !result.value) throw new RangeError(result.errors.join(', '));
    this.scenario = result.value;
    this.assumptions = { ...this.scenario.assumptions };
    this.terrain = new BattlefieldTerrain(this.scenario.terrain);
    this.rng = new SeededRng(this.scenario.seed);
    this.deployment = resolveDeployment(this.scenario, this.terrain);

    let total = 0;
    for (const f of this.scenario.formations) {
      total += f.count;
    }
    this.agentCount = total;
    this.grid = new SpatialGrid(this.terrain.width, this.terrain.depth, Math.max(1, total), 3.0);

    this.kinematicsA = new Float32Array(total * 4);
    this.kinematicsB = new Float32Array(total * 4);
    this.prevPose = new Float32Array(total * 4);
    this.steeringMeta = new Float32Array(total * 4);
    this.identityPacked = new Uint32Array(total);
    this.animLive = new Float32Array(total * 4);

    this.hp = new Float32Array(total);
    this.maxHp = new Float32Array(total);
    this.stamina = new Float32Array(total);
    this.attackCooldown = new Float32Array(total);
    this.chargeTimer = new Float32Array(total);
    this.deathTimer = new Float32Array(total);
    this.targetId = new Int32Array(total);
    this.slotIndex = new Int32Array(total);
    this.ammo = new Uint16Array(total);
    this.agentKills = new Uint16Array(total);
    this.targetId.fill(-1);

    const fCount = this.scenario.formations.length;
    this.formationScratchCentroidX = new Float64Array(fCount);
    this.formationScratchCentroidZ = new Float64Array(fCount);
    this.formationScratchAlive = new Int32Array(fCount);
    this.formationScratchRouting = new Int32Array(fCount);
    this.formationScratchEngaged = new Int32Array(fCount);
    this.formationScratchStamina = new Float64Array(fCount);
    this.formationScratchSlotErr = new Float64Array(fCount);

    this.spawnFormations();
    this.grid.rebuild(this.kinematicsA, this.identityPacked, this.agentCount);

    if (recordHistory) this.checkpoint();
  }

  private spawnFormations(): void {
    let cursor = 0;
    const roll = new SpawnRoll();
    for (let fIdx = 0; fIdx < this.deployment.formations.length; fIdx++) {
      const fp = this.deployment.formations[fIdx];
      const def = UNIT_CATALOG[fp.unitType];
      const layout = placementSlots(fp);
      const facing = normalizeAngle(fp.facing);
      const sinF = Math.sin(facing);
      const cosF = Math.cos(facing);

      const form: FormationRuntimeState = {
        index: fIdx,
        id: fp.id,
        name: fp.name,
        armyId: fp.armyId,
        unitType: fp.unitType,
        unitNumericId: def.numericId,
        shape: fp.shape,
        stance: fp.stance,
        startAgentIdx: cursor,
        initialCount: fp.count,
        aliveCount: fp.count,
        routingCount: 0,
        engagedCount: 0,
        kills: 0,
        deaths: 0,
        anchorX: fp.x,
        anchorZ: fp.z,
        centroidX: fp.x,
        centroidZ: fp.z,
        facing,
        targetFacing: facing,
        width: layout.width,
        depth: layout.depth,
        cols: layout.cols,
        colsEff: layout.cols,
        cohesion: 1.0,
        avgStamina: 1.0,
        morale: def.baseMorale,
        moraleBand: def.baseMorale >= 12 ? 'eager' : 'steady',
        isRouting: false,
        isShattered: false,
        routLockTimer: 0,
        flankedFactor: 0,
        recentKillsEma: 0,
        recentDeathsEma: 0,
        targetFormationIdx: -1,
        flankPhase: 0,
        lastCloseRanksTick: 0,
        slotLocalX: layout.localX,
        slotLocalZ: layout.localZ,
      };
      this.formations.push(form);

      for (let s = 0; s < fp.count; s++) {
        const i = cursor++;
        const lx = layout.localX[s];
        const lz = layout.localZ[s];
        // Rotate local (+X right, +Z forward) into world coordinates
        roll.next(this.rng, def.attackCooldown);
        const wx = fp.x + lx * cosF + lz * sinF + roll.dx;
        const wz = fp.z - lx * sinF + lz * cosF + roll.dz;
        const resolved = this.terrain.resolveObstacles(wx, wz, def.radius, fp.z);
        const wy = this.terrain.getHeight(resolved.x, resolved.z);

        const i4 = i * 4;
        this.kinematicsA[i4] = resolved.x;
        this.kinematicsA[i4 + 1] = resolved.z;
        this.kinematicsA[i4 + 2] = 0;
        this.kinematicsA[i4 + 3] = 0;

        this.kinematicsB[i4] = wy;
        this.kinematicsB[i4 + 1] = facing;
        this.kinematicsB[i4 + 2] = def.radius;
        this.kinematicsB[i4 + 3] = def.speed;

        this.prevPose[i4] = resolved.x;
        this.prevPose[i4 + 1] = resolved.z;
        this.prevPose[i4 + 2] = facing;
        this.prevPose[i4 + 3] = 0;

        this.steeringMeta[i4] = resolved.x;
        this.steeringMeta[i4 + 1] = resolved.z;
        this.steeringMeta[i4 + 2] = 0;
        this.steeringMeta[i4 + 3] = 0;

        const variant = roll.variant;
        this.identityPacked[i] = packIdentity(
          fp.armyId,
          def.numericId,
          fIdx,
          variant,
          LifecycleState.ALIVE,
        );

        const hpVariance = roll.hp;
        this.hp[i] = def.maxHp * hpVariance;
        this.maxHp[i] = def.maxHp * hpVariance;
        this.stamina[i] = roll.stamina;
        this.attackCooldown[i] = roll.cooldown;
        this.chargeTimer[i] = 0;
        this.deathTimer[i] = 0;
        this.slotIndex[i] = s;
        this.ammo[i] = def.ammo;
        this.agentKills[i] = 0;

        this.animLive[i4] = AnimClipId.IDLE;
        this.animLive[i4 + 1] = roll.phase;
        this.animLive[i4 + 2] = 1.0;
        this.animLive[i4 + 3] = 0;
      }
    }
  }

  get historyStats() {
    const first = this.snapshots[0]?.tick ?? this.tick;
    return { first, last: this.latestTick, bytes: this.retainedBytes, checkpoints: this.snapshots.length,
      seconds: (this.latestTick - first) * FIXED_DT };
  }

  private checkpoint(): void {
    const snap = this.captureSnapshot();
    // Exact typed payload + UTF-8 serialized scalar metadata. JS object overhead varies by VM.
    const metadata: Record<string, unknown> = {};
    let bytes = 0;
    for (const [key, value] of Object.entries(snap)) {
      if (ArrayBuffer.isView(value)) bytes += value.byteLength;
      else metadata[key] = value;
    }
    bytes += new TextEncoder().encode(JSON.stringify(metadata)).byteLength;
    if (bytes > this.historyBudget) throw new RangeError('History budget too small for a checkpoint');
    while (this.retainedBytes + bytes > this.historyBudget) {
      this.retainedBytes -= this.checkpointBytes.shift()!;
      this.snapshots.shift();
    }
    this.snapshots.push(snap);
    this.checkpointBytes.push(bytes);
    this.retainedBytes += bytes;
  }

  /** Review any retained tick without losing the future or replaying one-shot events. */
  seek(tick: number): void {
    const {first, last} = this.historyStats;
    if (!Number.isInteger(tick) || tick < first || tick > last || !this.snapshots.length) {
      throw new RangeError('Tick outside retained history');
    }
    let index = this.snapshots.length - 1;
    while (this.snapshots[index].tick > tick) index--;
    this.restoreSnapshot(this.snapshots[index]);
    while (this.tick < tick) this.step(FIXED_DT, false);
    this.recentEvents.length = 0;
  }

  branchHere(): void {
    while (this.snapshots.length && this.snapshots[this.snapshots.length - 1].tick > this.tick) {
      this.snapshots.pop();
      this.retainedBytes -= this.checkpointBytes.pop()!;
    }
    this.latestTick = this.tick;
    if (this.recordHistory && this.snapshots.at(-1)?.tick !== this.tick) this.checkpoint();
  }

  step(dt = FIXED_DT, recordSnapshots = true): void {
    if (recordSnapshots && this.recordHistory && this.tick < this.latestTick) {
      throw new Error('Reviewing history. Call branchHere before resuming.');
    }
    this.tick++;
    this.time = this.tick * dt;

    // 1. Store previous poses for smooth 60+ FPS interpolation
    for (let i = 0; i < this.agentCount; i++) {
      const i4 = i * 4;
      this.prevPose[i4] = this.kinematicsA[i4];
      this.prevPose[i4 + 1] = this.kinematicsA[i4 + 1];
      this.prevPose[i4 + 2] = this.kinematicsB[i4 + 1];
    }

    // 2. Rebuild O(N) sparse dirty-cell counting-sort spatial grid
    this.grid.rebuild(this.kinematicsA, this.identityPacked, this.agentCount);

    // 3. Formation-level tactical AI, cohesion, 8-sector flank check, morale & rank-closing (4 Hz)
    if (this.tick === 1 || this.tick % 5 === 0) {
      this.updateFormations(dt * 5);
    }

    // 4. Individual agent movement, crowd interaction, stamina, melee & missile firing
    this.updateAgents(dt);

    // 5. Ballistic 3D projectile integration & fortification/agent hits
    this.updateProjectiles(dt);

    // 6. Victory condition evaluation (every 10 ticks)
    if (this.winnerArmyId < 0 && this.tick % 10 === 0) {
      this.checkVictory();
    }

    // 7. Rewind keyframe capture
    this.latestTick = Math.max(this.latestTick, this.tick);
    if (recordSnapshots && this.recordHistory && this.tick % SNAPSHOT_INTERVAL_TICKS === 0) this.checkpoint();
  }

  private updateFormations(stepDt: number): void {
    const fCount = this.formations.length;
    this.formationScratchCentroidX.fill(0);
    this.formationScratchCentroidZ.fill(0);
    this.formationScratchAlive.fill(0);
    this.formationScratchRouting.fill(0);
    this.formationScratchEngaged.fill(0);
    this.formationScratchStamina.fill(0);
    this.formationScratchSlotErr.fill(0);

    // Aggregate per-agent metrics back to formations
    for (let i = 0; i < this.agentCount; i++) {
      const id = this.identityPacked[i];
      const life = unpackLifecycle(id);
      if (life === LifecycleState.DYING || life === LifecycleState.DEAD) continue;
      const fIdx = unpackFormationIdx(id);
      const form = this.formations[fIdx];
      const i4 = i * 4;
      const x = this.kinematicsA[i4];
      const z = this.kinematicsA[i4 + 1];

      this.formationScratchCentroidX[fIdx] += x;
      this.formationScratchCentroidZ[fIdx] += z;
      this.formationScratchAlive[fIdx]++;
      if (life === LifecycleState.ROUTING) this.formationScratchRouting[fIdx]++;
      if (this.targetId[i] >= 0) this.formationScratchEngaged[fIdx]++;
      this.formationScratchStamina[fIdx] += this.stamina[i];

      // Measure slot error for cohesion metric
      const s = this.slotIndex[i];
      const sinF = Math.sin(form.facing);
      const cosF = Math.cos(form.facing);
      const narrow = form.colsEff < form.cols;
      const lx = narrow ? ((s % form.colsEff) - (form.colsEff-1)/2)*form.width/Math.max(1,form.cols-1) : form.slotLocalX[s];
      const lz = narrow ? form.depth/2 - Math.floor(s/form.colsEff)*FORMATION_TEMPLATES[form.shape].spacingZ : form.slotLocalZ[s];
      const slotX = form.anchorX + lx * cosF + lz * sinF;
      const slotZ = form.anchorZ - lx * sinF + lz * cosF;
      this.formationScratchSlotErr[fIdx] += Math.hypot(x - slotX, z - slotZ);
    }

    const emaDecay = Math.exp(-stepDt / 3.0);

    // First pass: update counts, centroids, cohesion, flank ring, and morale
    for (let fIdx = 0; fIdx < fCount; fIdx++) {
      const form = this.formations[fIdx];
      const alive = this.formationScratchAlive[fIdx];
      form.aliveCount = alive;
      form.routingCount = this.formationScratchRouting[fIdx];
      form.engagedCount = this.formationScratchEngaged[fIdx];
      form.recentKillsEma *= emaDecay;
      form.recentDeathsEma *= emaDecay;

      if (alive === 0) {
        form.cohesion = 0;
        form.avgStamina = 0;
        form.morale = -30;
        form.moraleBand = 'shattered';
        form.isRouting = true;
        form.isShattered = true;
        continue;
      }

      form.centroidX = this.formationScratchCentroidX[fIdx] / alive;
      form.centroidZ = this.formationScratchCentroidZ[fIdx] / alive;
      form.avgStamina = this.formationScratchStamina[fIdx] / alive;
      const meanSlotErr = this.formationScratchSlotErr[fIdx] / alive;
      const tpl = FORMATION_TEMPLATES[form.shape];
      form.cohesion = Math.max(0, Math.min(1, 1 - meanSlotErr / (14 * tpl.cohesionBonus)));

      const def = UNIT_CATALOG[form.unitType];
      const enemyArmyId = (form.armyId ^ 1) as ArmyId;

      // 8-sector flank & encirclement probe
      const probeR = Math.max(18, Math.min(46, Math.max(form.width, form.depth) * 0.55 + 10));
      let flanked = this.grid.computeFlankFactor(
        form.centroidX,
        form.centroidZ,
        probeR,
        form.armyId,
        enemyArmyId,
        this.identityPacked,
      );
      // Hollow square resists flanking shocks
      if (form.shape === 'square') flanked *= 0.25;
      form.flankedFactor = flanked;

      // Recomputed morale level (inspired by FLANKS)
      const lossFrac = 1 - alive / Math.max(1, form.initialCount);
      let casualtyPen = 0;
      if (lossFrac >= 0.8) casualtyPen = -12;
      else if (lossFrac >= 0.5) casualtyPen = -8;
      else if (lossFrac >= 0.25) casualtyPen = -4;
      else if (lossFrac >= 0.1) casualtyPen = -2;

      const kr = form.recentKillsEma;
      const dr = form.recentDeathsEma;
      const exSum = kr + dr;
      let exchangeTerm = 0;
      if (exSum > 0.05) {
        const net = (kr - dr) / exSum;
        const intensity = Math.min(1, exSum / Math.max(3, form.initialCount * 0.04));
        exchangeTerm = net >= 0 ? net * intensity * 6 : net * intensity * 9;
      }

      // Contagion & allied support within 65m
      let friendRouters = 0;
      let enemyRouters = 0;
      let steadyFriends = 0;
      for (let oIdx = 0; oIdx < fCount; oIdx++) {
        if (oIdx === fIdx) continue;
        const other = this.formations[oIdx];
        if (other.aliveCount === 0) continue;
        const d = Math.hypot(other.centroidX - form.centroidX, other.centroidZ - form.centroidZ);
        if (d > 68) continue;
        if (other.armyId === form.armyId) {
          if (other.isRouting) {
            const otherDef = UNIT_CATALOG[other.unitType];
            const weight = otherDef.discipline < def.discipline ? 0.55 : 1.0;
            friendRouters += weight;
          } else {
            steadyFriends++;
          }
        } else if (other.isRouting) {
          enemyRouters++;
        }
      }

      const contagionPen = -Math.min(12, friendRouters * 5.5);
      const enemyRoutBoost = Math.min(8, enemyRouters * 4);
      const supportBoost = (Math.min(3, steadyFriends) / 3) * 4 * (1 - flanked);
      const fatiguePen = form.avgStamina < 0.55 ? -(0.55 - form.avgStamina) * 14 : 0;
      const disorderPen = form.engagedCount > 0 && form.cohesion < 0.55 ? -(0.55 - form.cohesion) * 6 : 0;
      const shapeBonus = form.shape === 'shieldwall' || form.shape === 'phalanx' || form.shape === 'square' ? 2 : 0;
      const flankPen = -10 * flanked / Math.max(0.7, def.discipline);

      if (form.routLockTimer > 0) {
        form.routLockTimer = Math.max(0, form.routLockTimer - stepDt);
      }
      const routLockPen = form.routLockTimer > 0 ? -18 * (form.routLockTimer / 12) : 0;

      const shockSum =
        (casualtyPen + flankPen + contagionPen + fatiguePen + disorderPen + (exchangeTerm < 0 ? exchangeTerm : 0)) *
        this.assumptions.moraleImpact;
      const positiveSum = def.baseMorale + supportBoost + enemyRoutBoost + shapeBonus + (exchangeTerm > 0 ? exchangeTerm : 0);

      form.morale = Math.max(-30, Math.min(25, positiveSum + shockSum + routLockPen));

      // Shatter & Rout / Rally transitions
      if (lossFrac >= 0.88) {
        form.isShattered = true;
      }
      if (!form.isRouting && (form.morale <= -11 || form.isShattered)) {
        form.isRouting = true;
        form.routLockTimer = 12.0;
        this.setFormationRouting(form, true);
        this.pushEvent('rout', form.centroidX, form.centroidZ, form.armyId, fIdx, `${form.name} is routing!`);
      } else if (form.isRouting && !form.isShattered && form.routLockTimer <= 0 && form.morale > -6) {
        form.isRouting = false;
        this.setFormationRouting(form, false);
        form.anchorX = form.centroidX;
        form.anchorZ = form.centroidZ;
        this.pushEvent('rally', form.centroidX, form.centroidZ, form.armyId, fIdx, `${form.name} has rallied!`);
      }

      form.moraleBand = this.classifyMorale(form.morale, form.isRouting, form.isShattered);

      // Rank-closing file compaction every 2.0s if casualties opened front-rank gaps
      if (!form.isRouting && this.tick - form.lastCloseRanksTick >= 40 && form.deaths > 0) {
        this.closeFormationRanks(form);
        form.lastCloseRanksTick = this.tick;
      }
    }

    if (this.scenario.commanders && this.tick % 100 === 0 && this.winnerArmyId < 0) {
      const decisions = ([0, 1] as const).map(side =>
        nextOrder(this.scenario, this.formations, this.orders, side, this.tick));
      for (const order of decisions) {
        if (!order) continue;
        const f = this.formations[order.formationIndex];
        f.stance = order.stance;
        f.flankPhase = 0;
        const history = this.orders[f.armyId];
        history.push(order);
        if (history.length > 3) history.shift();
        this.pushEvent('command', f.centroidX, f.centroidZ, f.armyId, f.index,
          f.name + ' · ' + order.stance.replace('_',' ') + '. ' + order.reason);
      }
    }

    // Second pass: formation target selection & anchor marching
    for (let fIdx = 0; fIdx < fCount; fIdx++) {
      const form = this.formations[fIdx];
      if (form.aliveCount === 0 || form.isRouting) continue;

      const def = UNIT_CATALOG[form.unitType];
      const tpl = FORMATION_TEMPLATES[form.shape];
      const targetIdx = this.selectTargetFormation(form);
      form.targetFormationIdx = targetIdx;

      if (targetIdx < 0) continue;
      const target = this.formations[targetIdx];

      // Determine desired anchor target based on stance
      let goalX = target.centroidX;
      let goalZ = target.centroidZ;
      const dxToTarget = target.centroidX - form.anchorX;
      const dzToTarget = target.centroidZ - form.anchorZ;
      const distToTarget = Math.hypot(dxToTarget, dzToTarget);

      if (form.stance === 'bombard' && def.role === 'siege') {
        // Siege onagers stay stationary and face intact fortification or densest enemy block
        const intactForts = this.terrain.getIntactFortifications();
        if (intactForts.length > 0 && form.armyId === 0) {
          const gate = intactForts.find((f) => f.isGate) ?? intactForts[0];
          form.targetFacing = Math.atan2(gate.centerX - form.anchorX, gate.centerZ - form.anchorZ);
        } else {
          form.targetFacing = Math.atan2(dxToTarget, dzToTarget);
        }
        form.facing = stepAngleToward(form.facing, form.targetFacing, 0.7 * stepDt);
        continue;
      }

      if (form.stance === 'hold') {
        // Pivot toward approaching enemy; only nudge anchor slightly if enemy is right in front
        form.targetFacing = Math.atan2(dxToTarget, dzToTarget);
        form.facing = stepAngleToward(form.facing, form.targetFacing, 1.2 * stepDt);
        continue;
      }

      if (form.stance === 'skirmish' && def.role === 'ranged') {
        const idealRange = def.projectileRange * 0.76;
        form.targetFacing = Math.atan2(dxToTarget, dzToTarget);
        form.facing = stepAngleToward(form.facing, form.targetFacing, 1.8 * stepDt);
        if (distToTarget < 28 && distToTarget > 0.1) {
          // Skirmishers pull back from incoming melee
          const awayX = -dxToTarget / distToTarget;
          const awayZ = -dzToTarget / distToTarget;
          const move = def.speed * 0.78 * stepDt;
          const res = this.terrain.resolveObstacles(
            form.anchorX + awayX * move,
            form.anchorZ + awayZ * move,
            4,
            form.anchorZ,
          );
          form.anchorX = res.x;
          form.anchorZ = res.z;
        } else if (distToTarget > idealRange && distToTarget > 0.1) {
          const wp = this.terrain.computeRouteWaypoint(form.anchorX, form.anchorZ, goalX, goalZ);
          form.colsEff = this.corridorColumns(form,wp.width);
          const wx = wp.x - form.anchorX;
          const wz = wp.z - form.anchorZ;
          const wd = Math.hypot(wx, wz);
          if (wd > (Number.isFinite(wp.width) ? .9 : 1)) {
            const move = Math.min(wd, def.speed * 0.85 * stepDt);
            const res = this.terrain.resolveObstacles(
              form.anchorX + (wx / wd) * move,
              form.anchorZ + (wz / wd) * move,
              4,
              form.anchorZ,
            );
            form.anchorX = res.x;
            form.anchorZ = res.z;
          }
        }
        continue;
      }

      // Flanking wings swing wide before wheeling inward onto enemy flanks
      if ((form.stance === 'flank_left' || form.stance === 'flank_right') && form.flankPhase === 0) {
        const sideSign = form.stance === 'flank_left' ? -1 : 1;
        const swingX = target.centroidX + sideSign * Math.min(120, Math.max(55, target.width * 1.45));
        const swingZ = target.centroidZ;
        if (Math.hypot(form.anchorX - swingX, form.anchorZ - swingZ) < 28 || distToTarget < 34) {
          form.flankPhase = 1;
        } else {
          goalX = swingX;
          goalZ = swingZ;
        }
      }

      const wp = this.terrain.computeRouteWaypoint(form.anchorX, form.anchorZ, goalX, goalZ);
      form.colsEff = this.corridorColumns(form,wp.width);
      const wx = wp.x - form.anchorX;
      const wz = wp.z - form.anchorZ;
      const wd = Math.hypot(wx, wz);

      if (wd > (Number.isFinite(wp.width) ? .9 : 1.5)) {
        form.targetFacing = Math.atan2(wx, wz);
        const turnRate = def.role === 'cavalry' ? 1.7 : 1.35;
        form.facing = stepAngleToward(form.facing, form.targetFacing, turnRate * stepDt);

        // Anchor wait-for-stragglers + combat slowdown so formations stay coherent
        const lag = Math.hypot(form.centroidX - form.anchorX, form.centroidZ - form.anchorZ);
        let speedScale = tpl.speedMultiplier * (this.deployment.formations[form.index].tempo ?? 1);
        if (form.stance === 'charge' && distToTarget < 64) speedScale *= 1.32;
        if (lag > 12) speedScale *= 0.32;
        if (form.engagedCount > form.aliveCount * 0.28) speedScale *= 0.35;

        // Forest & river ford slowdown on anchor
        const surf = this.terrain.getSurfaceAt(form.anchorX, form.anchorZ);
        if (surf === SurfaceType.SHALLOW_WATER) speedScale *= 0.6;
        const cover = this.terrain.getForestCover(form.anchorX, form.anchorZ);
        if (cover > 0.2) speedScale *= def.role === 'cavalry' ? 0.65 : 0.85;

        const moveDist = Math.min(wd, def.speed * speedScale * stepDt);
        const nx = form.anchorX + (wx / wd) * moveDist;
        const nz = form.anchorZ + (wz / wd) * moveDist;
        const res = this.terrain.resolveObstacles(nx, nz, 3.0, form.anchorZ);
        form.anchorX = res.x;
        form.anchorZ = res.z;
      }
    }
  }

  private corridorColumns(form:FormationRuntimeState,width:number) {
    const spacing=form.width/Math.max(1,form.cols-1);
    const desired=Math.max(1,Math.min(form.cols,Math.floor(width/spacing)));
    return Math.max(form.colsEff-2,Math.min(form.colsEff+2,desired));
  }

  private selectTargetFormation(form: FormationRuntimeState): number {
    let bestIdx = -1;
    let bestScore = Infinity;
    const def = UNIT_CATALOG[form.unitType];

    for (let j = 0; j < this.formations.length; j++) {
      const other = this.formations[j];
      if (other.armyId === form.armyId || other.aliveCount === 0) continue;
      const d = Math.hypot(other.centroidX - form.centroidX, other.centroidZ - form.centroidZ);
      let score = d;
      if (other.isRouting) score += 160; // Prefer non-routing threats
      if (def.role === 'siege') {
        // Siege prefers large dense non-routing enemy infantry blocks
        score = d * 0.3 - other.aliveCount * 0.45 + (other.isRouting ? 250 : 0);
      } else if (def.role === 'cavalry' && UNIT_CATALOG[other.unitType].role === 'ranged') {
        score -= 35; // Keep the existing ranged role preference across eras.
      }
      if (score < bestScore) {
        bestScore = score;
        bestIdx = j;
      }
    }
    return bestIdx;
  }

  private setFormationRouting(form: FormationRuntimeState, routing: boolean): void {
    const end = form.startAgentIdx + form.initialCount;
    const targetLife = routing ? LifecycleState.ROUTING : LifecycleState.ALIVE;
    for (let i = form.startAgentIdx; i < end; i++) {
      const id = this.identityPacked[i];
      const life = unpackLifecycle(id);
      if (life === LifecycleState.DYING || life === LifecycleState.DEAD) continue;
      this.identityPacked[i] = withLifecycle(id, targetLife);
      if (routing) {
        this.targetId[i] = -1;
      }
    }
  }

  /**
   * File rank-closing (inspired by FLANKS): shifts living rear-rank soldiers forward into vacated
   * front-rank slots so formations preserve a cohesive fighting front as casualties accumulate.
   */
  private closeFormationRanks(form: FormationRuntimeState): void {
    const start = form.startAgentIdx;
    const count = form.initialCount;
    const living: number[] = [];
    for (let k = 0; k < count; k++) {
      const i = start + k;
      const life = unpackLifecycle(this.identityPacked[i]);
      if (life === LifecycleState.ALIVE) {
        living.push(i);
      }
    }
    if (living.length === 0 || living.length === count) return;
    // Assign lowest slot indices (front ranks) to living soldiers sorted by current slot index
    living.sort((a, b) => this.slotIndex[a] - this.slotIndex[b]);
    for (let rankIdx = 0; rankIdx < living.length; rankIdx++) {
      this.slotIndex[living[rankIdx]] = rankIdx;
    }
  }

  private updateAgents(dt: number): void {
    const count = this.agentCount;
    const kinA = this.kinematicsA;
    const kinB = this.kinematicsB;
    const idArr = this.identityPacked;
    const anim = this.animLive;
    const grid = this.grid;
    const cellCount = grid.cellCount;
    const cellStart = grid.cellStart;
    const sortedIdx = grid.sortedIdx;
    const gCols = grid.cols;
    const gRows = grid.rows;
    const invCell = grid.invCellSize;
    const gHalfW = grid.halfW;
    const gHalfD = grid.halfD;

    const assumptions = this.assumptions;
    const cohesionPull = assumptions.cohesionStrength;
    const slopeScale = assumptions.terrainSlopeEffect;
    const fatigueMult = assumptions.fatigueRate;

    let lastFormation = -1, sinF = 0, cosF = 1;
    for (let i = 0; i < count; i++) {
      const id = idArr[i];
      const life = unpackLifecycle(id);
      const i4 = i * 4;

      if (life === LifecycleState.DEAD) continue;

      if (life === LifecycleState.DYING) {
        const t = this.deathTimer[i] + dt;
        this.deathTimer[i] = t;
        const progress = Math.min(1, t / DEATH_DURATION);
        anim[i4] = AnimClipId.FALL;
        anim[i4 + 3] = progress;
        // Dampen residual slide while falling
        kinA[i4 + 2] *= 0.82;
        kinA[i4 + 3] *= 0.82;
        kinA[i4] += kinA[i4 + 2] * dt;
        kinA[i4 + 1] += kinA[i4 + 3] * dt;
        kinB[i4] = this.terrain.getHeight(kinA[i4], kinA[i4 + 1]);
        if (progress >= 1) {
          idArr[i] = withLifecycle(id, LifecycleState.DEAD);
          kinA[i4 + 2] = 0;
          kinA[i4 + 3] = 0;
        }
        continue;
      }

      const armyId = unpackArmyId(id);
      const enemyArmyId = (armyId ^ 1) as ArmyId;
      const unitNum = unpackUnitNumericId(id);
      const def = UNIT_BY_NUMERIC_ID[unitNum];
      const fIdx = unpackFormationIdx(id);
      const form = this.formations[fIdx];
      const tpl = FORMATION_TEMPLATES[form.shape];

      const x = kinA[i4];
      const z = kinA[i4 + 1];
      let vx = kinA[i4 + 2];
      let vz = kinA[i4 + 3];
      let yaw = kinB[i4 + 1];
      const radius = kinB[i4 + 2];

      if (this.attackCooldown[i] > 0) {
        this.attackCooldown[i] = Math.max(0, this.attackCooldown[i] - dt);
      }

      // Compute world slot position
      const s = this.slotIndex[i];
      if (lastFormation !== fIdx) {
        lastFormation = fIdx;
        sinF = Math.sin(form.facing);
        cosF = Math.cos(form.facing);
      }
      const narrow = form.colsEff < form.cols;
      const lx = narrow ? ((s % form.colsEff) - (form.colsEff-1)/2)*form.width/Math.max(1,form.cols-1) : form.slotLocalX[s];
      const lz = narrow ? form.depth/2 - Math.floor(s/form.colsEff)*FORMATION_TEMPLATES[form.shape].spacingZ : form.slotLocalZ[s];
      const slotX = form.anchorX + lx * cosF + lz * sinF;
      const slotZ = form.anchorZ - lx * sinF + lz * cosF;

      let goalX = slotX;
      let goalZ = slotZ;
      let wantSprint = false;
      let engagedInMelee = false;
      let firingMissile = false;

      // 1. Routing behavior: flee away from battlefield center/enemies toward own map edge
      if (life === LifecycleState.ROUTING) {
        const fleeDirZ = armyId === 0 ? 1 : -1;
        goalX = x + (x >= 0 ? 12 : -12);
        goalZ = z + fleeDirZ * 50;
        wantSprint = true;
      } else if (def.role === 'siege') {
        // Siege onager stays anchored and fires boulders
        goalX = x;
        goalZ = z;
        const desiredYaw = form.facing;
        yaw = stepAngleToward(yaw, desiredYaw, 0.7 * dt);
        if (this.attackCooldown[i] <= 0 && this.ammo[i] > 0) {
          if (this.tryFireSiege(i, x, kinB[i4], z, armyId, fIdx, def)) {
            this.attackCooldown[i] = def.attackCooldown * this.rng.range(0.88, 1.15);
            this.ammo[i]--;
            firingMissile = true;
          }
        }
      } else {
        // 2. Target validation & staggered enemy acquisition
        let tgt = this.targetId[i];
        if (tgt >= 0) {
          const tLife = unpackLifecycle(idArr[tgt]);
          if (tLife === LifecycleState.DYING || tLife === LifecycleState.DEAD) {
            tgt = -1;
            this.targetId[i] = -1;
          } else {
            const tdx = kinA[tgt * 4] - x;
            const tdz = kinA[tgt * 4 + 1] - z;
            const leash = (def.role === 'cavalry' ? 28 : 16) / Math.max(0.45, cohesionPull);
            if (tdx * tdx + tdz * tdz > leash * leash) {
              tgt = -1;
              this.targetId[i] = -1;
            }
          }
        }

        if (tgt < 0 && ((i + this.tick) & 3) === 0) {
          const searchR =
            form.stance === 'hold'
              ? 12
              : def.role === 'cavalry'
                ? 24
                : def.role === 'ranged'
                  ? 10
                  : 15;
          tgt = grid.findNearestEnemy(x, z, searchR, enemyArmyId, kinA, idArr);
          this.targetId[i] = tgt;
        }

        // 3. Ranged archery firing (when not locked in close melee)
        if (def.role === 'ranged' && this.ammo[i] > 0 && tgt < 0) {
          if (this.attackCooldown[i] <= 0 && form.targetFormationIdx >= 0) {
            const enemyForm = this.formations[form.targetFormationIdx];
            if (enemyForm && enemyForm.aliveCount > 0) {
              const dForm = Math.hypot(enemyForm.centroidX - x, enemyForm.centroidZ - z);
              const myH = kinB[i4];
              const enemyH = this.terrain.getHeight(enemyForm.centroidX, enemyForm.centroidZ);
              const elevBonus = Math.max(-12, Math.min(28, (myH - enemyH) * 1.4 * slopeScale));
              const maxR = def.projectileRange + elevBonus;
              if (dForm <= maxR && dForm >= def.projectileMinRange) {
                const fired = this.tryFireArrow(i, x, myH, z, armyId, fIdx, enemyForm, def);
                if (fired) {
                  const fatCd = 1 + (1 - this.stamina[i]) * 0.4;
                  this.attackCooldown[i] = def.attackCooldown * fatCd * this.rng.range(0.85, 1.2);
                  this.ammo[i]--;
                  this.stamina[i] = Math.max(0, this.stamina[i] - 0.015 * def.fatigueRate * fatigueMult);
                  firingMissile = true;
                  yaw = stepAngleToward(
                    yaw,
                    Math.atan2(enemyForm.centroidX - x, enemyForm.centroidZ - z),
                    INFANTRY_TURN_RATE * dt * 1.5,
                  );
                }
              }
            }
          }
        }

        // 4. Melee combat & pursuit vs formation slot cohesion
        if (tgt >= 0) {
          const tx = kinA[tgt * 4];
          const tz = kinA[tgt * 4 + 1];
          const tdx = tx - x;
          const tdz = tz - z;
          const tDist = Math.hypot(tdx, tdz);
          const tRadius = kinB[tgt * 4 + 2];
          const strikeRange = def.meleeRange + tRadius * 0.5;

          if (tDist <= strikeRange) {
            engagedInMelee = true;
            goalX = x;
            goalZ = z;
            const desiredYaw = Math.atan2(tdx, tdz);
            const turnRate = def.role === 'cavalry' ? CAVALRY_TURN_RATE : INFANTRY_TURN_RATE;
            yaw = stepAngleToward(yaw, desiredYaw, turnRate * dt);

            if (this.attackCooldown[i] <= 0) {
              this.resolveMeleeAttack(i, tgt, def, form, tdx, tdz, tDist);
              const fatPenalty = 1 + (1 - this.stamina[i]) * 0.45;
              this.attackCooldown[i] = def.attackCooldown * fatPenalty * this.rng.range(0.86, 1.16);
              this.stamina[i] = Math.max(0, this.stamina[i] - 0.028 * def.fatigueRate * fatigueMult);
              this.chargeTimer[i] = 0;
            }
          } else {
            // Blend pursuit toward enemy with cohesion pull back toward slot
            const slotDist = Math.hypot(slotX - x, slotZ - z);
            const slotWeight = Math.min(0.65, (slotDist / 16) * 0.42 * cohesionPull);
            goalX = tx * (1 - slotWeight) + slotX * slotWeight;
            goalZ = tz * (1 - slotWeight) + slotZ * slotWeight;
            if (form.stance === 'charge' || def.role === 'cavalry') wantSprint = true;
          }
        } else if (form.stance === 'charge' && form.targetFormationIdx >= 0) {
          const ef = this.formations[form.targetFormationIdx];
          if (ef && Math.hypot(ef.centroidX - x, ef.centroidZ - z) < 68) {
            wantSprint = true;
          }
        }
      }

      // 5. Inline O(1)-capped spatial separation & scalar crowd-density yield (inspired by FLANKS)
      let corrX = 0;
      let corrZ = 0;
      let scalarDensity = 0;
      const cx = Math.max(0, Math.min(gCols - 1, Math.floor((x + gHalfW) * invCell) + 1));
      const cz = Math.max(0, Math.min(gRows - 1, Math.floor((z + gHalfD) * invCell) + 1));
      const minR = cz > 0 ? cz - 1 : 0;
      const maxR = cz + 1 < gRows ? cz + 1 : gRows - 1;
      const minC = cx > 0 ? cx - 1 : 0;
      const maxC = cx + 1 < gCols ? cx + 1 : gCols - 1;

      for (let r = minR; r <= maxR; r++) {
        const rowOff = r * gCols;
        for (let c = minC; c <= maxC; c++) {
          const cell = rowOff + c;
          const cnt = cellCount[cell];
          if (cnt === 0) continue;
          const start = cellStart[cell];
          const lim = cnt < 14 ? cnt : 14;
          for (let k = 0; k < lim; k++) {
            const j = sortedIdx[start + k];
            if (j === i) continue;
            const j4 = j * 4;
            const dx = x - kinA[j4];
            const dz = z - kinA[j4 + 1];
            const d2 = dx * dx + dz * dz;
            const minSep = radius + kinB[j4 + 2];
            const brakeOuter = minSep + 0.45;
            if (d2 >= brakeOuter * brakeOuter) continue;
            const d = Math.sqrt(d2);
            if (d < brakeOuter) {
              scalarDensity += (brakeOuter - d) / brakeOuter;
            }
            if (d < minSep) {
              const overlap = minSep - d;
              if (d > 1e-4) {
                const invD = 1 / d;
                corrX += dx * invD * overlap;
                corrZ += dz * invD * overlap;
              } else {
                // Deterministic micro-nudge to resolve exact overlap
                const ang = ((i * 2654435761) >>> 0) % 360 * (Math.PI / 180);
                corrX += Math.cos(ang) * 0.25;
                corrZ += Math.sin(ang) * 0.25;
              }
            }
          }
        }
      }

      // 6. Desired velocity, slope/forest/stamina speed scaling & scalar braking
      const gdx = goalX - x;
      const gdz = goalZ - z;
      const gDist = Math.hypot(gdx, gdz);

      const stam = this.stamina[i];
      const stamSpeedMul = 0.7 + 0.3 * stam;
      let baseMaxSpeed = wantSprint && stam > 0.15 ? def.sprintSpeed : def.speed;
      if (life === LifecycleState.ALIVE) {
        baseMaxSpeed *= tpl.speedMultiplier;
      }
      baseMaxSpeed *= stamSpeedMul * (this.deployment.formations[fIdx].tempo ?? 1);

      let desVx = 0;
      let desVz = 0;
      if (gDist > 0.25 && !engagedInMelee && def.role !== 'siege') {
        const dirX = gdx / gDist;
        const dirZ = gdz / gDist;

        // Terrain slope modulation
        const dirSlope = this.terrain.getDirectionalSlope(x, z, dirX, dirZ);
        let terrainMul = 1.0;
        if (dirSlope > 0.02) {
          terrainMul = Math.max(0.45, 1 - dirSlope * 1.45 * slopeScale);
        } else if (dirSlope < -0.02) {
          terrainMul = Math.min(1.16, 1 - dirSlope * 0.45 * slopeScale);
        }

        const surf = this.terrain.getSurfaceAt(x, z);
        if (surf === SurfaceType.SHALLOW_WATER) terrainMul *= 0.58;
        const cover = this.terrain.getForestCover(x, z);
        if (cover > 0.2) terrainMul *= def.role === 'cavalry' ? 0.62 : 0.82;

        // Scalar crowd-density yield prevents rear ranks crushing front ranks
        const crowdBrake = Math.max(0.22, 1 - scalarDensity * 0.24);
        const speedMag = Math.min(baseMaxSpeed * terrainMul * crowdBrake, gDist / dt);
        desVx = dirX * speedMag;
        desVz = dirZ * speedMag;

        const moveYaw = Math.atan2(dirX, dirZ);
        const turnRate = def.role === 'cavalry' ? CAVALRY_TURN_RATE : INFANTRY_TURN_RATE;
        yaw = stepAngleToward(yaw, moveYaw, turnRate * dt);
      } else if (!engagedInMelee && !firingMissile && def.role !== 'siege') {
        // Align facing smoothly to formation facing when holding slot
        const turnRate = def.role === 'cavalry' ? CAVALRY_TURN_RATE : INFANTRY_TURN_RATE;
        yaw = stepAngleToward(yaw, form.facing, turnRate * dt);
      }

      // Smooth velocity integration + non-oscillating separation correction
      const accelBlend = Math.min(1, dt * 6.5);
      vx = vx + (desVx - vx) * accelBlend;
      vz = vz + (desVz - vz) * accelBlend;

      const nextX = x + vx * dt + corrX * CORR_GAIN;
      const nextZ = z + vz * dt + corrZ * CORR_GAIN;
      const resolved = this.terrain.resolveObstacles(nextX, nextZ, radius, z);
      const nextY = this.terrain.getHeight(resolved.x, resolved.z);

      kinA[i4] = resolved.x;
      kinA[i4 + 1] = resolved.z;
      kinA[i4 + 2] = resolved.hitObstacle ? vx * 0.35 : vx;
      kinA[i4 + 3] = resolved.hitObstacle ? vz * 0.35 : vz;
      kinB[i4] = nextY;
      kinB[i4 + 1] = yaw;

      // 7. Stamina drain / recovery & charge momentum buildup
      const speedNow = Math.hypot(vx, vz);
      if (speedNow > def.speed * 1.05) {
        this.stamina[i] = Math.max(0, stam - 0.032 * def.fatigueRate * fatigueMult * dt);
        this.chargeTimer[i] = Math.min(2.5, this.chargeTimer[i] + dt);
      } else if (speedNow > 0.8) {
        this.stamina[i] = Math.max(0, stam - 0.008 * def.fatigueRate * fatigueMult * dt);
        this.chargeTimer[i] = Math.max(0, this.chargeTimer[i] - dt * 1.4);
      } else {
        this.stamina[i] = Math.min(1, stam + 0.035 * dt);
        this.chargeTimer[i] = Math.max(0, this.chargeTimer[i] - dt * 2.0);
      }

      // 8. Update GPU animation clip state (clock-driven phase, zero CPU skeleton work!)
      let clip = AnimClipId.IDLE;
      let rate = 1.0;
      if (life === LifecycleState.ROUTING) {
        clip = AnimClipId.ROUT;
        rate = Math.max(1.2, speedNow * 0.45);
      } else if (firingMissile) {
        clip = AnimClipId.SHOOT;
        rate = 1.6;
      } else if (engagedInMelee) {
        clip = AnimClipId.ATTACK;
        rate = 1.35;
      } else if (this.chargeTimer[i] > 0.7 && speedNow > def.speed * 0.95) {
        clip = AnimClipId.CHARGE;
        rate = Math.max(1.3, speedNow * 0.42);
      } else if (speedNow > 0.35) {
        clip = AnimClipId.MARCH;
        rate = Math.max(0.65, speedNow * 0.38);
      }

      if (def.role !== 'cavalry' && def.role !== 'siege' &&
        (clip === AnimClipId.MARCH || clip === AnimClipId.CHARGE || clip === AnimClipId.ROUT)) {
        const dx = kinA[i4] - x, dz = kinA[i4 + 1] - z;
        const distance = Math.sqrt(dx * dx + dz * dz);
        rate = dt > 0 ? distance * (2 * Math.PI / FOOT_STRIDE_METRES) / (dt * 5.2) : 0;
      }
      anim[i4] = clip;
      anim[i4 + 1] = (anim[i4 + 1] + dt * rate * 5.2) % (Math.PI * 200);
      anim[i4 + 2] = rate;
      anim[i4 + 3] = 0;

      // Store steering metadata for inspection & V3 alignment
      this.steeringMeta[i4] = goalX;
      this.steeringMeta[i4 + 1] = goalZ;
      this.steeringMeta[i4 + 2] = baseMaxSpeed;
      this.steeringMeta[i4 + 3] = engagedInMelee ? 1 : 0;
    }
  }

  private resolveMeleeAttack(
    attackerIdx: number,
    victimIdx: number,
    atkDef: (typeof UNIT_BY_NUMERIC_ID)[number],
    atkForm: FormationRuntimeState,
    dx: number,
    dz: number,
    dist: number,
  ): void {
    const vicId = this.identityPacked[victimIdx];
    const vicLife = unpackLifecycle(vicId);
    if (vicLife === LifecycleState.DYING || vicLife === LifecycleState.DEAD) return;

    const vicDef = UNIT_BY_NUMERIC_ID[unpackUnitNumericId(vicId)];
    const vicForm = this.formations[unpackFormationIdx(vicId)];
    const vicTpl = FORMATION_TEMPLATES[vicForm.shape];

    // Directional arc check: dot between victim facing and vector FROM victim TO attacker
    const vYaw = this.kinematicsB[victimIdx * 4 + 1];
    const vFwdX = Math.sin(vYaw);
    const vFwdZ = Math.cos(vYaw);
    const invD = dist > 1e-4 ? 1 / dist : 1;
    const toAtkX = -dx * invD;
    const toAtkZ = -dz * invD;
    const frontDot = vFwdX * toAtkX + vFwdZ * toAtkZ;

    const isFront = frontDot >= 0.45; // ~±63 deg
    const isRear = frontDot < -0.45; // >117 deg

    // Braced stationary spear/phalanx impales charging cavalry!
    const atkCharge = this.chargeTimer[attackerIdx];
    if (
      atkDef.role === 'cavalry' &&
      atkCharge > 0.7 &&
      vicDef.role === 'polearm' &&
      isFront &&
      vicLife === LifecycleState.ALIVE
    ) {
      const vicSpeed = Math.hypot(this.kinematicsA[victimIdx * 4 + 2], this.kinematicsA[victimIdx * 4 + 3]);
      if (vicSpeed < 1.8) {
        const impaleDmg =
          vicDef.attack *
          vicDef.antiCavalryBonus *
          vicTpl.antiCavMultiplier *
          (1 + atkCharge * 0.45);
        this.applyDamage(attackerIdx, impaleDmg, victimIdx, vicForm);
      }
    }

    // Front-arc shield block
    let blockChance = 0;
    if (isFront && vicLife === LifecycleState.ALIVE) {
      blockChance = Math.min(0.75, (vicDef.shieldBlock + vicTpl.defenseBonus) * (0.65 + 0.35 * this.stamina[victimIdx]));
    }
    const blocked = this.rng.next() < blockChance;

    // Elevation advantage
    const atkH = this.kinematicsB[attackerIdx * 4];
    const vicH = this.kinematicsB[victimIdx * 4];
    const elevMul = 1 + Math.max(-0.2, Math.min(0.25, (atkH - vicH) * 0.06 * this.assumptions.terrainSlopeEffect));

    // Flank & rear multiplier
    let arcMul = 1.0;
    if (isRear || vicLife === LifecycleState.ROUTING) {
      arcMul = this.assumptions.flankingBonus * 1.2;
    } else if (!isFront) {
      arcMul = this.assumptions.flankingBonus;
    }

    // Charge impact multiplier + knockback impulse
    let chargeMul = 1.0;
    if (atkCharge > 0.75) {
      const chargeStrength = Math.min(1, (atkCharge - 0.5) / 1.4);
      chargeMul = 1 + (atkDef.chargeBonus - 1) * (this.assumptions.chargeMultiplier / 2.5) * chargeStrength;
      const massRatio = atkDef.mass / (atkDef.mass + vicDef.mass);
      const kb = (atkDef.role === 'cavalry' ? 6.5 : 2.6) * massRatio * chargeStrength;
      this.kinematicsA[victimIdx * 4 + 2] += dx * invD * kb;
      this.kinematicsA[victimIdx * 4 + 3] += dz * invD * kb;
    }

    // Anti-cavalry bonus for polearms
    let roleMul = 1.0;
    if (vicDef.role === 'cavalry' && atkDef.antiCavalryBonus > 1.0) {
      roleMul = atkDef.antiCavalryBonus * FORMATION_TEMPLATES[atkForm.shape].antiCavMultiplier;
    }

    // Armor mitigation
    const effArmor = vicDef.armor * (1 - atkDef.armorPierce);
    const armorFactor = 18 / (18 + effArmor);
    const stamFactor = 0.72 + 0.28 * this.stamina[attackerIdx];
    const jitter = this.rng.range(0.84, 1.16);

    let dmg = atkDef.attack * armorFactor * elevMul * arcMul * chargeMul * roleMul * stamFactor * jitter;
    if (blocked) {
      dmg *= 0.22;
      this.animLive[victimIdx * 4] = AnimClipId.BLOCK;
    }

    this.applyDamage(victimIdx, dmg, attackerIdx, atkForm);
  }

  private applyDamage(
    victimIdx: number,
    damage: number,
    killerIdx: number,
    killerForm: FormationRuntimeState | null,
  ): void {
    const id = this.identityPacked[victimIdx];
    const life = unpackLifecycle(id);
    if (life === LifecycleState.DYING || life === LifecycleState.DEAD) return;

    this.hp[victimIdx] -= damage;
    if (this.hp[victimIdx] <= 0) {
      this.hp[victimIdx] = 0;
      this.identityPacked[victimIdx] = withLifecycle(id, LifecycleState.DYING);
      this.deathTimer[victimIdx] = 0;
      this.targetId[victimIdx] = -1;
      this.animLive[victimIdx * 4] = AnimClipId.FALL;
      this.animLive[victimIdx * 4 + 3] = 0;

      const vicForm = this.formations[unpackFormationIdx(id)];
      vicForm.deaths++;
      vicForm.recentDeathsEma += 1;

      if (killerIdx >= 0) {
        this.agentKills[killerIdx]++;
      }
      if (killerForm) {
        killerForm.kills++;
        killerForm.recentKillsEma += 1;
      }
    }
  }

  private tryFireArrow(
    shooterIdx: number,
    sx: number,
    sy: number,
    sz: number,
    armyId: ArmyId,
    formIdx: number,
    enemyForm: FormationRuntimeState,
    def: (typeof UNIT_BY_NUMERIC_ID)[number],
  ): boolean {
    if (this.projCount >= MAX_PROJECTILES) return false;
    // Aim at a spread point inside the target enemy formation
    const spreadX = this.rng.range(-enemyForm.width * 0.45, enemyForm.width * 0.45);
    const spreadZ = this.rng.range(-enemyForm.depth * 0.45, enemyForm.depth * 0.45);
    const tx = enemyForm.centroidX + spreadX;
    const tz = enemyForm.centroidZ + spreadZ;
    const ty = this.terrain.getHeight(tx, tz) + 1.1;

    const dx = tx - sx;
    const dz = tz - sz;
    const horiz = Math.hypot(dx, dz);
    if (horiz < 6) return false;

    const speed = def.projectileSpeed;
    const flightTime = Math.max(0.35, horiz / (speed * 0.86));
    const startY = sy + 1.55;
    const vx = dx / flightTime;
    const vz = dz / flightTime;
    const vy = (ty - startY + 0.5 * GRAVITY * flightTime * flightTime) / flightTime;

    this.spawnProjectile(
      sx,
      startY,
      sz,
      vx,
      vy,
      vz,
      flightTime + 1.8,
      def.projectileDamage * this.assumptions.arrowLethality,
      0,
      armyId,
      ProjectileKind.ARROW,
      def.projectileWallDamage,
      formIdx,
      0,
    );
    // Reference shooterIdx cleanly (no unused warning)
    this.animLive[shooterIdx * 4] = AnimClipId.SHOOT;
    return true;
  }

  private tryFireSiege(
    shooterIdx: number,
    sx: number,
    sy: number,
    sz: number,
    armyId: ArmyId,
    formIdx: number,
    def: (typeof UNIT_BY_NUMERIC_ID)[number],
  ): boolean {
    if (this.projCount >= MAX_PROJECTILES) return false;

    let tx = 0;
    let tz = 0;
    let hasTarget = false;

    // Priority 1: Bombard intact fortification gate / walls until at least 2 segments breached
    if (this.terrain.hasFortifications && armyId === 0) {
      const breachedCount = this.terrain.fortifications.filter((f) => f.breached).length;
      if (breachedCount < 2) {
        const intact = this.terrain.getIntactFortifications();
        if (intact.length > 0) {
          const gate = intact.find((f) => f.isGate);
          const pick = gate ?? intact[Math.floor(intact.length / 2)];
          tx = pick.centerX + this.rng.range(-4.5, 4.5);
          tz = pick.centerZ + this.rng.range(-2.0, 2.0);
          hasTarget = true;
        }
      }
    }

    // Priority 2: Target densest living enemy formation in range
    if (!hasTarget) {
      const form = this.formations[formIdx];
      const tgtIdx = form.targetFormationIdx;
      if (tgtIdx >= 0) {
        const ef = this.formations[tgtIdx];
        if (ef && ef.aliveCount > 0) {
          const d = Math.hypot(ef.centroidX - sx, ef.centroidZ - sz);
          if (d >= def.projectileMinRange && d <= def.projectileRange) {
            tx = ef.centroidX + this.rng.range(-7, 7);
            tz = ef.centroidZ + this.rng.range(-7, 7);
            hasTarget = true;
          }
        }
      }
    }

    if (!hasTarget) return false;
    const ty = this.terrain.getHeight(tx, tz) + 1.0;
    const dx = tx - sx;
    const dz = tz - sz;
    const horiz = Math.hypot(dx, dz);
    if (horiz < 15) return false;

    const flightTime = Math.max(1.1, horiz / (def.projectileSpeed * 0.72));
    const startY = sy + 2.8;
    const vx = dx / flightTime;
    const vz = dz / flightTime;
    const vy = (ty - startY + 0.5 * GRAVITY * flightTime * flightTime) / flightTime;

    this.spawnProjectile(
      sx,
      startY,
      sz,
      vx,
      vy,
      vz,
      flightTime + 2.0,
      def.projectileDamage * this.assumptions.arrowLethality,
      def.projectileSplash,
      armyId,
      ProjectileKind.BOULDER,
      def.projectileWallDamage,
      formIdx,
      1,
    );
    this.animLive[shooterIdx * 4] = AnimClipId.SHOOT;
    return true;
  }

  private spawnProjectile(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    maxAge: number,
    damage: number,
    splashRadius: number,
    armyId: ArmyId,
    kind: ProjectileKind,
    wallDamage: number,
    formIdx: number,
    pierceFlag: number,
  ): void {
    const p = this.projCount++;
    const p3 = p * 3;
    const p4 = p * 4;
    this.projPos[p3] = x;
    this.projPos[p3 + 1] = y;
    this.projPos[p3 + 2] = z;
    this.projPrev[p3] = x;
    this.projPrev[p3 + 1] = y;
    this.projPrev[p3 + 2] = z;
    this.projVel[p3] = vx;
    this.projVel[p3 + 1] = vy;
    this.projVel[p3 + 2] = vz;
    this.projMeta[p4] = 0;
    this.projMeta[p4 + 1] = maxAge;
    this.projMeta[p4 + 2] = damage;
    this.projMeta[p4 + 3] = splashRadius;
    this.projFlags[p] =
      ((armyId & 0x3) |
        ((kind & 0x3) << 2) |
        ((Math.min(4095, Math.round(wallDamage)) & 0xfff) << 4) |
        ((formIdx & 0xfff) << 16) |
        ((pierceFlag & 0xf) << 28)) >>>
      0;
  }

  private removeProjectile(p: number): void {
    const last = --this.projCount;
    if (p === last) return;
    const p3 = p * 3;
    const l3 = last * 3;
    this.projPos[p3] = this.projPos[l3];
    this.projPos[p3 + 1] = this.projPos[l3 + 1];
    this.projPos[p3 + 2] = this.projPos[l3 + 2];
    this.projPrev[p3] = this.projPrev[l3];
    this.projPrev[p3 + 1] = this.projPrev[l3 + 1];
    this.projPrev[p3 + 2] = this.projPrev[l3 + 2];
    this.projVel[p3] = this.projVel[l3];
    this.projVel[p3 + 1] = this.projVel[l3 + 1];
    this.projVel[p3 + 2] = this.projVel[l3 + 2];

    const p4 = p * 4;
    const l4 = last * 4;
    this.projMeta[p4] = this.projMeta[l4];
    this.projMeta[p4 + 1] = this.projMeta[l4 + 1];
    this.projMeta[p4 + 2] = this.projMeta[l4 + 2];
    this.projMeta[p4 + 3] = this.projMeta[l4 + 3];
    this.projFlags[p] = this.projFlags[last];
  }

  private updateProjectiles(dt: number): void {
    let p = 0;
    while (p < this.projCount) {
      const p3 = p * 3;
      const p4 = p * 4;
      const age = this.projMeta[p4] + dt;
      this.projMeta[p4] = age;

      const x0 = this.projPos[p3];
      const y0 = this.projPos[p3 + 1];
      const z0 = this.projPos[p3 + 2];
      this.projPrev[p3] = x0;
      this.projPrev[p3 + 1] = y0;
      this.projPrev[p3 + 2] = z0;

      const vx = this.projVel[p3];
      const vy = this.projVel[p3 + 1] - GRAVITY * dt;
      const vz = this.projVel[p3 + 2];
      this.projVel[p3 + 1] = vy;

      const x1 = x0 + vx * dt;
      const y1 = y0 + vy * dt;
      const z1 = z0 + vz * dt;
      this.projPos[p3] = x1;
      this.projPos[p3 + 1] = y1;
      this.projPos[p3 + 2] = z1;

      if (age > this.projMeta[p4 + 1] || Math.abs(x1) > this.terrain.halfW || Math.abs(z1) > this.terrain.halfD) {
        this.removeProjectile(p);
        continue;
      }

      const flags = this.projFlags[p];
      const armyId = (flags & 0x3) as ArmyId;
      const kind = ((flags >>> 2) & 0x3) as ProjectileKind;
      const wallDmg = (flags >>> 4) & 0xfff;
      const formIdx = (flags >>> 16) & 0xfff;
      const damage = this.projMeta[p4 + 2];
      const splash = this.projMeta[p4 + 3];

      // 1. Fortification hit check
      const fortHit = this.terrain.findFortificationHit(x1, y1, z1, kind === ProjectileKind.BOULDER ? 1.5 : 0.4);
      if (fortHit) {
        if (wallDmg > 0) {
          const breached = this.terrain.damageFortification(fortHit.id, wallDmg);
          this.pushEvent(
            breached ? 'breach' : 'impact',
            x1,
            z1,
            armyId,
            formIdx,
            breached
              ? `${fortHit.isGate ? 'Fortress Gate' : 'Curtain Wall'} breached!`
              : 'Artillery strikes the wall',
          );
        }
        this.removeProjectile(p);
        continue;
      }

      // 2. Ground impact check
      const groundH = this.terrain.getHeight(x1, z1);
      if (y1 <= groundH + 0.15) {
        if (kind === ProjectileKind.BOULDER && splash > 0) {
          this.applyBoulderSplash(x1, z1, splash, damage, armyId, formIdx);
          this.pushEvent('impact', x1, z1, armyId, formIdx, 'Siege boulder impact');
        }
        this.removeProjectile(p);
        continue;
      }

      // 3. Low-altitude agent hit check (arrows & boulders near soldier head height)
      if (vy < 0 && y1 < groundH + 2.3) {
        const enemyMask = this.assumptions.friendlyFire ? 0x3 : 1 << (armyId ^ 1);
        let hitAgent = -1;
        this.grid.forEachInRadius(x1, z1, 1.35, enemyMask, 10, (agentIdx) => {
          if (hitAgent >= 0) return;
          const ax = this.kinematicsA[agentIdx * 4];
          const az = this.kinematicsA[agentIdx * 4 + 1];
          const rad = this.kinematicsB[agentIdx * 4 + 2] + 0.35;
          const d2 = (ax - x1) * (ax - x1) + (az - z1) * (az - z1);
          if (d2 <= rad * rad) {
            hitAgent = agentIdx;
          }
        });

        if (hitAgent >= 0) {
          if (kind === ProjectileKind.BOULDER && splash > 0) {
            this.applyBoulderSplash(x1, z1, splash, damage, armyId, formIdx);
            this.pushEvent('impact', x1, z1, armyId, formIdx, 'Siege boulder strikes formation!');
          } else {
            // Forest canopy cover attenuates arrows
            const cover = this.terrain.getForestCover(x1, z1);
            if (cover > 0.25 && this.rng.next() < cover * 0.35) {
              this.removeProjectile(p);
              continue;
            }
            const vicDef = UNIT_BY_NUMERIC_ID[unpackUnitNumericId(this.identityPacked[hitAgent])];
            const vicForm = this.formations[unpackFormationIdx(this.identityPacked[hitAgent])];
            const vicTpl = FORMATION_TEMPLATES[vicForm.shape];
            const blocked = this.rng.next() < Math.min(0.7, vicDef.shieldBlock + vicTpl.defenseBonus);
            const armorFactor = 16 / (16 + vicDef.armor * 0.85);
            const finalDmg = damage * armorFactor * (blocked ? 0.2 : 1.0);
            const killerForm = this.formations[formIdx] ?? null;
            this.applyDamage(hitAgent, finalDmg, -1, killerForm);
          }
          this.removeProjectile(p);
          continue;
        }
      }

      p++;
    }
  }

  private applyBoulderSplash(
    ix: number,
    iz: number,
    splashR: number,
    baseDamage: number,
    armyId: ArmyId,
    formIdx: number,
  ): void {
    const mask = this.assumptions.friendlyFire ? 0x3 : 1 << (armyId ^ 1);
    const killerForm = this.formations[formIdx] ?? null;
    const r2 = splashR * splashR;
    this.grid.forEachInRadius(ix, iz, splashR, mask, 24, (agentIdx) => {
      const ax = this.kinematicsA[agentIdx * 4];
      const az = this.kinematicsA[agentIdx * 4 + 1];
      const dx = ax - ix;
      const dz = az - iz;
      const d2 = dx * dx + dz * dz;
      if (d2 > r2) return;
      const d = Math.sqrt(d2);
      const falloff = 1 - d / splashR;
      const dmg = baseDamage * (0.35 + 0.65 * falloff);
      if (d > 0.05) {
        const push = 7.5 * falloff;
        this.kinematicsA[agentIdx * 4 + 2] += (dx / d) * push;
        this.kinematicsA[agentIdx * 4 + 3] += (dz / d) * push;
      }
      this.applyDamage(agentIdx, dmg, -1, killerForm);
    });
  }

  private checkVictory(): void {
    let active0 = 0;
    let active1 = 0;
    for (const f of this.formations) {
      if (f.aliveCount > 0 && !f.isRouting) {
        if (f.armyId === 0) active0 += f.aliveCount;
        else active1 += f.aliveCount;
      }
    }
    if (active0 === 0 && active1 === 0) {
      this.winnerArmyId = 2;
      this.pushEvent('victory', 0, 0, 0, -1, 'Mutual collapse — battle ends in a draw.');
    } else if (active0 === 0) {
      this.winnerArmyId = 1;
      this.pushEvent('victory', 0, 0, 1, -1, `${this.scenario.armies[1].name} claims victory!`);
    } else if (active1 === 0) {
      this.winnerArmyId = 0;
      this.pushEvent('victory', 0, 0, 0, -1, `${this.scenario.armies[0].name} claims victory!`);
    }
  }

  private classifyMorale(m: number, isRouting: boolean, isShattered: boolean): MoraleBand {
    if (isShattered) return 'shattered';
    if (isRouting) return 'routing';
    if (m >= 12) return 'eager';
    if (m > -3) return 'steady';
    if (m > -7) return 'shaken';
    return 'wavering';
  }

  private pushEvent(
    type: BattleEvent['type'],
    x: number,
    z: number,
    armyId: ArmyId,
    formationIndex: number,
    message: string,
  ): void {
    this.recentEvents.push({
      tick: this.tick,
      time: this.time,
      type,
      x,
      y: this.terrain.getHeight(x, z),
      z,
      armyId,
      formationIndex,
      message,
    });
    if (this.recentEvents.length > 64) {
      this.recentEvents.shift();
    }
  }

  consumeEvents(): BattleEvent[] {
    return this.recentEvents.splice(0, this.recentEvents.length);
  }

  getArmySummaries(): [ArmySummary, ArmySummary] {
    const out: [ArmySummary, ArmySummary] = [
      { armyId: 0, initial: 0, alive: 0, fighting: 0, routing: 0, casualties: 0, kills: 0, avgMorale: 0, avgCohesion: 0, avgStamina: 0 },
      { armyId: 1, initial: 0, alive: 0, fighting: 0, routing: 0, casualties: 0, kills: 0, avgMorale: 0, avgCohesion: 0, avgStamina: 0 },
    ];
    const weight = [0, 0];

    for (const f of this.formations) {
      const s = out[f.armyId];
      s.initial += f.initialCount;
      // Decision metrics are sampled at 4Hz. Count current lifecycle flags for reporting.
      let alive = 0, routing = 0;
      for (let i = f.startAgentIdx; i < f.startAgentIdx + f.initialCount; i++) {
        const life = unpackLifecycle(this.identityPacked[i]);
        if (life <= LifecycleState.ROUTING) alive++;
        if (life === LifecycleState.ROUTING) routing++;
      }
      s.alive += alive;
      s.routing += routing;
      s.fighting += alive - routing;
      s.casualties += f.initialCount - alive;
      s.kills += f.kills;
      s.avgMorale += f.morale * alive;
      s.avgCohesion += f.cohesion * alive;
      s.avgStamina += f.avgStamina * alive;
      weight[f.armyId] += alive;
    }

    for (let a = 0; a < 2; a++) {
      if (weight[a] > 0) {
        out[a].avgMorale /= weight[a];
        out[a].avgCohesion /= weight[a];
        out[a].avgStamina /= weight[a];
      }
    }
    return out;
  }

  getPopulationCounts(): PopulationCounts {
    let alive = 0;
    let routing = 0;
    let dead = 0;
    for (let i = 0; i < this.agentCount; i++) {
      const life = unpackLifecycle(this.identityPacked[i]);
      if (life === LifecycleState.ALIVE) alive++;
      else if (life === LifecycleState.ROUTING) {
        alive++;
        routing++;
      } else {
        dead++;
      }
    }
    return {
      totalRepresented: this.agentCount,
      individuallySimulated: this.agentCount,
      aggregateSimulated: 0,
      alive,
      routing,
      dead,
      activeProjectiles: this.projCount,
    };
  }

  pickNearestAgent(x: number, z: number, maxDist = 4.5): number {
    let best = -1;
    let bestD2 = maxDist * maxDist;
    this.grid.forEachInRadius(x, z, maxDist, 0x3, 32, (idx) => {
      const dx = this.kinematicsA[idx * 4] - x;
      const dz = this.kinematicsA[idx * 4 + 1] - z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestD2) {
        bestD2 = d2;
        best = idx;
      }
    });
    return best;
  }

  inspectAgent(agentIdx: number): AgentInspection | null {
    if (agentIdx < 0 || agentIdx >= this.agentCount) return null;
    const id = this.identityPacked[agentIdx];
    const armyId = unpackArmyId(id);
    const def = UNIT_BY_NUMERIC_ID[unpackUnitNumericId(id)];
    const fIdx = unpackFormationIdx(id);
    const form = this.formations[fIdx];
    const i4 = agentIdx * 4;
    return {
      id: agentIdx,
      armyId,
      unitType: def.id,
      unitName: def.name,
      formationIndex: fIdx,
      formationName: form.name,
      lifecycle: unpackLifecycle(id),
      x: this.kinematicsA[i4],
      y: this.kinematicsB[i4],
      z: this.kinematicsA[i4 + 1],
      speed: Math.hypot(this.kinematicsA[i4 + 2], this.kinematicsA[i4 + 3]),
      yaw: this.kinematicsB[i4 + 1],
      hp: this.hp[agentIdx],
      maxHp: this.maxHp[agentIdx],
      stamina: this.stamina[agentIdx],
      morale: form.morale,
      animClip: this.animLive[i4] as AnimClipId,
      ammo: this.ammo[agentIdx],
      kills: this.agentKills[agentIdx],
    };
  }

  captureSnapshot(): SimSnapshot {
    const p3 = this.projCount * 3;
    const p4 = this.projCount * 4;
    return {
      tick: this.tick,
      time: this.time,
      rngState: this.rng.getState(),
      winnerArmyId: this.winnerArmyId,
      kinematicsA: new Float32Array(this.kinematicsA),
      kinematicsB: new Float32Array(this.kinematicsB),
      prevPose: new Float32Array(this.prevPose),
      steeringMeta: new Float32Array(this.steeringMeta),
      identityPacked: new Uint32Array(this.identityPacked),
      animLive: new Float32Array(this.animLive),
      hp: new Float32Array(this.hp),
      stamina: new Float32Array(this.stamina),
      attackCooldown: new Float32Array(this.attackCooldown),
      chargeTimer: new Float32Array(this.chargeTimer),
      deathTimer: new Float32Array(this.deathTimer),
      targetId: new Int32Array(this.targetId),
      slotIndex: new Int32Array(this.slotIndex),
      ammo: new Uint16Array(this.ammo),
      agentKills: new Uint16Array(this.agentKills),
      projCount: this.projCount,
      projPos: this.projPos.slice(0, p3),
      projPrev: this.projPrev.slice(0, p3),
      projVel: this.projVel.slice(0, p3),
      projMeta: this.projMeta.slice(0, p4),
      projFlags: this.projFlags.slice(0, this.projCount),
      assumptions: { ...this.assumptions },
      fortHp: this.terrain.cloneFortificationHp(),
      formations: this.captureFormations(),
      ...(this.scenario.commanders ? { orders: copyOrders(this.orders) } : {}),
    };
  }

  captureFormations(): SimSnapshot['formations'] {
    return this.formations.map((f) => ({
        stance: f.stance,
        aliveCount: f.aliveCount,
        routingCount: f.routingCount,
        engagedCount: f.engagedCount,
        kills: f.kills,
        deaths: f.deaths,
        anchorX: f.anchorX,
        anchorZ: f.anchorZ,
        centroidX: f.centroidX,
        centroidZ: f.centroidZ,
        facing: f.facing,
        targetFacing: f.targetFacing,
        colsEff: f.colsEff,
        cohesion: f.cohesion,
        avgStamina: f.avgStamina,
        morale: f.morale,
        moraleBand: f.moraleBand,
        isRouting: f.isRouting,
        isShattered: f.isShattered,
        routLockTimer: f.routLockTimer,
        flankedFactor: f.flankedFactor,
        recentKillsEma: f.recentKillsEma,
        recentDeathsEma: f.recentDeathsEma,
        targetFormationIdx: f.targetFormationIdx,
        flankPhase: f.flankPhase,
        lastCloseRanksTick: f.lastCloseRanksTick,
      }));
  }

  restoreSnapshot(snap: SimSnapshot): void {
    Object.assign(this.assumptions, snap.assumptions);
    this.orders = snap.orders ? copyOrders(snap.orders) : [[], []];
    this.tick = snap.tick;
    this.time = snap.time;
    this.rng.setState(snap.rngState);
    this.winnerArmyId = snap.winnerArmyId;
    this.kinematicsA.set(snap.kinematicsA);
    this.kinematicsB.set(snap.kinematicsB);
    this.prevPose.set(snap.prevPose);
    this.steeringMeta.set(snap.steeringMeta);
    this.identityPacked.set(snap.identityPacked);
    this.animLive.set(snap.animLive);
    this.hp.set(snap.hp);
    this.stamina.set(snap.stamina);
    this.attackCooldown.set(snap.attackCooldown);
    this.chargeTimer.set(snap.chargeTimer);
    this.deathTimer.set(snap.deathTimer);
    this.targetId.set(snap.targetId);
    this.slotIndex.set(snap.slotIndex);
    this.ammo.set(snap.ammo);
    this.agentKills.set(snap.agentKills);

    this.projCount = snap.projCount;
    this.projPos.set(snap.projPos);
    this.projPrev.set(snap.projPrev);
    this.projVel.set(snap.projVel);
    this.projMeta.set(snap.projMeta);
    this.projFlags.set(snap.projFlags);
    this.terrain.restoreFortificationHp(snap.fortHp);

    for (let i = 0; i < this.formations.length && i < snap.formations.length; i++) {
      Object.assign(this.formations[i], snap.formations[i]);
    }
    this.recentEvents.length = 0;
    this.grid.rebuild(this.kinematicsA, this.identityPacked, this.agentCount);

  }

  /** Includes immutable world inputs plus all future-affecting state, excluding derived caches and UI events. */
  getStateDigest(): string {
    return digestState({ scenario: this.scenario, maxHp: this.maxHp, snapshot: this.captureSnapshot(),
      formations: this.formations });
  }

  /** Partial, quantized HUD fingerprint retained for comparison with V1 benchmarks. */
  getStateHash(): string {
    let h = 2166136261 >>> 0;
    const mix = (v: number): void => {
      h ^= v >>> 0;
      h = Math.imul(h, 16777619) >>> 0;
    };
    mix(this.tick);
    mix(this.rng.getState());
    mix(this.projCount);
    for (let i = 0; i < this.agentCount; i++) {
      const i4 = i * 4;
      mix(Math.round(this.kinematicsA[i4] * 100));
      mix(Math.round(this.kinematicsA[i4 + 1] * 100));
      mix(Math.round(this.hp[i] * 10));
      mix(this.identityPacked[i]);
    }
    return h.toString(16).padStart(8, '0');
  }
}
