import {
  D149_DEFAULT_MAX_TICKS,
  D149_DEFAULT_SEEDS,
  runD149SupplyMirrorSuite,
} from '../../packages/simulation-core/src/v4/d149_supply_neural_symmetry_fix/index.js';

function main(): void {
  for (const cmd of ['attention_memory_v2', 'rules_baseline'] as const) {
    const suite = runD149SupplyMirrorSuite(
      cmd,
      D149_DEFAULT_SEEDS,
      true,
      D149_DEFAULT_MAX_TICKS,
    );
    console.log(
      `\n=== ${cmd} vs ${cmd} (symmetricExecution=true, n=${suite.seedCount}, maxTicks=${D149_DEFAULT_MAX_TICKS}) ===`,
    );
    for (const r of suite.results) {
      console.log(
        `  seed=${r.seed} winner=${r.winnerArmyId} ticks=${r.ticks} ` +
          `ctrlDiff=${r.ctrlDiff.toFixed(1)} margin=${r.margin.toFixed(4)} ` +
          `firstDivTick=${r.firstDivTick} ${r.firstDivPair} ` +
          `dx=${r.firstDivDx.toFixed(4)} dz=${r.firstDivDz.toFixed(4)} ` +
          `t446GoalSum=(${r.tick446GoalSumX.toFixed(4)},${r.tick446GoalSumZ.toFixed(4)})`,
      );
    }
    console.log(
      `  SUMMARY: S0-D-S1=${suite.seat0Wins}-${suite.draws}-${suite.seat1Wins} ` +
        `seat0Bias=${suite.seat0Bias.toFixed(4)} meanCtrlDiff=${suite.meanCtrlDiff.toFixed(2)} ` +
        `meanMargin=${suite.meanMargin.toFixed(6)} ` +
        `firstDivTickRange=[${suite.minFirstDivTick},${suite.maxFirstDivTick}]`,
    );
  }
}

main();
