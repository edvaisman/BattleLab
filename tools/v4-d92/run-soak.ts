import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BattleSimulation } from '../../packages/simulation-core/src/BattleSimulation.js';
import { FIXED_DT } from '../../packages/simulation-core/src/types.js';
import { contestedRidge } from '@battlelab/scenario-schema';
import {
  D92_THEATERS,
  runD92FullStackSoak,
  runD92WorkerParity,
  type D92SoakResult,
  type D92Theater,
  type D92WorkerParityResult,
} from '../../packages/simulation-core/src/v4/d92_full_stack_10k_soak/index.js';

const outDir = process.argv[2] ?? 'evidence';
mkdirSync(outDir, { recursive: true });

// 1. V3 bit-exact parity check
const v3Sim = new BattleSimulation(contestedRidge(133_000_010), false);
for (let t = 0; t < 200; t++) {
  v3Sim.step(FIXED_DT, false);
}
const v3Digest = v3Sim.getStateDigest();
const v3Hash = v3Sim.getStateHash();
const v3Check = {
  scenario: 'contestedRidge(133000010)',
  tick: 200,
  expectedDigest: '261fe2f9743dce02',
  actualDigest: v3Digest,
  expectedHash: '65104672',
  actualHash: v3Hash,
  pass: v3Digest === '261fe2f9743dce02' && v3Hash === '65104672',
};
writeFileSync(join(outDir, 'v3-digest-check.json'), JSON.stringify(v3Check, null, 2));

// 2. Full 18-run multi-theater soak matrix (3 theaters x 3 scales x dev+sealed)
const theaterBaseOffset: Record<D92Theater, number> = {
  open_plains: 0,
  river_crossing: 100,
  hilltop_fortress: 200,
};
const scales = [
  { agents: 300, ticks: 400, seedOff: 0 },
  { agents: 3000, ticks: 200, seedOff: 10 },
  { agents: 10000, ticks: 120, seedOff: 20 },
];

const soakResults: D92SoakResult[] = [];
for (const theater of D92_THEATERS) {
  for (const s of scales) {
    for (const split of ['dev', 'sealed'] as const) {
      const base = split === 'dev' ? 160_001_000 : 160_851_000;
      const seed = base + theaterBaseOffset[theater] + s.seedOff;
      const res = runD92FullStackSoak({
        theater,
        agents: s.agents,
        ticks: s.ticks,
        seed,
        decisionIntervalTicks: 20,
      });
      soakResults.push(res);
      console.log(
        `[SOAK] ${theater} ${s.agents} ${split} seed=${seed} ticks=${s.ticks} ` +
          `p50=${res.latency.p50Ms}ms p95=${res.latency.p95Ms}ms ` +
          `neuralMean=${res.neural.decisionOverhead.meanMs}ms neuralP95=${res.neural.decisionOverhead.p95Ms}ms ` +
          `dec=${res.neural.totalDecisions} ref=${res.neural.refusalsTriggered} ` +
          `rssPeak=${(res.memory.rssPeakBytes / 1048576).toFixed(1)}MB ` +
          `consV=${res.conservation.totalViolations} tdM=${res.conservation.trueDeadMismatchTicks} ` +
          `nan=${res.spatial.nonFiniteTotal} oob=${res.spatial.outOfBoundsTotal} fog=${res.neural.fogLeakViolationsTotal}`,
      );
    }
  }
}
writeFileSync(join(outDir, 'soak-matrix.json'), JSON.stringify(soakResults, null, 2));

// 3. Full 9-run Web Worker structuredClone parity matrix (3 theaters x 3 scales)
const parityResults: D92WorkerParityResult[] = [];
for (const theater of D92_THEATERS) {
  const parityCases = [
    { agents: 300, split: 'dev' as const, seed: 160_010_000 + theaterBaseOffset[theater], ticks: 120, cp: 60 },
    { agents: 3000, split: 'sealed' as const, seed: 160_860_001 + theaterBaseOffset[theater], ticks: 80, cp: 40 },
    { agents: 10000, split: 'dev' as const, seed: 160_010_002 + theaterBaseOffset[theater], ticks: 60, cp: 30 },
  ];
  for (const c of parityCases) {
    const res = runD92WorkerParity({
      theater,
      agents: c.agents,
      seed: c.seed,
      ticks: c.ticks,
      checkpointTick: c.cp,
      decisionIntervalTicks: 20,
      maxInFlightFrames: 2,
      digestInterval: 20,
    });
    parityResults.push(res);
    console.log(
      `[PARITY] ${theater} ${c.agents} ${c.split} seed=${c.seed} ` +
        `digest=${res.bitExactDigestMatch} hash=${res.bitExactHashMatch} ` +
        `cp=${res.checkpointRestoreDigestMatch} stack=${res.stackDecisionParityMatch} ` +
        `mismatch=${res.perIntervalMismatches} fog=${res.fogLeakViolationsTotal} ` +
        `cloneMs=${res.transferStats.snapshotCloneMs}`,
    );
  }
}
writeFileSync(join(outDir, 'worker-parity.json'), JSON.stringify(parityResults, null, 2));

// 4. Summary aggregate metrics
const summary = {
  delivery: 92,
  baseCommit: '4597e50fd4ec96760b9542f9d4e8843af0b31740',
  seedPartition: { min: 160_000_000, max: 160_999_999, sealedMin: 160_850_000 },
  v3CheckPass: v3Check.pass,
  soakRuns: soakResults.length,
  totalSoakTicks: soakResults.reduce((acc, r) => acc + r.ticksCompleted, 0),
  totalConservationViolations: soakResults.reduce((acc, r) => acc + r.conservation.totalViolations, 0),
  totalTrueDeadMismatches: soakResults.reduce((acc, r) => acc + r.conservation.trueDeadMismatchTicks, 0),
  totalNonFinite: soakResults.reduce((acc, r) => acc + r.spatial.nonFiniteTotal, 0),
  totalOutOfBounds: soakResults.reduce((acc, r) => acc + r.spatial.outOfBoundsTotal, 0),
  totalFogLeakViolations:
    soakResults.reduce((acc, r) => acc + r.neural.fogLeakViolationsTotal, 0) +
    parityResults.reduce((acc, r) => acc + r.fogLeakViolationsTotal, 0),
  totalNeuralDecisions: soakResults.reduce((acc, r) => acc + r.neural.totalDecisions, 0),
  totalRefusalsTriggered: soakResults.reduce((acc, r) => acc + r.neural.refusalsTriggered, 0),
  maxDecisionOverheadP95Ms: Math.max(...soakResults.map((r) => r.neural.decisionOverhead.p95Ms)),
  maxDecisionOverheadMeanMs: Math.max(...soakResults.map((r) => r.neural.decisionOverhead.meanMs)),
  peakRssMb: Number(
    (Math.max(...soakResults.map((r) => r.memory.rssPeakBytes)) / (1024 * 1024)).toFixed(2),
  ),
  workerParityRuns: parityResults.length,
  workerParityAllPass: parityResults.every(
    (r) =>
      r.bitExactDigestMatch &&
      r.bitExactHashMatch &&
      r.checkpointRestoreDigestMatch &&
      r.stackDecisionParityMatch &&
      r.perIntervalMismatches === 0 &&
      r.fogLeakViolationsTotal === 0 &&
      r.transferStats.backpressureBounded,
  ),
  commanderId: soakResults[0]?.neural.commanderId,
  commanderWeightDigest: soakResults[0]?.neural.commanderWeightDigest,
  refusalGateId: soakResults[0]?.neural.refusalGateId,
  refusalGateCheckpointSha256: soakResults[0]?.neural.refusalGateCheckpointSha256,
  refusalGateThreshold: soakResults[0]?.neural.refusalGateThreshold,
};
writeFileSync(join(outDir, 'summary-metrics.json'), JSON.stringify(summary, null, 2));
console.log('[SUMMARY]', JSON.stringify(summary, null, 2));
