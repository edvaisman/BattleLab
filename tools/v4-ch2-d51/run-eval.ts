import {
  D51_DEV_SEED_MAX,
  D51_SEALED_SEED_MIN,
  D51_SEED_MAX,
  D51_SEED_MIN,
  runBaitIgnoredDemo,
  runCounterfactualControls,
  runFeintFooledDemo,
  runFiveProfileComparison,
  runHabitLearningDemo,
} from '../../packages/simulation-core/src/v4/ch2/thinkingOpponent/index.js';

const DEV_SEEDS = [119_000_101, 119_000_202, 119_000_303, 119_000_404, 119_000_505] as const;
const SEALED_SEEDS = [119_850_011, 119_850_022, 119_850_033] as const;

const results = {
  delivery: '51-neon-v4-ch2-thinking-opponent',
  baseCommit: '4597e50fd4ec96760b9542f9d4e8843af0b31740',
  seedRanges: {
    allowed: [D51_SEED_MIN, D51_SEED_MAX],
    devSelection: [D51_SEED_MIN, D51_DEV_SEED_MAX],
    sealed: [D51_SEALED_SEED_MIN, D51_SEED_MAX],
    devSeedsUsed: [...DEV_SEEDS],
    sealedSeedsUsed: [...SEALED_SEEDS],
  },
  demos: {
    habitLearning: {
      dev: runHabitLearningDemo(DEV_SEEDS[0], 'counterpunch_tactician'),
      sealed: runHabitLearningDemo(SEALED_SEEDS[0], 'counterpunch_tactician'),
    },
    feintFooled: {
      dev: runFeintFooledDemo(DEV_SEEDS[0], 'bold_opportunist'),
      sealed: runFeintFooledDemo(SEALED_SEEDS[0], 'bold_opportunist'),
    },
    baitIgnored: {
      dev: runBaitIgnoredDemo(DEV_SEEDS[0], 'counterpunch_tactician'),
      sealed: runBaitIgnoredDemo(SEALED_SEEDS[0], 'counterpunch_tactician'),
    },
  },
  counterfactuals: {
    dev: runCounterfactualControls(DEV_SEEDS[0], 'counterpunch_tactician'),
    sealed: runCounterfactualControls(SEALED_SEEDS[0], 'counterpunch_tactician'),
  },
  fiveProfileComparison: {
    dev: runFiveProfileComparison(DEV_SEEDS),
    sealed: runFiveProfileComparison(SEALED_SEEDS),
  },
};

console.log(JSON.stringify(results, null, 2));
