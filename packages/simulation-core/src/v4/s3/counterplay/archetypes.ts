import type { CounterplayRecipe } from './types.js';

/**
 * Candidate dev-partition recipes covering the three required Team 9 archetypes:
 * 1. sacrificial_diversion
 * 2. delayed_reserve
 * 3. apparently_bad_retreat
 *
 * Every order uses an ordinary legal Directive from scenario-schema DIRECTIVES.
 * Zero private council injection, zero cross-army lookups.
 */
export const DEV_CANDIDATE_RECIPES: CounterplayRecipe[] = [
  {
    id: 't9-div-east-cav-01',
    label: 'Sacrificial East Cavalry Diversion',
    archetype: 'sacrificial_diversion',
    scenarioId: 'v4_supply_lines',
    devSeed: 101_000_001,
    side: 0,
    generals: ['balanced-v1', 'daring-v1'],
    orders: [
      {
        tick: 500,
        formationId: 'side0_6',
        order: 'supply-east',
        note: 'Commit cavalry squadron east to raid and draw enemy attention off-axis.',
      },
      {
        tick: 500,
        formationId: 'side0_1',
        order: 'supply-center',
        note: 'Push center spear phalanx while east diversion occupies flankers.',
      },
    ],
    cheaperAlternative: {
      kind: 'direct_greedy_commit',
      label: 'Greedy Center Rush (No Diversion)',
      orders: [
        {
          tick: 500,
          formationId: 'side0_6',
          order: 'supply-center',
          note: 'Send the same cavalry directly to the highest-value center post.',
        },
        {
          tick: 500,
          formationId: 'side0_1',
          order: 'supply-center',
          note: 'Push center spear phalanx directly.',
        },
      ],
    },
    classification: 'surprise',
    hypothesis:
      'Sending cavalry to contest East early draws opposing daring responders away from Center, improving terminal margin even if the cavalry takes heavy casualties.',
  },
  {
    id: 't9-div-west-cav-02',
    label: 'Sacrificial West Cavalry Diversion',
    archetype: 'sacrificial_diversion',
    scenarioId: 'v4_supply_lines',
    devSeed: 101_000_002,
    side: 0,
    generals: ['balanced-v1', 'daring-v1'],
    orders: [
      {
        tick: 520,
        formationId: 'side0_8',
        order: 'supply-west',
        note: 'Commit wing cavalry west to pull enemy attention away from Center.',
      },
      {
        tick: 520,
        formationId: 'side0_2',
        order: 'supply-center',
        note: 'Anchor center spear line on the main objective.',
      },
    ],
    cheaperAlternative: {
      kind: 'direct_greedy_commit',
      label: 'Greedy Center Commit',
      orders: [
        {
          tick: 520,
          formationId: 'side0_8',
          order: 'supply-center',
          note: 'Commit wing cavalry straight into the center fight.',
        },
      ],
    },
    classification: 'surprise',
    hypothesis: 'West flank diversion splits enemy response before midpoint scoring escalates.',
  },
  {
    id: 't9-res-delayed-spear-01',
    label: 'Delayed Reserve Spear Commit',
    archetype: 'delayed_reserve',
    scenarioId: 'v4_supply_lines',
    devSeed: 101_000_001,
    side: 0,
    generals: ['balanced-v1', 'daring-v1'],
    orders: [
      {
        tick: 420,
        formationId: 'side0_9',
        order: 'hold',
        note: 'Hold reserve spears back out of the opening clash.',
      },
      {
        tick: 1200,
        formationId: 'side0_9',
        order: 'supply-center',
        note: 'Commit fresh reserve spears to Center after opening contact.',
      },
    ],
    cheaperAlternative: {
      kind: 'direct_greedy_commit',
      label: 'Immediate Reserve Commit (No Delay)',
      orders: [
        {
          tick: 420,
          formationId: 'side0_9',
          order: 'supply-center',
          note: 'Commit reserve spears immediately at tick 420.',
        },
      ],
    },
    classification: 'surprise',
    hypothesis:
      'Holding reserve spears until tick 1200 preserves strength for the higher-value late phase compared to immediate greedy commitment.',
  },
  {
    id: 't9-res-delayed-cav-02',
    label: 'Delayed Reserve Cavalry Release',
    archetype: 'delayed_reserve',
    scenarioId: 'v4_supply_lines',
    devSeed: 101_000_003,
    side: 0,
    generals: ['balanced-v1', 'daring-v1'],
    orders: [
      {
        tick: 400,
        formationId: 'side0_10',
        order: 'hold',
        note: 'Hold reserve cavalry until the second minute.',
      },
      {
        tick: 1300,
        formationId: 'side0_10',
        order: 'supply-east',
        note: 'Release reserve cavalry onto East flank once battle lines settle.',
      },
    ],
    cheaperAlternative: {
      kind: 'direct_greedy_commit',
      label: 'Immediate East Commit',
      orders: [
        {
          tick: 400,
          formationId: 'side0_10',
          order: 'supply-east',
          note: 'Send reserve cavalry east immediately.',
        },
      ],
    },
    classification: 'surprise',
    hypothesis:
      'Delayed cavalry commitment avoids early attrition and captures East late when it matters most.',
  },
  {
    id: 't9-ret-depot-pull-01',
    label: 'Apparently Bad Retreat to Home Depot',
    archetype: 'apparently_bad_retreat',
    scenarioId: 'v4_supply_lines',
    devSeed: 101_000_001,
    side: 0,
    generals: ['balanced-v1', 'daring-v1'],
    orders: [
      {
        tick: 700,
        formationId: 'side0_2',
        order: 'supply-south',
        note: 'Pull center spears back to home depot, ceding short-term ground.',
      },
      {
        tick: 1500,
        formationId: 'side0_2',
        order: 'supply-center',
        note: 'Re-commit reorganized spears to Center for the terminal phase.',
      },
    ],
    cheaperAlternative: {
      kind: 'simple_hold_no_counter',
      label: 'Hold Ground Without Retreat',
      orders: [
        {
          tick: 700,
          formationId: 'side0_2',
          order: 'supply-center',
          note: 'Keep spears grinding on Center without pulling back.',
        },
      ],
    },
    classification: 'failure',
    hypothesis:
      'Pulling spears back to home depot concedes midpoint ground; test whether reorganization recovers terminal control or simply loses to holding Center.',
  },
  {
    id: 't9-ret-west-pull-02',
    label: 'Apparently Bad Retreat From Center to East',
    archetype: 'apparently_bad_retreat',
    scenarioId: 'v4_supply_lines',
    devSeed: 101_000_002,
    side: 0,
    generals: ['balanced-v1', 'daring-v1'],
    orders: [
      {
        tick: 800,
        formationId: 'side0_3',
        order: 'supply-south',
        note: 'Pull forward spears back to home depot to avoid being surrounded.',
      },
      {
        tick: 1600,
        formationId: 'side0_3',
        order: 'release',
        note: 'Release reorganized spears back to commander control.',
      },
    ],
    cheaperAlternative: {
      kind: 'simple_hold_no_counter',
      label: 'Direct Center Hold',
      orders: [
        {
          tick: 800,
          formationId: 'side0_3',
          order: 'supply-center',
          note: 'Hold forward on Center directly.',
        },
      ],
    },
    classification: 'surprise',
    hypothesis:
      'Short-term pullback looks bad on midpoint control ticks at 1,800 but may preserve enough spears to reverse the terminal margin.',
  },
];
