/**
 * Deterministic offline audit fixtures exercising BattleLab's real V3
 * BattleSimulation, MarkerGame, Playback, applyFrame, DisplayMotion, and Crowd
 * pipelines across guard, relay, support, and mounted roles (both historical
 * packs and procedural fallback, near LOD0 and far LOD3 impostors).
 *
 * Uses only public presets (`createMission`) and synthetic fixed poses — zero
 * private saves, zero runtime mutations.
 *
 * License: MIT.
 */

import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type * as ThreeTypes from 'three';
import { createMission, type ModelId, type ScenarioV1, type UnitTypeId } from '@battlelab/scenario-schema';
import {
  AnimClipId,
  BattleSimulation,
  LifecycleState,
  unpackLifecycle,
  withLifecycle,
} from '@battlelab/simulation-core';
import { DisplayMotion } from '@battlelab/renderer';
import { Crowd } from '../../packages/renderer/src/Crowd';
import { Playback, applyFrame, encode, type Frame } from '../../apps/web/src/playback';

const rendererReq = createRequire(new URL('../../packages/renderer/package.json', import.meta.url));
const THREE: typeof ThreeTypes = rendererReq('three');
import {
  evaluateCaseTrace,
  isDisplayActionActive,
  resolveShaderDisplayState,
} from './evaluator';
import type {
  AuditCaseResult,
  AuditTracePoint,
  ClipSupportNote,
  DisplayPathKind,
  RenderedStageSample,
} from './types';

const LIFECYCLE_NAMES = ['ALIVE', 'ROUTING', 'DYING', 'DEAD', 'WITHDRAWN'] as const;

/** Detect from shipped shader source whether HistoricalModels.ts handles negative aAnim.w for ATTACK(3). */
export function detectShaderCapabilities(repoRoot = process.cwd()): {
  shaderSupportsAttackNegW: boolean;
  crowdMapsHistoricalBlock: boolean;
} {
  const hm = readFileSync(resolve(repoRoot, 'packages/renderer/src/HistoricalModels.ts'), 'utf8');
  const cr = readFileSync(resolve(repoRoot, 'packages/renderer/src/Crowd.ts'), 'utf8');
  return {
    shaderSupportsAttackNegW: hm.includes('clipId==3.') && hm.includes('aAnim.w<0.'),
    crowdMapsHistoricalBlock: cr.includes('historicalFootClip'),
  };
}

/** Lightweight stub model table so Crowd.sync() populates real historical/mounted draw batches in Node without GPU textures. */
function makeStubKitModels(kit: string) {
  const isMounted = kit === 'outrider' || kit === 'warden';
  return [0, 1, 2].map(() => {
    const geometry = new THREE.BoxGeometry(0.5, 1.7, 0.5);
    const atlas = new THREE.DataTexture(new Uint8Array(4), 1, 1);
    const motion = new THREE.DataTexture(new Uint16Array(4), 1, 1, THREE.RGBAFormat, THREE.HalfFloatType);
    return isMounted
      ? { geometry, atlas, motion, hair: new THREE.DataTexture(new Uint8Array(4), 1, 1) }
      : { geometry, atlas, motion };
  });
}

function makeFixedPairScenario(opts: {
  unitType: UnitTypeId;
  model?: ModelId;
  rider?: 'outrider' | 'warden';
  faction0?: string;
  count?: number;
  targetCount?: number;
  x0?: number;
  z0?: number;
  z1?: number;
  duty?: 'line' | 'wing' | 'reserve' | 'relief';
  platforms?: number;
}): ScenarioV1 {
  const s = createMission('crossroads');
  const a = structuredClone(s.formations[0]);
  const b = structuredClone(s.formations.at(-1)!);
  if (opts.faction0) s.armies[0].factionId = opts.faction0;
  Object.assign(a, {
    id: 'audit_actor',
    name: 'Audit Actor',
    armyId: 0,
    unitType: opts.unitType,
    count: opts.count ?? 1,
    x: opts.x0 ?? 0,
    z: opts.z0 ?? 0,
    facing: Math.PI,
    shape: 'line',
    stance: 'hold',
    duty: opts.duty ?? 'line',
    drill: 'flexible',
    ...(opts.model ? { model: opts.model } : {}),
    ...(opts.rider ? { rider: opts.rider } : {}),
    ...(opts.platforms ? { platforms: opts.platforms } : {}),
  });
  Object.assign(b, {
    id: 'audit_target',
    name: 'Audit Target',
    armyId: 1,
    unitType: 'heavy_infantry',
    count: opts.targetCount ?? 1,
    x: 0,
    z: opts.z1 ?? -30,
    facing: 0,
    shape: 'line',
    stance: 'hold',
    duty: 'line',
    drill: 'flexible',
    model: 'procedural',
  });
  s.formations = [a, b];
  return s;
}

/** Build a Frame directly from an authoritative BattleSimulation using the real encode() path. */
function encodeFrameFromSim(sim: BattleSimulation, serial: number, elapsedTicks = 1): Frame {
  const capacity = 4 * (sim.agentCount * 11 + 8192 * 10);
  const buffer = new ArrayBuffer(capacity);
  const bytes = encode(sim, buffer, elapsedTicks);
  return {
    generation: 1,
    sequence: 1,
    serial,
    buffer,
    tick: sim.tick,
    winner: sim.winnerArmyId,
    rng: sim.rng.getState(),
    projectiles: sim.projCount,
    bytes,
    formation: sim.captureFormations(),
    mission: sim.mission?.snapshot(),
    tape: sim.mission ? structuredClone(sim.mission.spec.orders) : undefined,
    walls: sim.terrain.cloneFortificationHp(),
    stats: sim.historyStats,
    events: [],
    samples: [],
    stepMs: 0,
    backlog: 0,
    dropped: 0,
    factor: 1,
    sentAt: 0,
  };
}

interface ExtractedInstance {
  rendered: boolean;
  lod: number;
  displayPath: DisplayPathKind;
  aPose: [number, number, number, number];
  aAnim: [number, number, number, number];
}

/**
 * Inspect the actual CPU GPU-upload buffers produced by Crowd.sync() for agent 0.
 * Uses Crowd's private `groups` structure read-only via runtime inspection — zero edits to Crowd.ts!
 */
function extractAgentInstanceFromCrowd(
  crowd: Crowd,
  agentIdx: number,
  isMountedKit: boolean,
  isCavalryUnit: boolean,
): ExtractedInstance {
  const groups = (
    crowd as unknown as {
      groups: Array<{
        kit?: string;
        unit: string;
        indices: number[];
        draws: Array<{
          lod: number;
          count: number;
          impostor?: unknown;
          values: { array: Float32Array };
        }>;
      }>;
    }
  ).groups;

  for (const g of groups) {
    if (!g.indices.includes(agentIdx)) continue;
    const historical = g.draws.length === 4;
    for (const d of g.draws) {
      if (d.count <= 0) continue;
      // Match instance slot by position proximity or index 0 when single actor in group
      const slot = 0;
      const off = slot * 12;
      const arr = d.values.array;
      const aPose: [number, number, number, number] = [
        Math.round(arr[off] * 1e4) / 1e4,
        Math.round(arr[off + 1] * 1e4) / 1e4,
        Math.round(arr[off + 2] * 1e4) / 1e4,
        Math.round(arr[off + 3] * 1e4) / 1e4,
      ];
      const aAnim: [number, number, number, number] = [
        Math.round(arr[off + 4] * 1e4) / 1e4,
        Math.round(arr[off + 5] * 1e4) / 1e4,
        Math.round(arr[off + 6] * 1e4) / 1e4,
        Math.round(arr[off + 7] * 1e4) / 1e4,
      ];
      const isImp = !!d.impostor || d.lod === 3;
      const displayPath: DisplayPathKind = isImp
        ? historical
          ? isMountedKit
            ? 'impostor_historical_mounted'
            : 'impostor_historical_foot'
          : isCavalryUnit
            ? 'impostor_procedural_mounted'
            : 'impostor_procedural_foot'
        : historical
          ? isMountedKit
            ? 'historical_mounted'
            : 'historical_foot'
          : isCavalryUnit
            ? 'procedural_mounted'
            : 'procedural_foot';

      return { rendered: true, lod: d.lod, displayPath, aPose, aAnim };
    }
  }

  return {
    rendered: false,
    lod: -1,
    displayPath: 'hidden',
    aPose: [0, 0, 0, 0],
    aAnim: [0, 0, 0, 0],
  };
}

function makeCameraAtDistance(x: number, y: number, z: number, dist: number): ThreeTypes.PerspectiveCamera {
  const cam = new THREE.PerspectiveCamera(45, 1.5, 0.5, 1000);
  cam.position.set(x, y + Math.max(2.2, dist * 0.14), z + dist);
  cam.lookAt(x, y + 1.0, z);
  cam.updateMatrixWorld(true);
  cam.updateProjectionMatrix();
  return cam;
}

class AuditHarness {
  readonly sim: BattleSimulation;
  readonly view: BattleSimulation;
  readonly motion: DisplayMotion;
  readonly crowd: Crowd;
  private serial = 0;
  private prevClose = 0;
  private prevSpent = 0;
  private prevActionFrameFloat: number | null = null;
  private prevActionWasActive = false;
  readonly caps: ReturnType<typeof detectShaderCapabilities>;
  readonly isMountedKit: boolean;
  readonly isCavalryUnit: boolean;

  constructor(
    scenario: ScenarioV1,
    private readonly enableHistorical: boolean,
    caps: ReturnType<typeof detectShaderCapabilities>,
  ) {
    this.caps = caps;
    this.sim = new BattleSimulation(scenario, true);
    this.view = new BattleSimulation(scenario, false);
    this.motion = new DisplayMotion(this.view);
    this.crowd = new Crowd(async (kit) => makeStubKitModels(kit));
    this.isCavalryUnit = scenario.formations[0].unitType === 'cavalry';
    this.isMountedKit =
      this.enableHistorical &&
      this.isCavalryUnit &&
      scenario.formations[0].model !== 'procedural';
  }

  async init() {
    this.crowd.load(this.view, this.enableHistorical);
    // Let stub loadKit microtasks resolve so Crowd.setup() creates 4-LOD historical draws
    await Promise.resolve();
    await Promise.resolve();
    const f0 = encodeFrameFromSim(this.sim, ++this.serial, 1);
    applyFrame(this.view, f0, true, this.motion, false);
    this.prevClose = this.sim.mission!.current.groups[0].stats.close;
    this.prevSpent = this.sim.mission!.current.groups[0].stats.spent;
  }

  pinActorAndTarget(opts: {
    actorIntent?: string;
    actorZ?: number;
    actorStationary?: boolean;
    actorGoalZ?: number;
    targetZ?: number;
    splitTargetSpreadX?: number;
    actorCooldown?: number;
    targetCooldown?: number;
    contact?: { x: number; z: number; seen: boolean; tick: number } | null;
    tokens?: number;
    ammo?: number;
  }) {
    const g0 = this.sim.mission!.current.groups[0];
    const g1 = this.sim.mission!.current.groups[1];
    const f0 = this.sim.formations[0];
    const f1 = this.sim.formations[1];
    if (opts.actorIntent) {
      g0.intent = opts.actorIntent as typeof g0.intent;
      g0.lock = opts.actorIntent as typeof g0.lock;
      g0.until = 9999;
    }
    g1.intent = 'hold';
    g1.lock = 'hold';
    g1.until = 9999;
    if (opts.actorZ !== undefined) {
      const dz = opts.actorZ - f0.anchorZ;
      if (Math.abs(dz) > 1e-6) {
        f0.anchorZ += dz;
        f0.centroidZ += dz;
        this.sim.kinematicsA[1] += dz;
        this.sim.prevPose[1] += dz;
      }
      g0.goalX = f0.anchorX;
      g0.goalZ = opts.actorGoalZ ?? f0.anchorZ;
      f0.movement.nextX = g0.goalX;
      f0.movement.nextZ = g0.goalZ;
      f0.movement.trace = [];
      f0.movement.traceTick = -1;
    } else if (opts.actorGoalZ !== undefined) {
      f0.anchorZ = opts.actorGoalZ;
      g0.goalX = f0.anchorX;
      g0.goalZ = opts.actorGoalZ;
      f0.movement.nextX = g0.goalX;
      f0.movement.nextZ = opts.actorGoalZ;
      f0.movement.trace = [];
      f0.movement.traceTick = -1;
    }
    if (opts.actorStationary) {
      this.sim.kinematicsA[2] = 0;
      this.sim.kinematicsA[3] = 0;
      g0.goalX = f0.anchorX;
      g0.goalZ = f0.anchorZ;
      f0.movement.nextX = f0.anchorX;
      f0.movement.nextZ = f0.anchorZ;
      f0.movement.trace = [];
      f0.movement.traceTick = -1;
    }
    if (opts.targetZ !== undefined) {
      f1.anchorX = f1.centroidX = 0;
      f1.anchorZ = f1.centroidZ = opts.targetZ;
      g1.goalX = 0;
      g1.goalZ = opts.targetZ;
      f1.movement.trace = [];
      f1.movement.traceTick = -1;
      for (let j = 0; j < f1.initialCount; j++) {
        const idx = f1.startAgentIdx + j;
        const xOff =
          opts.splitTargetSpreadX !== undefined && f1.initialCount > 1
            ? (j === 0 ? -1 : 1) * opts.splitTargetSpreadX
            : 0;
        this.sim.kinematicsA[idx * 4] = this.sim.prevPose[idx * 4] = xOff;
        this.sim.kinematicsA[idx * 4 + 1] = this.sim.prevPose[idx * 4 + 1] = opts.targetZ;
        this.sim.kinematicsA[idx * 4 + 2] = 0;
        this.sim.kinematicsA[idx * 4 + 3] = 0;
      }
    }
    if (opts.actorCooldown !== undefined) this.sim.attackCooldown[0] = opts.actorCooldown;
    if (opts.targetCooldown !== undefined) {
      for (let j = 0; j < f1.initialCount; j++) {
        this.sim.attackCooldown[f1.startAgentIdx + j] = opts.targetCooldown;
      }
    }
    if (opts.contact !== undefined) {
      g0.contact = opts.contact
        ? {
            group: 1,
            x: opts.contact.x,
            z: opts.contact.z,
            seen: opts.contact.seen,
            tick: opts.contact.tick,
            signal: false,
          }
        : null;
    }
    if (opts.tokens !== undefined) g0.tokens = opts.tokens;
    if (opts.ammo !== undefined) this.sim.ammo[0] = opts.ammo;
    this.sim.grid.rebuild(
      this.sim.kinematicsA,
      this.sim.identityPacked,
      this.sim.agentCount,
      this.sim.mission?.carried,
    );
  }

  sampleCurrent(
    stepIndex: number,
    phaseLabel: string,
    opts: {
      alpha: number;
      frameMode: 'normal' | 'skipped_3' | 'paused' | 'seek' | 'reset';
      cameraDist?: number;
      rendered?: RenderedStageSample;
      elapsedTicks?: number;
      snap?: boolean;
      continuous?: boolean;
      skipApply?: boolean;
    },
  ): AuditTracePoint {
    if (!opts.skipApply) {
      const fr = encodeFrameFromSim(this.sim, ++this.serial, opts.elapsedTicks ?? 1);
      applyFrame(
        this.view,
        fr,
        opts.snap ?? false,
        this.motion,
        opts.continuous ?? !(opts.snap ?? false),
      );
      if (opts.snap) this.motion.cut++;
    }
    const camDist = opts.cameraDist ?? 12;
    const cam = makeCameraAtDistance(
      this.view.kinematicsA[0],
      this.view.kinematicsB[0],
      this.view.kinematicsA[1],
      camDist,
    );
    this.crowd.sync(this.view, cam, opts.alpha, 'balanced', false, this.motion, 0);
    const inst = extractAgentInstanceFromCrowd(
      this.crowd,
      0,
      this.isMountedKit,
      this.isCavalryUnit,
    );
    const resolved = resolveShaderDisplayState(inst.displayPath, inst.aAnim, {
      shaderSupportsAttackNegW: this.caps.shaderSupportsAttackNegW,
    });

    const g0 = this.sim.mission!.current.groups[0];
    const closeNow = g0.stats.close;
    const spentNow = g0.stats.spent;
    const closeDelta = Math.max(0, closeNow - this.prevClose);
    const spentDelta = Math.max(0, spentNow - this.prevSpent);
    if (!opts.skipApply && opts.frameMode === 'normal') {
      this.prevClose = closeNow;
      this.prevSpent = spentNow;
    }

    const life = unpackLifecycle(this.sim.identityPacked[0]);
    let eventKind: AuditTracePoint['authoritative']['eventKind'] = 'none';
    if (closeDelta > 0) eventKind = g0.riding ? 'mounted_contact' : 'close_contact';
    else if (spentDelta > 0) eventKind = 'marker_shot';
    else if (life === LifecycleState.DYING && this.sim.animLive[0] === AnimClipId.FALL) eventKind = 'exit_fall';
    else if (life === LifecycleState.WITHDRAWN) eventKind = 'exit_withdrawn';

    const eventFired = closeDelta > 0 || spentDelta > 0;

    // Detect outgoing blend rewind (action frame moving BACKWARD during outgoing blend!)
    const outgoingBlendFromAction =
      resolved.blendWeight > 0.01 && isDisplayActionActive(resolved.blendFromAction);
    const isReversingOneShot =
      outgoingBlendFromAction &&
      this.prevActionWasActive &&
      this.prevActionFrameFloat !== null &&
      resolved.actionFrameFloat !== null &&
      inst.aAnim[3] < 0 &&
      resolved.actionFrameFloat < this.prevActionFrameFloat - 1.0;

    const isArbitraryPhaseOutgoingBlend =
      outgoingBlendFromAction && resolved.usesArbitraryPhaseForOneShot;

    if (opts.frameMode === 'normal') {
      if (isDisplayActionActive(resolved.currentAction) && resolved.actionFrameFloat !== null) {
        this.prevActionWasActive = true;
        this.prevActionFrameFloat = resolved.actionFrameFloat;
      } else if (!outgoingBlendFromAction) {
        this.prevActionWasActive = false;
        this.prevActionFrameFloat = null;
      }
    }

    return {
      stepIndex,
      phaseLabel,
      authoritative: {
        tick: this.sim.tick,
        timeSec: Math.round(this.sim.time * 1e4) / 1e4,
        lifecycle: life,
        lifecycleName: LIFECYCLE_NAMES[life] ?? String(life),
        intent: g0.intent,
        speed: Math.round(Math.hypot(this.sim.kinematicsA[2], this.sim.kinematicsA[3]) * 1e4) / 1e4,
        targetId: this.sim.targetId[0],
        ammo: this.sim.ammo[0],
        tokens: g0.tokens,
        riding: g0.riding,
        carried: !!this.sim.mission?.carried[0],
        statsCloseTotal: closeNow,
        statsSpentTotal: spentNow,
        eventFired,
        eventKind,
        simAnimClip: this.sim.animLive[0],
        simAnimPhase: Math.round(this.sim.animLive[1] * 1e4) / 1e4,
        simAnimRate: Math.round(this.sim.animLive[2] * 1e4) / 1e4,
        simAnimFallOrProgress: Math.round(this.sim.animLive[3] * 1e4) / 1e4,
      },
      cpu: {
        alpha: opts.alpha,
        frameMode: opts.frameMode,
        cameraDistanceMetres: camDist,
        rendered: inst.rendered,
        lod: inst.lod,
        displayPath: inst.displayPath,
        aPose: inst.aPose,
        aAnim: inst.aAnim,
        resolvedCurrentAction: resolved.currentAction,
        resolvedBlendFromAction: resolved.blendFromAction,
        resolvedBlendWeight: resolved.blendWeight,
        resolvedActionFrameFloat: resolved.actionFrameFloat,
        isReversingOneShot,
        isArbitraryPhaseOutgoingBlend,
      },
      rendered: opts.rendered ?? {
        measured: false,
        reasonIfUnmeasured: 'CPU Node audit (Stage 3 populated by tools/action-audit/webgl-audit.mjs)',
      },
    };
  }

  dispose() {
    this.crowd.dispose();
  }
}

/**
 * Execute all 10 offline audit scenarios against the currently checked-out runtime.
 */
export async function runCpuAuditSuite(repoRoot = process.cwd()): Promise<AuditCaseResult[]> {
  const caps = detectShaderCapabilities(repoRoot);
  const results: AuditCaseResult[] = [];

  // === CASE 1: Stationary Guard (Historical rome kit) — Near LOD0 & Far LOD3 Impostor ===
  {
    const scenario = makeFixedPairScenario({
      unitType: 'heavy_infantry',
      model: 'rome',
      z0: 0,
      z1: -80,
    });
    const h = new AuditHarness(scenario, true, caps);
    await h.init();
    const samples: AuditTracePoint[] = [];
    let step = 0;
    for (let t = 0; t < 24; t++) {
      h.pinActorAndTarget({
        actorIntent: 'guard',
        actorZ: 0,
        actorStationary: true,
        targetZ: -80,
        contact: null,
      });
      h.sim.step();
      // First 12 ticks at near LOD0 (12 m), next 12 ticks at far LOD3 impostor (260 m)
      const dist = t < 12 ? 12 : 260;
      samples.push(
        h.sampleCurrent(step++, t < 12 ? `guard_near_t${h.sim.tick}` : `guard_far_t${h.sim.tick}`, {
          alpha: 1,
          frameMode: 'normal',
          cameraDist: dist,
        }),
      );
    }
    h.dispose();
    const notes: ClipSupportNote[] = [
      {
        role: 'guard',
        displayPath: 'historical_foot',
        classification: 'intentionally_shared',
        note: '0 A.D. historical foot GLBs contain 4 rows (idle, march, attack, fall) and no dedicated BLOCK/guard pose; V3 remaps BLOCK to idle in 8e18cd9 (missing in 0485c90 where BLOCK>2.5 played attack row 16).',
      },
    ];
    results.push(
      evaluateCaseTrace({
        caseId: 'guard_hist_stationary_near_and_far',
        title: 'Stationary guard (historical rome, near LOD0 -> far LOD3)',
        role: 'guard',
        unitType: 'heavy_infantry',
        modelChoice: 'rome',
        description:
          'No-action negative control: stationary guard inside crossroads zone with no opponent in sight, audited at both near LOD0 (12 m) and far LOD3 impostor (260 m).',
        expectations: {
          allowFiniteFollowThroughSec: 0,
          expectZeroActions: true,
          checkNearFarDetailChange: true,
        },
        clipSupportNotes: notes,
        samples,
      }),
    );
  }

  // === CASE 2: Stationary Guard (Procedural fallback) — Near LOD0 & Far LOD3 Impostor ===
  {
    const scenario = makeFixedPairScenario({
      unitType: 'heavy_infantry',
      model: 'procedural',
      z0: 0,
      z1: -80,
    });
    const h = new AuditHarness(scenario, true, caps);
    await h.init();
    const samples: AuditTracePoint[] = [];
    let step = 0;
    for (let t = 0; t < 24; t++) {
      h.pinActorAndTarget({
        actorIntent: 'guard',
        actorZ: 0,
        actorStationary: true,
        targetZ: -80,
        contact: null,
      });
      h.sim.step();
      const dist = t < 12 ? 12 : 260;
      samples.push(
        h.sampleCurrent(step++, t < 12 ? `proc_guard_near_t${h.sim.tick}` : `proc_guard_far_t${h.sim.tick}`, {
          alpha: 1,
          frameMode: 'normal',
          cameraDist: dist,
        }),
      );
    }
    h.dispose();
    const notes: ClipSupportNote[] = [
      {
        role: 'guard',
        displayPath: 'procedural_foot',
        classification: 'intentionally_static',
        note: 'Procedural near geometry has an explicit shield-raised BLOCK pose (ProceduralUnitGeometry.ts:712), whereas Impostors.ts:49 bakes only [idle, march, attack, fall] and Impostors.ts:114 maps BLOCK (4 > 2.5) to attack column 8!',
      },
    ];
    results.push(
      evaluateCaseTrace({
        caseId: 'guard_proc_stationary_near_and_far',
        title: 'Stationary guard (procedural fallback, near LOD0 -> far LOD3)',
        role: 'guard',
        unitType: 'heavy_infantry',
        modelChoice: 'procedural',
        description:
          'No-action negative control on procedural fallback across near/far detail switch (tests whether far impostor leaks BLOCK into ATTACK).',
        expectations: {
          allowFiniteFollowThroughSec: 0,
          expectZeroActions: true,
          checkNearFarDetailChange: true,
        },
        clipSupportNotes: notes,
        samples,
      }),
    );
  }

  // === CASE 3: Isolated One-Shot Close Action + Outgoing Blend + Skipped Frames (Historical rome) ===
  {
    const scenario = makeFixedPairScenario({
      unitType: 'sword_cohort',
      model: 'rome',
      z0: 0,
      z1: -1.8,
    });
    const h = new AuditHarness(scenario, true, caps);
    await h.init();
    const samples: AuditTracePoint[] = [];
    let step = 0;

    // Advance 3 quiet ticks with enemy far, then place enemy within reach (-1.8m) on tick 4,
    // wait for exactly 1 close event, then hold enemy at -1.8m with long cooldown so no second event fires.
    let firedTick = -1;
    for (let t = 0; t < 28; t++) {
      const inRange = t >= 3;
      h.pinActorAndTarget({
        actorIntent: 'hold',
        actorZ: 0,
        actorStationary: true,
        targetZ: inRange ? -1.8 : -60,
        actorCooldown: firedTick >= 0 ? 5.0 : t === 3 ? 0 : 1.0,
        targetCooldown: 30,
        contact: null,
      });
      h.sim.step();
      if (firedTick < 0 && h.sim.mission!.current.groups[0].stats.close > 0) {
        firedTick = h.sim.tick;
      }
      // Apply frame ONCE, then sample BOTH alpha=0.5 (sub-tick interpolation!) and alpha=1.0!
      const sHalf = h.sampleCurrent(step++, `t${h.sim.tick}_a0.5`, {
        alpha: 0.5,
        frameMode: 'normal',
      });
      const sFull = h.sampleCurrent(step++, `t${h.sim.tick}_a1.0`, {
        alpha: 1.0,
        frameMode: 'normal',
        skipApply: true,
      });
      samples.push(sHalf, sFull);
    }
    h.dispose();

    // Now run identical deterministic scenario with SKIPPED presentation frames (publish every 3rd tick!)
    const hSkip = new AuditHarness(scenario, true, caps);
    await hSkip.init();
    let skipFired = -1;
    for (let t = 0; t < 28; t++) {
      const inRange = t >= 3;
      hSkip.pinActorAndTarget({
        actorIntent: 'hold',
        actorZ: 0,
        actorStationary: true,
        targetZ: inRange ? -1.8 : -60,
        actorCooldown: skipFired >= 0 ? 5.0 : t === 3 ? 0 : 1.0,
        targetCooldown: 30,
        contact: null,
      });
      hSkip.sim.step();
      if (skipFired < 0 && hSkip.sim.mission!.current.groups[0].stats.close > 0) {
        skipFired = hSkip.sim.tick;
      }
      // Publish only on ticks congruent to 1 mod 3 so a 1-tick event at t=3 falls strictly between publications!
      if (t % 3 === 1) {
        samples.push(
          hSkip.sampleCurrent(step++, `skip3_t${hSkip.sim.tick}`, {
            alpha: 1.0,
            frameMode: 'skipped_3',
            elapsedTicks: 3,
          }),
        );
      }
    }
    hSkip.dispose();

    results.push(
      evaluateCaseTrace({
        caseId: 'guard_one_shot_close_and_outgoing_blend',
        title: 'One-shot close action + outgoing blend + frame skips (historical rome)',
        role: 'guard',
        unitType: 'sword_cohort',
        modelChoice: 'rome',
        description:
          'Single isolated authoritative MarkerGame close event observed at alpha=0.5 and alpha=1.0 through completion and outgoing 150 ms blend, plus 3-tick skipped presentation comparison.',
        expectations: {
          allowFiniteFollowThroughSec: 0.55,
          expectZeroActions: false,
          expectedAuthoritativeEvents: 1,
          expectActionVisibleNormal: true,
          expectActionVisibleSkipped: true,
        },
        clipSupportNotes: [
          {
            role: 'guard',
            displayPath: 'historical_foot',
            classification: 'supported',
            note: 'Historical 0 A.D. packs provide an 8-keyframe attack row (rows 16..23).',
          },
        ],
        samples,
      }),
    );
  }

  // === CASE 4: Isolated Close Action on Procedural Fallback ===
  {
    const scenario = makeFixedPairScenario({
      unitType: 'sword_cohort',
      model: 'procedural',
      z0: 0,
      z1: -1.8,
    });
    const h = new AuditHarness(scenario, true, caps);
    await h.init();
    const samples: AuditTracePoint[] = [];
    let step = 0;
    let firedTick = -1;
    for (let t = 0; t < 24; t++) {
      h.pinActorAndTarget({
        actorIntent: 'hold',
        actorZ: 0,
        actorStationary: true,
        targetZ: t >= 3 ? -1.8 : -60,
        actorCooldown: firedTick >= 0 ? 5.0 : t === 3 ? 0 : 1.0,
        targetCooldown: 30,
        contact: null,
      });
      h.sim.step();
      if (firedTick < 0 && h.sim.mission!.current.groups[0].stats.close > 0) firedTick = h.sim.tick;
      samples.push(
        h.sampleCurrent(step++, `proc_t${h.sim.tick}_a0.5`, { alpha: 0.5, frameMode: 'normal' }),
        h.sampleCurrent(step++, `proc_t${h.sim.tick}_a1.0`, { alpha: 1.0, frameMode: 'normal', skipApply: true }),
      );
    }
    h.dispose();
    results.push(
      evaluateCaseTrace({
        caseId: 'guard_one_shot_procedural',
        title: 'One-shot close action (procedural fallback)',
        role: 'guard',
        unitType: 'sword_cohort',
        modelChoice: 'procedural',
        description:
          'Single close event on procedural fallback verifying single swing arc and documenting absence of aAnim.z outgoing blend on procedural shader.',
        expectations: {
          allowFiniteFollowThroughSec: 0.55,
          expectZeroActions: false,
          expectedAuthoritativeEvents: 1,
          expectActionVisibleNormal: true,
        },
        clipSupportNotes: [
          {
            role: 'guard',
            displayPath: 'procedural_foot',
            classification: 'supported',
            note: 'Procedural shader uses -1.9*sin(-deathP*pi) on 8e18cd9 (looping sin(ph*1.8) on 0485c90) and intentionally ignores aAnim.z outgoing blend.',
          },
        ],
        samples,
      }),
    );
  }

  // === CASE 5: Repeated Separated Events (2 close contacts separated by cooldown) ===
  {
    const scenario = makeFixedPairScenario({
      unitType: 'sword_cohort',
      model: 'rome',
      z0: 0,
      z1: -1.8,
    });
    const h = new AuditHarness(scenario, true, caps);
    await h.init();
    const samples: AuditTracePoint[] = [];
    let step = 0;
    let eventsSeen = 0;
    for (let t = 0; t < 44; t++) {
      // Allow event #1 at t=3 and event #2 at t=24 (21 ticks = 1.05 s apart, clear idle gap between them)
      const allowNow = (eventsSeen === 0 && t >= 3) || (eventsSeen === 1 && t >= 24);
      h.pinActorAndTarget({
        actorIntent: 'hold',
        actorZ: 0,
        actorStationary: true,
        targetZ: -1.8,
        actorCooldown: allowNow ? 0 : 5.0,
        targetCooldown: 30,
        contact: null,
      });
      h.sim.step();
      eventsSeen = h.sim.mission!.current.groups[0].stats.close;
      samples.push(
        h.sampleCurrent(step++, `rep_t${h.sim.tick}`, { alpha: 1.0, frameMode: 'normal' }),
      );
    }
    h.dispose();
    results.push(
      evaluateCaseTrace({
        caseId: 'guard_repeated_separated_events',
        title: 'Repeated separated close events (2 events, 1.05 s apart)',
        role: 'guard',
        unitType: 'sword_cohort',
        modelChoice: 'rome',
        description:
          'Two separated authoritative close events verifying 2:2 match, clean return to idle between events, and zero duplicate starts.',
        expectations: {
          allowFiniteFollowThroughSec: 0.55,
          expectZeroActions: false,
          expectedAuthoritativeEvents: 2,
          expectActionVisibleNormal: true,
        },
        clipSupportNotes: [],
        samples,
      }),
    );
  }

  // === CASE 6: Relay Role (Historical han_archer) — Empty Banner Centroid Control + Isolated Shot + Leave Interrupt ===
  {
    // Sub-case 6a: Real split-formation empty-banner-centroid negative control
    // Two target agents at (-14, -14) and (+14, -14) produce a real observed banner centroid at (0, -14)
    // with ZERO opposing occupants within 9 m of the banner!
    const staleScenario = makeFixedPairScenario({
      unitType: 'han_archers',
      faction0: 'han_dynasty',
      model: 'han_archer',
      targetCount: 2,
      z0: 0,
      z1: -14,
    });
    const hs = new AuditHarness(staleScenario, true, caps);
    await hs.init();
    const staleSamples: AuditTracePoint[] = [];
    let sIdx = 0;
    for (let t = 0; t < 16; t++) {
      hs.pinActorAndTarget({
        actorIntent: 'hold',
        actorZ: 0,
        actorStationary: true,
        targetZ: -14,
        splitTargetSpreadX: 14,
        actorCooldown: 0,
        targetCooldown: 30,
        // Observed banner centroid at (0, -14) where no occupant stands within 9 m
        contact: { x: 0, z: -14, seen: true, tick: hs.sim.tick },
      });
      hs.sim.step();
      staleSamples.push(
        hs.sampleCurrent(sIdx++, `empty_banner_t${hs.sim.tick}`, { alpha: 1, frameMode: 'normal' }),
      );
    }
    hs.dispose();
    results.push(
      evaluateCaseTrace({
        caseId: 'relay_empty_banner_centroid_control',
        title: 'Relay empty-banner-centroid negative control (han_archer)',
        role: 'relay',
        unitType: 'han_archers',
        modelChoice: 'han_archer',
        description:
          'Split target formation at (-14,-14) and (+14,-14) yields observed banner centroid (0,-14) with zero occupants within 9 m; actor must not fire tokens or SHOOT into empty space.',
        expectations: {
          allowFiniteFollowThroughSec: 0,
          expectZeroActions: true,
        },
        clipSupportNotes: [
          {
            role: 'relay',
            displayPath: 'historical_foot',
            classification: 'supported',
            note: 'han_archer.glb provides dedicated bow/release row 16..23 (SHOOT=5). 0485c90 shot at raw g.contact centroid; 8e18cd9 gates on occupant(w, f, g.contact).',
          },
        ],
        samples: staleSamples,
      }),
    );

    // Sub-case 6b: Valid isolated relay shot + outgoing blend + interrupted movement ('leave')
    const shotScenario = makeFixedPairScenario({
      unitType: 'han_archers',
      faction0: 'han_dynasty',
      model: 'han_archer',
      z0: 0,
      z1: -14,
    });
    const hr = new AuditHarness(shotScenario, true, caps);
    await hr.init();
    const shotSamples: AuditTracePoint[] = [];
    let rIdx = 0;
    let shotTick = -1;
    for (let t = 0; t < 34; t++) {
      const leaveNow = shotTick >= 0 && hr.sim.tick >= shotTick + 6 && hr.sim.tick <= shotTick + 10;
      hr.pinActorAndTarget({
        actorIntent: leaveNow ? 'leave' : 'hold',
        actorZ: leaveNow ? undefined : 0,
        actorStationary: !leaveNow,
        targetZ: -14,
        actorCooldown: shotTick >= 0 ? 8.0 : t === 3 ? 0 : 1.0,
        targetCooldown: 30,
        contact: t === 3 ? { x: 0, z: -14, seen: true, tick: hr.sim.tick } : null,
      });
      hr.sim.step();
      if (shotTick < 0 && hr.sim.mission!.current.groups[0].stats.spent > 0) shotTick = hr.sim.tick;
      shotSamples.push(
        hr.sampleCurrent(rIdx++, `relay_t${hr.sim.tick}_a0.5`, { alpha: 0.5, frameMode: 'normal' }),
        hr.sampleCurrent(rIdx++, `relay_t${hr.sim.tick}_a1.0`, { alpha: 1.0, frameMode: 'normal', skipApply: true }),
      );
    }
    hr.dispose();
    results.push(
      evaluateCaseTrace({
        caseId: 'relay_isolated_shot_and_leave_interrupt',
        title: 'Relay isolated shot + outgoing blend + leave interrupt (han_archer)',
        role: 'relay',
        unitType: 'han_archers',
        modelChoice: 'han_archer',
        description:
          'Single valid relay marker shot (1.0 s finite follow-through), outgoing 150 ms blend check, and transition into "leave" intent mid-shot.',
        expectations: {
          allowFiniteFollowThroughSec: 1.05,
          expectZeroActions: false,
          expectedAuthoritativeEvents: 1,
          expectActionVisibleNormal: true,
        },
        clipSupportNotes: [
          {
            role: 'relay',
            displayPath: 'historical_foot',
            classification: 'supported',
            note: '1.0 s SHOOT follow-through is finite and bounded when standing; BattleSimulation.ts:1305 does not cancel SHOOT when intent becomes "leave".',
          },
        ],
        samples: shotSamples,
      }),
    );
  }

  // === CASE 7: Support Role (siege_onager, procedural fallback) — Empty Stock Control ===
  {
    const emptyScenario = makeFixedPairScenario({
      unitType: 'siege_onager',
      model: 'procedural',
      z0: 0,
      z1: -1.8,
    });
    const he = new AuditHarness(emptyScenario, true, caps);
    await he.init();
    const emptySamples: AuditTracePoint[] = [];
    let eIdx = 0;
    for (let t = 0; t < 16; t++) {
      he.pinActorAndTarget({
        actorIntent: 'hold',
        actorZ: 0,
        actorStationary: true,
        targetZ: -1.8,
        actorCooldown: 0,
        targetCooldown: 30,
        tokens: 0,
        ammo: 0,
        contact: null,
      });
      he.sim.step();
      emptySamples.push(
        he.sampleCurrent(eIdx++, `sup_empty_t${he.sim.tick}`, { alpha: 1, frameMode: 'normal' }),
      );
    }
    he.dispose();
    results.push(
      evaluateCaseTrace({
        caseId: 'support_empty_stock_negative_control',
        title: 'Support empty-stock close enemy negative control (siege_onager procedural)',
        role: 'support',
        unitType: 'siege_onager',
        modelChoice: 'procedural',
        description:
          'Support specialist with 0 tokens and nearby opponent must stay out of generic melee ATTACK.',
        expectations: {
          allowFiniteFollowThroughSec: 0,
          expectZeroActions: true,
        },
        clipSupportNotes: [
          {
            role: 'support',
            displayPath: 'procedural_foot',
            classification: 'intentionally_shared',
            note: 'siege_onager has no imported historical GLB and uses ProceduralUnitGeometry fallback. 0485c90 allowed close melee ATTACK; 8e18cd9 gates via specialist(p).',
          },
        ],
        samples: emptySamples,
      }),
    );
  }

  // === CASE 8a: Mounted Imported Pack (outrider.glb) — Gaits, Mounted Shot, Settle & Near/Far ===
  {
    const mountedScenario = makeFixedPairScenario({
      unitType: 'cavalry',
      rider: 'outrider',
      duty: 'wing',
      z0: 0,
      z1: -60,
    });
    const hm = new AuditHarness(mountedScenario, true, caps);
    await hm.init();
    const samples: AuditTracePoint[] = [];
    let mIdx = 0;
    let shotFired = false;
    let stopZ: number | null = null;
    for (let t = 0; t < 38; t++) {
      const g0 = hm.sim.mission!.current.groups[0];
      g0.riding = true;
      const curZ = hm.sim.kinematicsA[1];
      if (t < 4) {
        // Stationary idle
        hm.pinActorAndTarget({
          actorIntent: 'hold',
          actorZ: 0,
          actorStationary: true,
          targetZ: -80,
          actorCooldown: 5,
          targetCooldown: 30,
          contact: null,
        });
      } else if (t < 11) {
        // Accelerate into walk -> trot -> gallop toward z = -45
        hm.pinActorAndTarget({
          actorIntent: 'contest',
          actorGoalZ: -45,
          targetZ: -80,
          actorCooldown: 5,
          targetCooldown: 30,
          contact: null,
        });
      } else if (t === 11) {
        // w.tick becomes 12 (12 & 3 === 0): fire 1 real mounted marker shot while riding!
        stopZ = curZ - 1.5;
        hm.pinActorAndTarget({
          actorIntent: 'hold',
          actorGoalZ: stopZ,
          targetZ: curZ - 14,
          actorCooldown: shotFired ? 5 : 0,
          targetCooldown: 30,
          contact: { x: 0, z: curZ - 14, seen: true, tick: hm.sim.tick },
        });
      } else {
        // Hold fixed stopZ -> natural deceleration through trot -> walk -> settle (IDLE with aAnim.w > 0) -> idle
        hm.pinActorAndTarget({
          actorIntent: 'hold',
          actorGoalZ: stopZ!,
          targetZ: -95,
          actorCooldown: 5,
          targetCooldown: 30,
          contact: null,
        });
      }
      hm.sim.step();
      if (g0.stats.spent > 0) shotFired = true;
      const dist = t >= 32 ? 260 : 12;
      samples.push(
        hm.sampleCurrent(mIdx++, t >= 32 ? `mnt_far_t${hm.sim.tick}` : `mnt_t${hm.sim.tick}`, {
          alpha: 1,
          frameMode: 'normal',
          cameraDist: dist,
        }),
      );
    }
    hm.dispose();
    results.push(
      evaluateCaseTrace({
        caseId: 'mounted_outrider_gaits_and_absent_action_clip',
        title: 'Mounted outrider gaits, mounted shot, settle & LOD3 switch (outrider.glb)',
        role: 'mounted',
        unitType: 'cavalry',
        modelChoice: 'outrider',
        description:
          'Drives real mounted gait transitions (idle -> trot -> gallop -> mounted marker shot -> deceleration walk/settle -> far LOD3 impostor) and documents absent mounted ATTACK/SHOOT clip support.',
        expectations: {
          allowFiniteFollowThroughSec: 1.0,
          expectZeroActions: false,
          expectedAuthoritativeEvents: 1,
          expectAbsentMountedActionClip: true,
        },
        clipSupportNotes: [
          {
            role: 'mounted',
            displayPath: 'historical_mounted',
            classification: 'absent_support',
            note: 'MountedModels.ts:141-153 maps only idle(0), walk(1), trot(8), gallop(2/6), and settle(0 with w>0 / 7); markers.ts:166,200 intentionally skips writing ATTACK/SHOOT while g.riding===true.',
          },
        ],
        samples,
      }),
    );
  }

  // === CASE 8b: Mounted Procedural Fallback — Gaits & Far LOD3 Impostor ===
  {
    const procMountedScenario = makeFixedPairScenario({
      unitType: 'cavalry',
      model: 'procedural',
      rider: 'outrider',
      duty: 'wing',
      z0: 0,
      z1: -80,
    });
    const hmp = new AuditHarness(procMountedScenario, true, caps);
    await hmp.init();
    const samples: AuditTracePoint[] = [];
    let pIdx = 0;
    let procStopZ: number | null = null;
    for (let t = 0; t < 28; t++) {
      hmp.sim.mission!.current.groups[0].riding = true;
      const curZ = hmp.sim.kinematicsA[1];
      if (t < 4) {
        hmp.pinActorAndTarget({
          actorIntent: 'hold',
          actorZ: 0,
          actorStationary: true,
          targetZ: -80,
          actorCooldown: 5,
          targetCooldown: 30,
          contact: null,
        });
      } else if (t < 11) {
        hmp.pinActorAndTarget({
          actorIntent: 'contest',
          actorGoalZ: -45,
          targetZ: -80,
          actorCooldown: 5,
          targetCooldown: 30,
          contact: null,
        });
      } else {
        if (procStopZ === null) procStopZ = curZ - 1.5;
        hmp.pinActorAndTarget({
          actorIntent: 'hold',
          actorGoalZ: procStopZ,
          targetZ: -95,
          actorCooldown: 5,
          targetCooldown: 30,
          contact: null,
        });
      }
      hmp.sim.step();
      const dist = t >= 22 ? 260 : 12;
      samples.push(
        hmp.sampleCurrent(pIdx++, t >= 22 ? `mnt_proc_far_t${hmp.sim.tick}` : `mnt_proc_t${hmp.sim.tick}`, {
          alpha: 1,
          frameMode: 'normal',
          cameraDist: dist,
        }),
      );
    }
    hmp.dispose();
    results.push(
      evaluateCaseTrace({
        caseId: 'mounted_procedural_fallback_gaits_and_impostor',
        title: 'Mounted procedural fallback gaits & LOD3 impostor (cavalry procedural)',
        role: 'mounted',
        unitType: 'cavalry',
        modelChoice: 'procedural',
        description:
          'Verifies procedural cavalry fallback maps TROT->MARCH and suppresses alive settle w (Crowd.ts:357-358) across near LOD0 and far LOD3 impostor without spurious actions.',
        expectations: {
          allowFiniteFollowThroughSec: 0,
          expectZeroActions: true,
          checkNearFarDetailChange: true,
        },
        clipSupportNotes: [
          {
            role: 'mounted',
            displayPath: 'procedural_mounted',
            classification: 'intentionally_shared',
            note: 'Crowd.ts:357-358 maps TROT(8)->MARCH(1) and zeroes alive settle aAnim.w for procedural cavalry so alive horses never enter ProceduralUnitGeometry fall tilt.',
          },
        ],
        samples,
      }),
    );
  }

  // === CASE 9: Loss of Contact & Exit Mid-Action (DYING/FALL + WITHDRAWN) ===
  {
    const scenario = makeFixedPairScenario({
      unitType: 'sword_cohort',
      model: 'rome',
      z0: 0,
      z1: -1.8,
    });
    // Keep a distant procedural Army-0 reserve formation alive so the match does not terminate
    // on tick 14 when agent 0 enters DYING, while keeping agent 0 alone in the `rome` Crowd group.
    const reserve = structuredClone(scenario.formations[0]);
    Object.assign(reserve, {
      id: 'audit_reserve',
      name: 'Audit Reserve',
      armyId: 0,
      unitType: 'light_infantry',
      count: 1,
      x: 55,
      z: 65,
      facing: Math.PI,
      stance: 'hold',
      model: 'procedural',
    });
    scenario.formations.push(reserve);

    const h = new AuditHarness(scenario, true, caps);
    await h.init();
    const samples: AuditTracePoint[] = [];
    let step = 0;
    let firedTick = -1;
    for (let t = 0; t < 24; t++) {
      const lostContact = firedTick >= 0 && h.sim.tick >= firedTick + 4 && h.sim.tick < firedTick + 9;
      const enterDying = firedTick >= 0 && h.sim.tick === firedTick + 9;
      const enterWithdrawn = firedTick >= 0 && h.sim.tick >= firedTick + 14;
      h.pinActorAndTarget({
        actorIntent: 'hold',
        actorZ: 0,
        actorStationary: true,
        targetZ: lostContact ? -40 : -1.8,
        actorCooldown: firedTick >= 0 ? 5.0 : t === 3 ? 0 : 1.0,
        targetCooldown: 30,
        contact: null,
      });
      // Pin reserve group stationary far away
      const gRes = h.sim.mission!.current.groups[2];
      gRes.intent = 'hold';
      gRes.lock = 'hold';
      gRes.until = 9999;
      if (enterDying) {
        h.sim.identityPacked[0] = withLifecycle(h.sim.identityPacked[0], LifecycleState.DYING);
        h.sim.animLive[0] = AnimClipId.FALL;
        h.sim.animLive[3] = 0.05;
      } else if (enterWithdrawn) {
        h.sim.identityPacked[0] = withLifecycle(h.sim.identityPacked[0], LifecycleState.WITHDRAWN);
      }
      h.sim.step();
      if (firedTick < 0 && h.sim.mission!.current.groups[0].stats.close > 0) firedTick = h.sim.tick;
      const label = enterWithdrawn
        ? `exit_withdrawn_t${h.sim.tick}`
        : enterDying
          ? `exit_dying_t${h.sim.tick}`
          : lostContact
            ? `loss_of_contact_t${h.sim.tick}`
            : `active_t${h.sim.tick}`;
      samples.push(
        h.sampleCurrent(step++, `${label}_a0.5`, { alpha: 0.5, frameMode: 'normal' }),
        h.sampleCurrent(step++, `${label}_a1.0`, { alpha: 1.0, frameMode: 'normal', skipApply: true }),
      );
    }
    h.dispose();
    results.push(
      evaluateCaseTrace({
        caseId: 'loss_of_contact_and_exit_mid_action',
        title: 'Loss of contact mid-action + DYING/FALL + WITHDRAWN exit (historical rome)',
        role: 'guard',
        unitType: 'sword_cohort',
        modelChoice: 'rome',
        description:
          'Starts an isolated close action, removes target beyond reach at +4 ticks (loss of contact), then forces DYING/FALL and WITHDRAWN transitions.',
        expectations: {
          allowFiniteFollowThroughSec: 0.55,
          expectZeroActions: false,
          expectedAuthoritativeEvents: 1,
          expectActionVisibleNormal: true,
        },
        clipSupportNotes: [],
        samples,
      }),
    );
  }

  // === CASE 10: Pause, Seek/Replay & Reset with Reused Agent IDs (Pure Unmodified Playback) ===
  {
    // Place opponent 1.7 m straight ahead inside crossroads zone so unmodified Playback fires a real
    // close event naturally (zero manual sim mutation -> deterministic replay under seek!).
    const scenario = makeFixedPairScenario({
      unitType: 'sword_cohort',
      model: 'rome',
      z0: 1.0,
      z1: -0.7,
    });
    const frames: Frame[] = [];
    const pb = new Playback((fr) => frames.push(fr));
    const view = new BattleSimulation(scenario, false);
    const motion = new DisplayMotion(view);
    const crowd = new Crowd(async (kit) => makeStubKitModels(kit));
    crowd.load(view, true);
    await Promise.resolve();
    await Promise.resolve();

    const samples: AuditTracePoint[] = [];
    let step = 0;

    const recordViewState = (
      phaseLabel: string,
      frameMode: 'normal' | 'paused' | 'seek' | 'reset',
      simRef: BattleSimulation,
      prevCloseRef: { val: number },
    ) => {
      const cam = makeCameraAtDistance(view.kinematicsA[0], view.kinematicsB[0], view.kinematicsA[1], 12);
      crowd.sync(view, cam, 1.0, 'balanced', false, motion, 0);
      const inst = extractAgentInstanceFromCrowd(crowd, 0, false, false);
      const resolved = resolveShaderDisplayState(inst.displayPath, inst.aAnim, {
        shaderSupportsAttackNegW: caps.shaderSupportsAttackNegW,
      });
      const g0 = simRef.mission!.current.groups[0];
      const closeDelta = frameMode === 'normal' ? Math.max(0, g0.stats.close - prevCloseRef.val) : 0;
      if (frameMode === 'normal') prevCloseRef.val = g0.stats.close;
      const life = unpackLifecycle(simRef.identityPacked[0]);
      samples.push({
        stepIndex: step++,
        phaseLabel,
        authoritative: {
          tick: simRef.tick,
          timeSec: Math.round(simRef.time * 1e4) / 1e4,
          lifecycle: life,
          lifecycleName: LIFECYCLE_NAMES[life] ?? String(life),
          intent: g0.intent,
          speed: Math.round(Math.hypot(simRef.kinematicsA[2], simRef.kinematicsA[3]) * 1e4) / 1e4,
          targetId: simRef.targetId[0],
          ammo: simRef.ammo[0],
          tokens: g0.tokens,
          riding: g0.riding,
          carried: !!simRef.mission?.carried[0],
          statsCloseTotal: g0.stats.close,
          statsSpentTotal: g0.stats.spent,
          eventFired: closeDelta > 0,
          eventKind: closeDelta > 0 ? 'close_contact' : 'none',
          simAnimClip: simRef.animLive[0],
          simAnimPhase: Math.round(simRef.animLive[1] * 1e4) / 1e4,
          simAnimRate: Math.round(simRef.animLive[2] * 1e4) / 1e4,
          simAnimFallOrProgress: Math.round(simRef.animLive[3] * 1e4) / 1e4,
        },
        cpu: {
          alpha: 1,
          frameMode,
          cameraDistanceMetres: 12,
          rendered: inst.rendered,
          lod: inst.lod,
          displayPath: inst.displayPath,
          aPose: inst.aPose,
          aAnim: inst.aAnim,
          resolvedCurrentAction: resolved.currentAction,
          resolvedBlendFromAction: resolved.blendFromAction,
          resolvedBlendWeight: resolved.blendWeight,
          resolvedActionFrameFloat: resolved.actionFrameFloat,
          isReversingOneShot: false,
          isArbitraryPhaseOutgoingBlend:
            resolved.blendWeight > 0.01 &&
            isDisplayActionActive(resolved.blendFromAction) &&
            resolved.usesArbitraryPhaseForOneShot,
        },
        rendered: {
          measured: false,
          reasonIfUnmeasured: 'CPU Node audit (Stage 3 populated by tools/action-audit/webgl-audit.mjs)',
        },
      });
    };

    // Init generation 1
    pb.command({ type: 'init', scenario, generation: 1, budget: 16 * 1048576 });
    const pbSim = () => (pb as unknown as { sim: BattleSimulation }).sim;
    const prevCloseRef = { val: 0 };
    const f0 = frames.pop()!;
    applyFrame(view, f0, true, motion, false);
    pb.command({ type: 'recycle', buffer: f0.buffer });
    recordViewState('init_tick0', 'normal', pbSim(), prevCloseRef);

    // Step unmodified Playback until natural close event fires and advances 2 ticks into mid-action
    let seq = 0;
    let evTick = -1;
    for (let t = 1; t <= 24; t++) {
      pb.command({ type: 'step', sequence: ++seq });
      const fr = frames.pop()!;
      applyFrame(view, fr, false, motion, true);
      pb.command({ type: 'recycle', buffer: fr.buffer });
      if (evTick < 0 && pbSim().mission!.current.groups[0].stats.close > 0) evTick = pbSim().tick;
      recordViewState(`step_t${pbSim().tick}`, 'normal', pbSim(), prevCloseRef);
      if (evTick >= 0 && pbSim().tick === evTick + 2) break;
    }

    const midTick = pbSim().tick;
    // Pause: call pause & sync 3 times without advancing tick
    pb.command({ type: 'pause', sequence: ++seq });
    const fPause = frames.pop()!;
    applyFrame(view, fPause, true, motion, true);
    pb.command({ type: 'recycle', buffer: fPause.buffer });
    for (let p = 0; p < 3; p++) {
      motion.cut++;
      recordViewState(`paused_${p}`, 'paused', pbSim(), prevCloseRef);
    }

    // Seek backward to tick 1 (before event)
    pb.command({ type: 'seek', tick: 1, sequence: ++seq });
    const fBefore = frames.pop()!;
    motion.cut++;
    applyFrame(view, fBefore, true, motion, false);
    pb.command({ type: 'recycle', buffer: fBefore.buffer });
    recordViewState('seek_before_event', 'seek', pbSim(), prevCloseRef);

    // Seek forward to exact event firing tick
    if (evTick > 0) {
      pb.command({ type: 'seek', tick: evTick, sequence: ++seq });
      const fEv = frames.pop()!;
      motion.cut++;
      applyFrame(view, fEv, true, motion, false);
      pb.command({ type: 'recycle', buffer: fEv.buffer });
      recordViewState('seek_at_event', 'seek', pbSim(), prevCloseRef);
    }

    // Seek forward to midTick (evTick + 2, mid-action on 8e18cd9!)
    pb.command({ type: 'seek', tick: midTick, sequence: ++seq });
    const fMid = frames.pop()!;
    motion.cut++;
    applyFrame(view, fMid, true, motion, false);
    pb.command({ type: 'recycle', buffer: fMid.buffer });
    recordViewState('seek_mid_action', 'seek', pbSim(), prevCloseRef);

    // Reset (init generation 2) reusing exact agent IDs 0..N-1 from tick 0!
    pb.command({ type: 'init', scenario, generation: 2, budget: 16 * 1048576 });
    const fReset = frames.pop()!;
    motion.cut++;
    applyFrame(view, fReset, true, motion, false);
    pb.command({ type: 'recycle', buffer: fReset.buffer });
    recordViewState('reset_reused_id_tick0', 'reset', pbSim(), prevCloseRef);

    pb.dispose();
    crowd.dispose();

    results.push(
      evaluateCaseTrace({
        caseId: 'pause_seek_replay_and_reset_reused_ids',
        title: 'Pause, seek backward/forward & reset with reused agent IDs (real Playback)',
        role: 'guard',
        unitType: 'sword_cohort',
        modelChoice: 'rome',
        description:
          'Drives unmodified Playback + applyFrame + DisplayMotion + Crowd through natural close event, mid-action pause, seek before event, seek to event tick, seek to mid-action (evTick+2), and generation-2 reset reusing agent ID 0.',
        expectations: {
          allowFiniteFollowThroughSec: 0.55,
          expectZeroActions: false,
          expectedAuthoritativeEvents: 1,
          expectActionVisibleNormal: true,
          checkPauseFreeze: true,
          checkSeekRestore: true,
          checkResetClean: true,
        },
        clipSupportNotes: [],
        samples,
      }),
    );
  }

  return results;
}
