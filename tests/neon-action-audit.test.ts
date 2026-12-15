import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildSyntheticEvaluatorTests } from '../tools/action-audit/evaluator';
import { detectShaderCapabilities, runCpuAuditSuite } from '../tools/action-audit/scenarios';
import type { ComparativeAuditArchive } from '../tools/action-audit/types';

const REPO_ROOT = resolve(__dirname, '..');
const BASELINE_SHA = '0485c90d7e8a88c08cbe183bcf268b9c3c67dcb8';
const COMPARISON_SHA = '8e18cd9f3207613ba50a93b816f9ca338c1e2827';

describe('V3 action animation truth audit (#22)', () => {
  it('synthetic evaluator detects orphaned_event, stuck_clip, wrong_reset_phase, duplicate_start and allows legitimate_follow_through', () => {
    const synth = buildSyntheticEvaluatorTests();

    expect(synth.legitimate_follow_through.ok).toBe(true);
    expect(synth.legitimate_follow_through.anomalies).toHaveLength(0);

    expect(synth.orphaned_event.ok).toBe(false);
    expect(synth.orphaned_event.anomalies.some((a) => a.code === 'orphaned_event')).toBe(true);

    expect(synth.stuck_clip.ok).toBe(false);
    expect(synth.stuck_clip.anomalies.some((a) => a.code === 'stuck_clip')).toBe(true);

    expect(synth.wrong_reset_phase.ok).toBe(false);
    expect(synth.wrong_reset_phase.anomalies.some((a) => a.code === 'wrong_reset_phase')).toBe(true);

    expect(synth.duplicate_start.ok).toBe(false);
    expect(synth.duplicate_start.anomalies.some((a) => a.code === 'duplicate_start')).toBe(true);
  });

  it('produces identical canonical CPU traces across two clean runs and marks Stage 3 unmeasured in CPU-only mode', async () => {
    const run1 = await runCpuAuditSuite(REPO_ROOT);
    const run2 = await runCpuAuditSuite(REPO_ROOT);

    expect(run1).toHaveLength(12);
    expect(run2).toHaveLength(12);

    for (let i = 0; i < run1.length; i++) {
      expect(run1[i].caseId).toBe(run2[i].caseId);
      expect(run1[i].canonicalTraceHash).toBe(run2[i].canonicalTraceHash);
      // CPU-only runs MUST honestly mark Stage 3 as unmeasured (never inferred from clipId)
      expect(run1[i].samples.every((s) => s.rendered.measured === false)).toBe(true);
    }
  });

  it('verifies live animation invariants and reproduces baseline 0485c90 vs 8e18cd9+ behavior honestly', async () => {
    const caps = detectShaderCapabilities(REPO_ROOT);
    const cases = await runCpuAuditSuite(REPO_ROOT);
    const byId = new Map(cases.map((c) => [c.caseId, c]));

    // Universal checks valid on 0485c90, 8e18cd9/a0ac383, and post-repair commits
    const procOneShot = byId.get('guard_one_shot_procedural')!;
    expect(procOneShot.authoritativeEventCount).toBe(1);
    expect(procOneShot.ok).toBe(true);

    const mounted = byId.get('mounted_outrider_gaits_and_absent_action_clip')!;
    expect(mounted.ok).toBe(true);
    expect(mounted.authoritativeEventCount).toBe(1);
    const observedGaits = new Set(mounted.samples.map((s) => s.cpu.resolvedCurrentAction));
    for (const gait of ['idle', 'walk', 'trot', 'gallop', 'settle'] as const) {
      expect(observedGaits.has(gait)).toBe(true);
    }
    expect(mounted.clipSupportNotes.some((n) => n.classification === 'absent_support')).toBe(true);

    const procMounted = byId.get('mounted_procedural_fallback_gaits_and_impostor')!;
    expect(procMounted.authoritativeEventCount).toBe(0);
    expect(procMounted.ok).toBe(true);

    const playbackCase = byId.get('pause_seek_replay_and_reset_reused_ids')!;
    expect(playbackCase.anomalies.some((a) => a.code === 'pause_phase_drift')).toBe(false);
    expect(playbackCase.anomalies.some((a) => a.code === 'wrong_reset_phase')).toBe(false);

    const exitCase = byId.get('loss_of_contact_and_exit_mid_action')!;
    expect(exitCase.anomalies.some((a) => a.code === 'exit_leak')).toBe(false);
    expect(exitCase.samples.some((s) => s.authoritative.lifecycle === 4 && s.cpu.rendered === false)).toBe(true);

    const procGuard = byId.get('guard_proc_stationary_near_and_far')!;
    expect(procGuard.authoritativeEventCount).toBe(0);
    expect(procGuard.samples.some((s) => s.cpu.lod === 0 && s.cpu.resolvedCurrentAction === 'block_pose')).toBe(true);

    if (!caps.crowdMapsHistoricalBlock) {
      // Running against baseline 0485c90: reproducibly detect baseline defects (never silently bless them)
      const histGuard = byId.get('guard_hist_stationary_near_and_far')!;
      expect(histGuard.authoritativeEventCount).toBe(0);
      expect(histGuard.ok).toBe(false);
      expect(histGuard.anomalies.some((a) => a.code === 'unmatched_action' && a.stage === 'cpu_instance')).toBe(true);
      expect(histGuard.anomalies.some((a) => a.code === 'impostor_guard_attack' && a.stage === 'cpu_instance')).toBe(true);

      expect(procGuard.ok).toBe(false);
      expect(procGuard.anomalies.some((a) => a.code === 'impostor_guard_attack')).toBe(true);

      const oneShot = byId.get('guard_one_shot_close_and_outgoing_blend')!;
      expect(oneShot.authoritativeEventCount).toBe(1);
      expect(oneShot.displayedActionWindowCountSkipped).toBe(0);
      expect(oneShot.anomalies.some((a) => a.code === 'skipped_frame_dropped_event')).toBe(true);
      expect(oneShot.anomalies.some((a) => a.code === 'outgoing_blend_phase_jump')).toBe(true);

      const emptyBanner = byId.get('relay_empty_banner_centroid_control')!;
      expect(emptyBanner.ok).toBe(false);
      expect(emptyBanner.authoritativeEventCount).toBeGreaterThan(0);

      const supportEmpty = byId.get('support_empty_stock_negative_control')!;
      expect(supportEmpty.ok).toBe(false);
      expect(supportEmpty.authoritativeEventCount).toBeGreaterThan(0);
    } else {
      // Running against 8e18cd9 / feat/astra-v3 HEAD or later: verify resolved defects do not regress
      expect(byId.get('guard_hist_stationary_near_and_far')!.ok).toBe(true);
      expect(byId.get('relay_empty_banner_centroid_control')!.ok).toBe(true);
      expect(byId.get('support_empty_stock_negative_control')!.ok).toBe(true);
      expect(byId.get('pause_seek_replay_and_reset_reused_ids')!.ok).toBe(true);
      expect(byId.get('guard_one_shot_close_and_outgoing_blend')!.displayedActionWindowCountSkipped).toBe(1);
    }
  });

  it('archives verified three-stage 0485c90 vs 8e18cd9 evidence and a strictly offline HTML contact sheet', async () => {
    const resultsPath = resolve(REPO_ROOT, 'benchmarks/action-audit/results.json');
    const archive = JSON.parse(readFileSync(resultsPath, 'utf8')) as ComparativeAuditArchive;

    expect(archive.schemaVersion).toBe(1);
    expect(archive.auditId).toBe('battlelab.neon-action-audit.v1');
    expect(archive.baselineCommit).toBe(BASELINE_SHA);
    expect(archive.comparisonCommit).toBe(COMPARISON_SHA);

    const base = archive.snapshots[BASELINE_SHA];
    const comp = archive.snapshots[COMPARISON_SHA];
    expect(base).toBeDefined();
    expect(comp).toBeDefined();

    // Repeat determinism + Stage 3 Chromium WebGL2 coverage on both snapshots
    expect(base.repeatDeterminism.identical).toBe(true);
    expect(comp.repeatDeterminism.identical).toBe(true);
    expect(base.environment.chromiumMeasured).toBe(true);
    expect(comp.environment.chromiumMeasured).toBe(true);
    expect(base.environment.webglRenderer).toContain('SwiftShader');
    expect(comp.environment.webglRenderer).toContain('SwiftShader');
    expect(base.summary.stage3MeasuredCases).toBe(12);
    expect(comp.summary.stage3MeasuredCases).toBe(12);

    // When running on 0485c90 baseline, live CPU canonical hashes must match archived 0485c90 bit-for-bit
    const caps = detectShaderCapabilities(REPO_ROOT);
    if (!caps.crowdMapsHistoricalBlock) {
      const liveCases = await runCpuAuditSuite(REPO_ROOT);
      for (const live of liveCases) {
        const archived = base.cases.find((c) => c.caseId === live.caseId);
        expect(archived?.canonicalTraceHash).toBe(live.canonicalTraceHash);
      }
    }

    // Verify 8e18cd9 snapshot fixed 0485c90 defects while exposing remaining real defects across Stage 2 + Stage 3
    const compById = new Map(comp.cases.map((c) => [c.caseId, c]));
    expect(compById.get('guard_hist_stationary_near_and_far')!.ok).toBe(true);
    expect(compById.get('relay_empty_banner_centroid_control')!.ok).toBe(true);
    expect(compById.get('support_empty_stock_negative_control')!.ok).toBe(true);
    expect(compById.get('pause_seek_replay_and_reset_reused_ids')!.ok).toBe(true);
    expect(compById.get('guard_one_shot_close_and_outgoing_blend')!.displayedActionWindowCountSkipped).toBe(1);

    // Remaining open defects proven on 8e18cd9 across both CPU attributes and WebGL2 rendered pixels
    const compProcGuard = compById.get('guard_proc_stationary_near_and_far')!;
    expect(compProcGuard.ok).toBe(false);
    expect(compProcGuard.anomalies.some((a) => a.code === 'impostor_guard_attack' && a.stage === 'cpu_instance')).toBe(true);
    expect(compProcGuard.anomalies.some((a) => a.code === 'impostor_guard_attack' && a.stage === 'rendered_webgl2')).toBe(true);

    const compOneShot = compById.get('guard_one_shot_close_and_outgoing_blend')!;
    expect(compOneShot.ok).toBe(false);
    expect(compOneShot.anomalies.some((a) => a.code === 'outgoing_blend_rewind' && a.stage === 'cpu_instance')).toBe(true);
    expect(compOneShot.anomalies.some((a) => a.code === 'outgoing_blend_rewind' && a.stage === 'rendered_webgl2')).toBe(true);
    expect(compOneShot.anomalies.some((a) => a.code === 'outgoing_blend_phase_jump' && a.stage === 'cpu_instance')).toBe(true);

    const compRelay = compById.get('relay_isolated_shot_and_leave_interrupt')!;
    expect(compRelay.anomalies.some((a) => a.code === 'shoot_persists_over_leave' && a.severity === 'warning')).toBe(true);
    expect(compRelay.anomalies.some((a) => a.code === 'outgoing_blend_rewind' && a.stage === 'rendered_webgl2')).toBe(true);

    // Offline HTML contact sheet check: self-contained, zero external asset/network references
    const htmlPath = resolve(REPO_ROOT, 'benchmarks/action-audit/contact-sheet.html');
    const html = readFileSync(htmlPath, 'utf8');
    expect(html).toContain('0485c90');
    expect(html).toContain('8e18cd9');
    expect(html).toContain('<svg ');
    expect(html).not.toMatch(/<(script|link|img)[^>]+(src|href)\s*=\s*["']https?:/i);
    expect(html).not.toMatch(/url\(\s*["']?https?:/i);
  });
});
