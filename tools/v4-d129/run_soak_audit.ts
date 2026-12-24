import {
  runD129FuzzAudit,
  runD129TenHopSoak,
} from '../../apps/web/src/commandRoom/d129CheckpointSoakAudit.js';
import { SEED_D129_DEFAULT } from '../../apps/web/src/commandRoom/types.js';

function main(): void {
  const soak = runD129TenHopSoak(SEED_D129_DEFAULT, 'standard');
  const fuzz = runD129FuzzAudit(SEED_D129_DEFAULT + 100);

  const output = {
    delivery: 129,
    seedPartition: '197000000-197999999',
    soak: {
      doctrinesTested: soak.doctrinesTested,
      doctrinesPassed: soak.doctrinesPassed,
      totalHopsExecuted: soak.totalHopsExecuted,
      allBitExact: soak.allBitExact,
      globalPeakRssMB: soak.globalPeakRssMB,
      globalMaxPayloadBytes: soak.globalMaxPayloadBytes,
      unboundedMemoryGrowth: soak.unboundedMemoryGrowth,
      results: soak.results.map((r) => ({
        doctrine: r.doctrine,
        label: r.label,
        seed: r.seed,
        hopsCompleted: r.hopsCompleted,
        finalTick: r.finalTick,
        controlStateHash: r.controlStateHash,
        soakStateHash: r.soakStateHash,
        stateHashMatch: r.stateHashMatch,
        controlAarChecksum: r.controlAarChecksum,
        soakAarChecksum: r.soakAarChecksum,
        aarChecksumMatch: r.aarChecksumMatch,
        resolvedDoctrine: r.resolvedDoctrine,
        resolvedWeightDigest: r.resolvedWeightDigest,
        pass: r.pass,
        minPayloadBytes: r.minPayloadBytes,
        maxPayloadBytes: r.maxPayloadBytes,
        payloadGrowthBytes: r.payloadGrowthBytes,
        avgSerializeMs: r.avgSerializeMs,
        avgVerifyMs: r.avgVerifyMs,
        avgImportMs: r.avgImportMs,
        startRssMB: r.startRssMB,
        peakRssMB: r.peakRssMB,
        endRssMB: r.endRssMB,
        rssGrowthMB: r.rssGrowthMB,
        maxHeapUsedMB: r.maxHeapUsedMB,
        hops: r.hops,
      })),
    },
    fuzz,
  };

  console.log(JSON.stringify(output, null, 2));

  if (!soak.allBitExact || soak.unboundedMemoryGrowth) {
    console.error('D129 SOAK FAILED');
    process.exit(1);
  }
  if (fuzz.totalVectors < 250 || fuzz.unexpectedlyAccepted > 0 || fuzz.uncaughtCrashes > 0) {
    console.error('D129 FUZZ FAILED', fuzz.failures);
    process.exit(1);
  }
}

main();
