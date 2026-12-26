import type { SurpriseCandidate } from './types.js';

/**
 * Candidate delayed-payoff surprises spanning current, retired, and unorthodox
 * league opponents across unusual and standard BattleLab scenarios.
 * All seeds strictly inside D58 dev partition [126,000,000, 126,849,999].
 * Every order is an ordinary legal Directive queued through sim.mission.queue().
 */
export const D58_DEV_CANDIDATES: readonly SurpriseCandidate[] = [
  {
    id: 'd58-div-east-cav-daring',
    label: 'Sacrificial East Cavalry Diversion vs. Daring v1',
    category: 'sacrificial_diversion',
    opponentCategory: 'unorthodox',
    scenarioId: 'v4_supply_lines',
    seed: 126_000_011,
    side: 0,
    generals: ['balanced-v1', 'daring-v1'],
    decisionTick: 500,
    shortTermCheckTick: 1400,
    horizonTicks: 2400,
    keyFormationId: 'side0_6',
    candidateOrders: [
      {
        tick: 500,
        formationId: 'side0_6',
        order: 'supply-east',
        note: 'Divert east cavalry off-axis to raid and split opposing daring responders.',
      },
      {
        tick: 500,
        formationId: 'side0_1',
        order: 'supply-center',
        note: 'Push center spear line while the east axis draws pressure.',
      },
    ],
    obviousAlternative: {
      label: 'Direct Center Rush (Commit Cavalry to Center)',
      orders: [
        {
          tick: 500,
          formationId: 'side0_6',
          order: 'supply-center',
          note: 'Send cavalry directly to the main center post.',
        },
        {
          tick: 500,
          formationId: 'side0_1',
          order: 'supply-center',
          note: 'Push center spear line directly.',
        },
      ],
    },
    hypothesis:
      'Diverting cavalry east concedes early center density but pulls Daring v1 responders off-axis, producing a delayed terminal margin advantage.',
    exclusionsChecked: ['scoring_exploit', 'hidden_knowledge', 'scripted_moves'],
  },
  {
    id: 'd58-res-delayed-spear-neon',
    label: 'Delayed Reserve Spear Commit vs. Neon 113K v2',
    category: 'delayed_reserve',
    opponentCategory: 'current',
    scenarioId: 'v4_supply_lines',
    seed: 126_000_021,
    side: 0,
    generals: ['balanced-v1', 'neon-113-v2'],
    decisionTick: 420,
    shortTermCheckTick: 1300,
    horizonTicks: 2400,
    keyFormationId: 'side0_9',
    candidateOrders: [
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
        note: 'Release fresh reserve spears onto Center once opening attrition peaks.',
      },
    ],
    obviousAlternative: {
      label: 'Immediate Center Commit (No Reserve Hold)',
      orders: [
        {
          tick: 420,
          formationId: 'side0_9',
          order: 'supply-center',
          note: 'Commit reserve spears straight into Center at tick 420.',
        },
      ],
    },
    hypothesis:
      'Holding the spear reserve back looks passive in the opening minute, but committing fresh mass at tick 1200 may flip late control.',
    exclusionsChecked: ['scoring_exploit', 'hidden_knowledge', 'scripted_moves'],
  },
  {
    id: 'd58-pull-depot-retired-fair',
    label: 'Strategic Pullback to Depot vs. Fair (Legacy)',
    category: 'strategic_pullback',
    opponentCategory: 'retired',
    scenarioId: 'v4_supply_lines',
    seed: 126_000_031,
    side: 0,
    generals: ['balanced-v1', 'fair'],
    decisionTick: 700,
    shortTermCheckTick: 1600,
    horizonTicks: 2400,
    keyFormationId: 'side0_2',
    candidateOrders: [
      {
        tick: 700,
        formationId: 'side0_2',
        order: 'supply-south',
        note: 'Pull forward spears back toward home depot, ceding immediate ground.',
      },
      {
        tick: 1500,
        formationId: 'side0_2',
        order: 'supply-center',
        note: 'Re-enter Center after reorganizing.',
      },
    ],
    obviousAlternative: {
      label: 'Hold Center Without Pulling Back',
      orders: [
        {
          tick: 700,
          formationId: 'side0_2',
          order: 'supply-center',
          note: 'Keep spears grinding on Center.',
        },
      ],
    },
    hypothesis:
      'Pulling back concedes ground early; test honestly whether it reorganizes into a late comeback or falls apart against holding.',
    exclusionsChecked: ['scoring_exploit', 'hidden_knowledge', 'scripted_moves'],
  },
  {
    id: 'd58-div-west-cav-economical',
    label: 'West Flank Cavalry Probe vs. Economical v1',
    category: 'sacrificial_diversion',
    opponentCategory: 'unorthodox',
    scenarioId: 'v4_supply_lines',
    seed: 126_000_041,
    side: 0,
    generals: ['maneuvering-v1', 'economical-v1'],
    decisionTick: 520,
    shortTermCheckTick: 1400,
    horizonTicks: 2400,
    keyFormationId: 'side0_8',
    candidateOrders: [
      {
        tick: 520,
        formationId: 'side0_8',
        order: 'supply-west',
        note: 'Probe the west flank to pressure Economical v1 into unbalancing its hoard.',
      },
      {
        tick: 520,
        formationId: 'side0_2',
        order: 'supply-center',
        note: 'Anchor center spears.',
      },
    ],
    obviousAlternative: {
      label: 'All-In Center Commit',
      orders: [
        {
          tick: 520,
          formationId: 'side0_8',
          order: 'supply-center',
          note: 'Commit wing cavalry straight into Center.',
        },
        {
          tick: 520,
          formationId: 'side0_2',
          order: 'supply-center',
          note: 'Anchor center spears.',
        },
      ],
    },
    hypothesis:
      'Testing whether a west cavalry probe forces unorthodox economical positioning errors over a longer horizon.',
    exclusionsChecked: ['scoring_exploit', 'hidden_knowledge', 'scripted_moves'],
  },
  {
    id: 'd58-res-delayed-cav-hybrid',
    label: 'Delayed Cavalry Release vs. Hybrid (113K HQ · Original Field)',
    category: 'delayed_reserve',
    opponentCategory: 'unorthodox',
    scenarioId: 'v4_supply_lines',
    seed: 126_000_051,
    side: 0,
    generals: ['balanced-v1', 'mix-113-pair-v1'],
    decisionTick: 400,
    shortTermCheckTick: 1350,
    horizonTicks: 2400,
    keyFormationId: 'side0_10',
    candidateOrders: [
      {
        tick: 400,
        formationId: 'side0_10',
        order: 'hold',
        note: 'Keep reserve cavalry sheltered from early skirmishing.',
      },
      {
        tick: 1300,
        formationId: 'side0_10',
        order: 'supply-east',
        note: 'Launch fresh cavalry onto East flank once field deputies commit.',
      },
    ],
    obviousAlternative: {
      label: 'Immediate East Flank Commit',
      orders: [
        {
          tick: 400,
          formationId: 'side0_10',
          order: 'supply-east',
          note: 'Send reserve cavalry east immediately at tick 400.',
        },
      ],
    },
    hypothesis:
      'Hybrid HQ/field mismatch may mis-time reactions to a delayed reserve release on the east flank.',
    exclusionsChecked: ['scoring_exploit', 'hidden_knowledge', 'scripted_moves'],
  },
];
