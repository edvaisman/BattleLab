import { writeFileSync } from 'node:fs';
import {
  createMission,
  getDefaultScenario,
  parseScenarioJson,
  serializeScenario,
  type ScenarioV1,
} from '@battlelab/scenario-schema';
import {
  runRuntimeParityCase,
  type ParityOrderAction,
  type ParityRunReport,
} from './runtime-parity-harness.js';

interface ParityFixture {
  id: string;
  mode: 'smoke' | 'matrix';
  build: () => ScenarioV1;
  ticks: number;
  orders?: ParityOrderAction[];
  scrubTick?: number;
}

const FIXTURES: ParityFixture[] = [
  {
    id: 'bellstone-goal-command-v1',
    mode: 'smoke',
    build: () => {
      const s = createMission('bellstone');
      s.mission!.engine = 'command-v1';
      return s;
    },
    ticks: 80,
    orders: [{ atTick: 20, groupIndex: 0, order: 'hold' }],
    scrubTick: 40,
  },
  {
    id: 'ridge-untimed-deathmatch',
    mode: 'smoke',
    build: () => {
      const s = createMission('ridge');
      s.mission!.kind = 'deathmatch';
      s.mission!.engine = 'command-v1';
      s.mission!.seconds = 1800;
      s.mission!.sustain = 1;
      return s;
    },
    ticks: 60,
    orders: [{ atTick: 15, groupIndex: 0, order: 'join' }],
    scrubTick: 30,
  },
  {
    id: 'custom-json-import',
    mode: 'smoke',
    build: () => {
      const s = createMission('ridge');
      s.seed = 7777;
      const parsed = parseScenarioJson(serializeScenario(s));
      if (!parsed.ok || !parsed.value) throw new Error('Custom JSON round-trip failed');
      return parsed.value;
    },
    ticks: 50,
  },
  {
    id: 'classic-v21-archive',
    mode: 'matrix',
    build: () => getDefaultScenario(),
    ticks: 40,
  },
  {
    id: 'grand-siege-10k',
    mode: 'matrix',
    build: () => createMission('grand'),
    ticks: 12,
    scrubTick: 6,
  },
  {
    id: 'ai-generals-full-board-vs-fair',
    mode: 'matrix',
    build: () => {
      const s = createMission('district');
      s.mission!.engine = 'command-v1';
      s.mission!.generals = ['full-board', 'fair'];
      return s;
    },
    ticks: 80,
    orders: [{ atTick: 25, groupIndex: 0, order: 'join' }],
    scrubTick: 40,
  },
];

const modeArg = process.argv.includes('--matrix') ? 'matrix' : 'smoke';
const outIdx = process.argv.indexOf('--artifact');
const artifactPath = outIdx >= 0 ? process.argv[outIdx + 1] : '';

const selected = modeArg === 'matrix' ? FIXTURES : FIXTURES.filter((f) => f.mode === 'smoke');
const results: Array<{ id: string; report: ParityRunReport }> = [];
let failed = 0;

for (const fx of selected) {
  const scenario = fx.build();
  const report = runRuntimeParityCase(scenario, fx.ticks, fx.orders ?? [], fx.scrubTick);
  results.push({ id: fx.id, report });
  const status = report.passed ? 'PASS' : 'FAIL';
  if (!report.passed) failed++;
  console.log(
    `[${status}] ${fx.id} seed=${report.seed} ticks=${fx.ticks} digest=${report.workerDigest} orders=${report.workerOrdersCount} accepted=${report.accepted} checkpoint=${report.checkpointMatchesReplay ?? 'n/a'} mismatch=${report.firstMismatchTick ?? 'none'}`,
  );
}

const unsupported = results[0]?.report.unsupportedInNode ?? [];
for (const u of unsupported) {
  console.log(`[UNSUPPORTED-IN-NODE] ${u.check}: ${u.reason}`);
}

if (artifactPath || failed > 0) {
  const dest = artifactPath || 'parity-failure-artifact.json';
  writeFileSync(dest, JSON.stringify({ mode: modeArg, failed, results }, null, 2));
  console.log(`Wrote parity artifact to ${dest}`);
}

process.exit(failed > 0 ? 1 : 0);
