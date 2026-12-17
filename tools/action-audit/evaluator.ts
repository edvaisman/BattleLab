/**
 * Independent three-stage animation truth evaluator & shader clip resolver (#22).
 *
 * Evaluates authoritative simulation inputs, CPU Crowd/DisplayMotion instance
 * attributes, and optional rendered WebGL2 pixel observations separately.
 * Never silently blesses known runtime bugs as passes; explicitly allows
 * bounded legitimate finite follow-through while flagging orphaned events,
 * stuck clips, duplicate starts, outgoing blend rewinds/phase jumps, wrong
 * reset phases, impostor guard-as-attack, pause drift, and seek mismatches.
 *
 * License: MIT.
 */

import { createHash } from 'node:crypto';
import type {
  AuditAnomaly,
  AuditCaseExpectations,
  AuditCaseResult,
  AuditTracePoint,
  ClipSupportNote,
  DisplayPathKind,
  EffectiveShaderAction,
} from './types';

const SHADER_TWO_PI = Math.fround(6.2831853);

function fract(x: number): number {
  return x - Math.floor(x);
}

function smoothstep01(x: number): number {
  const t = Math.max(0, Math.min(1, x));
  return t * t * (3 - 2 * t);
}

/**
 * Resolve what clip row / motion the actual shipped GPU shader displays for
 * a given `(displayPath, aAnim, supportsAttackNegW)` tuple.
 *
 * Mirrors:
 *   - packages/renderer/src/HistoricalModels.ts (footPose + blendPose)
 *   - packages/renderer/src/MountedModels.ts (mountedPose)
 *   - packages/renderer/src/ProceduralUnitGeometry.ts (articulate)
 *   - packages/renderer/src/Impostors.ts (viewVertex)
 */
export function resolveShaderDisplayState(
  displayPath: DisplayPathKind,
  aAnim: [number, number, number, number],
  options: { shaderSupportsAttackNegW: boolean },
): {
  currentAction: EffectiveShaderAction;
  blendFromAction: EffectiveShaderAction | null;
  blendWeight: number;
  actionFrameFloat: number | null;
  usesArbitraryPhaseForOneShot: boolean;
} {
  if (displayPath === 'hidden') {
    return {
      currentAction: 'hidden',
      blendFromAction: null,
      blendWeight: 0,
      actionFrameFloat: null,
      usesArbitraryPhaseForOneShot: false,
    };
  }

  const [clipId, phase, blendLane, w] = aAnim;

  const mapFootClip = (c: number): EffectiveShaderAction => {
    const falling = c > 6.5;
    const walking = (c > 0.5 && c < 2.5) || (c > 5.5 && !falling);
    if (falling) return 'fall';
    if (walking) return 'walk';
    // HistoricalModels.ts:96 -> int row=falling?24:(walking?8:(clipId>2.5?16:0));
    // Notice BLOCK (4) > 2.5 maps to row 16 (attack) unless pre-remapped by historicalFootClip!
    if (c > 2.5) return c > 4.5 && c < 5.5 ? 'action_shoot' : 'action_attack';
    return 'idle';
  };

  const mapMountedClip = (c: number): EffectiveShaderAction => {
    // MountedModels.ts:143-145:
    //   retiring = clipId==7; stop = clipId==0 && aAnim.w>0;
    //   row = (retiring||stop)?40 : clipId==1?48 : clipId==8?8 : (clipId==2||clipId==6)?24 : 0;
    if (c === 7) return 'fall';
    if (c === 0 && w > 0) return 'settle';
    if (c === 1) return 'walk';
    if (c === 8) return 'trot';
    if (c === 2 || c === 6) return 'gallop';
    return 'idle';
  };

  const mapProceduralClip = (c: number, mounted: boolean): EffectiveShaderAction => {
    if (w > 0.001) return 'fall';
    const moving = (c > 0.5 && c < 2.5) || (c > 5.5 && c < 6.5);
    if (moving) return mounted ? 'gallop' : 'walk';
    if (c > 2.5 && c < 3.5) return 'action_attack';
    if (c > 3.5 && c < 4.5) return mounted ? 'idle' : 'block_pose';
    if (c > 4.5 && c < 5.5) return mounted ? 'idle' : 'action_shoot';
    return 'idle';
  };

  const mapImpostorClip = (c: number, riding: boolean): EffectiveShaderAction => {
    // Impostors.ts:112-117:
    //   bool falling = aAnim.x == 7.;
    //   bool walking = (aAnim.x > .5 && aAnim.x < 2.5) || aAnim.x > 5.5;
    //   float clip = falling ? 12. : (walking ? 4. : (aAnim.x > 2.5 ? 8. : 0.));
    //   #ifdef RIDING: if(aAnim.x==2.||aAnim.x==6.) clip=8.;
    if (c === 7) return 'fall';
    if (riding && (c === 2 || c === 6)) return 'gallop';
    const walking = (c > 0.5 && c < 2.5) || c > 5.5;
    if (walking) return riding ? 'trot' : 'walk';
    if (c > 2.5) return c > 4.5 && c < 5.5 ? 'action_shoot' : 'action_attack';
    return 'idle';
  };

  if (displayPath === 'historical_foot') {
    const cur = mapFootClip(clipId);
    const rawWeight = fract(blendLane) * 2.0;
    const blendWeight = rawWeight < 0.001 ? 0 : smoothstep01(rawWeight);
    const fromClipId = Math.floor(blendLane);
    const fromAct = blendWeight > 0 ? mapFootClip(fromClipId) : null;

    // Determine action frame float for whichever active or outgoing-blend clip is ATTACK(3) or SHOOT(5)
    let actionClipEvaluated: number | null = null;
    if (cur === 'action_attack' || cur === 'action_shoot') actionClipEvaluated = clipId;
    else if (fromAct === 'action_attack' || fromAct === 'action_shoot') {
      actionClipEvaluated = fromClipId;
    }

    let actionFrameFloat: number | null = null;
    let usesArbitraryPhaseForOneShot = false;
    if (actionClipEvaluated !== null) {
      const negWApplies =
        w < 0 &&
        (actionClipEvaluated === 5 || (options.shaderSupportsAttackNegW && actionClipEvaluated === 3));
      if (negWApplies) {
        actionFrameFloat = -w * 8.0;
      } else {
        actionFrameFloat = fract(phase / SHADER_TWO_PI) * 8.0;
        usesArbitraryPhaseForOneShot = true;
      }
    }

    return {
      currentAction: cur,
      blendFromAction: fromAct,
      blendWeight: Math.round(blendWeight * 1e4) / 1e4,
      actionFrameFloat: actionFrameFloat !== null ? Math.round(actionFrameFloat * 1e4) / 1e4 : null,
      usesArbitraryPhaseForOneShot,
    };
  }

  if (displayPath === 'historical_mounted') {
    const cur = mapMountedClip(clipId);
    const rawWeight = fract(blendLane) * 2.0;
    const blendWeight = rawWeight < 0.001 ? 0 : smoothstep01(rawWeight);
    const fromAct = blendWeight > 0 ? mapMountedClip(Math.floor(blendLane)) : null;
    return {
      currentAction: cur,
      blendFromAction: fromAct,
      blendWeight: Math.round(blendWeight * 1e4) / 1e4,
      actionFrameFloat: null,
      usesArbitraryPhaseForOneShot: false,
    };
  }

  if (displayPath === 'procedural_foot' || displayPath === 'procedural_mounted') {
    const mounted = displayPath === 'procedural_mounted';
    const cur = mapProceduralClip(clipId, mounted);
    let actionFrameFloat: number | null = null;
    let usesArbitraryPhaseForOneShot = false;
    if (!mounted && (cur === 'action_attack' || cur === 'action_shoot')) {
      const negWApplies = w < 0 && (cur === 'action_shoot' || options.shaderSupportsAttackNegW);
      if (negWApplies) actionFrameFloat = -w * 8.0;
      else {
        actionFrameFloat = fract(phase / SHADER_TWO_PI) * 8.0;
        usesArbitraryPhaseForOneShot = true;
      }
    }
    return {
      currentAction: cur,
      blendFromAction: null,
      blendWeight: 0,
      actionFrameFloat: actionFrameFloat !== null ? Math.round(actionFrameFloat * 1e4) / 1e4 : null,
      usesArbitraryPhaseForOneShot,
    };
  }

  // Impostor LOD3 (historical or procedural, foot or mounted)
  const riding = displayPath === 'impostor_historical_mounted';
  const cur = mapImpostorClip(clipId, riding);
  let actionFrameFloat: number | null = null;
  let usesArbitraryPhaseForOneShot = false;
  if (cur === 'action_attack' || cur === 'action_shoot') {
    if (w < 0) actionFrameFloat = -w * 4.0;
    else {
      actionFrameFloat = fract(phase / SHADER_TWO_PI) * 4.0;
      usesArbitraryPhaseForOneShot = true;
    }
  }
  return {
    currentAction: cur,
    blendFromAction: null,
    blendWeight: 0,
    actionFrameFloat: actionFrameFloat !== null ? Math.round(actionFrameFloat * 1e4) / 1e4 : null,
    usesArbitraryPhaseForOneShot,
  };
}

export function isDisplayActionActive(action: EffectiveShaderAction | null): boolean {
  return action === 'action_attack' || action === 'action_shoot';
}

export function canonicalizeTraceHash(samples: readonly AuditTracePoint[]): string {
  const canonical = samples.map((s) => ({
    i: s.stepIndex,
    p: s.phaseLabel,
    t: s.authoritative.tick,
    l: s.authoritative.lifecycle,
    in: s.authoritative.intent,
    ev: s.authoritative.eventKind,
    sc: s.authoritative.simAnimClip,
    sw: Math.round(s.authoritative.simAnimFallOrProgress * 1e4) / 1e4,
    fm: s.cpu.frameMode,
    al: s.cpu.alpha,
    dp: s.cpu.displayPath,
    lod: s.cpu.lod,
    ax: s.cpu.aAnim[0],
    az: Math.round(s.cpu.aAnim[2] * 1e4) / 1e4,
    aw: Math.round(s.cpu.aAnim[3] * 1e4) / 1e4,
    rc: s.cpu.resolvedCurrentAction,
    rb: s.cpu.resolvedBlendFromAction,
    rev: s.cpu.isReversingOneShot,
    arb: s.cpu.isArbitraryPhaseOutgoingBlend,
  }));
  return createHash('sha256').update(JSON.stringify(canonical)).digest('hex');
}

/**
 * Evaluate a recorded 3-stage trace against independent truth criteria.
 */
export function evaluateCaseTrace(params: {
  caseId: string;
  title: string;
  role: AuditCaseResult['role'];
  unitType: string;
  modelChoice: string;
  description: string;
  expectations: AuditCaseExpectations;
  clipSupportNotes: ClipSupportNote[];
  samples: AuditTracePoint[];
}): AuditCaseResult {
  const { samples, expectations } = params;
  const anomalies: AuditAnomaly[] = [];

  const normalSamples = samples.filter((s) => s.cpu.frameMode === 'normal');
  const skippedSamples = samples.filter((s) => s.cpu.frameMode === 'skipped_3');
  const pausedSamples = samples.filter((s) => s.cpu.frameMode === 'paused');
  const seekSamples = samples.filter((s) => s.cpu.frameMode === 'seek');
  const resetSamples = samples.filter((s) => s.cpu.frameMode === 'reset');

  // Count distinct authoritative action events on normal stream (deduplicated by tick)
  const authEventTicks: number[] = [];
  const seenAuthTick = new Set<number>();
  for (const s of normalSamples) {
    if (
      s.authoritative.eventFired &&
      (s.authoritative.eventKind === 'close_contact' ||
        s.authoritative.eventKind === 'marker_shot' ||
        s.authoritative.eventKind === 'mounted_contact') &&
      !seenAuthTick.has(s.authoritative.tick)
    ) {
      seenAuthTick.add(s.authoritative.tick);
      authEventTicks.push(s.authoritative.tick);
    }
  }

  // Group displayed action windows (using alpha === 1 or final sample per tick to avoid double-counting sub-tick alpha)
  const countWindows = (list: AuditTracePoint[]) => {
    // Keep last sample per tick in chronological order for window accounting
    const byTick: AuditTracePoint[] = [];
    for (const s of list) {
      const prev = byTick.at(-1);
      if (prev && prev.authoritative.tick === s.authoritative.tick) {
        byTick[byTick.length - 1] = s;
      } else {
        byTick.push(s);
      }
    }
    const windows: Array<{ startTick: number; endTick: number; startStep: number; endStep: number }> = [];
    let open: { startTick: number; endTick: number; startStep: number; endStep: number } | null = null;
    for (const s of byTick) {
      const active =
        isDisplayActionActive(s.cpu.resolvedCurrentAction) ||
        (isDisplayActionActive(s.cpu.resolvedBlendFromAction) && s.cpu.resolvedBlendWeight > 0.01);
      if (active) {
        if (!open) {
          open = {
            startTick: s.authoritative.tick,
            endTick: s.authoritative.tick,
            startStep: s.stepIndex,
            endStep: s.stepIndex,
          };
        } else {
          open.endTick = s.authoritative.tick;
          open.endStep = s.stepIndex;
        }
      } else if (open) {
        windows.push(open);
        open = null;
      }
    }
    if (open) windows.push(open);
    return { windows, byTick };
  };

  const normalWin = countWindows(normalSamples);
  const skippedWin = skippedSamples.length > 0 ? countWindows(skippedSamples) : null;

  let maxDurationSec = 0;
  for (const w of normalWin.windows) {
    const dur = (w.endTick - w.startTick + 1) * 0.05;
    if (dur > maxDurationSec) maxDurationSec = dur;
  }

  // 1. Negative control: zero authoritative actions expected
  if (expectations.expectZeroActions) {
    if (authEventTicks.length > 0) {
      const first = normalSamples.find((s) => s.authoritative.tick === authEventTicks[0])!;
      anomalies.push({
        code: 'unmatched_action',
        severity: 'defect',
        stepIndex: first.stepIndex,
        tick: first.authoritative.tick,
        stage: 'authoritative',
        message: `Negative control fired ${authEventTicks.length} unexpected authoritative action event(s) (${first.authoritative.eventKind})`,
      });
    }
    for (const s of normalSamples) {
      const dispAct = isDisplayActionActive(s.cpu.resolvedCurrentAction);
      if (dispAct) {
        const isImpostorGuard =
          s.authoritative.intent === 'guard' &&
          (s.cpu.displayPath === 'impostor_procedural_foot' ||
            s.cpu.displayPath === 'impostor_historical_foot');
        const code = isImpostorGuard ? 'impostor_guard_attack' : 'unmatched_action';
        if (!anomalies.some((a) => a.code === code && a.detail?.displayPath === s.cpu.displayPath)) {
          anomalies.push({
            code,
            severity: 'defect',
            stepIndex: s.stepIndex,
            tick: s.authoritative.tick,
            stage: 'cpu_instance',
            message: isImpostorGuard
              ? `Stationary guard displays ${s.cpu.resolvedCurrentAction} at ${s.cpu.displayPath} (LOD${s.cpu.lod}, aAnim.x=${s.cpu.aAnim[0]}) with zero authoritative events`
              : `No-action negative control displays ${s.cpu.resolvedCurrentAction} on ${s.cpu.displayPath} (LOD${s.cpu.lod}, aAnim.x=${s.cpu.aAnim[0]})`,
            detail: { displayPath: s.cpu.displayPath, lod: s.cpu.lod, aAnim: s.cpu.aAnim },
          });
        }
      }
      const envRms = s.rendered.idleCycleEnvelopeRms ?? 0;
      const exceedsIdleEnvelope = (s.rendered.diffFromIdleRms ?? 0) > envRms + 0.035;
      if (
        s.rendered.measured &&
        s.authoritative.speed <= 0.35 &&
        s.rendered.observedMotionState === 'active_motion' &&
        (s.rendered.consecutiveFrameDiffRms ?? 0) > 0.012 &&
        exceedsIdleEnvelope
      ) {
        if (
          !anomalies.some(
            (a) =>
              a.stage === 'rendered_webgl2' &&
              a.detail?.displayPath === s.cpu.displayPath,
          )
        ) {
          anomalies.push({
            code:
              s.cpu.displayPath === 'impostor_procedural_foot' ||
              s.cpu.displayPath === 'impostor_historical_foot'
                ? 'impostor_guard_attack'
                : 'unmatched_action',
            severity: 'defect',
            stepIndex: s.stepIndex,
            tick: s.authoritative.tick,
            stage: 'rendered_webgl2',
            message: `Rendered WebGL2 pixels cycle outside the rig's idle envelope (dIdle=${(s.rendered.diffFromIdleRms ?? 0).toFixed(4)} > idleEnv=${envRms.toFixed(4)}, dFrame=${(s.rendered.consecutiveFrameDiffRms ?? 0).toFixed(4)}) during stationary negative control on ${s.cpu.displayPath}`,
            detail: {
              displayPath: s.cpu.displayPath,
              diffFromIdleRms: s.rendered.diffFromIdleRms,
              idleCycleEnvelopeRms: envRms,
              frameDiffRms: s.rendered.consecutiveFrameDiffRms,
            },
          });
        }
      }
    }
  }

  // 2. Event-to-display matching: orphaned events, duplicate starts, stuck clips
  if (!expectations.expectZeroActions && !expectations.expectAbsentMountedActionClip) {
    if (expectations.expectActionVisibleNormal !== false && authEventTicks.length > 0) {
      for (const evTick of authEventTicks) {
        const matched = normalWin.windows.some(
          (w) => w.startTick <= evTick + 2 && w.endTick >= evTick,
        );
        if (!matched) {
          const sample = normalSamples.find((s) => s.authoritative.tick === evTick)!;
          anomalies.push({
            code: 'orphaned_event',
            severity: 'defect',
            stepIndex: sample.stepIndex,
            tick: evTick,
            stage: 'cpu_instance',
            message: `Authoritative ${sample.authoritative.eventKind} at tick ${evTick} never produced a displayed action window`,
          });
        }
      }

      if (normalWin.windows.length > authEventTicks.length) {
        const extra = normalWin.windows[authEventTicks.length];
        anomalies.push({
          code: 'duplicate_start',
          severity: 'defect',
          stepIndex: extra.startStep,
          tick: extra.startTick,
          stage: 'cpu_instance',
          message: `Displayed ${normalWin.windows.length} separate action windows for only ${authEventTicks.length} authoritative event(s)`,
        });
      }
    }

    // Skipped-frame check (e.g. rendering every 3rd tick)
    if (
      expectations.expectActionVisibleSkipped &&
      skippedWin !== null &&
      authEventTicks.length > 0 &&
      skippedWin.windows.length < authEventTicks.length
    ) {
      const firstEv = authEventTicks[0];
      anomalies.push({
        code: 'skipped_frame_dropped_event',
        severity: 'defect',
        stepIndex: skippedSamples[0]?.stepIndex ?? 0,
        tick: firstEv,
        stage: 'cpu_instance',
        message: `Skipping presentation frames (3-tick stride) dropped authoritative action (${skippedWin.windows.length}/${authEventTicks.length} windows visible)`,
      });
    }

    // Stuck clip check: allow legitimate finite follow-through up to allowFiniteFollowThroughSec (+ 0.15s outgoing blend budget)
    const maxAllowedSec = expectations.allowFiniteFollowThroughSec + 0.2;
    for (const w of normalWin.windows) {
      const eventsInWindow = authEventTicks.filter(
        (t) => t >= w.startTick - 1 && t <= w.endTick,
      ).length;
      const durSec = (w.endTick - w.startTick + 1) * 0.05;
      if (durSec > maxAllowedSec * Math.max(1, eventsInWindow)) {
        anomalies.push({
          code: 'stuck_clip',
          severity: 'defect',
          stepIndex: w.endStep,
          tick: w.endTick,
          stage: 'cpu_instance',
          message: `Displayed action lasted ${durSec.toFixed(2)}s across ${eventsInWindow} event(s), exceeding finite follow-through ceiling (${maxAllowedSec.toFixed(2)}s)`,
        });
      }
    }
  }

  // 3. Outgoing blend rewind & arbitrary-phase snap checks across ALL samples
  let recordedRewind = false;
  let recordedArbJump = false;
  let recordedShootLeave = false;
  for (const s of samples) {
    if (s.cpu.isReversingOneShot && !recordedRewind) {
      recordedRewind = true;
      anomalies.push({
        code: 'outgoing_blend_rewind',
        severity: 'defect',
        stepIndex: s.stepIndex,
        tick: s.authoritative.tick,
        stage: 'cpu_instance',
        message: `Outgoing blend on ${s.cpu.displayPath} at alpha=${s.cpu.alpha} interpolates aAnim.w backward toward 0 (aAnim.w=${s.cpu.aAnim[3].toFixed(4)}), playing the one-shot action in reverse`,
        detail: { aAnim: s.cpu.aAnim, displayPath: s.cpu.displayPath, alpha: s.cpu.alpha },
      });
      if (s.rendered.measured && (s.rendered.consecutiveFrameDiffRms ?? 0) > 0.08) {
        anomalies.push({
          code: 'outgoing_blend_rewind',
          severity: 'defect',
          stepIndex: s.stepIndex,
          tick: s.authoritative.tick,
          stage: 'rendered_webgl2',
          message: `Rendered WebGL2 pixels confirm sharp backward pose snap during outgoing blend (dFrame=${(s.rendered.consecutiveFrameDiffRms ?? 0).toFixed(4)}, dIdle=${(s.rendered.diffFromIdleRms ?? 0).toFixed(4)})`,
          detail: {
            displayPath: s.cpu.displayPath,
            frameDiffRms: s.rendered.consecutiveFrameDiffRms,
            diffFromIdleRms: s.rendered.diffFromIdleRms,
          },
        });
      }
    }
    if (s.cpu.isArbitraryPhaseOutgoingBlend && !recordedArbJump) {
      recordedArbJump = true;
      anomalies.push({
        code: 'outgoing_blend_phase_jump',
        severity: 'defect',
        stepIndex: s.stepIndex,
        tick: s.authoritative.tick,
        stage: 'cpu_instance',
        message: `Outgoing blend from ${s.cpu.resolvedBlendFromAction} has aAnim.w=${s.cpu.aAnim[3].toFixed(4)} (>= 0), snapping shader samplePose() from terminal one-shot frame to arbitrary cyclic phase (frame ${s.cpu.resolvedActionFrameFloat})`,
        detail: {
          aAnim: s.cpu.aAnim,
          blendFrom: s.cpu.resolvedBlendFromAction,
          blendWeight: s.cpu.resolvedBlendWeight,
          frameFloat: s.cpu.resolvedActionFrameFloat,
        },
      });
    }
    if (
      s.authoritative.intent === 'leave' &&
      s.cpu.resolvedCurrentAction === 'action_shoot' &&
      !recordedShootLeave
    ) {
      recordedShootLeave = true;
      anomalies.push({
        code: 'shoot_persists_over_leave',
        severity: 'warning',
        stepIndex: s.stepIndex,
        tick: s.authoritative.tick,
        stage: 'authoritative',
        message: `One-shot SHOOT continues overriding locomotion while group intent is "leave" (speed=${s.authoritative.speed.toFixed(2)} m/s, simAnimFall=${s.authoritative.simAnimFallOrProgress.toFixed(3)})`,
      });
    }
    // Check WITHDRAWN exit hides agent cleanly
    if (s.authoritative.lifecycle === 4 && s.cpu.rendered) {
      anomalies.push({
        code: 'exit_leak',
        severity: 'defect',
        stepIndex: s.stepIndex,
        tick: s.authoritative.tick,
        stage: 'cpu_instance',
        message: `WITHDRAWN agent remained rendered in Crowd buffer`,
      });
    }
  }

  // 4. Pause freeze check
  if (expectations.checkPauseFreeze && pausedSamples.length >= 2) {
    const ref = pausedSamples[0].cpu.aAnim;
    for (let i = 1; i < pausedSamples.length; i++) {
      const cur = pausedSamples[i].cpu.aAnim;
      if (
        cur[0] !== ref[0] ||
        Math.abs(cur[1] - ref[1]) > 1e-5 ||
        Math.abs(cur[2] - ref[2]) > 1e-5 ||
        Math.abs(cur[3] - ref[3]) > 1e-5
      ) {
        anomalies.push({
          code: 'pause_phase_drift',
          severity: 'defect',
          stepIndex: pausedSamples[i].stepIndex,
          tick: pausedSamples[i].authoritative.tick,
          stage: 'cpu_instance',
          message: `Displayed aAnim drifted while paused: ref=${JSON.stringify(ref)}, cur=${JSON.stringify(cur)}`,
        });
        break;
      }
    }
  }

  // 5. Seek / replay check
  if (expectations.checkSeekRestore && seekSamples.length > 0) {
    for (const s of seekSamples) {
      if (s.phaseLabel === 'seek_before_event' && isDisplayActionActive(s.cpu.resolvedCurrentAction)) {
        anomalies.push({
          code: 'seek_phase_mismatch',
          severity: 'defect',
          stepIndex: s.stepIndex,
          tick: s.authoritative.tick,
          stage: 'cpu_instance',
          message: `Seeking to tick ${s.authoritative.tick} before event still displayed ${s.cpu.resolvedCurrentAction}`,
        });
      }
      if (s.phaseLabel === 'seek_mid_action') {
        const expectedAtSameTick = normalSamples.find(
          (n) => n.authoritative.tick === s.authoritative.tick && n.cpu.alpha === 1,
        );
        if (
          expectedAtSameTick &&
          (s.cpu.resolvedCurrentAction !== expectedAtSameTick.cpu.resolvedCurrentAction ||
            Math.abs(s.cpu.aAnim[3] - expectedAtSameTick.cpu.aAnim[3]) > 0.02)
        ) {
          anomalies.push({
            code: 'seek_phase_mismatch',
            severity: 'defect',
            stepIndex: s.stepIndex,
            tick: s.authoritative.tick,
            stage: 'cpu_instance',
            message: `Seek to mid-action tick ${s.authoritative.tick} displayed ${s.cpu.resolvedCurrentAction} (w=${s.cpu.aAnim[3]}) vs live ${expectedAtSameTick.cpu.resolvedCurrentAction} (w=${expectedAtSameTick.cpu.aAnim[3]})`,
          });
        }
      }
    }
  }

  // 6. Reset with reused agent IDs check
  if (expectations.checkResetClean && resetSamples.length > 0) {
    const tick0Initial = normalSamples.find((s) => s.authoritative.tick === 0);
    for (const s of resetSamples) {
      const badClip = s.cpu.resolvedCurrentAction !== 'idle';
      const badBlend = Math.abs(s.cpu.aAnim[2]) > 1e-4;
      const badFall = Math.abs(s.cpu.aAnim[3]) > 1e-4;
      const badPhase =
        tick0Initial !== undefined &&
        Math.abs(s.cpu.aAnim[1] - tick0Initial.cpu.aAnim[1]) > 1e-4;
      if (badClip || badBlend || badFall || badPhase) {
        anomalies.push({
          code: 'wrong_reset_phase',
          severity: 'defect',
          stepIndex: s.stepIndex,
          tick: s.authoritative.tick,
          stage: 'cpu_instance',
          message: `Post-reset reused agent ID leaked stale state: action=${s.cpu.resolvedCurrentAction}, aAnim=${JSON.stringify(s.cpu.aAnim)} (expected idle, blend=0, w=0, phase=${tick0Initial?.cpu.aAnim[1] ?? 'initial'})`,
        });
        break;
      }
    }
  }

  const defectCount = anomalies.filter((a) => a.severity === 'defect').length;
  return {
    caseId: params.caseId,
    title: params.title,
    role: params.role,
    unitType: params.unitType,
    modelChoice: params.modelChoice,
    description: params.description,
    expectations,
    authoritativeEventCount: authEventTicks.length,
    displayedActionWindowCount: normalWin.windows.length,
    displayedActionWindowCountSkipped: skippedWin ? skippedWin.windows.length : null,
    maxDisplayedActionDurationSec: Math.round(maxDurationSec * 1e4) / 1e4,
    clipSupportNotes: params.clipSupportNotes,
    anomalies,
    ok: defectCount === 0,
    canonicalTraceHash: canonicalizeTraceHash(samples),
    samples,
  };
}

/**
 * Build small synthetic traces proving the evaluator catches deliberately injected
 * defects (orphaned event, stuck clip, wrong reset phase, duplicate start) while
 * cleanly accepting a legitimate bounded finite follow-through.
 */
export function buildSyntheticEvaluatorTests(): Record<
  'legitimate_follow_through' | 'orphaned_event' | 'stuck_clip' | 'wrong_reset_phase' | 'duplicate_start',
  AuditCaseResult
> {
  const makePt = (
    stepIndex: number,
    tick: number,
    overrides: {
      eventFired?: boolean;
      clip?: number;
      phase?: number;
      blend?: number;
      w?: number;
      frameMode?: 'normal' | 'reset';
      phaseLabel?: string;
    } = {},
  ): AuditTracePoint => {
    const clip = overrides.clip ?? 0;
    const phase = overrides.phase ?? 1.25 + tick * 0.26;
    const blend = overrides.blend ?? 0;
    const w = overrides.w ?? 0;
    const aAnim: [number, number, number, number] = [clip, phase, blend, w];
    const resolved = resolveShaderDisplayState('historical_foot', aAnim, {
      shaderSupportsAttackNegW: true,
    });
    return {
      stepIndex,
      phaseLabel: overrides.phaseLabel ?? `t${tick}`,
      authoritative: {
        tick,
        timeSec: tick * 0.05,
        lifecycle: 0,
        lifecycleName: 'ALIVE',
        intent: 'hold',
        speed: 0,
        targetId: -1,
        ammo: 0,
        tokens: 0,
        riding: false,
        carried: false,
        statsCloseTotal: overrides.eventFired ? 1 : 0,
        statsSpentTotal: 0,
        eventFired: overrides.eventFired ?? false,
        eventKind: overrides.eventFired ? 'close_contact' : 'none',
        simAnimClip: clip,
        simAnimPhase: phase,
        simAnimRate: 1,
        simAnimFallOrProgress: w,
      },
      cpu: {
        alpha: 1,
        frameMode: overrides.frameMode ?? 'normal',
        cameraDistanceMetres: 12,
        rendered: true,
        lod: 0,
        displayPath: 'historical_foot',
        aPose: [0, 0, 0, 0],
        aAnim,
        resolvedCurrentAction: resolved.currentAction,
        resolvedBlendFromAction: resolved.blendFromAction,
        resolvedBlendWeight: resolved.blendWeight,
        resolvedActionFrameFloat: resolved.actionFrameFloat,
        isReversingOneShot: false,
        isArbitraryPhaseOutgoingBlend:
          resolved.blendWeight > 0 &&
          isDisplayActionActive(resolved.blendFromAction) &&
          resolved.usesArbitraryPhaseForOneShot,
      },
      rendered: { measured: false, reasonIfUnmeasured: 'synthetic unit fixture' },
    };
  };

  // 1. Legitimate finite follow-through: 1 event at tick 2 -> 10 ticks (0.50 s) clean action -> clean idle
  const legitSamples: AuditTracePoint[] = [
    makePt(0, 0, { clip: 0, phase: 1.25 }),
    makePt(1, 1, { clip: 0 }),
    ...Array.from({ length: 10 }, (_, k) =>
      makePt(2 + k, 2 + k, {
        eventFired: k === 0,
        clip: 3,
        w: -(0.0001 + k * 0.1),
      }),
    ),
    makePt(12, 12, { clip: 0, blend: 0, w: 0 }),
    makePt(13, 13, { clip: 0, blend: 0, w: 0 }),
    makePt(14, 0, { clip: 0, phase: 1.25, blend: 0, w: 0, frameMode: 'reset', phaseLabel: 'reset_tick0' }),
  ];

  // 2. Orphaned event: event fires at tick 2, display stays IDLE
  const orphanSamples: AuditTracePoint[] = [
    makePt(0, 0),
    makePt(1, 1),
    makePt(2, 2, { eventFired: true, clip: 0 }),
    makePt(3, 3, { clip: 0 }),
    makePt(4, 4, { clip: 0 }),
  ];

  // 3. Stuck clip: 1 event at tick 2, ATTACK stays on for 30 ticks (1.50 s > 0.70 s ceiling)
  const stuckSamples: AuditTracePoint[] = [
    makePt(0, 0),
    ...Array.from({ length: 30 }, (_, k) =>
      makePt(1 + k, 2 + k, {
        eventFired: k === 0,
        clip: 3,
        w: -Math.min(0.99, 0.0001 + k * 0.03),
      }),
    ),
  ];

  // 4. Wrong reset phase: after reset to tick 0, agent keeps stale phase & blend
  const badResetSamples: AuditTracePoint[] = [
    makePt(0, 0, { clip: 0, phase: 1.25 }),
    makePt(1, 2, { eventFired: true, clip: 3, w: -0.0001 }),
    makePt(2, 3, { clip: 0 }),
    makePt(3, 0, { clip: 0, phase: 4.9, blend: 3.5, w: -0.4, frameMode: 'reset', phaseLabel: 'reset_tick0' }),
  ];

  // 5. Duplicate start: 1 event at tick 2, action finishes at tick 6, then restarts at tick 9 with NO new event
  const dupSamples: AuditTracePoint[] = [
    makePt(0, 0),
    makePt(1, 2, { eventFired: true, clip: 3, w: -0.0001 }),
    makePt(2, 3, { clip: 3, w: -0.4 }),
    makePt(3, 4, { clip: 0 }),
    makePt(4, 5, { clip: 0 }),
    makePt(5, 6, { clip: 3, w: -0.0001 }),
    makePt(6, 7, { clip: 3, w: -0.4 }),
    makePt(7, 8, { clip: 0 }),
  ];

  const baseMeta = {
    role: 'guard' as const,
    unitType: 'sword_cohort',
    modelChoice: 'rome',
    clipSupportNotes: [],
  };

  return {
    legitimate_follow_through: evaluateCaseTrace({
      ...baseMeta,
      caseId: 'synth_legitimate_follow_through',
      title: 'Synthetic: Legitimate finite follow-through',
      description: 'Single action with 0.50 s finite follow-through and clean reset.',
      expectations: {
        allowFiniteFollowThroughSec: 0.55,
        expectZeroActions: false,
        checkResetClean: true,
      },
      samples: legitSamples,
    }),
    orphaned_event: evaluateCaseTrace({
      ...baseMeta,
      caseId: 'synth_orphaned_event',
      title: 'Synthetic: Orphaned event',
      description: 'Authoritative event never reaches display.',
      expectations: { allowFiniteFollowThroughSec: 0.55, expectZeroActions: false },
      samples: orphanSamples,
    }),
    stuck_clip: evaluateCaseTrace({
      ...baseMeta,
      caseId: 'synth_stuck_clip',
      title: 'Synthetic: Stuck clip',
      description: 'Action clip stays stuck past finite follow-through.',
      expectations: { allowFiniteFollowThroughSec: 0.5, expectZeroActions: false },
      samples: stuckSamples,
    }),
    wrong_reset_phase: evaluateCaseTrace({
      ...baseMeta,
      caseId: 'synth_wrong_reset_phase',
      title: 'Synthetic: Wrong reset phase',
      description: 'Reset leaks stale phase, blend, and negative progress.',
      expectations: {
        allowFiniteFollowThroughSec: 0.55,
        expectZeroActions: false,
        checkResetClean: true,
      },
      samples: badResetSamples,
    }),
    duplicate_start: evaluateCaseTrace({
      ...baseMeta,
      caseId: 'synth_duplicate_start',
      title: 'Synthetic: Duplicate start',
      description: 'One event produces two separate displayed action windows.',
      expectations: { allowFiniteFollowThroughSec: 0.55, expectZeroActions: false },
      samples: dupSamples,
    }),
  };
}
