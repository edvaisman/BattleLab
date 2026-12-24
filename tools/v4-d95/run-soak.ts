import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { contestedRidge } from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
import {
  D95_THEATERS,
  runD95LethalSoak,
  runD95WorkerParity,
} from '../../packages/simulation-core/src/v4/d95_lethal_10k_neural_soak/index.js';

const outDir = resolve(process.argv[2] ?? 'evidence');
mkdirSync(outDir, { recursive: true });

// 1) V3 bit-exact regression check
const v3Sim = new BattleSimulation(contestedRidge(133000010), false);
for (let t = 0; t < 200; t++) v3Sim.step(1 / 20, false);
const v3Digest = v3Sim.getStateDigest();
const v3StateHash = v3Sim.getStateHash();
const v3Pass = v3Digest === '261fe2f9743dce02';
writeFileSync(
  resolve(outDir, 'v3-digest-check.json'),
  JSON.stringify(
    {
      scenario: 'contestedRidge(133000010)',
      tick: 200,
      expectedDigest: '261fe2f9743dce02',
      actualDigest: v3Digest,
      stateHash: v3StateHash,
      pass: v3Pass,
    },
    null,
    2,
  ),
);

// 2) Full 18-run lethal-start soak matrix (3 theaters × 3 scales × dev & sealed) + matched un-gated control
const soakMatrix = [];
const scaleConfigs = [
  { agents: 300, ticks: 240, devOffset: 0, sealedOffset: 0 },
  { agents: 3_000, ticks: 150, devOffset: 10, sealedOffset: 10 },
  { agents: 10_000, ticks: 100, devOffset: 20, sealedOffset: 20 },
];

for (let tIdx = 0; tIdx < D95_THEATERS.length; tIdx++) {
  const theater = D95_THEATERS[tIdx];
  for (const cfg of scaleConfigs) {
    for (const split of ['dev', 'sealed'] as const) {
      const seed =
        (split === 'dev' ? 163_001_000 : 163_851_000) +
        tIdx * 100 +
        (split === 'dev' ? cfg.devOffset : cfg.sealedOffset);
      const res = runD95LethalSoak({
        theater,
        agents: cfg.agents,
        ticks: cfg.ticks,
        seed,
        decisionIntervalTicks: 15,
        runControl: true,
      });
      soakMatrix.push(res);
      const rssMb = (res.memory.rssPeakBytes / (1024 * 1024)).toFixed(1);
      console.log(
        `[SOAK] ${theater} ${cfg.agents} ${split} seed=${seed} refusals=${res.neural.refusalsTriggered}/${res.neural.totalDecisions} saved=${res.control.soldiersSavedByRefusal} (${res.control.casualtyReductionPct}%) p50=${res.neural.decisionOverhead.p50Ms}ms rss=${rssMb}MB consV=${res.conservation.totalViolations} digest=${res.finalDigest}`,
      );
    }
  }
}

writeFileSync(resolve(outDir, 'soak-matrix.json'), JSON.stringify(soakMatrix, null, 2));

// 3) 9-run Web Worker structuredClone parity matrix (including exact refusal-event parity)
const workerParity = [];
for (let tIdx = 0; tIdx < D95_THEATERS.length; tIdx++) {
  const theater = D95_THEATERS[tIdx];
  const wpConfigs = [
    { agents: 300, seed: 163_010_000 + tIdx * 100, ticks: 120, cp: 60 },
    { agents: 3_000, seed: 163_860_001 + tIdx * 100, ticks: 80, cp: 40 },
    { agents: 10_000, seed: 163_010_002 + tIdx * 100, ticks: 60, cp: 30 },
  ];
  for (const cfg of wpConfigs) {
    const wp = runD95WorkerParity({
      theater,
      agents: cfg.agents,
      seed: cfg.seed,
      ticks: cfg.ticks,
      checkpointTick: cfg.cp,
      decisionIntervalTicks: 15,
    });
    workerParity.push(wp);
    console.log(
      `[WP] ${theater} ${cfg.agents} ${wp.seedSplit} seed=${cfg.seed} match=${wp.bitExactDigestMatch && wp.bitExactHashMatch && wp.checkpointRestoreDigestMatch && wp.stackDecisionParityMatch && wp.refusalEventParityMatch} refusals=${wp.directRefusalsTriggered}/${wp.workerRefusalsTriggered} events=${wp.directRefusalEventsCount}/${wp.workerRefusalEventsCount}`,
    );
  }
}

writeFileSync(resolve(outDir, 'worker-parity.json'), JSON.stringify(workerParity, null, 2));

const summaryMetrics = {
  delivery: 95,
  seedRange: '163,000,000–163,999,999',
  sealedRange: '163,850,000–163,999,999',
  v3Pass,
  v3Digest,
  soakRuns: soakMatrix.length,
  totalTicks: soakMatrix.reduce((a, r) => a + r.ticksCompleted, 0),
  totalDecisions: soakMatrix.reduce((a, r) => a + r.neural.totalDecisions, 0),
  totalRefusalsTriggered: soakMatrix.reduce((a, r) => a + r.neural.refusalsTriggered, 0),
  minRefusalsPerRun: Math.min(...soakMatrix.map((r) => r.neural.refusalsTriggered)),
  totalSoldiersSavedByRefusal: soakMatrix.reduce((a, r) => a + r.control.soldiersSavedByRefusal, 0),
  totalConservationViolations: soakMatrix.reduce((a, r) => a + r.conservation.totalViolations, 0),
  totalTrueDeadMismatches: soakMatrix.reduce((a, r) => a + r.conservation.trueDeadMismatchTicks, 0),
  totalNonFinite: soakMatrix.reduce((a, r) => a + r.spatial.nonFiniteTotal, 0),
  totalOutOfBounds: soakMatrix.reduce((a, r) => a + r.spatial.outOfBoundsTotal, 0),
  totalFogLeaks: soakMatrix.reduce((a, r) => a + r.neural.fogLeakViolationsTotal, 0),
  maxNeuralP50Ms: Math.max(...soakMatrix.map((r) => r.neural.decisionOverhead.p50Ms)),
  peakRssMb: Number(
    (Math.max(...soakMatrix.map((r) => r.memory.rssPeakBytes)) / (1024 * 1024)).toFixed(2),
  ),
  workerParityPassed: workerParity.filter(
    (w) =>
      w.bitExactDigestMatch &&
      w.bitExactHashMatch &&
      w.checkpointRestoreDigestMatch &&
      w.stackDecisionParityMatch &&
      w.refusalEventParityMatch &&
      w.directRefusalsTriggered > 0 &&
      w.perIntervalMismatches === 0 &&
      w.fogLeakViolationsTotal === 0,
  ).length,
  workerParityTotal: workerParity.length,
};

writeFileSync(resolve(outDir, 'summary-metrics.json'), JSON.stringify(summaryMetrics, null, 2));
console.log('[SUMMARY]', JSON.stringify(summaryMetrics));
