#!/usr/bin/env node
/**
 * Orchestrator CLI for BattleLab's independent V3 animation truth audit (#22).
 *
 * Runs the 12-case 3-stage audit (Stage 1: Authoritative Simulation, Stage 2:
 * CPU Crowd/DisplayMotion GPU Attributes, Stage 3: Automated Chromium WebGL2
 * gl.readPixels pixel observations) against BOTH:
 *   1. Current branch base (`0485c90` on `feat/astra-v3`)
 *   2. Runtime freeze comparison target (`8e18cd9` on PR #21, verified identical
 *      in runtime code to `a0ac383` HEAD of `feat/astra-v3`) in an isolated
 *      temporary git worktree, keeping BOTH commits visible side by side.
 *
 * Verifies repeat determinism (two clean runs per commit yield identical
 * canonical trace hashes), writes compact deterministic data to
 * `benchmarks/action-audit/results.json`, and generates a self-contained
 * offline SVG/HTML filmstrip contact sheet at
 * `benchmarks/action-audit/contact-sheet.html` with zero remote dependencies
 * and zero committed PNGs.
 *
 * License: MIT.
 */

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { evaluateCaseTrace } from './evaluator';
import { runCpuAuditSuite } from './scenarios';
import {
  ACTION_AUDIT_FIXTURE_VERSION,
  type AuditCaseResult,
  type CommitAuditSnapshot,
  type ComparativeAuditArchive,
  type RenderedStageSample,
} from './types';

interface CliOptions {
  compareCommit: string;
  headRef: string;
  skipWebgl: boolean;
  outJson: string;
  outHtml: string;
  screenshotsRoot: string;
  singleRootOnly: boolean;
  singleOutput: string;
}

function parseArgs(argv: string[]): CliOptions {
  const opts: CliOptions = {
    compareCommit: '8e18cd9f3207613ba50a93b816f9ca338c1e2827',
    headRef: 'a0ac38360dc00b15e9182f9e518efa9ef1b80a5d',
    skipWebgl: false,
    outJson: path.resolve('benchmarks/action-audit/results.json'),
    outHtml: path.resolve('benchmarks/action-audit/contact-sheet.html'),
    screenshotsRoot: path.resolve('test-results/action-audit'),
    singleRootOnly: false,
    singleOutput: '',
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--compare' && argv[i + 1]) opts.compareCommit = argv[++i];
    else if (a === '--head-ref' && argv[i + 1]) opts.headRef = argv[++i];
    else if (a === '--skip-webgl') opts.skipWebgl = true;
    else if (a === '--out-json' && argv[i + 1]) opts.outJson = path.resolve(argv[++i]);
    else if (a === '--out-html' && argv[i + 1]) opts.outHtml = path.resolve(argv[++i]);
    else if (a === '--screenshots' && argv[i + 1]) opts.screenshotsRoot = path.resolve(argv[++i]);
    else if (a === '--single-root-only') opts.singleRootOnly = true;
    else if (a === '--single-output' && argv[i + 1]) opts.singleOutput = path.resolve(argv[++i]);
  }
  return opts;
}

function git(args: string[], cwd: string): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
}

function computeHarnessHash(repoRoot: string): string {
  const h = createHash('sha256');
  for (const f of ['types.ts', 'evaluator.ts', 'scenarios.ts', 'webgl-audit.mjs']) {
    const p = path.resolve(repoRoot, 'tools/action-audit', f);
    if (existsSync(p)) {
      h.update(f);
      h.update('\0');
      h.update(readFileSync(p));
    }
  }
  return h.digest('hex');
}

function combineCaseHashes(cases: readonly AuditCaseResult[]): string {
  const h = createHash('sha256');
  for (const c of cases) {
    h.update(c.caseId);
    h.update(':');
    h.update(c.canonicalTraceHash);
    h.update('\n');
  }
  return h.digest('hex');
}

function summarizeCases(cases: readonly AuditCaseResult[]) {
  const defectCountsByCode: Record<string, number> = {};
  let cleanCases = 0;
  let casesWithDefects = 0;
  let stage3MeasuredCases = 0;
  for (const c of cases) {
    const defects = c.anomalies.filter((a) => a.severity === 'defect');
    if (defects.length === 0) cleanCases++;
    else casesWithDefects++;
    for (const a of c.anomalies) {
      defectCountsByCode[a.code] = (defectCountsByCode[a.code] ?? 0) + 1;
    }
    if (c.samples.some((s) => s.rendered.measured)) stage3MeasuredCases++;
  }
  return {
    totalCases: cases.length,
    cleanCases,
    casesWithDefects,
    defectCountsByCode,
    stage3MeasuredCases,
  };
}

interface WebglRunnerOutput {
  browser: string;
  gl: { isWebGL2: boolean; vendor: string; renderer: string; version: string };
  consoleErrors: string[];
  cases: Record<string, Array<{ stepIndex: number; rendered: RenderedStageSample }>>;
}

async function auditCurrentWorkingTree(opts: {
  rootDir: string;
  skipWebgl: boolean;
  screenshotsDir?: string;
  runCommand: string;
}): Promise<CommitAuditSnapshot> {
  const commitSha = git(['rev-parse', 'HEAD'], opts.rootDir);
  const commitShort = commitSha.slice(0, 7);
  const commitSubject = git(['log', '-1', '--pretty=%s'], opts.rootDir);
  const harnessHash = computeHarnessHash(opts.rootDir);

  // Run CPU suite TWICE in clean invocations to prove strict repeat determinism
  const run1 = await runCpuAuditSuite(opts.rootDir);
  const run2 = await runCpuAuditSuite(opts.rootDir);
  const run1Hash = combineCaseHashes(run1);
  const run2Hash = combineCaseHashes(run2);
  if (run1Hash !== run2Hash) {
    throw new Error(`Non-deterministic CPU audit trace at ${commitShort}: ${run1Hash} !== ${run2Hash}`);
  }

  let finalCases = run1;
  let chromiumMeasured = false;
  let chromiumVersion: string | undefined;
  let webglRenderer: string | undefined;

  if (!opts.skipWebgl) {
    const scratchDir = path.join(tmpdir(), `battlelab-gl-${commitShort}-${process.pid}`);
    mkdirSync(scratchDir, { recursive: true });
    const cpuPath = path.join(scratchDir, 'cpu.json');
    const glPath = path.join(scratchDir, 'gl.json');
    writeFileSync(cpuPath, JSON.stringify(run1));
    try {
      const cliArgs = [
        path.resolve(opts.rootDir, 'tools/action-audit/webgl-audit.mjs'),
        '--root',
        opts.rootDir,
        '--input',
        cpuPath,
        '--output',
        glPath,
      ];
      if (opts.screenshotsDir) {
        cliArgs.push('--screenshots', opts.screenshotsDir);
      }
      execFileSync('node', cliArgs, { cwd: opts.rootDir, stdio: 'inherit' });
      const glOut = JSON.parse(readFileSync(glPath, 'utf8')) as WebglRunnerOutput;
      if (glOut.consoleErrors.length > 0) {
        throw new Error(`WebGL2 audit had console errors at ${commitShort}: ${glOut.consoleErrors.join('; ')}`);
      }
      chromiumMeasured = true;
      chromiumVersion = glOut.browser;
      webglRenderer = glOut.gl.renderer;

      // Merge Stage 3 rendered pixel observations and re-evaluate cleanly (Stage 1/2/3 all checked!)
      finalCases = run1.map((c) => {
        const glSamples = glOut.cases[c.caseId];
        if (!glSamples) return c;
        const byStep = new Map(glSamples.map((g) => [g.stepIndex, g.rendered]));
        const mergedSamples = c.samples.map((s) => {
          const r = byStep.get(s.stepIndex);
          if (!r) return s;
          // Strip redundant viewport array on per-sample entries to keep results.json compact
          const compact: RenderedStageSample = {
            measured: r.measured,
            foregroundPixels: r.foregroundPixels,
            diffFromIdleRms: r.diffFromIdleRms,
            idleCycleEnvelopeRms: r.idleCycleEnvelopeRms,
            consecutiveFrameDiffRms: r.consecutiveFrameDiffRms,
            weaponZoneDeltaPixels: r.weaponZoneDeltaPixels,
            observedMotionState: r.observedMotionState,
          };
          return { ...s, rendered: compact };
        });
        return evaluateCaseTrace({
          caseId: c.caseId,
          title: c.title,
          role: c.role,
          unitType: c.unitType,
          modelChoice: c.modelChoice,
          description: c.description,
          expectations: c.expectations,
          clipSupportNotes: c.clipSupportNotes,
          samples: mergedSamples,
        });
      });
    } finally {
      rmSync(scratchDir, { recursive: true, force: true });
    }
  }

  return {
    commitSha,
    commitShort,
    commitSubject,
    fixtureVersion: ACTION_AUDIT_FIXTURE_VERSION,
    runCommand: opts.runCommand,
    harnessHash,
    environment: {
      node: process.version,
      platform: process.platform,
      arch: process.arch,
      chromiumMeasured,
      ...(chromiumVersion ? { chromiumVersion } : {}),
      ...(webglRenderer ? { webglRenderer } : {}),
    },
    repeatDeterminism: {
      run1CanonicalHash: run1Hash,
      run2CanonicalHash: run2Hash,
      identical: run1Hash === run2Hash,
    },
    summary: summarizeCases(finalCases),
    cases: finalCases,
  };
}

function runInIsolatedWorktree(
  repoRoot: string,
  targetCommit: string,
  opts: CliOptions,
): CommitAuditSnapshot {
  const short = targetCommit.slice(0, 7);
  const wt = path.join(tmpdir(), `battlelab-audit-${short}-${process.pid}`);
  const outPath = path.join(tmpdir(), `battlelab-audit-snap-${short}-${process.pid}.json`);
  try {
    execFileSync('git', ['worktree', 'add', '--detach', wt, targetCommit], {
      cwd: repoRoot,
      stdio: 'inherit',
    });
    symlinkSync(path.join(repoRoot, 'node_modules'), path.join(wt, 'node_modules'));
    for (const pkg of [
      'packages/renderer',
      'packages/simulation-core',
      'packages/terrain',
      'packages/scenario-schema',
      'packages/analytics',
      'apps/web',
    ]) {
      const srcNm = path.join(repoRoot, pkg, 'node_modules');
      const dstNm = path.join(wt, pkg, 'node_modules');
      if (existsSync(srcNm) && !existsSync(dstNm)) symlinkSync(srcNm, dstNm);
    }
    cpSync(path.join(repoRoot, 'tools/action-audit'), path.join(wt, 'tools/action-audit'), {
      recursive: true,
    });
    const childArgs = [
      '--import',
      'tsx',
      'tools/action-audit/run-audit.ts',
      '--single-root-only',
      '--single-output',
      outPath,
      '--screenshots',
      path.join(opts.screenshotsRoot, short),
    ];
    if (opts.skipWebgl) childArgs.push('--skip-webgl');
    execFileSync('node', childArgs, { cwd: wt, stdio: 'inherit' });
    return JSON.parse(readFileSync(outPath, 'utf8')) as CommitAuditSnapshot;
  } finally {
    rmSync(outPath, { force: true });
    try {
      execFileSync('git', ['worktree', 'remove', '--force', wt], { cwd: repoRoot, stdio: 'inherit' });
    } catch {
      rmSync(wt, { recursive: true, force: true });
    }
  }
}

function escapeHtml(s: string): string {
  return s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

const ACTION_COLOR: Record<string, string> = {
  idle: '#334155',
  walk: '#0284c7',
  trot: '#0ea5e9',
  gallop: '#38bdf8',
  settle: '#818cf8',
  block_pose: '#10b981',
  action_attack: '#ef4444',
  action_shoot: '#f97316',
  fall: '#a855f7',
  hidden: '#1e293b',
};

function renderCaseSvgTimeline(c: AuditCaseResult, commitLabel: string): string {
  const samples = c.samples;
  const W = 860;
  const H = 128;
  const padL = 78;
  const padR = 12;
  const plotW = W - padL - padR;
  const n = Math.max(1, samples.length);
  const cellW = plotW / n;

  const parts: string[] = [];
  parts.push(
    `<svg viewBox="0 0 ${W} ${H}" class="timeline-svg" role="img" aria-label="${escapeHtml(c.caseId)} ${escapeHtml(commitLabel)} 3-stage timeline">`,
  );
  parts.push(`<rect x="0" y="0" width="${W}" height="${H}" fill="#0f172a" rx="6"/>`);
  // Row labels
  parts.push(`<text x="6" y="18" fill="#94a3b8" font-size="9" font-family="monospace">S1 Auth Ev</text>`);
  parts.push(`<text x="6" y="45" fill="#94a3b8" font-size="9" font-family="monospace">S2 GPU Clip</text>`);
  parts.push(`<text x="6" y="74" fill="#94a3b8" font-size="9" font-family="monospace">S2 Frame 0-8</text>`);
  parts.push(`<text x="6" y="106" fill="#94a3b8" font-size="9" font-family="monospace">S3 GL2 RMS</text>`);

  // Guides
  parts.push(`<line x1="${padL}" y1="26" x2="${W - padR}" y2="26" stroke="#1e293b" stroke-width="1"/>`);
  parts.push(`<line x1="${padL}" y1="56" x2="${W - padR}" y2="56" stroke="#1e293b" stroke-width="1"/>`);
  parts.push(`<line x1="${padL}" y1="84" x2="${W - padR}" y2="84" stroke="#1e293b" stroke-width="1"/>`);
  parts.push(`<line x1="${padL}" y1="118" x2="${W - padR}" y2="118" stroke="#334155" stroke-width="1"/>`);

  const framePolyPoints: string[] = [];
  const idleRmsPoints: string[] = [];
  const maxRmsScale = 0.30;

  for (let idx = 0; idx < samples.length; idx++) {
    const s = samples[idx];
    const x = padL + idx * cellW;
    const cx = x + cellW * 0.5;

    // Stage 1: mode / intent subtle backdrop + authoritative event diamond
    if (s.cpu.frameMode !== 'normal') {
      parts.push(
        `<rect x="${x.toFixed(1)}" y="4" width="${Math.max(1, cellW).toFixed(1)}" height="114" fill="rgba(148,163,184,0.08)"/>`,
      );
    }
    if (s.authoritative.intent === 'leave') {
      parts.push(
        `<rect x="${x.toFixed(1)}" y="5" width="${Math.max(1, cellW).toFixed(1)}" height="18" fill="rgba(250,204,21,0.18)"/>`,
      );
    }
    if (s.authoritative.eventFired) {
      parts.push(
        `<polygon points="${cx.toFixed(1)},7 ${(cx + 4).toFixed(1)},14 ${cx.toFixed(1)},21 ${(cx - 4).toFixed(1)},14" fill="#fbbf24" stroke="#78350f" stroke-width="0.8"><title>t${s.authoritative.tick} ${s.authoritative.eventKind}</title></polygon>`,
      );
    } else if (s.authoritative.eventKind === 'exit_fall' || s.authoritative.eventKind === 'exit_withdrawn') {
      parts.push(
        `<circle cx="${cx.toFixed(1)}" cy="14" r="3.2" fill="#c084fc"><title>t${s.authoritative.tick} ${s.authoritative.eventKind}</title></circle>`,
      );
    }

    // Stage 2: Resolved GPU clip color bar + outgoing blend hatch + LOD3 top stripe
    const fill = ACTION_COLOR[s.cpu.resolvedCurrentAction] ?? '#475569';
    parts.push(
      `<rect x="${x.toFixed(1)}" y="31" width="${Math.max(1, cellW - 0.6).toFixed(1)}" height="18" fill="${fill}"><title>${escapeHtml(s.phaseLabel)} | ${s.cpu.displayPath} LOD${s.cpu.lod} | ${s.cpu.resolvedCurrentAction} | aAnim=${JSON.stringify(s.cpu.aAnim)}</title></rect>`,
    );
    if (s.cpu.resolvedBlendWeight > 0.01 && s.cpu.resolvedBlendFromAction) {
      const bf = ACTION_COLOR[s.cpu.resolvedBlendFromAction] ?? '#94a3b8';
      const bh = Math.max(3, Math.round(s.cpu.resolvedBlendWeight * 10));
      parts.push(
        `<rect x="${x.toFixed(1)}" y="${49 - bh}" width="${Math.max(1, cellW - 0.6).toFixed(1)}" height="${bh}" fill="${bf}" opacity="0.82"/>`,
      );
    }
    if (s.cpu.lod === 3) {
      parts.push(
        `<rect x="${x.toFixed(1)}" y="28" width="${Math.max(1, cellW - 0.6).toFixed(1)}" height="2.5" fill="#38bdf8"/>`,
      );
    }

    // Anomaly flags on Stage 2
    if (s.cpu.isReversingOneShot) {
      parts.push(
        `<line x1="${cx.toFixed(1)}" y1="28" x2="${cx.toFixed(1)}" y2="83" stroke="#f43f5e" stroke-width="1.6" stroke-dasharray="2,2"/>`,
      );
    }
    if (s.cpu.isArbitraryPhaseOutgoingBlend) {
      parts.push(
        `<circle cx="${cx.toFixed(1)}" cy="52" r="2.8" fill="#fb7185" stroke="#fff" stroke-width="0.6"/>`,
      );
    }

    // Stage 2 Action frame float (0..8)
    if (s.cpu.resolvedActionFrameFloat !== null) {
      const fy = 81 - Math.min(8, Math.max(0, s.cpu.resolvedActionFrameFloat)) * (21 / 8);
      framePolyPoints.push(`${cx.toFixed(1)},${fy.toFixed(1)}`);
      parts.push(
        `<circle cx="${cx.toFixed(1)}" cy="${fy.toFixed(1)}" r="1.9" fill="${s.cpu.isReversingOneShot ? '#f43f5e' : s.cpu.isArbitraryPhaseOutgoingBlend ? '#fb923c' : '#34d399'}"/>`,
      );
    }

    // Stage 3 WebGL2 rendered pixels: diffFromIdleRms line + consecutiveFrameDiffRms bar
    if (s.rendered.measured) {
      const dIdle = Math.min(maxRmsScale, s.rendered.diffFromIdleRms ?? 0);
      const dFrame = Math.min(maxRmsScale, s.rendered.consecutiveFrameDiffRms ?? 0);
      const iy = 117 - (dIdle / maxRmsScale) * 29;
      idleRmsPoints.push(`${cx.toFixed(1)},${iy.toFixed(1)}`);
      const barH = (dFrame / maxRmsScale) * 29;
      if (barH > 0.5) {
        parts.push(
          `<rect x="${(x + cellW * 0.15).toFixed(1)}" y="${(117 - barH).toFixed(1)}" width="${Math.max(1.2, cellW * 0.7).toFixed(1)}" height="${barH.toFixed(1)}" fill="${dFrame > 0.012 ? '#22d3ee' : '#475569'}" opacity="0.72"><title>${escapeHtml(s.phaseLabel)} | dIdle=${(s.rendered.diffFromIdleRms ?? 0).toFixed(4)} dFrame=${(s.rendered.consecutiveFrameDiffRms ?? 0).toFixed(4)} fg=${s.rendered.foregroundPixels}</title></rect>`,
        );
      }
    }
  }

  if (framePolyPoints.length >= 2) {
    parts.push(
      `<polyline fill="none" stroke="#6ee7b7" stroke-width="1.2" opacity="0.65" points="${framePolyPoints.join(' ')}"/>`,
    );
  }
  if (idleRmsPoints.length >= 2) {
    parts.push(
      `<polyline fill="none" stroke="#f59e0b" stroke-width="1.3" points="${idleRmsPoints.join(' ')}"/>`,
    );
  }

  // First & last label captions
  const firstLbl = samples[0]?.phaseLabel ?? '';
  const lastLbl = samples.at(-1)?.phaseLabel ?? '';
  parts.push(`<text x="${padL}" y="126" fill="#64748b" font-size="8" font-family="monospace">${escapeHtml(firstLbl)}</text>`);
  parts.push(`<text x="${W - padR}" y="126" text-anchor="end" fill="#64748b" font-size="8" font-family="monospace">${escapeHtml(lastLbl)} (${samples.length} samples)</text>`);
  parts.push('</svg>');
  return parts.join('');
}

function generateOfflineContactSheetHtml(
  archive: ComparativeAuditArchive,
  headParityNote: string,
): string {
  const baseSnap = archive.snapshots[archive.baselineCommit];
  const compSnap = archive.snapshots[archive.comparisonCommit];
  const caseIds = baseSnap.cases.map((c) => c.caseId);

  const cardsHtml = caseIds
    .map((caseId) => {
      const b = baseSnap.cases.find((x) => x.caseId === caseId)!;
      const c = compSnap.cases.find((x) => x.caseId === caseId)!;
      const bDefects = b.anomalies.filter((a) => a.severity === 'defect').length;
      const cDefects = c.anomalies.filter((a) => a.severity === 'defect').length;
      const hasAnyDefect = bDefects > 0 || cDefects > 0;
      const deltaBadge =
        bDefects > 0 && cDefects === 0
          ? '<span class="badge fixed">FIXED IN 8e18cd9</span>'
          : bDefects === 0 && cDefects === 0
            ? '<span class="badge clean">CLEAN ON BOTH</span>'
            : cDefects > 0
              ? '<span class="badge open">OPEN DEFECT IN 8e18cd9</span>'
              : '<span class="badge warn">WARNING</span>';

      const notesHtml = [...b.clipSupportNotes]
        .map(
          (n) =>
            `<div class="note"><span class="chip">${escapeHtml(n.classification)}</span> <strong>${escapeHtml(n.displayPath)}</strong>: ${escapeHtml(n.note)}</div>`,
        )
        .join('');

      const renderAnomalyList = (label: string, item: AuditCaseResult) => {
        if (item.anomalies.length === 0) {
          return `<div class="anom-col"><h4>${escapeHtml(label)} (${item.ok ? 'CLEAN' : 'DEFECT'})</h4><p class="muted">Zero anomalies recorded.</p></div>`;
        }
        const rows = item.anomalies
          .map(
            (a) =>
              `<li class="sev-${a.severity}"><code>[${escapeHtml(a.stage)}] ${escapeHtml(a.code)}</code> (t${a.tick}): ${escapeHtml(a.message)}</li>`,
          )
          .join('');
        return `<div class="anom-col"><h4>${escapeHtml(label)} (${item.anomalies.length} finding${item.anomalies.length === 1 ? '' : 's'})</h4><ul>${rows}</ul></div>`;
      };

      // Compact key samples table (up to 16 interesting samples from comparison commit)
      const keySamples = c.samples.filter(
        (s, i) =>
          i === 0 ||
          i === c.samples.length - 1 ||
          s.authoritative.eventFired ||
          s.cpu.isReversingOneShot ||
          s.cpu.isArbitraryPhaseOutgoingBlend ||
          s.cpu.frameMode !== 'normal' ||
          i % Math.max(1, Math.floor(c.samples.length / 10)) === 0,
      );
      const tableRows = keySamples
        .slice(0, 18)
        .map(
          (s) =>
            `<tr><td>${escapeHtml(s.phaseLabel)}</td><td>t${s.authoritative.tick}</td><td>${escapeHtml(s.authoritative.intent)}</td><td>${escapeHtml(s.authoritative.eventKind)}</td><td>${escapeHtml(s.cpu.displayPath)} (L${s.cpu.lod})</td><td><code>[${s.cpu.aAnim.map((v) => v.toFixed(2)).join(', ')}]</code></td><td>${escapeHtml(s.cpu.resolvedCurrentAction)}${s.cpu.resolvedBlendFromAction ? ` ← ${escapeHtml(s.cpu.resolvedBlendFromAction)} (${s.cpu.resolvedBlendWeight.toFixed(2)})` : ''}</td><td>${s.rendered.measured ? `dIdle=${(s.rendered.diffFromIdleRms ?? 0).toFixed(3)} dF=${(s.rendered.consecutiveFrameDiffRms ?? 0).toFixed(3)} (${s.rendered.observedMotionState})` : 'unmeasured'}</td></tr>`,
        )
        .join('');

      return `<section class="case-card" data-role="${escapeHtml(b.role)}" data-defect="${hasAnyDefect ? '1' : '0'}">
  <header class="case-head">
    <div>
      <span class="role-tag">${escapeHtml(b.role.toUpperCase())}</span>
      <span class="unit-tag">${escapeHtml(b.unitType)} · ${escapeHtml(b.modelChoice)}</span>
      ${deltaBadge}
      <h3>${escapeHtml(b.title)}</h3>
      <p class="desc">${escapeHtml(b.description)}</p>
    </div>
    <div class="stat-pills">
      <div><span>${baseSnap.commitShort}</span><strong>ev=${b.authoritativeEventCount} win=${b.displayedActionWindowCount}${b.displayedActionWindowCountSkipped !== null ? ` skip=${b.displayedActionWindowCountSkipped}` : ''} dur=${b.maxDisplayedActionDurationSec.toFixed(2)}s</strong></div>
      <div><span>${compSnap.commitShort}</span><strong>ev=${c.authoritativeEventCount} win=${c.displayedActionWindowCount}${c.displayedActionWindowCountSkipped !== null ? ` skip=${c.displayedActionWindowCountSkipped}` : ''} dur=${c.maxDisplayedActionDurationSec.toFixed(2)}s</strong></div>
    </div>
  </header>
  ${notesHtml}
  <div class="timelines">
    <div class="tl-block"><div class="tl-cap">Baseline <code>${baseSnap.commitShort}</code> — ${escapeHtml(baseSnap.commitSubject)}</div>${renderCaseSvgTimeline(b, baseSnap.commitShort)}</div>
    <div class="tl-block"><div class="tl-cap">Runtime Freeze <code>${compSnap.commitShort}</code> — ${escapeHtml(compSnap.commitSubject)}</div>${renderCaseSvgTimeline(c, compSnap.commitShort)}</div>
  </div>
  <div class="anom-grid">
    ${renderAnomalyList(`Baseline ${baseSnap.commitShort}`, b)}
    ${renderAnomalyList(`Comparison ${compSnap.commitShort}`, c)}
  </div>
  <details class="sample-details">
    <summary>Inspect key 3-stage samples (${compSnap.commitShort}, ${keySamples.slice(0, 18).length}/${c.samples.length} rows)</summary>
    <div class="table-wrap">
      <table>
        <thead><tr><th>Phase</th><th>Tick</th><th>Intent</th><th>S1 Event</th><th>S2 Path</th><th>S2 aAnim</th><th>S2 Shader State</th><th>S3 WebGL2 Pixels</th></tr></thead>
        <tbody>${tableRows}</tbody>
      </table>
    </div>
  </details>
</section>`;
    })
    .join('\n');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>BattleLab V3 Action Audit Contact Sheet — ${baseSnap.commitShort} vs ${compSnap.commitShort}</title>
  <style>
    :root { color-scheme: dark; }
    * { box-sizing: border-box; }
    body { margin: 0; padding: 20px; background: #020617; color: #e2e8f0; font: 13px/1.45 ui-sans-serif, system-ui, -apple-system, sans-serif; }
    code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11.5px; background: #0f172a; padding: 1px 4px; border-radius: 3px; color: #bae6fd; }
    h1 { margin: 0 0 6px; font-size: 20px; }
    h3 { margin: 6px 0 4px; font-size: 15px; }
    h4 { margin: 0 0 6px; font-size: 12px; text-transform: uppercase; letter-spacing: 0.04em; color: #94a3b8; }
    .top-banner { max-width: 1240px; margin: 0 auto 18px; padding: 16px 18px; background: #0f172a; border: 1px solid #1e293b; border-radius: 10px; }
    .meta-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 10px; margin-top: 12px; }
    .meta-box { background: #020617; border: 1px solid #1e293b; border-radius: 6px; padding: 10px 12px; }
    .meta-box strong { display: block; font-size: 12px; color: #38bdf8; margin-bottom: 4px; }
    .legend { display: flex; flex-wrap: wrap; gap: 8px 14px; margin-top: 12px; padding-top: 10px; border-top: 1px solid #1e293b; font-size: 11.5px; color: #cbd5e1; }
    .swatch { display: inline-block; width: 10px; height: 10px; border-radius: 2px; vertical-align: -1px; margin-right: 4px; }
    .filters { max-width: 1240px; margin: 0 auto 14px; display: flex; flex-wrap: wrap; gap: 8px; }
    .filters button { background: #0f172a; color: #cbd5e1; border: 1px solid #334155; border-radius: 6px; padding: 6px 12px; cursor: pointer; font-size: 12px; }
    .filters button.active { background: #0284c7; border-color: #38bdf8; color: #fff; font-weight: 600; }
    .cases { max-width: 1240px; margin: 0 auto; display: flex; flex-direction: column; gap: 16px; }
    .case-card { background: #0b1220; border: 1px solid #1e293b; border-radius: 10px; padding: 14px 16px; }
    .case-card.hidden { display: none; }
    .case-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; flex-wrap: wrap; }
    .desc { margin: 0 0 8px; color: #94a3b8; font-size: 12.5px; }
    .role-tag, .unit-tag, .badge, .chip { display: inline-block; font-size: 10.5px; font-weight: 600; padding: 2px 6px; border-radius: 4px; margin-right: 5px; }
    .role-tag { background: #1e293b; color: #e2e8f0; }
    .unit-tag { background: #0f172a; color: #94a3b8; border: 1px solid #1e293b; }
    .badge.fixed { background: #064e3b; color: #6ee7b7; }
    .badge.clean { background: #0c4a6e; color: #7dd3fc; }
    .badge.open { background: #7f1d1d; color: #fca5a5; }
    .badge.warn { background: #78350f; color: #fde68a; }
    .chip { background: #1e293b; color: #c4b5fd; }
    .stat-pills { display: flex; gap: 8px; flex-wrap: wrap; }
    .stat-pills > div { background: #020617; border: 1px solid #1e293b; border-radius: 6px; padding: 6px 9px; font-size: 11px; }
    .stat-pills span { display: block; color: #64748b; font-family: monospace; }
    .note { font-size: 12px; color: #cbd5e1; background: #0f172a; border-left: 3px solid #6366f1; padding: 6px 10px; border-radius: 4px; margin-bottom: 8px; }
    .timelines { display: grid; grid-template-columns: 1fr; gap: 8px; margin: 8px 0; }
    .tl-cap { font-size: 11.5px; color: #94a3b8; margin-bottom: 3px; }
    .timeline-svg { width: 100%; height: auto; display: block; }
    .anom-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap: 10px; margin-top: 8px; }
    .anom-col { background: #020617; border: 1px solid #1e293b; border-radius: 6px; padding: 8px 10px; }
    .anom-col ul { margin: 0; padding-left: 16px; }
    .anom-col li { margin-bottom: 4px; font-size: 12px; }
    .sev-defect { color: #fca5a5; }
    .sev-warning { color: #fde68a; }
    .sev-limitation { color: #cbd5e1; }
    .muted { margin: 0; color: #64748b; font-size: 12px; }
    .sample-details { margin-top: 10px; }
    .sample-details summary { cursor: pointer; color: #38bdf8; font-size: 12px; }
    .table-wrap { overflow-x: auto; margin-top: 8px; }
    table { width: 100%; border-collapse: collapse; font-size: 11px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
    th, td { border: 1px solid #1e293b; padding: 4px 6px; text-align: left; white-space: nowrap; }
    th { background: #0f172a; color: #94a3b8; }
  </style>
</head>
<body>
  <div class="top-banner">
    <h1>BattleLab V3 Action Animation Truth Audit (#22) — Side-by-Side Contact Sheet</h1>
    <p class="desc">Self-contained offline three-stage filmstrip comparing baseline <code>${baseSnap.commitShort}</code> against PR #21 runtime freeze <code>${compSnap.commitShort}</code>. Zero external network resources; all timelines rendered from deterministic JSON evidence (Stage 1 simulation events, Stage 2 CPU <code>Crowd</code>/<code>DisplayMotion</code> GPU attributes, Stage 3 Chromium WebGL2 <code>gl.readPixels</code>).</p>
    <div class="meta-grid">
      <div class="meta-box">
        <strong>Baseline: ${baseSnap.commitShort}</strong>
        <div>SHA: <code>${baseSnap.commitSha}</code></div>
        <div>Clean / Defect cases: <b>${baseSnap.summary.cleanCases}</b> / <b>${baseSnap.summary.casesWithDefects}</b> (${baseSnap.summary.totalCases} total)</div>
        <div>Repeat determinism: <code>${baseSnap.repeatDeterminism.identical ? 'IDENTICAL' : 'MISMATCH'}</code> (<code>${baseSnap.repeatDeterminism.run1CanonicalHash.slice(0, 12)}</code>)</div>
        <div>Stage 3 WebGL2 measured: <b>${baseSnap.summary.stage3MeasuredCases}/${baseSnap.summary.totalCases}</b> cases</div>
      </div>
      <div class="meta-box">
        <strong>Comparison: ${compSnap.commitShort}</strong>
        <div>SHA: <code>${compSnap.commitSha}</code></div>
        <div>Clean / Defect cases: <b>${compSnap.summary.cleanCases}</b> / <b>${compSnap.summary.casesWithDefects}</b> (${compSnap.summary.totalCases} total)</div>
        <div>Repeat determinism: <code>${compSnap.repeatDeterminism.identical ? 'IDENTICAL' : 'MISMATCH'}</code> (<code>${compSnap.repeatDeterminism.run1CanonicalHash.slice(0, 12)}</code>)</div>
        <div>${escapeHtml(headParityNote)}</div>
      </div>
      <div class="meta-box">
        <strong>Stage 3 Browser Environment</strong>
        <div>Browser: <code>${escapeHtml(compSnap.environment.chromiumVersion ?? 'CPU-only')}</code></div>
        <div>WebGL2: <code>${escapeHtml(compSnap.environment.webglRenderer ?? 'unmeasured')}</code></div>
        <div>Viewport: <code>160x160</code> SwiftShader WebGL2 (software renderer; no real GPU / iOS Safari claim)</div>
        <div>Harness SHA-256: <code>${baseSnap.harnessHash.slice(0, 16)}</code></div>
      </div>
    </div>
    <div class="legend">
      <span><i class="swatch" style="background:#fbbf24"></i>S1 Auth Event</span>
      <span><i class="swatch" style="background:#334155"></i>idle</span>
      <span><i class="swatch" style="background:#0284c7"></i>walk</span>
      <span><i class="swatch" style="background:#0ea5e9"></i>trot / LOD3 bar</span>
      <span><i class="swatch" style="background:#38bdf8"></i>gallop</span>
      <span><i class="swatch" style="background:#818cf8"></i>settle</span>
      <span><i class="swatch" style="background:#10b981"></i>block_pose</span>
      <span><i class="swatch" style="background:#ef4444"></i>action_attack</span>
      <span><i class="swatch" style="background:#f97316"></i>action_shoot</span>
      <span><i class="swatch" style="background:#a855f7"></i>fall</span>
      <span><i class="swatch" style="background:#f43f5e"></i>Rewind / Jump Anomaly</span>
      <span><i class="swatch" style="background:#f59e0b"></i>S3 dIdle RMS line</span>
      <span><i class="swatch" style="background:#22d3ee"></i>S3 dFrame RMS motion bars</span>
    </div>
  </div>
  <div class="filters" id="filters">
    <button class="active" data-filter="all">All (${caseIds.length})</button>
    <button data-filter="defects">Cases with Defects</button>
    <button data-filter="guard">Guard</button>
    <button data-filter="relay">Relay</button>
    <button data-filter="support">Support</button>
    <button data-filter="mounted">Mounted</button>
  </div>
  <main class="cases" id="cases">
    ${cardsHtml}
  </main>
  <script>
    const buttons = document.querySelectorAll('#filters button');
    const cards = document.querySelectorAll('.case-card');
    buttons.forEach((btn) => {
      btn.addEventListener('click', () => {
        buttons.forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        const f = btn.dataset.filter;
        cards.forEach((card) => {
          const show = f === 'all' || (f === 'defects' ? card.dataset.defect === '1' : card.dataset.role === f);
          card.classList.toggle('hidden', !show);
        });
      });
    });
  </script>
</body>
</html>
`;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const repoRoot = process.cwd();

  if (opts.singleRootOnly) {
    const snap = await auditCurrentWorkingTree({
      rootDir: repoRoot,
      skipWebgl: opts.skipWebgl,
      screenshotsDir: opts.screenshotsRoot,
      runCommand: 'node --import tsx tools/action-audit/run-audit.ts',
    });
    if (!opts.singleOutput) throw new Error('--single-output required with --single-root-only');
    mkdirSync(path.dirname(opts.singleOutput), { recursive: true });
    writeFileSync(opts.singleOutput, JSON.stringify(snap, null, 2));
    return;
  }

  console.log('=== [1/2] Auditing baseline working tree ===');
  const baseSha = git(['rev-parse', 'HEAD'], repoRoot);
  const baseSnap = await auditCurrentWorkingTree({
    rootDir: repoRoot,
    skipWebgl: opts.skipWebgl,
    screenshotsDir: path.join(opts.screenshotsRoot, baseSha.slice(0, 7)),
    runCommand: 'node --import tsx tools/action-audit/run-audit.ts',
  });

  console.log(`=== [2/2] Auditing comparison target ${opts.compareCommit.slice(0, 7)} in isolated worktree ===`);
  const compSha = git(['rev-parse', opts.compareCommit], repoRoot);
  const compSnap = runInIsolatedWorktree(repoRoot, compSha, opts);

  // Verify runtime parity between 8e18cd9 and a0ac383 (feat/astra-v3 HEAD)
  let headParityNote = `HEAD ref ${opts.headRef.slice(0, 7)} not checked`;
  try {
    const headSha = git(['rev-parse', opts.headRef], repoRoot);
    const runtimeDiff = git(['diff', '--name-only', compSha, headSha, '--', 'apps/web/src', 'packages'], repoRoot);
    headParityNote =
      runtimeDiff.length === 0
        ? `feat/astra-v3 HEAD (${headSha.slice(0, 7)}) has 0 runtime diff vs ${compSha.slice(0, 7)} (apps/web/src & packages identical)`
        : `Runtime diff vs ${headSha.slice(0, 7)}: ${runtimeDiff}`;
  } catch {
    headParityNote = `Comparison ref ${opts.headRef.slice(0, 7)} unavailable locally`;
  }

  const archive: ComparativeAuditArchive = {
    schemaVersion: 1,
    auditId: 'battlelab.neon-action-audit.v1',
    fixtureVersion: ACTION_AUDIT_FIXTURE_VERSION,
    description: `Independent three-stage V3 action animation audit comparing baseline ${baseSnap.commitShort} against PR #21 runtime freeze ${compSnap.commitShort}. ${headParityNote}.`,
    baselineCommit: baseSnap.commitSha,
    comparisonCommit: compSnap.commitSha,
    snapshots: {
      [baseSnap.commitSha]: baseSnap,
      [compSnap.commitSha]: compSnap,
    },
  };

  mkdirSync(path.dirname(opts.outJson), { recursive: true });
  // Compact formatting: readable indented structure for metadata/cases/anomalies,
  // compact single-line JSON for individual trace samples (~450 KB instead of 1.7 MB).
  const compactJson = JSON.stringify(
    archive,
    (key, value) => (key === 'samples' && Array.isArray(value) ? value.map((s) => `__SAMPLE__${JSON.stringify(s)}__END__`) : value),
    2,
  ).replace(/"__SAMPLE__(.*?)__END__"/g, (_, inner: string) => JSON.parse(`"${inner}"`));
  writeFileSync(opts.outJson, compactJson + '\n');
  mkdirSync(path.dirname(opts.outHtml), { recursive: true });
  writeFileSync(opts.outHtml, generateOfflineContactSheetHtml(archive, headParityNote));

  console.log('\n=== Action Audit Complete ===');
  console.log(`Baseline   ${baseSnap.commitShort}: clean=${baseSnap.summary.cleanCases}/${baseSnap.summary.totalCases}, defects=${baseSnap.summary.casesWithDefects}, stage3=${baseSnap.summary.stage3MeasuredCases}, det=${baseSnap.repeatDeterminism.identical}`);
  console.log(`Comparison ${compSnap.commitShort}: clean=${compSnap.summary.cleanCases}/${compSnap.summary.totalCases}, defects=${compSnap.summary.casesWithDefects}, stage3=${compSnap.summary.stage3MeasuredCases}, det=${compSnap.repeatDeterminism.identical}`);
  console.log(`Parity: ${headParityNote}`);
  console.log(`Wrote JSON: ${opts.outJson}`);
  console.log(`Wrote HTML: ${opts.outHtml}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
