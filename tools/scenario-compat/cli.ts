#!/usr/bin/env -S node --import tsx
/**
 * Engine-agnostic scenario compatibility CLI.
 *
 * Modes:
 *   1. verify [--json]
 *      Verifies the entire offline corpus (21 public release identities,
 *      original valid & invalid fixtures, plus in-memory limit cases) under
 *      BattleLab's current parser & serializer without modifying expected data.
 *
 *   2. compare <actual-file-or-dir> [--case <caseId>] [--source <rawSourceFile>] [--json]
 *      Compares one exported JSON file or a directory of exported JSON files
 *      from a future engine/importer against recorded expectations.
 *      In directory mode, matches files named:
 *        - `<caseId-safe>.battlelab.json` or `<caseId-safe>.json` (where `/` -> `__`)
 *        - `<caseId-safe>.rejected.json` (for rejected invalid cases: `{ "ok": false, "errors": [...] }`)
 *      Exits 0 on full pass, 1 on any unexpected loss, added default, rejection,
 *      accepted invalid input, or corrupted source.
 *
 * License: MIT.
 */

import { existsSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseScenarioJson, serializeScenario } from '@battlelab/scenario-schema';
import {
  compareOutcomeAgainstExpected,
  DEFAULT_FIXTURE_ROOT,
  formatHumanReport,
  loadOfflineCorpusCases,
  runAdapterComparison,
  type LoadedCorpusCase,
} from './checker';
import { buildInMemoryEdgeCases } from './in-memory-cases';
import type { AdapterResult, CaseComparisonResult, CorpusComparisonReport, ScenarioCompatAdapter } from './types';

export function makeBattleLabV21Adapter(): ScenarioCompatAdapter {
  return {
    name: 'battlelab-v2.1-schema',
    importAndExport(rawJsonText: string): AdapterResult {
      const parsed = parseScenarioJson(rawJsonText);
      if (!parsed.ok || !parsed.value) {
        return { ok: false, errors: parsed.errors };
      }
      const exportedJson = serializeScenario(parsed.value);
      return { ok: true, exportedJson };
    },
  };
}

export function safeCaseFilename(caseId: string): string {
  return caseId.replace(/\//g, '__');
}

function readActualOutcomeFromDir(dirPath: string, item: LoadedCorpusCase): AdapterResult | null {
  const safe = safeCaseFilename(item.caseId);
  const candidates = [
    resolve(dirPath, `${safe}.battlelab.json`),
    resolve(dirPath, `${safe}.json`),
    resolve(dirPath, `${item.caseId}.battlelab.json`),
    resolve(dirPath, `${item.caseId}.json`),
  ];
  for (const p of candidates) {
    if (existsSync(p)) {
      const text = readFileSync(p, 'utf8');
      return { ok: true, exportedJson: text };
    }
  }
  const rejectedPath = resolve(dirPath, `${safe}.rejected.json`);
  if (existsSync(rejectedPath)) {
    try {
      const payload = JSON.parse(readFileSync(rejectedPath, 'utf8')) as {
        ok?: boolean;
        errors?: string[];
      };
      return {
        ok: payload.ok === true,
        errors: Array.isArray(payload.errors) ? payload.errors : ['rejected'],
      };
    } catch (err) {
      return { ok: false, errors: [`Invalid rejected marker JSON: ${(err as Error).message}`] };
    }
  }
  return null;
}

export function compareExternalTarget(
  actualTarget: string,
  options: {
    caseId?: string;
    sourceFile?: string;
    fixtureRoot?: string;
    includeInMemory?: boolean;
  } = {},
): CorpusComparisonReport {
  const { cases } = loadOfflineCorpusCases(options.fixtureRoot ?? DEFAULT_FIXTURE_ROOT);
  const allCases = options.includeInMemory ? [...cases, ...buildInMemoryEdgeCases()] : cases;
  const absTarget = resolve(actualTarget);
  if (!existsSync(absTarget)) {
    throw new Error(`Actual path does not exist: ${absTarget}`);
  }
  const st = statSync(absTarget);

  if (st.isFile()) {
    const rawActual = readFileSync(absTarget, 'utf8');
    let matched: LoadedCorpusCase | undefined;
    if (options.caseId) {
      matched = allCases.find((c) => c.caseId === options.caseId);
    } else {
      try {
        const parsed = JSON.parse(rawActual) as { id?: string };
        if (parsed.id) {
          const byScenarioId = allCases.filter(
            (c) => c.expected.explicitFields?.id === parsed.id,
          );
          if (byScenarioId.length === 1) matched = byScenarioId[0];
        }
      } catch {
        // Handled below via explicit --case error
      }
    }
    if (!matched) {
      throw new Error(
        options.caseId
          ? `Unknown caseId "${options.caseId}".`
          : 'Could not uniquely infer --case from file; pass --case <caseId>.',
      );
    }
    let outcome: AdapterResult;
    if (absTarget.endsWith('.rejected.json')) {
      const payload = JSON.parse(rawActual) as { ok?: boolean; errors?: string[] };
      outcome = { ok: payload.ok === true, errors: payload.errors ?? ['rejected'] };
    } else {
      outcome = { ok: true, exportedJson: rawActual };
    }
    const sourceBuf = options.sourceFile ? readFileSync(resolve(options.sourceFile)) : matched.rawBuffer;
    const res = compareOutcomeAgainstExpected(matched.expected, outcome, {
      rawSourceBuffer: sourceBuf,
    });
    return {
      schemaVersion: 1,
      adapterName: `external-file:${actualTarget}`,
      ok: res.ok,
      totalCases: 1,
      passedCases: res.ok ? 1 : 0,
      failedCases: res.ok ? 0 : 1,
      normalizationCount: res.normalizations.length,
      results: [res],
    };
  }

  // Directory comparison mode
  const targetCases = options.caseId
    ? allCases.filter((c) => c.caseId === options.caseId)
    : allCases;
  if (targetCases.length === 0) {
    throw new Error(`No corpus cases matched "${options.caseId ?? ''}"`);
  }

  const results: CaseComparisonResult[] = [];
  let passedCases = 0;
  let normalizationCount = 0;

  for (const item of targetCases) {
    const outcome = readActualOutcomeFromDir(absTarget, item);
    if (!outcome) {
      results.push({
        caseId: item.caseId,
        kind: item.kind,
        expectedOutcome: item.expected.expectedOutcome,
        actualOutcome: 'reject',
        ok: false,
        diffs: [
          {
            category: 'unexpected_rejection',
            path: '$file',
            message: `Missing actual output file for "${item.caseId}" in ${absTarget} (expected ${safeCaseFilename(item.caseId)}.battlelab.json or .rejected.json)`,
          },
        ],
        normalizations: [],
      });
      continue;
    }
    const cmp = compareOutcomeAgainstExpected(item.expected, outcome, {
      rawSourceBuffer: item.rawBuffer,
    });
    if (cmp.ok) passedCases++;
    normalizationCount += cmp.normalizations.length;
    results.push(cmp);
  }

  return {
    schemaVersion: 1,
    adapterName: `external-dir:${actualTarget}`,
    ok: passedCases === targetCases.length,
    totalCases: targetCases.length,
    passedCases,
    failedCases: targetCases.length - passedCases,
    normalizationCount,
    results,
  };
}

function parseCliArgs(argv: string[]) {
  const args = [...argv];
  const flags = {
    json: false,
    caseId: undefined as string | undefined,
    sourceFile: undefined as string | undefined,
    fixtureRoot: DEFAULT_FIXTURE_ROOT,
  };
  const positional: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--json') flags.json = true;
    else if (a === '--case' && i + 1 < args.length) flags.caseId = args[++i];
    else if (a === '--source' && i + 1 < args.length) flags.sourceFile = args[++i];
    else if (a === '--fixtures' && i + 1 < args.length) flags.fixtureRoot = args[++i];
    else positional.push(a);
  }
  return { positional, flags };
}

function main(): void {
  const { positional, flags } = parseCliArgs(process.argv.slice(2));
  const cmd = positional[0] ?? 'verify';
  let report: CorpusComparisonReport;

  if (cmd === 'verify') {
    const { cases } = loadOfflineCorpusCases(flags.fixtureRoot);
    const allCases = [...cases, ...buildInMemoryEdgeCases()];
    const selected = flags.caseId ? allCases.filter((c) => c.caseId === flags.caseId) : allCases;
    report = runAdapterComparison(makeBattleLabV21Adapter(), selected);
  } else if (cmd === 'compare') {
    const target = positional[1];
    if (!target) {
      console.error(
        'Usage: node --import tsx tools/scenario-compat/cli.ts compare <actual-file-or-dir> [--case <caseId>] [--source <rawSourceFile>] [--json]',
      );
      process.exit(2);
    }
    report = compareExternalTarget(target, {
      caseId: flags.caseId,
      sourceFile: flags.sourceFile,
      fixtureRoot: flags.fixtureRoot,
    });
  } else {
    console.error(`Unknown subcommand "${cmd}". Use "verify" or "compare".`);
    process.exit(2);
  }

  if (flags.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(formatHumanReport(report));
  }

  if (!report.ok) {
    process.exit(1);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main();
}
