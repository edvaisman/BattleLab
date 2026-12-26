import { chainMode } from './v3/chain/types.js';
import { compatiblePressEntry } from './v3/emptyQuiverClear.js';
import { compatibleReinforcements } from './v3/reinforcement.js';
import { compatibleRequests } from './v3/chain/requests.js';
import { compatibleCommand } from './v3/chain/checkpoint.js';
import { LiveConvoyRules } from './v4/convoy/liveConvoyRules.js';
import { compatibleConvoy } from './v4/convoy/checkpoint.js';
import { compatibleTraffic } from './v4/movement/checkpoint.js';
import { stepBridgeTraffic } from './v4/movement/bridgeTraffic.js';
import { cloneV4MovementState, createV4MovementState, type V4MovementState } from './v4/movement/types.js';
import { guardAgentCrossingStep, stepV4Maneuver } from './v4/s3/maneuver/index.js';
import { cloneV4ManeuverState, type V4ManeuverState } from './v4/s3/maneuver/types.js';
import { stepV4Logistics } from './v4/s3/logistics/index.js';
import { cloneV4LogisticsState, type V4LogisticsState } from './v4/s3/logistics/types.js';
import { cloneV4DeputiesState, stepDeputies, type V4DeputiesState } from './v4/s3/deputies/index.js';
import { compatibleState } from './v3/neural/controller.js';
import { GENERAL_INITIAL_REVIEW } from './v3/armyGeneral.js';
import { sine, cosine, distance2, heading } from './v3/numeric.js';
import { alternateSlots, squareAmount } from './v3/shape.js';
import { FormationMovement, movementState, copyMovement } from './maneuver.js';
import { contactRange, partnerReady } from './v3/combat.js';
import { MissionRules } from './v3/mission.js';
import { validSupply } from './v3/supply.js';
import { resultText } from './v3/objective.js';
import { digestState } from './digest.js';
import {
  usesArmyOrder, isProfileRules,
  FORMATION_TEMPLATES,
  validateScenario,
  UNIT_BY_NUMERIC_ID,
  UNIT_CATALOG,
  type ArmyId,
  type ScenarioV1,
  type SimulationAssumptions,
} from '@battlelab/scenario-schema';
import { BattlefieldTerrain, SurfaceType, type TerrainCollisionResult } from '@battlelab/terrain';
import { checkSnapshotShape } from './snapshotShape.js';
import { placementSlots, resolveDeployment, spawnOrder, SpawnRoll, type Deployment } from './deployment.js';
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
  readonly mission?: MissionRules;
  readonly convoy?: LiveConvoyRules;
  readonly scenario: ScenarioV1;
  readonly terrain: BattlefieldTerrain;
  readonly deployment: Deployment;
  orders: OrderHistory = [[], []];
  private readonly movement: FormationMovement;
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
  /** A formation offset is sufficient to recover the team-stable person key. */
  private readonly crowdOffsets?: Int32Array;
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
  /** Explicit opt-in V4 Movement Physics state. Undefined preserves V2/V3 replays bit-for-bit. */
  v4Movement?: V4MovementState;
  /** Explicit opt-in V4 S3 Team 2 Maneuver & Physical Formation Control state. */
  v4Maneuver?: V4ManeuverState;
  /** Explicit opt-in V4 S3 Trustworthy Deputies state. Undefined preserves V2/V3 replays bit-for-bit. */
  v4Deputies?: V4DeputiesState;
  v4Logistics?: V4LogisticsState;

  private formationScratchCentroidX: Float64Array;
  private formationScratchCentroidZ: Float64Array;
  private formationScratchAlive: Int32Array;
  private formationScratchRouting: Int32Array;
  private formationScratchEngaged: Int32Array;
  private formationScratchStamina: Float64Array;
  private formationScratchSlotErr: Float64Array;
  private readonly occupant: Int32Array;
  private readonly obstacleScratch: TerrainCollisionResult = { x: 0, z: 0, hitObstacle: false };

  private readonly checkpointBytes: number[] = [];
  private retainedBytes = 0;
  private latestTick = 0;
  /** Explicit V4 simulation for evaluations that check troop counts between
   * reviews. Legacy and opt-in runs must not depend on whether history is on. */
  static forV4(scenario: ScenarioV1, recordHistory = true): BattleSimulation {
    return new BattleSimulation(scenario, recordHistory, undefined, undefined, undefined, undefined, false, true);
  }

  private armyRng: [SeededRng, SeededRng] | null = null;

  private rngFor(armyId: number): SeededRng {
    return this.armyRng ? this.armyRng[armyId & 1] : this.rng;
  }

  constructor(
    scenario: ScenarioV1,
    private readonly recordHistory = true,
    readonly historyBudget = DEFAULT_HISTORY_BYTES,
    readonly trainingSampler?: import('./v3/neural/network.js').Sampler,
    readonly commandPolicy?: import('./v3/chain/review.js').Council,
    /** Headless diagnostics only. Called after both sides dispatch, before local responses. */
    readonly afterCommandReview?: () => void,
    /** Explicit opt-in D138 symmetric execution (per-army RNG + alternating tick order). Default false preserves V2/V3 bit-for-bit. */
    readonly symmetricExecution = false,
    /** D65 reads same-tick losses. Legacy replays sample at their original 4 Hz cadence. */
    readonly immediateLosses = symmetricExecution,
  ) {
    if (recordHistory && (trainingSampler || commandPolicy || afterCommandReview))
      throw new Error('Offline policy sampling cannot record replays');
    const result = validateScenario(scenario);
    if (!result.ok || !result.value) throw new RangeError(result.errors.join(', '));
    this.scenario = result.value;
    this.assumptions = { ...this.scenario.assumptions };
    this.terrain = new BattlefieldTerrain(
      this.scenario.terrain,
      this.scenario.mission?.district,
      this.scenario.mission?.expanded,
      this.scenario.mission?.streets,
    );
    this.rng = new SeededRng(this.scenario.seed);
    if (this.symmetricExecution) {
      this.armyRng = [new SeededRng(this.scenario.seed), new SeededRng(this.scenario.seed)];
    }
    this.deployment = resolveDeployment(this.scenario, this.terrain);
    this.movement = new FormationMovement(this.deployment.formations, this.terrain, !!this.scenario.mission);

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
    this.occupant = new Int32Array(Math.max(...this.deployment.formations.map((f) => f.count)));

    this.spawnFormations();
    if (isProfileRules(this.scenario.mission?.commandRules)) {
      // A then B, preserving within-team order. A different listing must
      // not change the direction used to separate two coincident people.
      this.crowdOffsets = new Int32Array(fCount);
      let next = 0;
      for (const side of [0, 1])
        for (const f of this.formations) {
          if (f.armyId !== side) continue;
          this.crowdOffsets[f.index] = next - f.startAgentIdx;
          next += f.initialCount;
        }
    }
    if (this.scenario.mission) this.mission = new MissionRules(this, this.scenario.mission);
    this.grid.rebuild(this.kinematicsA, this.identityPacked, this.agentCount, this.mission?.carried);

    if (this.mission?.spec.convoyMission) this.convoy = new LiveConvoyRules(this, this.mission.spec.convoyMission);
    if (this.mission?.spec.traffic === 'columns-v1') this.v4Movement = createV4MovementState({ enabled: true });
    if (recordHistory) this.checkpoint();
  }

  private spawnFormations(): void {
    let drawStart = 0;
    const roll = new SpawnRoll();
    for (const { index: fIdx, start, ordinal } of spawnOrder(this.scenario)) {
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
        startAgentIdx: start,
        ...(usesArmyOrder(this.scenario.mission) ? { contest: { ordinal, drawStart } } : {}),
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
        movement: movementState(fp),
        slotLocalX: layout.localX,
        slotLocalZ: layout.localZ,
      };
      if (this.scenario.mission && fp.drill === 'variable') {
        form.alternate = alternateSlots(form, fp);
        form.movement.blend = 0;
      }
      this.formations[fIdx] = form;
      drawStart += fp.count;

      for (let s = 0; s < fp.count; s++) {
        const i = start + s;
        const lx = layout.localX[s];
        const lz = layout.localZ[s];
        // Rotate local (+X right, +Z forward) into world coordinates
        roll.next(this.rngFor(fp.armyId), def.attackCooldown);
        const jitterSign = this.symmetricExecution && fp.armyId === 1 ? -1 : 1;
        const wx = fp.x + lx * cosF + lz * sinF + roll.dx * jitterSign;
        const wz = fp.z - lx * sinF + lz * cosF + roll.dz * jitterSign;
        const resolved = this.terrain.resolveObstacles(wx, wz, def.radius, fp.z, fp.x);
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
        this.identityPacked[i] = packIdentity(fp.armyId, def.numericId, fIdx, variant, LifecycleState.ALIVE);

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
    return {
      first,
      last: this.latestTick,
      bytes: this.retainedBytes,
      checkpoints: this.snapshots.length,
      seconds: (this.latestTick - first) * FIXED_DT,
    };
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
    const { first, last } = this.historyStats;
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
    if (this.mission && this.tick < this.latestTick)
      this.mission.spec.orders.splice(this.mission.current.delivered);
    while (this.snapshots.length && this.snapshots[this.snapshots.length - 1].tick > this.tick) {
      this.snapshots.pop();
      this.retainedBytes -= this.checkpointBytes.pop()!;
    }
    this.latestTick = this.tick;
    if (this.recordHistory && this.snapshots.at(-1)?.tick !== this.tick) this.checkpoint();
  }

  /** A persisted mission is a new history window. Older checkpoints belong
   * to a previous session and must never survive in this one. */
  resumeMission(snap: SimSnapshot): void {
    if (
      !this.mission ||
      !snap.mission ||
      !snap.missionFlags ||
      snap.missionFlags.length !== this.agentCount ||
      snap.mission.groups.length !== this.formations.length ||
      snap.formations.length !== this.formations.length ||
      snap.tick <= 0 ||
      (this.mission.spec.kind !== 'deathmatch' && snap.tick >= this.mission.spec.seconds * 20) ||
      snap.winnerArmyId !== -1 ||
      snap.mission.delivered > this.mission.spec.orders.length ||
      !validSupply(snap.mission.score, this.mission.spec, snap.tick) ||
      !compatibleTraffic(this, snap) ||
      !compatibleConvoy(this, snap) ||
      !compatibleRequests(this.mission.spec, snap.mission, snap.tick, this.formations) ||
      !compatibleReinforcements(this.mission.spec, snap.mission, snap.tick, this.formations, snap) ||
      (this.mission.spec.supply && snap.mission.groups.some(g => !Number.isInteger(g.post) || !snap.mission!.score.zones[g.post]))
    )
      throw new Error('Incompatible mission checkpoint');
    for (const team of [0, 1] as const) {
      const mem = snap.mission.generalDecision?.sides[team];
      const mode = this.mission.spec.generals?.[team];
      const own = this.formations.filter((f) => f.armyId === team).map((f) => f.index);
      if (!own.every((i) => compatiblePressEntry(snap.mission!.groups[i], this.mission!.spec.commandRules, snap.tick)))
        throw Error('Incompatible archer order checkpoint');
      const compatible = chainMode(mode)
        ? compatibleCommand(mode, mem, own, snap.mission, snap.tick, this.formations)
        : !mem?.chain && !chainMode(mem?.mode) && own.every((i) => {
            const order = snap.mission!.groups[i]?.field?.order;
            return order?.issuer === undefined && order?.method === undefined;
          });
      if (!compatible) throw Error('Incompatible chain of command checkpoint');
      const neural = mode === 'neural-v1';
      if (
        (neural && snap.tick >= GENERAL_INITIAL_REVIEW && !mem?.reviewCount) ||
        (mem && (neural !== (mem.mode === 'neural-v1') || (neural && !compatibleState(mem))))
      )
        throw new Error('Incompatible neural General checkpoint');
    }
    this.restoreSnapshot(snap);
    this.latestTick = snap.tick;
    this.snapshots.length = this.checkpointBytes.length = this.retainedBytes = 0;
    if (this.recordHistory) this.checkpoint();
  }

  step(dt = FIXED_DT, recordSnapshots = true): void {
    if (!Number.isFinite(dt) || dt <= 0) throw new RangeError('Simulation step must be finite and positive');
    if (this.mission && dt !== FIXED_DT) throw new RangeError('V3 uses fixed ticks');
    if (this.mission && this.winnerArmyId >= 0) return;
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
    this.grid.rebuild(this.kinematicsA, this.identityPacked, this.agentCount, this.mission?.carried);

    if (this.mission) {
      const { spec, current } = this.mission;
      if (this.tick % 20 === 0)
        for (const f of this.formations) if (f.aliveCount) this.closeFormationRanks(f);
      if (this.v4Movement?.config.enabled) stepBridgeTraffic(this, this.v4Movement);
      if (this.v4Maneuver?.config.enabled) stepV4Maneuver(this, this.v4Maneuver);
      this.mission.prepare(this, this.movement);
      this.updateAgents(dt);
      if (this.v4Deputies?.enabled) stepDeputies(this, this.v4Deputies, dt);
      this.mission.finish(this);
      if (this.v4Logistics?.config.enabled) stepV4Logistics(this, this.v4Logistics);
      if (current.score.reason)
        this.pushEvent(
          'victory',
          spec.x,
          spec.z,
          this.winnerArmyId === 1 ? 1 : 0,
          -1,
          resultText[current.score.reason],
        );
      this.latestTick = Math.max(this.latestTick, this.tick);
      if (recordSnapshots && this.recordHistory && this.tick % SNAPSHOT_INTERVAL_TICKS === 0)
        this.checkpoint();
      return;
    }

    // 3. Formation-level tactical AI, cohesion, 8-sector flank check, morale & rank-closing (4 Hz)
    if (this.tick === 1 || this.tick % 5 === 0) {
      this.updateFormations(dt * 5);
    }

    for (const f of this.formations) this.movement.advance(f, dt);

    if (this.v4Maneuver?.config.enabled) stepV4Maneuver(this, this.v4Maneuver);

    // 4. Individual agent movement, crowd interaction, stamina, melee & missile firing
    this.updateAgents(dt);
    if (this.v4Deputies?.enabled) stepDeputies(this, this.v4Deputies, dt);

    // 5. Ballistic 3D projectile integration & fortification/agent hits
    this.updateProjectiles(dt);

    if (this.v4Logistics?.config.enabled) stepV4Logistics(this, this.v4Logistics);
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
    for (const form of this.formations) form.movement.ammo = 0;

    // Aggregate per-agent metrics back to formations
    let sinF = 0,
      cosF = 1,
      previousGroup = -1;
    for (let i = 0; i < this.agentCount; i++) {
      const id = this.identityPacked[i];
      const life = unpackLifecycle(id);
      if (life > LifecycleState.ROUTING) continue;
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
      form.movement.ammo += this.ammo[i];

      // Measure slot error for cohesion metric
      const s = this.slotIndex[i];
      if (previousGroup !== fIdx) {
        sinF = Math.sin(form.facing);
        cosF = Math.cos(form.facing);
        previousGroup = fIdx;
      }
      const slot = this.movement.slot(form, s, x, z, cosF, sinF);
      this.formationScratchSlotErr[fIdx] += Math.hypot(x - slot.x, z - slot.z);
    }

    const emaDecay = Math.exp(-stepDt / 3.0);

    // Publish the whole field before scoring neighbours. Cascading morale
    // changes must never depend on which side comes first in the file.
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
      form.movement.mismatch = meanSlotErr * 0.85;
      const tpl = FORMATION_TEMPLATES[form.shape];
      form.cohesion = Math.max(0, Math.min(1, 1 - meanSlotErr / (14 * tpl.cohesionBonus)));
    }
    for (let fIdx = 0; fIdx < fCount; fIdx++) {
      const form = this.formations[fIdx];
      const alive = form.aliveCount;
      if (!alive) continue;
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
      const shapeBonus =
        form.shape === 'shieldwall' || form.shape === 'phalanx' || form.shape === 'square' ? 2 : 0;
      const flankPen = (-10 * flanked) / Math.max(0.7, def.discipline);

      if (form.routLockTimer > 0) {
        form.routLockTimer = Math.max(0, form.routLockTimer - stepDt);
      }
      const routLockPen = form.routLockTimer > 0 ? -18 * (form.routLockTimer / 12) : 0;

      const shockSum =
        (casualtyPen +
          flankPen +
          contagionPen +
          fatiguePen +
          disorderPen +
          (exchangeTerm < 0 ? exchangeTerm : 0)) *
        this.assumptions.moraleImpact;
      const positiveSum =
        def.baseMorale + supportBoost + enemyRoutBoost + shapeBonus + (exchangeTerm > 0 ? exchangeTerm : 0);

      form.morale = Math.max(-30, Math.min(25, positiveSum + shockSum + routLockPen));
    }
    // Commit routs and rallies only after both sides have been evaluated.
    for (const form of this.formations) {
      if (!form.aliveCount) continue;
      const fIdx = form.index;
      if (form.aliveCount <= form.initialCount * 0.12) {
        form.isShattered = true;
      }
      if (!form.isRouting && (form.morale <= -11 || form.isShattered)) {
        form.isRouting = true;
        form.routLockTimer = 12.0;
        this.movement.beginRout(form, this.tick);
        this.setFormationRouting(form, true);
        this.pushEvent('rout', form.centroidX, form.centroidZ, form.armyId, fIdx, `${form.name} is routing!`);
      } else if (
        form.isRouting &&
        !form.isShattered &&
        form.routLockTimer <= 0 &&
        form.morale > -6 &&
        form.movement.rallies < 2 &&
        form.cohesion > 0.2
      ) {
        form.movement.rallies++;
        form.movement.regroupUntil = this.tick + 60;
        form.movement.gateSide = 0;
        form.movement.gateHalf = 0;
        form.isRouting = false;
        this.setFormationRouting(form, false);
        form.anchorX = form.centroidX;
        form.anchorZ = form.centroidZ;
        this.pushEvent(
          'rally',
          form.centroidX,
          form.centroidZ,
          form.armyId,
          fIdx,
          `${form.name} has rallied!`,
        );
      }

      if (form.isRouting) {
        const elapsed = this.tick - form.movement.routedAt;
        if (elapsed >= 600) form.isShattered = true;
        const arrived =
          Math.hypot(form.centroidX - form.movement.goalX, form.centroidZ - form.movement.goalZ) < 12;
        if (form.isShattered && elapsed >= 160 && (arrived || elapsed >= 720)) {
          this.withdraw(form);
          continue;
        }
      }
      form.moraleBand = this.classifyMorale(form.morale, form.isRouting, form.isShattered);

      // Recenter the surviving files periodically, without shuffling ranks.
      if (this.tick === 1 || this.tick - form.lastCloseRanksTick >= 20) {
        this.closeFormationRanks(form);
        form.lastCloseRanksTick = this.tick;
      }
    }

    if (this.scenario.commanders && this.tick % 100 === 0 && this.winnerArmyId < 0) {
      const decisions = ([0, 1] as const).map((side) =>
        nextOrder(this.scenario, this.formations, this.orders, side, this.tick),
      );
      for (const order of decisions) {
        if (!order) continue;
        const f = this.formations[order.formationIndex];
        f.stance = order.stance;
        f.flankPhase = 0;
        f.movement.stageTick = -1;
        const history = this.orders[f.armyId];
        history.push(order);
        if (history.length > 3) history.shift();
        this.pushEvent(
          'command',
          f.centroidX,
          f.centroidZ,
          f.armyId,
          f.index,
          f.name + ' · ' + order.stance.replace('_', ' ') + '. ' + order.reason,
        );
      }
    }

    // In the enclosure the siege role scores openings. It cannot keep a
    // defeated side in play by standing idle after the field force routs.
    if (
      this.terrain.enclosure &&
      !this.formations.some(
        (f) => f.armyId === 0 && f.aliveCount && !f.isRouting && UNIT_CATALOG[f.unitType].role !== 'siege',
      )
    ) {
      for (const f of this.formations) {
        if (f.armyId !== 0 || !f.aliveCount || f.isRouting || UNIT_CATALOG[f.unitType].role !== 'siege')
          continue;
        f.isShattered = f.isRouting = true;
        f.moraleBand = this.classifyMorale(f.morale, true, true);
        this.movement.beginRout(f, this.tick);
        this.setFormationRouting(f, true);
        this.pushEvent(
          'rout',
          f.centroidX,
          f.centroidZ,
          f.armyId,
          f.index,
          f.name + ' fell back with the field force.',
        );
      }
    }
    this.movement.plan(this.formations, this.tick);
    if (this.terrain.enclosure) this.contestGate(stepDt);
  }

  // Old imported armies may have no siege role. An advancing formation
  // can claim the gate objective by occupying its approach. Progress is
  // stored in gate HP, so review and capture use the same checkpoint.
  private contestGate(dt: number) {
    const gate = this.terrain.fortifications[4];
    if (
      gate.breached ||
      this.formations.some(
        (f) =>
          f.armyId === 0 &&
          f.aliveCount &&
          !f.isRouting &&
          UNIT_CATALOG[f.unitType].role === 'siege' &&
          f.movement.ammo > 0,
      )
    )
      return;
    const claimant = this.formations.find((f) => {
      if (f.armyId !== 0 || !f.aliveCount || f.isRouting || f.movement.phase !== 'gate') return false;
      const dz = f.centroidZ - gate.centerZ;
      return (
        dz > 0 &&
        dz <= f.depth * 0.5 + 11 &&
        Math.abs(f.centroidX) < gate.length * 0.5 + Math.min(14, f.width * 0.2 + 2)
      );
    });
    if (!claimant) return;
    claimant.movement.progressTick = this.tick;
    if (this.terrain.damageFortification(gate.id, 100 * dt)) {
      this.pushEvent(
        'breach',
        gate.centerX,
        gate.centerZ,
        0,
        claimant.index,
        claimant.name + ' claimed the gate. Passage open.',
      );
    }
  }

  private withdraw(form: FormationRuntimeState) {
    for (let i = form.startAgentIdx; i < form.startAgentIdx + form.initialCount; i++) {
      const id = this.identityPacked[i];
      if (unpackLifecycle(id) !== LifecycleState.ROUTING) continue;
      this.identityPacked[i] = withLifecycle(id, LifecycleState.WITHDRAWN);
      this.kinematicsA[i * 4 + 2] = this.kinematicsA[i * 4 + 3] = 0;
      form.movement.withdrawn++;
    }
    form.aliveCount = form.routingCount = form.engagedCount = 0;
    form.moraleBand = 'shattered';
    form.movement.phase = 'withdrawn';
    this.pushEvent(
      'withdrawal',
      form.centroidX,
      form.centroidZ,
      form.armyId,
      form.index,
      form.name + ' left the field with ' + form.movement.withdrawn + ' survivors.',
    );
  }

  private setFormationRouting(form: FormationRuntimeState, routing: boolean): void {
    const end = form.startAgentIdx + form.initialCount;
    form.routingCount = routing ? form.aliveCount : 0;
    form.engagedCount = 0;
    const targetLife = routing ? LifecycleState.ROUTING : LifecycleState.ALIVE;
    for (let i = form.startAgentIdx; i < end; i++) {
      const id = this.identityPacked[i];
      const life = unpackLifecycle(id);
      if (life > LifecycleState.ROUTING) continue;
      this.identityPacked[i] = withLifecycle(id, targetLife);
      if (routing) {
        this.targetId[i] = -1;
      }
    }
  }

  // The live ranks contract about their own center. An empty slot no longer
  // makes every soldier behind it run diagonally across a whole file.
  private closeFormationRanks(form: FormationRuntimeState) {
    let x = 0,
      z = 0;
    const start = form.startAgentIdx,
      end = start + form.initialCount;
    if (
      !form.isRouting &&
      form.aliveCount < form.initialCount &&
      form.shape !== 'square' &&
      !form.movement.blend &&
      form.shape !== 'wedge' &&
      UNIT_CATALOG[form.unitType].role !== 'siege'
    ) {
      // Each file fills vacancies independently. An unengaged member
      // may step forward by one rank per check. Swap only slot ownership,
      // leaving agent IDs, world positions and other files untouched.
      for (let i = start; i < end; i++) this.occupant[this.slotIndex[i]] = i;
      const cols = form.cols;
      const last = form.initialCount % cols;
      for (let s = cols; s < form.initialCount; s++) {
        const i = this.occupant[s];
        if (this.targetId[i] >= 0 || unpackLifecycle(this.identityPacked[i]) !== LifecycleState.ALIVE)
          continue;
        const partial = s >= form.initialCount - last;
        const front = s - cols + (partial ? Math.floor((cols - last) / 2) : 0);
        const other = this.occupant[front];
        if (unpackLifecycle(this.identityPacked[other]) <= LifecycleState.ROUTING) continue;
        this.occupant[front] = i;
        this.occupant[s] = other;
        this.slotIndex[i] = front;
        this.slotIndex[other] = s;
      }
    }
    for (let i = start; i < end; i++) {
      if (unpackLifecycle(this.identityPacked[i]) > LifecycleState.ROUTING) continue;
      const slot = this.slotIndex[i];
      const mix = form.movement.blend;
      if (mix && form.alternate) {
        x += form.slotLocalX[slot] + (form.alternate.x[slot] - form.slotLocalX[slot]) * mix;
        z += form.slotLocalZ[slot] + (form.alternate.z[slot] - form.slotLocalZ[slot]) * mix;
      } else {
        x += form.slotLocalX[slot];
        z += form.slotLocalZ[slot];
      }
    }
    const m = form.movement;
    m.nextCenterX = x / form.aliveCount;
    m.nextCenterZ = z / form.aliveCount;
  }

  private updateAgents(dt: number): void {
    const count = this.agentCount;
    const kinA = this.kinematicsA;
    const kinB = this.kinematicsB;
    const idArr = this.identityPacked;
    const anim = this.animLive;
    const grid = this.grid;
    // V3 separation is simultaneous. Earlier records cannot push later
    // neighbors from a position they only occupy at the end of this tick.
    const neighborPosition = this.mission ? this.prevPose : kinA;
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

    let lastFormation = -1,
      sinF = 0,
      cosF = 1;
    const stepCount = this.symmetricExecution ? count * 2 : count;
    for (let iter = 0; iter < stepCount; iter++) {
      let i = iter;
      if (this.symmetricExecution) {
        const pass = iter < count ? 0 : 1;
        const rawIdx = pass === 0 ? iter : iter - count;
        const wantedArmy = (this.tick & 1) === 1 ? pass : 1 - pass;
        if (unpackArmyId(idArr[rawIdx]) !== wantedArmy) continue;
        i = rawIdx;
      }
      const id = idArr[i];
      const life = unpackLifecycle(id);
      const i4 = i * 4;

      if (life >= LifecycleState.DEAD) continue;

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
      const company = this.mission?.current.groups[fIdx];

      const x = kinA[i4];
      const z = kinA[i4 + 1];
      let vx = kinA[i4 + 2];
      let vz = kinA[i4 + 3];
      let yaw = kinB[i4 + 1];
      const radius = kinB[i4 + 2];

      if (this.attackCooldown[i] > 0) {
        this.attackCooldown[i] = Math.max(0, this.attackCooldown[i] - dt);
      }
      if (this.mission?.carried[i]) continue;

      // Compute world slot position
      const s = this.slotIndex[i];
      if (lastFormation !== fIdx) {
        lastFormation = fIdx;
        sinF = company ? sine(form.facing) : Math.sin(form.facing);
        cosF = company ? cosine(form.facing) : Math.cos(form.facing);
      }
      const m = form.movement;
      const slot = this.movement.slot(form, s, x, z, cosF, sinF, company?.field?.sections);
      const slotX = slot.x,
        slotZ = slot.z;
      const edgeX = this.terrain.halfW - 11,
        edgeZ = this.terrain.halfD - 11;
      let goalX = slotX;
      let goalZ = slotZ;
      let wantSprint = false;
      let engagedInMelee = false;
      let firingMissile = false;
      let faceLocal: number | undefined;
      if (company && this.targetId[i] >= 0) {
        // Face a real neighbor briefly without walking away from our slot.
        // All coordinates here are the common start pose. Forget the cue
        // immediately on separation, interruption or a change of state.
        const j = this.targetId[i],
          k = j * 4;
        const dx = neighborPosition[k] - x,
          dz = neighborPosition[k + 1] - z;
        const r = company.profile.role === 'block' && form.cohesion > 0.55 ? company.profile.reach : 2.45;
        if (
          life !== LifecycleState.ALIVE ||
          company.intent === 'leave' ||
          company.intent === 'guard' ||
          company.intent === 'wait' ||
          company.intent === 'reform' ||
          company.riding ||
          unpackLifecycle(idArr[j]) !== LifecycleState.ALIVE ||
          this.mission!.carried[j] ||
          (this.attackCooldown[i] > 0 && this.attackCooldown[i] < company.profile.interval / 20 - 0.5) ||
          dx * dx + dz * dz > r * r ||
          this.terrain.barrierTime(x, z, x + dx, z + dz) !== Infinity
        )
          this.targetId[i] = -1;
        else {
          faceLocal = heading(dx, dz);
          engagedInMelee = true;
        }
      }

      // Falling back is still group movement. Never send individuals
      // in divergent directions or along an infinite map-edge vector.
      if (life === LifecycleState.ROUTING) {
        wantSprint = company?.rally?.phase !== 'recovering';
      } else if (company) {
        // V3 decisions have one owner. Local steering may correct the assigned
        // slot but never picks a new objective using the full-information grid.
        wantSprint = company.intent === 'commit';
        const field = company.field;
        if (
          company.intent === 'rotate' &&
          (field
            ? ((i - form.startAgentIdx) & 1) !== field.movingPair &&
              partnerReady(this, form, i, neighborPosition)
            : ((i - form.startAgentIdx) & 1) === (Math.floor(this.tick / 30) & 1))
        ) {
          goalX = x;
          goalZ = z;
        }
        if (field?.front && !engagedInMelee && !company.riding) {
          const front = field.front;
          const canUseStock = !company.profile.rider && company.tokens > 0;
          if (
            canUseStock &&
            (front.distance < field.gear.reach + 5 ||
              (front.x - x) ** 2 + (front.z - z) ** 2 < (field.gear.reach + 5) ** 2) &&
            company.intent !== 'return' &&
            company.intent !== 'recover' &&
            company.intent !== 'wait'
          ) {
            faceLocal = heading(front.x - x, front.z - z);
          } else if (
            (!field.gear.stock || !canUseStock) &&
            company.profile.role !== 'support' &&
            company.intent === 'contest' &&
            front.distance < form.depth + 7 &&
            (slotX - x) ** 2 + (slotZ - z) ** 2 < 9
          ) {
            // Individuals close small gaps on the assigned front. They can
            // use only a nearby living neighbor visible from the shared pose.
            const j = this.grid.findNearestEnemy(x, z, 4.5, armyId ^ 1, neighborPosition, idArr);
            if (j >= 0 && !this.mission!.carried[j]) {
              const u = neighborPosition[j * 4],
                b = neighborPosition[j * 4 + 1];
              if (
                (u - slotX) ** 2 + (b - slotZ) ** 2 < 19 &&
                this.terrain.barrierTime(x, z, u, b) === Infinity
              ) {
                const gap = distance2(u - x, b - z);
                const portion = Math.max(0, 1 - (0.8 * contactRange(company, field.gear)) / Math.max(0.1, gap));
                goalX = x + (u - x) * portion;
                goalZ = z + (b - z) * portion;
                faceLocal = heading(u - x, b - z);
              }
            }
          }
        }
      } else if (def.role === 'siege') {
        // Siege onager stays anchored and fires boulders
        goalX = x;
        goalZ = z;
        const desiredYaw = form.facing;
        yaw = stepAngleToward(yaw, desiredYaw, 0.7 * dt);
        if (this.attackCooldown[i] <= 0 && this.ammo[i] > 0) {
          if (this.tryFireSiege(i, x, kinB[i4], z, armyId, fIdx, def)) {
            this.attackCooldown[i] = def.attackCooldown * this.rngFor(armyId).range(0.88, 1.15);
            this.ammo[i]--;
            firingMissile = true;
          }
        }
      } else {
        // Local contact can pull a member a few places forward, never across
        // the entire field. Bound pursuit by assigned ground as well as range.
        const hold = form.stance === 'hold' || m.phase === 'regroup';
        const free = hold ? 3.5 : def.role === 'cavalry' ? 12 : def.role === 'ranged' ? 4.5 : 8;
        const leash = Math.max(3, Math.min(16, free / Math.sqrt(cohesionPull)));
        const err2 = (x - slotX) ** 2 + (z - slotZ) ** 2;
        const outOfPlace = err2 > leash * leash;
        let tgt = this.targetId[i];
        if (tgt >= 0) {
          const tx = kinA[tgt * 4],
            tz = kinA[tgt * 4 + 1];
          const close = (tx - x) ** 2 + (tz - z) ** 2 <= (def.meleeRange + 0.35) ** 2;
          if (
            unpackLifecycle(idArr[tgt]) !== LifecycleState.ALIVE ||
            (!close &&
              (outOfPlace || (tx - slotX) ** 2 + (tz - slotZ) ** 2 > (leash + def.meleeRange + 1) ** 2))
          ) {
            tgt = -1;
            this.targetId[i] = -1;
          }
        }
        if (tgt < 0 && ((i + this.tick) & 3) === 0) {
          const searchR = outOfPlace ? def.meleeRange + 0.3 : leash + def.meleeRange;
          const candidate = grid.findNearestEnemy(x, z, searchR, enemyArmyId, kinA, idArr);
          if (candidate >= 0) {
            const tx = kinA[candidate * 4],
              tz = kinA[candidate * 4 + 1];
            if (
              (tx - x) ** 2 + (tz - z) ** 2 <= (def.meleeRange + 0.35) ** 2 ||
              (tx - slotX) ** 2 + (tz - slotZ) ** 2 <= (leash + def.meleeRange) ** 2
            ) {
              tgt = candidate;
              this.targetId[i] = tgt;
            }
          }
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
                  this.attackCooldown[i] = def.attackCooldown * fatCd * this.rngFor(armyId).range(0.85, 1.2);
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
              this.attackCooldown[i] = def.attackCooldown * fatPenalty * this.rngFor(armyId).range(0.86, 1.16);
              this.stamina[i] = Math.max(0, this.stamina[i] - 0.028 * def.fatigueRate * fatigueMult);
              this.chargeTimer[i] = 0;
            }
          } else {
            // Blend pursuit toward enemy with cohesion pull back toward slot
            const slotDist = Math.hypot(tx - slotX, tz - slotZ);
            const pull = slotDist > leash ? leash / slotDist : 1;
            goalX = slotX + (tx - slotX) * pull;
            goalZ = slotZ + (tz - slotZ) * pull;
            if (form.stance === 'charge' || def.role === 'cavalry') wantSprint = true;
          }
        } else if (form.stance === 'charge' && form.targetFormationIdx >= 0) {
          const ef = this.formations[form.targetFormationIdx];
          if (ef && Math.hypot(ef.centroidX - x, ef.centroidZ - z) < 68) {
            wantSprint = true;
          }
        }
      }

      const lane = this.mission?.passing;
      if (lane?.gap[i]) {
        goalX = lane.x[i];
        goalZ = lane.z[i];
      }
      // Leave a buffer for the crowd solver at the physical map clamp.
      goalX = Math.max(-edgeX, Math.min(edgeX, goalX));
      goalZ = Math.max(-edgeZ, Math.min(edgeZ, goalZ));

      // 5. Inline O(1)-capped spatial separation & scalar crowd-density yield (inspired by FLANKS)
      let corrX = 0;
      let corrZ = 0;
      let scalarDensity = 0;
      const gdx = goalX - x;
      const gdz = goalZ - z;
      const gDist = company ? distance2(gdx, gdz) : Math.hypot(gdx, gdz);
      let space = 1;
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
          const lim = company ? Math.min(24, cnt) : cnt < 14 ? cnt : 14;
          for (let k = 0; k < lim; k++) {
            const j = sortedIdx[start + k];
            if (j === i) continue;
            const j4 = j * 4;
            const dx = x - neighborPosition[j4];
            const dz = z - neighborPosition[j4 + 1];
            const d2 = dx * dx + dz * dz;
            const minSep = radius + kinB[j4 + 2];
            const brakeOuter = minSep + 0.45;
            if (d2 >= brakeOuter * brakeOuter) continue;
            const d = Math.sqrt(d2);
            // Claim room in the requested direction from the common start
            // pose. A blocked rank waits, lateral and departing neighbors can
            // still pass. Separation can move someone even with no clearance.
            if (company && dx * gdx + dz * gdz < -0.45 * d * gDist) {
              space = Math.min(space, Math.max(0, (d - minSep * 0.6) / 0.33));
            }
            if (d < brakeOuter) {
              scalarDensity += (brakeOuter - d) / brakeOuter;
            }
            if (d < minSep) {
              // A crowd of small neighbors must walk around a large game
              // piece instead of carrying it along with the queue.
              const yieldRatio =
                company && life === LifecycleState.ALIVE && radius > 1.25
                  ? Math.min(1, kinB[j4 + 2] ** 2 / (radius * radius))
                  : 1;
              const overlap = (minSep - d) * yieldRatio;
              if (d > 1e-4) {
                const invD = 1 / d;
                corrX += dx * invD * overlap;
                corrZ += dz * invD * overlap;
              } else {
                // Deterministic micro-nudge to resolve exact overlap
                const key = i + (this.crowdOffsets?.[fIdx] ?? 0);
                const ang = (((key * 2654435761) >>> 0) % 360) * (Math.PI / 180);
                corrX += Math.cos(ang) * 0.25;
                corrZ += Math.sin(ang) * 0.25;
              }
            }
          }
        }
      }

      // 6. Desired velocity, slope/forest/stamina speed scaling & scalar braking
      const stam = this.stamina[i];
      const stamSpeedMul = 0.7 + 0.3 * stam;
      let baseMaxSpeed = wantSprint && stam > 0.15 ? def.sprintSpeed : def.speed;
      if (life === LifecycleState.ALIVE) {
        baseMaxSpeed *= tpl.speedMultiplier;
        if (!engagedInMelee && this.targetId[i] < 0 && gDist > 3)
          baseMaxSpeed *= 1 + Math.min(0.28, (gDist - 3) * 0.04 * cohesionPull);
      }
      baseMaxSpeed *= stamSpeedMul * (this.deployment.formations[fIdx].tempo ?? 1);
      if (company?.field) baseMaxSpeed *= company.field.gear.pace * (1 - 0.38 * company.field.stress);
      if (company?.profile.rider && !company.riding) baseMaxSpeed = Math.min(3.8, baseMaxSpeed);

      let desVx = 0;
      let desVz = 0;
      if (
        gDist > 0.18 &&
        !engagedInMelee &&
        (company || def.role !== 'siege' || life === LifecycleState.ROUTING)
      ) {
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
        const speedMag = Math.min(baseMaxSpeed * terrainMul * crowdBrake, gDist * 4.8) * space;
        desVx = dirX * speedMag;
        desVz = dirZ * speedMag;

        const moveYaw =
          company?.intent === 'guard'
            ? form.facing
            : company
              ? (faceLocal ?? heading(dirX, dirZ))
              : Math.atan2(dirX, dirZ);
        const turnRate = def.role === 'cavalry' ? CAVALRY_TURN_RATE : INFANTRY_TURN_RATE;
        if (!company?.field || faceLocal === undefined) yaw = stepAngleToward(yaw, moveYaw, turnRate * dt);
      } else if (!engagedInMelee && !firingMissile && (company || def.role !== 'siege')) {
        // Align facing smoothly to formation facing when holding slot
        const turnRate = def.role === 'cavalry' ? CAVALRY_TURN_RATE : INFANTRY_TURN_RATE;
        const face =
          company && squareAmount(form) > 0.9 && (x - form.anchorX) ** 2 + (z - form.anchorZ) ** 2 > 1
            ? heading(x - form.anchorX, z - form.anchorZ)
            : form.facing;
        if (!company?.field || faceLocal === undefined) yaw = stepAngleToward(yaw, face, turnRate * dt);
      }

      if (faceLocal !== undefined) yaw = stepAngleToward(yaw, faceLocal, INFANTRY_TURN_RATE * dt);

      // Smooth velocity integration + non-oscillating separation correction
      if (company?.profile.rider && company.riding && gDist > 0.18) {
        const facing = Math.max(0, (sine(yaw) * gdx + cosine(yaw) * gdz) / gDist);
        const forward = distance2(desVx, desVz) * facing;
        desVx = sine(yaw) * forward;
        desVz = cosine(yaw) * forward;
      }
      const accelBlend = Math.min(1, dt * 6.5);
      vx = vx + (desVx - vx) * accelBlend;
      vz = vz + (desVz - vz) * accelBlend;

      let gain = CORR_GAIN;
      let blend = dt;
      if (company) {
        // A dense cell can contain many pushing neighbors. Project their
        // combined correction once and reserve a separate locomotion budget.
        const magnitude = corrX * corrX + corrZ * corrZ;
        if (magnitude > 0.64) gain = 0.12 / Math.sqrt(magnitude);
        const speed2 = vx * vx + vz * vz;
        if (speed2 > 16.5 * 16.5) blend = 0.825 / Math.sqrt(speed2);
      }
      const nextX = x + vx * blend + corrX * gain;
      const nextZ = z + vz * blend + corrZ * gain;
      const resolved = this.terrain.resolveObstaclesInto(
        nextX,
        nextZ,
        radius,
        z,
        x,
        !!company,
        this.obstacleScratch,
      );
      let finalX = resolved.x;
      let finalZ = resolved.z;
      let finalVx = resolved.hitObstacle ? vx * 0.35 : vx;
      let finalVz = resolved.hitObstacle ? vz * 0.35 : vz;
      if (this.v4Maneuver?.config.enabled) {
        const guarded = guardAgentCrossingStep(
          this,
          this.v4Maneuver,
          i,
          fIdx,
          x,
          z,
          finalX,
          finalZ,
          finalVx,
          finalVz,
        );
        finalX = guarded.x;
        finalZ = guarded.z;
        finalVx = guarded.vx;
        finalVz = guarded.vz;
      }
      const nextY = this.terrain.getHeight(finalX, finalZ);

      kinA[i4] = finalX;
      kinA[i4 + 1] = finalZ;
      kinA[i4 + 2] = finalVx;
      kinA[i4 + 3] = finalVz;
      kinB[i4] = nextY;
      kinB[i4 + 1] = yaw;

      // 7. Stamina drain / recovery & charge momentum buildup
      const speedNow = company ? distance2(vx, vz) : Math.hypot(vx, vz);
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
      } else if (company?.intent === 'guard' && speedNow <= 0.8) {
        clip = AnimClipId.BLOCK;
      } else if (firingMissile) {
        clip = AnimClipId.SHOOT;
        rate = 1.6;
      } else if (engagedInMelee && !company) {
        clip = AnimClipId.ATTACK;
        rate = 1.35;
      } else if (this.chargeTimer[i] > 0.7 && speedNow > def.speed * 0.95) {
        clip = AnimClipId.CHARGE;
        rate = Math.max(1.3, speedNow * 0.42);
      } else if (speedNow > 0.35) {
        clip = AnimClipId.MARCH;
        rate = Math.max(0.65, speedNow * 0.38);
      }

      let settle = 0;
      if (
        company &&
        !company.riding &&
        life === LifecycleState.ALIVE &&
        anim[i4 + 3] < 0 &&
        (anim[i4] === AnimClipId.SHOOT || (anim[i4] === AnimClipId.ATTACK && faceLocal !== undefined)) &&
        company.intent !== 'guard' &&
        company.intent !== 'wait' &&
        company.intent !== 'reform'
      ) {
        // One bounded gesture per committed action. Publish its exact phase
        // through the spare fall lane even across frame skips and seeking.
        const progress = -anim[i4 + 3] + dt * (anim[i4] === AnimClipId.SHOOT ? 1 : 2);
        if (progress < 1) {
          clip = anim[i4];
          settle = -progress;
        }
      }
      if (company?.riding) {
        // One person and one combined rig. Advance by actual travel so
        // slowing down in a queue also slows the hoof motion.
        const travel = Math.hypot(kinA[i4] - x, kinA[i4 + 1] - z);
        const speed = travel / dt;
        const old = anim[i4];
        if (speed < (old === AnimClipId.IDLE ? 0.31 : 0.13)) {
          clip = AnimClipId.IDLE;
          rate = Math.PI / 5.2;
          settle = old === AnimClipId.IDLE ? Math.max(0, anim[i4 + 3] - dt / 0.9) : 1;
        } else {
          clip =
            speed > (old === AnimClipId.CHARGE ? 4.9 : 5.6)
              ? AnimClipId.CHARGE
              : speed > (old === AnimClipId.MARCH ? 2.1 : 1.7)
                ? AnimClipId.TROT
                : AnimClipId.MARCH;
          const stride = clip === AnimClipId.CHARGE ? 3.902 : clip === AnimClipId.TROT ? 2.408 : 1.393;
          rate = (speed * 2 * Math.PI) / (stride * 5.2);
        }
      } else if (
        (def.role !== 'cavalry' || company?.profile.rider) &&
        def.role !== 'siege' &&
        (clip === AnimClipId.MARCH || clip === AnimClipId.CHARGE || clip === AnimClipId.ROUT)
      ) {
        const dx = kinA[i4] - x,
          dz = kinA[i4 + 1] - z;
        const distance = Math.sqrt(dx * dx + dz * dz);
        rate = dt > 0 ? (distance * ((2 * Math.PI) / FOOT_STRIDE_METRES)) / (dt * 5.2) : 0;
      }
      anim[i4] = clip;
      anim[i4 + 1] = (anim[i4 + 1] + dt * rate * 5.2) % (Math.PI * 200);
      anim[i4 + 2] = rate;
      anim[i4 + 3] = settle;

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
    if (vicLife > LifecycleState.ROUTING) return;

    const vicDef = UNIT_BY_NUMERIC_ID[unpackUnitNumericId(vicId)];
    const vicForm = this.formations[unpackFormationIdx(vicId)];
    atkForm.movement.lastContact = vicForm.movement.lastContact = this.tick;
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
          vicDef.attack * vicDef.antiCavalryBonus * vicTpl.antiCavMultiplier * (1 + atkCharge * 0.45);
        this.applyDamage(attackerIdx, impaleDmg, victimIdx, vicForm);
      }
    }

    // Front-arc shield block
    let blockChance = 0;
    if (isFront && vicLife === LifecycleState.ALIVE) {
      blockChance = Math.min(
        0.75,
        (vicDef.shieldBlock + vicTpl.defenseBonus) * (0.65 + 0.35 * this.stamina[victimIdx]),
      );
    }
    const blocked = this.rngFor(atkForm.armyId).next() < blockChance;

    // Elevation advantage
    const atkH = this.kinematicsB[attackerIdx * 4];
    const vicH = this.kinematicsB[victimIdx * 4];
    const elevMul =
      1 + Math.max(-0.2, Math.min(0.25, (atkH - vicH) * 0.06 * this.assumptions.terrainSlopeEffect));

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
    const jitter = this.rngFor(atkForm.armyId).range(0.84, 1.16);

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
    if (life > LifecycleState.ROUTING) return;

    this.formations[unpackFormationIdx(id)].movement.progressTick = this.tick;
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
      if (this.immediateLosses) {
        if (vicForm.aliveCount > 0) vicForm.aliveCount--;
        if (life === LifecycleState.ROUTING && vicForm.routingCount > 0) vicForm.routingCount--;
      }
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
    const spreadSign = this.symmetricExecution && armyId === 1 ? -1 : 1;
    const spreadX = this.rngFor(armyId).range(-enemyForm.width * 0.45, enemyForm.width * 0.45) * spreadSign;
    const spreadZ = this.rngFor(armyId).range(-enemyForm.depth * 0.45, enemyForm.depth * 0.45) * spreadSign;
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
      if (this.terrain.enclosure && breachedCount >= 2) return false;
      if (breachedCount < 2) {
        const intact = this.terrain.getIntactFortifications();
        if (intact.length > 0) {
          const gate = intact.find((f) => f.isGate);
          const pick =
            gate ??
            intact.find((w) => w.face === 'front' && w.id === 5) ??
            intact[Math.floor(intact.length / 2)];
          tx = pick.centerX + this.rngFor(armyId).range(-4.5, 4.5);
          tz = pick.centerZ + this.rngFor(armyId).range(-2.0, 2.0);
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
            tx = ef.centroidX + this.rngFor(armyId).range(-7, 7);
            tz = ef.centroidZ + this.rngFor(armyId).range(-7, 7);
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
    this.formations[formIdx].movement.progressTick = this.tick;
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

      if (
        age > this.projMeta[p4 + 1] ||
        Math.abs(x1) > this.terrain.halfW ||
        Math.abs(z1) > this.terrain.halfD
      ) {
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
      const fortHit = this.terrain.findFortificationHit(
        x1,
        y1,
        z1,
        kind === ProjectileKind.BOULDER ? 1.5 : 0.4,
      );
      if (fortHit) {
        if (wallDmg > 0 && (!this.terrain.enclosure || (kind === ProjectileKind.BOULDER && armyId === 0))) {
          // Give the garrison time to deploy. The enclosure uses a separate
          // objective scale from optional single walls on other terrain.
          const points = this.terrain.enclosure ? wallDmg * 0.08 : wallDmg;
          const breached = this.terrain.damageFortification(fortHit.id, points);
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
            if (cover > 0.25 && this.rngFor(armyId).next() < cover * 0.35) {
              this.removeProjectile(p);
              continue;
            }
            const vicDef = UNIT_BY_NUMERIC_ID[unpackUnitNumericId(this.identityPacked[hitAgent])];
            const vicForm = this.formations[unpackFormationIdx(this.identityPacked[hitAgent])];
            const vicTpl = FORMATION_TEMPLATES[vicForm.shape];
            const blocked = this.rngFor(armyId).next() < Math.min(0.7, vicDef.shieldBlock + vicTpl.defenseBonus);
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
    let latest = 0;
    for (const f of this.formations) {
      const m = f.movement;
      if (
        f.aliveCount &&
        (f.isRouting || Math.hypot(f.anchorX - m.progressX, f.anchorZ - m.progressZ) >= 2)
      ) {
        m.progressTick = this.tick;
        m.progressX = f.anchorX;
        m.progressZ = f.anchorZ;
      }
      latest = Math.max(latest, m.progressTick);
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
    } else if (!this.projCount && (this.tick - latest) * FIXED_DT >= 90) {
      // A pair of holds (or depleted stationary groups) can coexist
      // indefinitely. No winner is inferred from numbers or elapsed time.
      this.winnerArmyId = 2;
      this.pushEvent(
        'victory',
        0,
        0,
        0,
        -1,
        'Stalemate. Neither side moved or exchanged attacks for 90 seconds.',
      );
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
      {
        armyId: 0,
        initial: 0,
        alive: 0,
        fighting: 0,
        routing: 0,
        withdrawn: 0,
        casualties: 0,
        kills: 0,
        avgMorale: 0,
        avgCohesion: 0,
        avgStamina: 0,
      },
      {
        armyId: 1,
        initial: 0,
        alive: 0,
        fighting: 0,
        routing: 0,
        withdrawn: 0,
        casualties: 0,
        kills: 0,
        avgMorale: 0,
        avgCohesion: 0,
        avgStamina: 0,
      },
    ];
    const weight = [0, 0];

    for (const f of this.formations) {
      const s = out[f.armyId];
      s.initial += f.initialCount;
      // Decision metrics are sampled at 4Hz. Count current lifecycle flags for reporting.
      let alive = 0,
        routing = 0,
        withdrawn = 0;
      for (let i = f.startAgentIdx; i < f.startAgentIdx + f.initialCount; i++) {
        const life = unpackLifecycle(this.identityPacked[i]);
        if (life <= LifecycleState.ROUTING) alive++;
        if (life === LifecycleState.ROUTING) routing++;
        if (life === LifecycleState.WITHDRAWN) withdrawn++;
      }
      s.alive += alive + withdrawn;
      s.withdrawn += withdrawn;
      s.routing += routing;
      s.fighting += alive - routing;
      s.casualties += f.initialCount - alive - withdrawn;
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
    let withdrawn = 0;
    for (let i = 0; i < this.agentCount; i++) {
      const life = unpackLifecycle(this.identityPacked[i]);
      if (life === LifecycleState.ALIVE) alive++;
      else if (life === LifecycleState.ROUTING) {
        alive++;
        routing++;
      } else if (life === LifecycleState.WITHDRAWN) {
        withdrawn++;
        alive++;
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
      withdrawn,
      dead,
      activeProjectiles: this.projCount,
    };
  }

  pickNearestAgent(x: number, z: number, maxDist = 4.5): number {
    let best = -1;
    let bestD2 = maxDist * maxDist;
    this.grid.forEachInRadius(x, z, maxDist, 0x3, 32, (idx) => {
      if (unpackLifecycle(this.identityPacked[idx]) > LifecycleState.ROUTING) return;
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

  /** Current positions and actual reachable slots for a paused, selected group.
   * Return scalar copies. Both the command state and slot ownership stay private. */
  inspectSlots(group: number) {
    const points: {
      member: number;
      slot: number;
      x: number;
      z: number;
      targetX: number;
      targetZ: number;
      distance: number;
      seated: boolean;
    }[] = [];
    const f = this.formations[group];
    if (!this.mission || !f) return points;
    const c = cosine(f.facing),
      s = sine(f.facing);
    for (let i = f.startAgentIdx; i < f.startAgentIdx + f.initialCount; i++) {
      if (unpackLifecycle(this.identityPacked[i]) > LifecycleState.ROUTING) continue;
      const x = this.kinematicsA[4 * i],
        z = this.kinematicsA[4 * i + 1],
        slot = this.slotIndex[i];
      const goal = this.movement.slot(
        f,
        slot,
        x,
        z,
        c,
        s,
        this.mission.current.groups[group].field?.sections,
      );
      points.push({
        member: i,
        slot,
        x,
        z,
        targetX: goal.x,
        targetZ: goal.z,
        distance: distance2(goal.x - x, goal.z - z),
        seated: !!this.mission.carried[i],
      });
    }
    return points;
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
      ...(this.mission ? { mission: this.mission.snapshot(), missionFlags: this.mission.flags.slice() } : {}),
      ...(this.convoy ? { convoy: this.convoy.snapshot() } : {}),
      ...(this.v4Movement?.config.enabled ? { v4Movement: cloneV4MovementState(this.v4Movement) } : {}),
      ...(this.v4Maneuver?.config.enabled ? { v4Maneuver: cloneV4ManeuverState(this.v4Maneuver) } : {}),
      ...(this.v4Logistics?.config.enabled ? { v4Logistics: cloneV4LogisticsState(this.v4Logistics) } : {}),
      ...(this.v4Deputies?.enabled ? { v4Deputies: cloneV4DeputiesState(this.v4Deputies) } : {}),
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
      ...(this.scenario.commanders || this.mission ? { orders: copyOrders(this.orders) } : {}),
    };
  }

  captureFormations(): SimSnapshot['formations'] {
    return this.formations.map((f) => ({
      stance: f.stance,
      movement: copyMovement(f.movement),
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
    checkSnapshotShape(this, snap);
    const orders: OrderHistory = snap.orders ? copyOrders(snap.orders) : [[], []];
    const maneuvers = snap.v4Maneuver ? cloneV4ManeuverState(snap.v4Maneuver) : undefined;
    const supplies = snap.v4Logistics ? cloneV4LogisticsState(snap.v4Logistics) : undefined;
    const deputies = snap.v4Deputies ? cloneV4DeputiesState(snap.v4Deputies) : undefined;
    const traffic = snap.v4Movement ? cloneV4MovementState(snap.v4Movement) : undefined;
    const convoy = snap.convoy && structuredClone(snap.convoy);
    if (this.mission) this.mission.restore(snap.mission!, snap.missionFlags!);
    if (this.convoy) this.convoy.current = convoy!;
    this.v4Movement = traffic;
    this.v4Maneuver = maneuvers;
    this.v4Logistics = supplies;
    this.v4Deputies = deputies;
    Object.assign(this.assumptions, snap.assumptions);
    this.orders = orders;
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
      Object.assign(this.formations[i], snap.formations[i], {
        movement: copyMovement(snap.formations[i].movement),
      });
    }
    this.recentEvents.length = 0;
    this.grid.rebuild(this.kinematicsA, this.identityPacked, this.agentCount, this.mission?.carried);
  }

  /** Includes immutable world inputs plus all future-affecting state, excluding derived caches and UI events. */
  getStateDigest(): string {
    return digestState({
      scenario: this.scenario,
      maxHp: this.maxHp,
      snapshot: this.captureSnapshot(),
      formations: this.formations,
    });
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
