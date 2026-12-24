import type { CommanderId, SealedDropSummary, SharedCommanderId, TheaterId } from './types.js';

export const D127_SEED_PARTITION = { min: 195_000_000, max: 195_999_999 } as const;
export const D127_BOOTSTRAP_SEED = 195_093_999;
export const D127_BOOTSTRAP_RESAMPLES = 1000;
export const D127_BASE_COMMIT = '4597e50fd4ec96760b9542f9d4e8843af0b31740';
export const ASTRA_RESERVED_SEED_RANGE = { min: 67_000_000, max: 69_999_999 } as const;

export const SHARED_COMMANDERS: SharedCommanderId[] = [
  'attention_memory_v3',
  'attention_memory_v2',
  'attention_memory_trained',
  'rules_baseline',
];

export const ALL_COMMANDERS: CommanderId[] = [
  'attention_memory_v3',
  'attention_memory_v2',
  'attention_memory_trained',
  'rules_baseline',
  'theater_meta_router_v1',
];

export const ALL_THEATERS: TheaterId[] = [
  'v3_contested_ridge',
  'v3_mixed_crossing',
  'v4_supply_lines',
];

/** Exact verified sealed summary from 116-high-power-6seed-tournament.zip (evidence/d116-sealed-report.json). */
export const D116_SEALED_SUMMARY: SealedDropSummary = {
  "delivery": 116,
  "name": "116-high-power-6seed-tournament",
  "seedRange": {
    "min": 184500000,
    "max": 184999999
  },
  "seedsUsed": [
    184500001,
    184500002,
    184500003,
    184500004,
    184500005,
    184500006
  ],
  "commanders": [
    "attention_memory_v3",
    "attention_memory_v2",
    "attention_memory_trained",
    "rules_baseline"
  ],
  "theaters": [
    "v3_contested_ridge",
    "v3_mixed_crossing",
    "v4_supply_lines"
  ],
  "maxTicks": 1600,
  "decisionIntervalTicks": 100,
  "bootstrapResamples": 1000,
  "totalMatches": 216,
  "decisiveMatches": 211,
  "drawMatches": 5,
  "decisiveRate": 0.9769,
  "totalDecisions": 7344,
  "conservationViolations": 0,
  "trueDeadViolations": 0,
  "fogLeakViolations": 0,
  "nanViolations": 0,
  "seat0Bias": -0.0972,
  "v3ParityDigest": "261fe2f9743dce02",
  "replayParityDigest": "fe402713992def9c",
  "reportDigest": "0de3fa49bc23683d",
  "frozenWeights": {
    "v3Digest": "92ebc3f5edb62f6b",
    "v2Digest": "03471acd56ab9389",
    "v3ParamCount": 495,
    "v2ParamCount": 495
  },
  "ladder": [
    {
      "commanderId": "attention_memory_trained",
      "label": "Attention Memory Trained (D84)",
      "paramCount": 495,
      "eloMle": 1507.22,
      "eloCi95": {
        "low": 1471.02,
        "high": 1546.25,
        "stdErr": 18.64,
        "resamples": 1000,
        "confidenceLevel": 0.95
      },
      "wins": 54,
      "draws": 3,
      "losses": 51,
      "matches": 108,
      "winRate": 0.5,
      "scoreRate": 0.5139,
      "meanScore": 0.5631,
      "meanScoreDelta": 0.0157,
      "seedsWon": 2,
      "seedsTop2": 3,
      "latency": {
        "count": 1836,
        "totalMs": 79.8560890108347,
        "meanMs": 0.0434946018577531,
        "medianMs": 0.017269499599933624,
        "p95Ms": 0.047668999060988426,
        "maxMs": 4.063815001398325,
        "budgetExceeded": 15
      }
    },
    {
      "commanderId": "rules_baseline",
      "label": "Rules Baseline (D54)",
      "paramCount": 0,
      "eloMle": 1507.22,
      "eloCi95": {
        "low": 1471.35,
        "high": 1542.38,
        "stdErr": 18.21,
        "resamples": 1000,
        "confidenceLevel": 0.95
      },
      "wins": 53,
      "draws": 5,
      "losses": 50,
      "matches": 108,
      "winRate": 0.4907,
      "scoreRate": 0.5139,
      "meanScore": 0.5431,
      "meanScoreDelta": -0.0242,
      "seedsWon": 1,
      "seedsTop2": 4,
      "latency": {
        "count": 1836,
        "totalMs": 48.8524720184505,
        "meanMs": 0.026608100227914214,
        "medianMs": 0.008523499593138695,
        "p95Ms": 0.026280000805854797,
        "maxMs": 7.421951999887824,
        "budgetExceeded": 8
      }
    },
    {
      "commanderId": "attention_memory_v2",
      "label": "Attention Memory v2 (D97 Self-Play ES)",
      "paramCount": 495,
      "eloMle": 1502.41,
      "eloCi95": {
        "low": 1469.8,
        "high": 1537.08,
        "stdErr": 17.25,
        "resamples": 1000,
        "confidenceLevel": 0.95
      },
      "wins": 54,
      "draws": 1,
      "losses": 53,
      "matches": 108,
      "winRate": 0.5,
      "scoreRate": 0.5046,
      "meanScore": 0.5587,
      "meanScoreDelta": 0.0068,
      "seedsWon": 3,
      "seedsTop2": 3,
      "latency": {
        "count": 1836,
        "totalMs": 127.8849079683423,
        "meanMs": 0.06965408930737599,
        "medianMs": 0.018904500640928745,
        "p95Ms": 0.05384700000286102,
        "maxMs": 7.636501999571919,
        "budgetExceeded": 28
      }
    },
    {
      "commanderId": "attention_memory_v3",
      "label": "Attention Memory v3 (D113 Long-Horizon Self-Play ES)",
      "paramCount": 495,
      "eloMle": 1483.15,
      "eloCi95": {
        "low": 1452.14,
        "high": 1515.66,
        "stdErr": 16.48,
        "resamples": 1000,
        "confidenceLevel": 0.95
      },
      "wins": 50,
      "draws": 1,
      "losses": 57,
      "matches": 108,
      "winRate": 0.463,
      "scoreRate": 0.4676,
      "meanScore": 0.5561,
      "meanScoreDelta": 0.0016,
      "seedsWon": 0,
      "seedsTop2": 2,
      "latency": {
        "count": 1836,
        "totalMs": 97.48820801451802,
        "meanMs": 0.05309815251335404,
        "medianMs": 0.018699999898672104,
        "p95Ms": 0.05408100038766861,
        "maxMs": 6.4539780002087355,
        "budgetExceeded": 19
      }
    }
  ],
  "wdlMatrix": {
    "attention_memory_v3": {
      "attention_memory_v3": {
        "wins": 0,
        "draws": 0,
        "losses": 0,
        "matches": 0,
        "winRate": 0,
        "scoreRate": 0
      },
      "attention_memory_v2": {
        "wins": 16,
        "draws": 0,
        "losses": 20,
        "matches": 36,
        "winRate": 0.4444,
        "scoreRate": 0.4444
      },
      "attention_memory_trained": {
        "wins": 18,
        "draws": 0,
        "losses": 18,
        "matches": 36,
        "winRate": 0.5,
        "scoreRate": 0.5
      },
      "rules_baseline": {
        "wins": 16,
        "draws": 1,
        "losses": 19,
        "matches": 36,
        "winRate": 0.4444,
        "scoreRate": 0.4583
      }
    },
    "attention_memory_v2": {
      "attention_memory_v3": {
        "wins": 20,
        "draws": 0,
        "losses": 16,
        "matches": 36,
        "winRate": 0.5556,
        "scoreRate": 0.5556
      },
      "attention_memory_v2": {
        "wins": 0,
        "draws": 0,
        "losses": 0,
        "matches": 0,
        "winRate": 0,
        "scoreRate": 0
      },
      "attention_memory_trained": {
        "wins": 19,
        "draws": 0,
        "losses": 17,
        "matches": 36,
        "winRate": 0.5278,
        "scoreRate": 0.5278
      },
      "rules_baseline": {
        "wins": 15,
        "draws": 1,
        "losses": 20,
        "matches": 36,
        "winRate": 0.4167,
        "scoreRate": 0.4306
      }
    },
    "attention_memory_trained": {
      "attention_memory_v3": {
        "wins": 18,
        "draws": 0,
        "losses": 18,
        "matches": 36,
        "winRate": 0.5,
        "scoreRate": 0.5
      },
      "attention_memory_v2": {
        "wins": 17,
        "draws": 0,
        "losses": 19,
        "matches": 36,
        "winRate": 0.4722,
        "scoreRate": 0.4722
      },
      "attention_memory_trained": {
        "wins": 0,
        "draws": 0,
        "losses": 0,
        "matches": 0,
        "winRate": 0,
        "scoreRate": 0
      },
      "rules_baseline": {
        "wins": 19,
        "draws": 3,
        "losses": 14,
        "matches": 36,
        "winRate": 0.5278,
        "scoreRate": 0.5694
      }
    },
    "rules_baseline": {
      "attention_memory_v3": {
        "wins": 19,
        "draws": 1,
        "losses": 16,
        "matches": 36,
        "winRate": 0.5278,
        "scoreRate": 0.5417
      },
      "attention_memory_v2": {
        "wins": 20,
        "draws": 1,
        "losses": 15,
        "matches": 36,
        "winRate": 0.5556,
        "scoreRate": 0.5694
      },
      "attention_memory_trained": {
        "wins": 14,
        "draws": 3,
        "losses": 19,
        "matches": 36,
        "winRate": 0.3889,
        "scoreRate": 0.4306
      },
      "rules_baseline": {
        "wins": 0,
        "draws": 0,
        "losses": 0,
        "matches": 0,
        "winRate": 0,
        "scoreRate": 0
      }
    }
  },
  "h2hMatrix": [
    {
      "challenger": "attention_memory_v3",
      "baseline": "attention_memory_v2",
      "wins": 16,
      "draws": 0,
      "losses": 20,
      "matches": 36,
      "winRate": 0.4444,
      "scoreRate": 0.4444,
      "meanScoreDelta": -0.0235
    },
    {
      "challenger": "attention_memory_v3",
      "baseline": "attention_memory_trained",
      "wins": 18,
      "draws": 0,
      "losses": 18,
      "matches": 36,
      "winRate": 0.5,
      "scoreRate": 0.5,
      "meanScoreDelta": -0.0031
    },
    {
      "challenger": "attention_memory_v3",
      "baseline": "rules_baseline",
      "wins": 16,
      "draws": 1,
      "losses": 19,
      "matches": 36,
      "winRate": 0.4444,
      "scoreRate": 0.4583,
      "meanScoreDelta": 0.0315
    },
    {
      "challenger": "attention_memory_v2",
      "baseline": "attention_memory_trained",
      "wins": 19,
      "draws": 0,
      "losses": 17,
      "matches": 36,
      "winRate": 0.5278,
      "scoreRate": 0.5278,
      "meanScoreDelta": 0.0059
    },
    {
      "challenger": "attention_memory_v2",
      "baseline": "rules_baseline",
      "wins": 15,
      "draws": 1,
      "losses": 20,
      "matches": 36,
      "winRate": 0.4167,
      "scoreRate": 0.4306,
      "meanScoreDelta": -0.0089
    },
    {
      "challenger": "attention_memory_trained",
      "baseline": "rules_baseline",
      "wins": 19,
      "draws": 3,
      "losses": 14,
      "matches": 36,
      "winRate": 0.5278,
      "scoreRate": 0.5694,
      "meanScoreDelta": 0.0499
    }
  ],
  "perSeed": [
    {
      "seed": 184500001,
      "drop": "d116",
      "matches": 36,
      "decisiveMatches": 36,
      "seat0Bias": -0.1667,
      "avgTotalDeaths": 393.2,
      "winner": "attention_memory_v2",
      "top2": [
        "attention_memory_v2",
        "rules_baseline"
      ],
      "rankings": [
        {
          "commanderId": "attention_memory_v2",
          "rank": 1,
          "eloMle": 1528.81,
          "wins": 10,
          "draws": 0,
          "losses": 8,
          "matches": 18,
          "winRate": 0.5556,
          "scoreRate": 0.5556
        },
        {
          "commanderId": "rules_baseline",
          "rank": 2,
          "eloMle": 1528.81,
          "wins": 10,
          "draws": 0,
          "losses": 8,
          "matches": 18,
          "winRate": 0.5556,
          "scoreRate": 0.5556
        },
        {
          "commanderId": "attention_memory_trained",
          "rank": 3,
          "eloMle": 1500.1,
          "wins": 9,
          "draws": 0,
          "losses": 9,
          "matches": 18,
          "winRate": 0.5,
          "scoreRate": 0.5
        },
        {
          "commanderId": "attention_memory_v3",
          "rank": 4,
          "eloMle": 1442.28,
          "wins": 7,
          "draws": 0,
          "losses": 11,
          "matches": 18,
          "winRate": 0.3889,
          "scoreRate": 0.3889
        }
      ]
    },
    {
      "seed": 184500002,
      "drop": "d116",
      "matches": 36,
      "decisiveMatches": 33,
      "seat0Bias": -0.1389,
      "avgTotalDeaths": 392.9,
      "winner": "attention_memory_v2",
      "top2": [
        "attention_memory_v2",
        "attention_memory_trained"
      ],
      "rankings": [
        {
          "commanderId": "attention_memory_v2",
          "rank": 1,
          "eloMle": 1543.41,
          "wins": 10,
          "draws": 1,
          "losses": 7,
          "matches": 18,
          "winRate": 0.5556,
          "scoreRate": 0.5833
        },
        {
          "commanderId": "attention_memory_trained",
          "rank": 2,
          "eloMle": 1543.41,
          "wins": 10,
          "draws": 1,
          "losses": 7,
          "matches": 18,
          "winRate": 0.5556,
          "scoreRate": 0.5833
        },
        {
          "commanderId": "attention_memory_v3",
          "rank": 3,
          "eloMle": 1456.59,
          "wins": 7,
          "draws": 1,
          "losses": 10,
          "matches": 18,
          "winRate": 0.3889,
          "scoreRate": 0.4167
        },
        {
          "commanderId": "rules_baseline",
          "rank": 4,
          "eloMle": 1456.59,
          "wins": 6,
          "draws": 3,
          "losses": 9,
          "matches": 18,
          "winRate": 0.3333,
          "scoreRate": 0.4167
        }
      ]
    },
    {
      "seed": 184500003,
      "drop": "d116",
      "matches": 36,
      "decisiveMatches": 36,
      "seat0Bias": -0.2222,
      "avgTotalDeaths": 387.4,
      "winner": "attention_memory_v2",
      "top2": [
        "attention_memory_v2",
        "attention_memory_v3"
      ],
      "rankings": [
        {
          "commanderId": "attention_memory_v2",
          "rank": 1,
          "eloMle": 1528.52,
          "wins": 10,
          "draws": 0,
          "losses": 8,
          "matches": 18,
          "winRate": 0.5556,
          "scoreRate": 0.5556
        },
        {
          "commanderId": "attention_memory_v3",
          "rank": 2,
          "eloMle": 1500,
          "wins": 9,
          "draws": 0,
          "losses": 9,
          "matches": 18,
          "winRate": 0.5,
          "scoreRate": 0.5
        },
        {
          "commanderId": "rules_baseline",
          "rank": 3,
          "eloMle": 1500,
          "wins": 9,
          "draws": 0,
          "losses": 9,
          "matches": 18,
          "winRate": 0.5,
          "scoreRate": 0.5
        },
        {
          "commanderId": "attention_memory_trained",
          "rank": 4,
          "eloMle": 1471.48,
          "wins": 8,
          "draws": 0,
          "losses": 10,
          "matches": 18,
          "winRate": 0.4444,
          "scoreRate": 0.4444
        }
      ]
    },
    {
      "seed": 184500004,
      "drop": "d116",
      "matches": 36,
      "decisiveMatches": 35,
      "seat0Bias": -0.3056,
      "avgTotalDeaths": 402.9,
      "winner": "attention_memory_trained",
      "top2": [
        "attention_memory_trained",
        "rules_baseline"
      ],
      "rankings": [
        {
          "commanderId": "attention_memory_trained",
          "rank": 1,
          "eloMle": 1572.74,
          "wins": 11,
          "draws": 1,
          "losses": 6,
          "matches": 18,
          "winRate": 0.6111,
          "scoreRate": 0.6389
        },
        {
          "commanderId": "rules_baseline",
          "rank": 2,
          "eloMle": 1485.38,
          "wins": 8,
          "draws": 1,
          "losses": 9,
          "matches": 18,
          "winRate": 0.4444,
          "scoreRate": 0.4722
        },
        {
          "commanderId": "attention_memory_v3",
          "rank": 3,
          "eloMle": 1470.94,
          "wins": 8,
          "draws": 0,
          "losses": 10,
          "matches": 18,
          "winRate": 0.4444,
          "scoreRate": 0.4444
        },
        {
          "commanderId": "attention_memory_v2",
          "rank": 4,
          "eloMle": 1470.94,
          "wins": 8,
          "draws": 0,
          "losses": 10,
          "matches": 18,
          "winRate": 0.4444,
          "scoreRate": 0.4444
        }
      ]
    },
    {
      "seed": 184500005,
      "drop": "d116",
      "matches": 36,
      "decisiveMatches": 36,
      "seat0Bias": 0,
      "avgTotalDeaths": 392.1,
      "winner": "rules_baseline",
      "top2": [
        "rules_baseline",
        "attention_memory_v3"
      ],
      "rankings": [
        {
          "commanderId": "rules_baseline",
          "rank": 1,
          "eloMle": 1558.92,
          "wins": 11,
          "draws": 0,
          "losses": 7,
          "matches": 18,
          "winRate": 0.6111,
          "scoreRate": 0.6111
        },
        {
          "commanderId": "attention_memory_v3",
          "rank": 2,
          "eloMle": 1529.44,
          "wins": 10,
          "draws": 0,
          "losses": 8,
          "matches": 18,
          "winRate": 0.5556,
          "scoreRate": 0.5556
        },
        {
          "commanderId": "attention_memory_v2",
          "rank": 3,
          "eloMle": 1500.32,
          "wins": 9,
          "draws": 0,
          "losses": 9,
          "matches": 18,
          "winRate": 0.5,
          "scoreRate": 0.5
        },
        {
          "commanderId": "attention_memory_trained",
          "rank": 4,
          "eloMle": 1411.32,
          "wins": 6,
          "draws": 0,
          "losses": 12,
          "matches": 18,
          "winRate": 0.3333,
          "scoreRate": 0.3333
        }
      ]
    },
    {
      "seed": 184500006,
      "drop": "d116",
      "matches": 36,
      "decisiveMatches": 35,
      "seat0Bias": 0.25,
      "avgTotalDeaths": 401.4,
      "winner": "attention_memory_trained",
      "top2": [
        "attention_memory_trained",
        "rules_baseline"
      ],
      "rankings": [
        {
          "commanderId": "attention_memory_trained",
          "rank": 1,
          "eloMle": 1543.3,
          "wins": 10,
          "draws": 1,
          "losses": 7,
          "matches": 18,
          "winRate": 0.5556,
          "scoreRate": 0.5833
        },
        {
          "commanderId": "rules_baseline",
          "rank": 2,
          "eloMle": 1514.42,
          "wins": 9,
          "draws": 1,
          "losses": 8,
          "matches": 18,
          "winRate": 0.5,
          "scoreRate": 0.5278
        },
        {
          "commanderId": "attention_memory_v3",
          "rank": 3,
          "eloMle": 1500.07,
          "wins": 9,
          "draws": 0,
          "losses": 9,
          "matches": 18,
          "winRate": 0.5,
          "scoreRate": 0.5
        },
        {
          "commanderId": "attention_memory_v2",
          "rank": 4,
          "eloMle": 1442.21,
          "wins": 7,
          "draws": 0,
          "losses": 11,
          "matches": 18,
          "winRate": 0.3889,
          "scoreRate": 0.3889
        }
      ]
    }
  ],
  "perTheater": [
    {
      "theater": "v3_contested_ridge",
      "matches": 72,
      "decisiveMatches": 72,
      "seat0Bias": 0.4722,
      "avgTotalDeaths": 412.2,
      "eloMle": {
        "attention_memory_v3": 1484.56,
        "attention_memory_v2": 1439.72,
        "attention_memory_trained": 1605.99,
        "rules_baseline": 1469.73
      },
      "winRates": {
        "attention_memory_v3": 0.4722,
        "attention_memory_v2": 0.3889,
        "attention_memory_trained": 0.6944,
        "rules_baseline": 0.4444
      },
      "wdl": {
        "attention_memory_v3": {
          "wins": 17,
          "draws": 0,
          "losses": 19,
          "matches": 36,
          "winRate": 0.4722,
          "scoreRate": 0.4722
        },
        "attention_memory_v2": {
          "wins": 14,
          "draws": 0,
          "losses": 22,
          "matches": 36,
          "winRate": 0.3889,
          "scoreRate": 0.3889
        },
        "attention_memory_trained": {
          "wins": 25,
          "draws": 0,
          "losses": 11,
          "matches": 36,
          "winRate": 0.6944,
          "scoreRate": 0.6944
        },
        "rules_baseline": {
          "wins": 16,
          "draws": 0,
          "losses": 20,
          "matches": 36,
          "winRate": 0.4444,
          "scoreRate": 0.4444
        }
      }
    },
    {
      "theater": "v3_mixed_crossing",
      "matches": 72,
      "decisiveMatches": 72,
      "seat0Bias": -0.4167,
      "avgTotalDeaths": 358.7,
      "eloMle": {
        "attention_memory_v3": 1500,
        "attention_memory_v2": 1543.54,
        "attention_memory_trained": 1456.46,
        "rules_baseline": 1500
      },
      "winRates": {
        "attention_memory_v3": 0.5,
        "attention_memory_v2": 0.5833,
        "attention_memory_trained": 0.4167,
        "rules_baseline": 0.5
      },
      "wdl": {
        "attention_memory_v3": {
          "wins": 18,
          "draws": 0,
          "losses": 18,
          "matches": 36,
          "winRate": 0.5,
          "scoreRate": 0.5
        },
        "attention_memory_v2": {
          "wins": 21,
          "draws": 0,
          "losses": 15,
          "matches": 36,
          "winRate": 0.5833,
          "scoreRate": 0.5833
        },
        "attention_memory_trained": {
          "wins": 15,
          "draws": 0,
          "losses": 21,
          "matches": 36,
          "winRate": 0.4167,
          "scoreRate": 0.4167
        },
        "rules_baseline": {
          "wins": 18,
          "draws": 0,
          "losses": 18,
          "matches": 36,
          "winRate": 0.5,
          "scoreRate": 0.5
        }
      }
    },
    {
      "theater": "v4_supply_lines",
      "matches": 72,
      "decisiveMatches": 67,
      "seat0Bias": -0.3472,
      "avgTotalDeaths": 414.1,
      "eloMle": {
        "attention_memory_v3": 1463.6,
        "attention_memory_v2": 1521.74,
        "attention_memory_trained": 1463.6,
        "rules_baseline": 1551.06
      },
      "winRates": {
        "attention_memory_v3": 0.4167,
        "attention_memory_v2": 0.5278,
        "attention_memory_trained": 0.3889,
        "rules_baseline": 0.5278
      },
      "wdl": {
        "attention_memory_v3": {
          "wins": 15,
          "draws": 1,
          "losses": 20,
          "matches": 36,
          "winRate": 0.4167,
          "scoreRate": 0.4306
        },
        "attention_memory_v2": {
          "wins": 19,
          "draws": 1,
          "losses": 16,
          "matches": 36,
          "winRate": 0.5278,
          "scoreRate": 0.5417
        },
        "attention_memory_trained": {
          "wins": 14,
          "draws": 3,
          "losses": 19,
          "matches": 36,
          "winRate": 0.3889,
          "scoreRate": 0.4306
        },
        "rules_baseline": {
          "wins": 19,
          "draws": 5,
          "losses": 12,
          "matches": 36,
          "winRate": 0.5278,
          "scoreRate": 0.5972
        }
      }
    }
  ]
};

/** Exact verified sealed summary from 123-theater-meta-router-tournament.zip (evidence/d123-sealed-report.json). */
export const D123_SEALED_SUMMARY: SealedDropSummary = {
  "delivery": 123,
  "name": "123-theater-meta-router-tournament",
  "seedRange": {
    "min": 191500000,
    "max": 191999999
  },
  "seedsUsed": [
    191500001,
    191500002,
    191500003,
    191500004,
    191500005,
    191500006
  ],
  "commanders": [
    "theater_meta_router_v1",
    "attention_memory_trained",
    "attention_memory_v2",
    "attention_memory_v3",
    "rules_baseline"
  ],
  "theaters": [
    "v3_contested_ridge",
    "v3_mixed_crossing",
    "v4_supply_lines"
  ],
  "maxTicks": 1600,
  "decisionIntervalTicks": 100,
  "bootstrapResamples": 1000,
  "totalMatches": 360,
  "decisiveMatches": 354,
  "drawMatches": 6,
  "decisiveRate": 0.9833,
  "totalDecisions": 12240,
  "conservationViolations": 0,
  "trueDeadViolations": 0,
  "fogLeakViolations": 0,
  "nanViolations": 0,
  "seat0Bias": 0.0944,
  "v3ParityDigest": "261fe2f9743dce02",
  "replayParityDigest": "f7576e41c98bf525",
  "reportDigest": "f11a5fef6a8109e3",
  "frozenWeights": {
    "v3Digest": "92ebc3f5edb62f6b",
    "v2Digest": "03471acd56ab9389",
    "v3ParamCount": 495,
    "v2ParamCount": 495
  },
  "ladder": [
    {
      "commanderId": "attention_memory_v3",
      "label": "Attention Memory v3 (D113 Long-Horizon Self-Play ES)",
      "paramCount": 495,
      "eloMle": 1547.75,
      "eloCi95": {
        "low": 1510.88,
        "high": 1587.7,
        "stdErr": 19.43,
        "resamples": 1000,
        "confidenceLevel": 0.95
      },
      "wins": 83,
      "draws": 2,
      "losses": 59,
      "matches": 144,
      "winRate": 0.5764,
      "scoreRate": 0.5833,
      "meanScore": 0.5692,
      "meanScoreDelta": 0.0272,
      "seedsWon": 1,
      "seedsTop2": 5,
      "latency": {
        "count": 2448,
        "totalMs": 61.67026503197849,
        "meanMs": 0.025192101728749382,
        "medianMs": 0.01780450064688921,
        "p95Ms": 0.038666000589728355,
        "maxMs": 6.016093999147415,
        "budgetExceeded": 5
      }
    },
    {
      "commanderId": "attention_memory_v2",
      "label": "Attention Memory v2 (D97 Self-Play ES)",
      "paramCount": 495,
      "eloMle": 1543.75,
      "eloCi95": {
        "low": 1505.27,
        "high": 1583.08,
        "stdErr": 19.48,
        "resamples": 1000,
        "confidenceLevel": 0.95
      },
      "wins": 82,
      "draws": 2,
      "losses": 60,
      "matches": 144,
      "winRate": 0.5694,
      "scoreRate": 0.5764,
      "meanScore": 0.5632,
      "meanScoreDelta": 0.0155,
      "seedsWon": 3,
      "seedsTop2": 4,
      "latency": {
        "count": 2448,
        "totalMs": 99.58487902954221,
        "meanMs": 0.04068009764278685,
        "medianMs": 0.01771100051701069,
        "p95Ms": 0.04181499965488911,
        "maxMs": 8.07532100006938,
        "budgetExceeded": 15
      }
    },
    {
      "commanderId": "theater_meta_router_v1",
      "label": "Theater Meta-Router v1 (D123 Zero-Retrain Specialist Router)",
      "paramCount": 990,
      "eloMle": 1510.15,
      "eloCi95": {
        "low": 1476.57,
        "high": 1544.57,
        "stdErr": 17.42,
        "resamples": 1000,
        "confidenceLevel": 0.95
      },
      "wins": 73,
      "draws": 3,
      "losses": 68,
      "matches": 144,
      "winRate": 0.5069,
      "scoreRate": 0.5174,
      "meanScore": 0.5641,
      "meanScoreDelta": 0.0173,
      "seedsWon": 1,
      "seedsTop2": 1,
      "latency": {
        "count": 2448,
        "totalMs": 147.57769002579153,
        "meanMs": 0.060285004095503074,
        "medianMs": 0.025689500384032726,
        "p95Ms": 0.0671560000628233,
        "maxMs": 7.863303000107408,
        "budgetExceeded": 23
      }
    },
    {
      "commanderId": "rules_baseline",
      "label": "Rules Baseline (D54)",
      "paramCount": 0,
      "eloMle": 1490.49,
      "eloCi95": {
        "low": 1447.98,
        "high": 1533.84,
        "stdErr": 21.97,
        "resamples": 1000,
        "confidenceLevel": 0.95
      },
      "wins": 68,
      "draws": 3,
      "losses": 73,
      "matches": 144,
      "winRate": 0.4722,
      "scoreRate": 0.4826,
      "meanScore": 0.5451,
      "meanScoreDelta": -0.0204,
      "seedsWon": 1,
      "seedsTop2": 2,
      "latency": {
        "count": 2448,
        "totalMs": 53.53954697959125,
        "meanMs": 0.021870729975323223,
        "medianMs": 0.009839500300586224,
        "p95Ms": 0.028417998924851418,
        "maxMs": 6.032659001648426,
        "budgetExceeded": 7
      }
    },
    {
      "commanderId": "attention_memory_trained",
      "label": "Attention Memory Trained (D84)",
      "paramCount": 495,
      "eloMle": 1407.86,
      "eloCi95": {
        "low": 1364.7,
        "high": 1442.2,
        "stdErr": 19.47,
        "resamples": 1000,
        "confidenceLevel": 0.95
      },
      "wins": 48,
      "draws": 2,
      "losses": 94,
      "matches": 144,
      "winRate": 0.3333,
      "scoreRate": 0.3403,
      "meanScore": 0.5357,
      "meanScoreDelta": -0.0395,
      "seedsWon": 0,
      "seedsTop2": 0,
      "latency": {
        "count": 2448,
        "totalMs": 116.37879496254027,
        "meanMs": 0.04754035741933835,
        "medianMs": 0.017601000145077705,
        "p95Ms": 0.046344999223947525,
        "maxMs": 8.063826000317931,
        "budgetExceeded": 18
      }
    }
  ],
  "wdlMatrix": {
    "theater_meta_router_v1": {
      "theater_meta_router_v1": {
        "wins": 0,
        "draws": 0,
        "losses": 0,
        "matches": 0,
        "winRate": 0,
        "scoreRate": 0
      },
      "attention_memory_trained": {
        "wins": 25,
        "draws": 1,
        "losses": 10,
        "matches": 36,
        "winRate": 0.6944,
        "scoreRate": 0.7083
      },
      "attention_memory_v2": {
        "wins": 15,
        "draws": 1,
        "losses": 20,
        "matches": 36,
        "winRate": 0.4167,
        "scoreRate": 0.4306
      },
      "attention_memory_v3": {
        "wins": 15,
        "draws": 1,
        "losses": 20,
        "matches": 36,
        "winRate": 0.4167,
        "scoreRate": 0.4306
      },
      "rules_baseline": {
        "wins": 18,
        "draws": 0,
        "losses": 18,
        "matches": 36,
        "winRate": 0.5,
        "scoreRate": 0.5
      }
    },
    "attention_memory_trained": {
      "theater_meta_router_v1": {
        "wins": 10,
        "draws": 1,
        "losses": 25,
        "matches": 36,
        "winRate": 0.2778,
        "scoreRate": 0.2917
      },
      "attention_memory_trained": {
        "wins": 0,
        "draws": 0,
        "losses": 0,
        "matches": 0,
        "winRate": 0,
        "scoreRate": 0
      },
      "attention_memory_v2": {
        "wins": 11,
        "draws": 0,
        "losses": 25,
        "matches": 36,
        "winRate": 0.3056,
        "scoreRate": 0.3056
      },
      "attention_memory_v3": {
        "wins": 13,
        "draws": 0,
        "losses": 23,
        "matches": 36,
        "winRate": 0.3611,
        "scoreRate": 0.3611
      },
      "rules_baseline": {
        "wins": 14,
        "draws": 1,
        "losses": 21,
        "matches": 36,
        "winRate": 0.3889,
        "scoreRate": 0.4028
      }
    },
    "attention_memory_v2": {
      "theater_meta_router_v1": {
        "wins": 20,
        "draws": 1,
        "losses": 15,
        "matches": 36,
        "winRate": 0.5556,
        "scoreRate": 0.5694
      },
      "attention_memory_trained": {
        "wins": 25,
        "draws": 0,
        "losses": 11,
        "matches": 36,
        "winRate": 0.6944,
        "scoreRate": 0.6944
      },
      "attention_memory_v2": {
        "wins": 0,
        "draws": 0,
        "losses": 0,
        "matches": 0,
        "winRate": 0,
        "scoreRate": 0
      },
      "attention_memory_v3": {
        "wins": 17,
        "draws": 0,
        "losses": 19,
        "matches": 36,
        "winRate": 0.4722,
        "scoreRate": 0.4722
      },
      "rules_baseline": {
        "wins": 20,
        "draws": 1,
        "losses": 15,
        "matches": 36,
        "winRate": 0.5556,
        "scoreRate": 0.5694
      }
    },
    "attention_memory_v3": {
      "theater_meta_router_v1": {
        "wins": 20,
        "draws": 1,
        "losses": 15,
        "matches": 36,
        "winRate": 0.5556,
        "scoreRate": 0.5694
      },
      "attention_memory_trained": {
        "wins": 23,
        "draws": 0,
        "losses": 13,
        "matches": 36,
        "winRate": 0.6389,
        "scoreRate": 0.6389
      },
      "attention_memory_v2": {
        "wins": 19,
        "draws": 0,
        "losses": 17,
        "matches": 36,
        "winRate": 0.5278,
        "scoreRate": 0.5278
      },
      "attention_memory_v3": {
        "wins": 0,
        "draws": 0,
        "losses": 0,
        "matches": 0,
        "winRate": 0,
        "scoreRate": 0
      },
      "rules_baseline": {
        "wins": 21,
        "draws": 1,
        "losses": 14,
        "matches": 36,
        "winRate": 0.5833,
        "scoreRate": 0.5972
      }
    },
    "rules_baseline": {
      "theater_meta_router_v1": {
        "wins": 18,
        "draws": 0,
        "losses": 18,
        "matches": 36,
        "winRate": 0.5,
        "scoreRate": 0.5
      },
      "attention_memory_trained": {
        "wins": 21,
        "draws": 1,
        "losses": 14,
        "matches": 36,
        "winRate": 0.5833,
        "scoreRate": 0.5972
      },
      "attention_memory_v2": {
        "wins": 15,
        "draws": 1,
        "losses": 20,
        "matches": 36,
        "winRate": 0.4167,
        "scoreRate": 0.4306
      },
      "attention_memory_v3": {
        "wins": 14,
        "draws": 1,
        "losses": 21,
        "matches": 36,
        "winRate": 0.3889,
        "scoreRate": 0.4028
      },
      "rules_baseline": {
        "wins": 0,
        "draws": 0,
        "losses": 0,
        "matches": 0,
        "winRate": 0,
        "scoreRate": 0
      }
    }
  },
  "h2hMatrix": [
    {
      "challenger": "theater_meta_router_v1",
      "baseline": "attention_memory_trained",
      "wins": 25,
      "draws": 1,
      "losses": 10,
      "matches": 36,
      "winRate": 0.6944,
      "scoreRate": 0.7083,
      "meanScoreDelta": 0.0588,
      "scoreDeltaCi95": {
        "low": 0.0315,
        "high": 0.0889,
        "mean": 0.0588
      }
    },
    {
      "challenger": "theater_meta_router_v1",
      "baseline": "attention_memory_v2",
      "wins": 15,
      "draws": 1,
      "losses": 20,
      "matches": 36,
      "winRate": 0.4167,
      "scoreRate": 0.4306,
      "meanScoreDelta": -0.0036,
      "scoreDeltaCi95": {
        "low": -0.023,
        "high": 0.0137,
        "mean": -0.0036
      }
    },
    {
      "challenger": "theater_meta_router_v1",
      "baseline": "attention_memory_v3",
      "wins": 15,
      "draws": 1,
      "losses": 20,
      "matches": 36,
      "winRate": 0.4167,
      "scoreRate": 0.4306,
      "meanScoreDelta": -0.0074,
      "scoreDeltaCi95": {
        "low": -0.0316,
        "high": 0.0171,
        "mean": -0.0074
      }
    },
    {
      "challenger": "theater_meta_router_v1",
      "baseline": "rules_baseline",
      "wins": 18,
      "draws": 0,
      "losses": 18,
      "matches": 36,
      "winRate": 0.5,
      "scoreRate": 0.5,
      "meanScoreDelta": 0.0213,
      "scoreDeltaCi95": {
        "low": -0.0102,
        "high": 0.0585,
        "mean": 0.0213
      }
    },
    {
      "challenger": "attention_memory_trained",
      "baseline": "attention_memory_v2",
      "wins": 11,
      "draws": 0,
      "losses": 25,
      "matches": 36,
      "winRate": 0.3056,
      "scoreRate": 0.3056,
      "meanScoreDelta": -0.0533,
      "scoreDeltaCi95": {
        "low": -0.0826,
        "high": -0.0259,
        "mean": -0.0533
      }
    },
    {
      "challenger": "attention_memory_trained",
      "baseline": "attention_memory_v3",
      "wins": 13,
      "draws": 0,
      "losses": 23,
      "matches": 36,
      "winRate": 0.3611,
      "scoreRate": 0.3611,
      "meanScoreDelta": -0.0386,
      "scoreDeltaCi95": {
        "low": -0.064,
        "high": -0.0117,
        "mean": -0.0386
      }
    },
    {
      "challenger": "attention_memory_trained",
      "baseline": "rules_baseline",
      "wins": 14,
      "draws": 1,
      "losses": 21,
      "matches": 36,
      "winRate": 0.3889,
      "scoreRate": 0.4028,
      "meanScoreDelta": -0.0073,
      "scoreDeltaCi95": {
        "low": -0.046,
        "high": 0.0385,
        "mean": -0.0073
      }
    },
    {
      "challenger": "attention_memory_v2",
      "baseline": "attention_memory_v3",
      "wins": 17,
      "draws": 0,
      "losses": 19,
      "matches": 36,
      "winRate": 0.4722,
      "scoreRate": 0.4722,
      "meanScoreDelta": -0.022,
      "scoreDeltaCi95": {
        "low": -0.0638,
        "high": 0.016,
        "mean": -0.022
      }
    },
    {
      "challenger": "attention_memory_v2",
      "baseline": "rules_baseline",
      "wins": 20,
      "draws": 1,
      "losses": 15,
      "matches": 36,
      "winRate": 0.5556,
      "scoreRate": 0.5694,
      "meanScoreDelta": 0.0272,
      "scoreDeltaCi95": {
        "low": -0.0117,
        "high": 0.0708,
        "mean": 0.0272
      }
    },
    {
      "challenger": "attention_memory_v3",
      "baseline": "rules_baseline",
      "wins": 21,
      "draws": 1,
      "losses": 14,
      "matches": 36,
      "winRate": 0.5833,
      "scoreRate": 0.5972,
      "meanScoreDelta": 0.0406,
      "scoreDeltaCi95": {
        "low": -0.0112,
        "high": 0.0872,
        "mean": 0.0406
      }
    }
  ],
  "perSeed": [
    {
      "seed": 191500001,
      "drop": "d123",
      "matches": 60,
      "decisiveMatches": 58,
      "seat0Bias": 0.0667,
      "avgTotalDeaths": 394.5,
      "winner": "attention_memory_v2",
      "top2": [
        "attention_memory_v2",
        "attention_memory_v3"
      ],
      "rankings": [
        {
          "commanderId": "attention_memory_v2",
          "rank": 1,
          "eloMle": 1626.53,
          "wins": 17,
          "draws": 0,
          "losses": 7,
          "matches": 24,
          "winRate": 0.7083,
          "scoreRate": 0.7083
        },
        {
          "commanderId": "attention_memory_v3",
          "rank": 2,
          "eloMle": 1574.22,
          "wins": 15,
          "draws": 0,
          "losses": 9,
          "matches": 24,
          "winRate": 0.625,
          "scoreRate": 0.625
        },
        {
          "commanderId": "theater_meta_router_v1",
          "rank": 3,
          "eloMle": 1512.24,
          "wins": 12,
          "draws": 1,
          "losses": 11,
          "matches": 24,
          "winRate": 0.5,
          "scoreRate": 0.5208
        },
        {
          "commanderId": "attention_memory_trained",
          "rank": 4,
          "eloMle": 1400.09,
          "wins": 7,
          "draws": 2,
          "losses": 15,
          "matches": 24,
          "winRate": 0.2917,
          "scoreRate": 0.3333
        },
        {
          "commanderId": "rules_baseline",
          "rank": 5,
          "eloMle": 1386.92,
          "wins": 7,
          "draws": 1,
          "losses": 16,
          "matches": 24,
          "winRate": 0.2917,
          "scoreRate": 0.3125
        }
      ]
    },
    {
      "seed": 191500002,
      "drop": "d123",
      "matches": 60,
      "decisiveMatches": 60,
      "seat0Bias": 0.0667,
      "avgTotalDeaths": 392.7,
      "winner": "attention_memory_v3",
      "top2": [
        "attention_memory_v3",
        "attention_memory_v2"
      ],
      "rankings": [
        {
          "commanderId": "attention_memory_v3",
          "rank": 1,
          "eloMle": 1626.17,
          "wins": 17,
          "draws": 0,
          "losses": 7,
          "matches": 24,
          "winRate": 0.7083,
          "scoreRate": 0.7083
        },
        {
          "commanderId": "attention_memory_v2",
          "rank": 2,
          "eloMle": 1573.99,
          "wins": 15,
          "draws": 0,
          "losses": 9,
          "matches": 24,
          "winRate": 0.625,
          "scoreRate": 0.625
        },
        {
          "commanderId": "theater_meta_router_v1",
          "rank": 3,
          "eloMle": 1500,
          "wins": 12,
          "draws": 0,
          "losses": 12,
          "matches": 24,
          "winRate": 0.5,
          "scoreRate": 0.5
        },
        {
          "commanderId": "attention_memory_trained",
          "rank": 4,
          "eloMle": 1426.01,
          "wins": 9,
          "draws": 0,
          "losses": 15,
          "matches": 24,
          "winRate": 0.375,
          "scoreRate": 0.375
        },
        {
          "commanderId": "rules_baseline",
          "rank": 5,
          "eloMle": 1373.83,
          "wins": 7,
          "draws": 0,
          "losses": 17,
          "matches": 24,
          "winRate": 0.2917,
          "scoreRate": 0.2917
        }
      ]
    },
    {
      "seed": 191500003,
      "drop": "d123",
      "matches": 60,
      "decisiveMatches": 60,
      "seat0Bias": 0.0667,
      "avgTotalDeaths": 395.4,
      "winner": "attention_memory_v2",
      "top2": [
        "attention_memory_v2",
        "attention_memory_v3"
      ],
      "rankings": [
        {
          "commanderId": "attention_memory_v2",
          "rank": 1,
          "eloMle": 1572.91,
          "wins": 15,
          "draws": 0,
          "losses": 9,
          "matches": 24,
          "winRate": 0.625,
          "scoreRate": 0.625
        },
        {
          "commanderId": "attention_memory_v3",
          "rank": 2,
          "eloMle": 1548.53,
          "wins": 14,
          "draws": 0,
          "losses": 10,
          "matches": 24,
          "winRate": 0.5833,
          "scoreRate": 0.5833
        },
        {
          "commanderId": "rules_baseline",
          "rank": 3,
          "eloMle": 1548.53,
          "wins": 14,
          "draws": 0,
          "losses": 10,
          "matches": 24,
          "winRate": 0.5833,
          "scoreRate": 0.5833
        },
        {
          "commanderId": "theater_meta_router_v1",
          "rank": 4,
          "eloMle": 1452.85,
          "wins": 10,
          "draws": 0,
          "losses": 14,
          "matches": 24,
          "winRate": 0.4167,
          "scoreRate": 0.4167
        },
        {
          "commanderId": "attention_memory_trained",
          "rank": 5,
          "eloMle": 1377.19,
          "wins": 7,
          "draws": 0,
          "losses": 17,
          "matches": 24,
          "winRate": 0.2917,
          "scoreRate": 0.2917
        }
      ]
    },
    {
      "seed": 191500004,
      "drop": "d123",
      "matches": 60,
      "decisiveMatches": 58,
      "seat0Bias": 0,
      "avgTotalDeaths": 382.4,
      "winner": "rules_baseline",
      "top2": [
        "rules_baseline",
        "attention_memory_v3"
      ],
      "rankings": [
        {
          "commanderId": "rules_baseline",
          "rank": 1,
          "eloMle": 1613.41,
          "wins": 16,
          "draws": 1,
          "losses": 7,
          "matches": 24,
          "winRate": 0.6667,
          "scoreRate": 0.6875
        },
        {
          "commanderId": "attention_memory_v3",
          "rank": 2,
          "eloMle": 1549.95,
          "wins": 14,
          "draws": 0,
          "losses": 10,
          "matches": 24,
          "winRate": 0.5833,
          "scoreRate": 0.5833
        },
        {
          "commanderId": "theater_meta_router_v1",
          "rank": 3,
          "eloMle": 1537.66,
          "wins": 13,
          "draws": 1,
          "losses": 10,
          "matches": 24,
          "winRate": 0.5417,
          "scoreRate": 0.5625
        },
        {
          "commanderId": "attention_memory_v2",
          "rank": 4,
          "eloMle": 1452.13,
          "wins": 9,
          "draws": 2,
          "losses": 13,
          "matches": 24,
          "winRate": 0.375,
          "scoreRate": 0.4167
        },
        {
          "commanderId": "attention_memory_trained",
          "rank": 5,
          "eloMle": 1346.84,
          "wins": 6,
          "draws": 0,
          "losses": 18,
          "matches": 24,
          "winRate": 0.25,
          "scoreRate": 0.25
        }
      ]
    },
    {
      "seed": 191500005,
      "drop": "d123",
      "matches": 60,
      "decisiveMatches": 60,
      "seat0Bias": 0.1667,
      "avgTotalDeaths": 391.5,
      "winner": "theater_meta_router_v1",
      "top2": [
        "theater_meta_router_v1",
        "rules_baseline"
      ],
      "rankings": [
        {
          "commanderId": "theater_meta_router_v1",
          "rank": 1,
          "eloMle": 1570.26,
          "wins": 15,
          "draws": 0,
          "losses": 9,
          "matches": 24,
          "winRate": 0.625,
          "scoreRate": 0.625
        },
        {
          "commanderId": "rules_baseline",
          "rank": 2,
          "eloMle": 1523.09,
          "wins": 13,
          "draws": 0,
          "losses": 11,
          "matches": 24,
          "winRate": 0.5417,
          "scoreRate": 0.5417
        },
        {
          "commanderId": "attention_memory_v2",
          "rank": 3,
          "eloMle": 1499.91,
          "wins": 12,
          "draws": 0,
          "losses": 12,
          "matches": 24,
          "winRate": 0.5,
          "scoreRate": 0.5
        },
        {
          "commanderId": "attention_memory_trained",
          "rank": 4,
          "eloMle": 1453.36,
          "wins": 10,
          "draws": 0,
          "losses": 14,
          "matches": 24,
          "winRate": 0.4167,
          "scoreRate": 0.4167
        },
        {
          "commanderId": "attention_memory_v3",
          "rank": 5,
          "eloMle": 1453.36,
          "wins": 10,
          "draws": 0,
          "losses": 14,
          "matches": 24,
          "winRate": 0.4167,
          "scoreRate": 0.4167
        }
      ]
    },
    {
      "seed": 191500006,
      "drop": "d123",
      "matches": 60,
      "decisiveMatches": 58,
      "seat0Bias": 0.2,
      "avgTotalDeaths": 388.2,
      "winner": "attention_memory_v2",
      "top2": [
        "attention_memory_v2",
        "attention_memory_v3"
      ],
      "rankings": [
        {
          "commanderId": "attention_memory_v2",
          "rank": 1,
          "eloMle": 1546.61,
          "wins": 14,
          "draws": 0,
          "losses": 10,
          "matches": 24,
          "winRate": 0.5833,
          "scoreRate": 0.5833
        },
        {
          "commanderId": "attention_memory_v3",
          "rank": 2,
          "eloMle": 1546.61,
          "wins": 13,
          "draws": 2,
          "losses": 9,
          "matches": 24,
          "winRate": 0.5417,
          "scoreRate": 0.5833
        },
        {
          "commanderId": "theater_meta_router_v1",
          "rank": 3,
          "eloMle": 1488.51,
          "wins": 11,
          "draws": 1,
          "losses": 12,
          "matches": 24,
          "winRate": 0.4583,
          "scoreRate": 0.4792
        },
        {
          "commanderId": "rules_baseline",
          "rank": 4,
          "eloMle": 1488.51,
          "wins": 11,
          "draws": 1,
          "losses": 12,
          "matches": 24,
          "winRate": 0.4583,
          "scoreRate": 0.4792
        },
        {
          "commanderId": "attention_memory_trained",
          "rank": 5,
          "eloMle": 1429.76,
          "wins": 9,
          "draws": 0,
          "losses": 15,
          "matches": 24,
          "winRate": 0.375,
          "scoreRate": 0.375
        }
      ]
    }
  ],
  "perTheater": [
    {
      "theater": "v3_contested_ridge",
      "routedDoctrine": "attention_memory_trained",
      "matches": 120,
      "decisiveMatches": 120,
      "seat0Bias": 0.6333,
      "avgTotalDeaths": 401.1,
      "eloMle": {
        "theater_meta_router_v1": 1488.22,
        "attention_memory_trained": 1488.22,
        "attention_memory_v2": 1476.59,
        "attention_memory_v3": 1570.39,
        "rules_baseline": 1476.59
      },
      "winRates": {
        "theater_meta_router_v1": 0.4792,
        "attention_memory_trained": 0.4792,
        "attention_memory_v2": 0.4583,
        "attention_memory_v3": 0.625,
        "rules_baseline": 0.4583
      },
      "wdl": {
        "theater_meta_router_v1": {
          "wins": 23,
          "draws": 0,
          "losses": 25,
          "matches": 48,
          "winRate": 0.4792,
          "scoreRate": 0.4792
        },
        "attention_memory_trained": {
          "wins": 23,
          "draws": 0,
          "losses": 25,
          "matches": 48,
          "winRate": 0.4792,
          "scoreRate": 0.4792
        },
        "attention_memory_v2": {
          "wins": 22,
          "draws": 0,
          "losses": 26,
          "matches": 48,
          "winRate": 0.4583,
          "scoreRate": 0.4583
        },
        "attention_memory_v3": {
          "wins": 30,
          "draws": 0,
          "losses": 18,
          "matches": 48,
          "winRate": 0.625,
          "scoreRate": 0.625
        },
        "rules_baseline": {
          "wins": 22,
          "draws": 0,
          "losses": 26,
          "matches": 48,
          "winRate": 0.4583,
          "scoreRate": 0.4583
        }
      }
    },
    {
      "theater": "v3_mixed_crossing",
      "routedDoctrine": "attention_memory_v2",
      "matches": 120,
      "decisiveMatches": 120,
      "seat0Bias": -0.5333,
      "avgTotalDeaths": 354.9,
      "eloMle": {
        "theater_meta_router_v1": 1547.58,
        "attention_memory_trained": 1404.12,
        "attention_memory_v2": 1547.58,
        "attention_memory_v3": 1500.36,
        "rules_baseline": 1500.36
      },
      "winRates": {
        "theater_meta_router_v1": 0.5833,
        "attention_memory_trained": 0.3333,
        "attention_memory_v2": 0.5833,
        "attention_memory_v3": 0.5,
        "rules_baseline": 0.5
      },
      "wdl": {
        "theater_meta_router_v1": {
          "wins": 28,
          "draws": 0,
          "losses": 20,
          "matches": 48,
          "winRate": 0.5833,
          "scoreRate": 0.5833
        },
        "attention_memory_trained": {
          "wins": 16,
          "draws": 0,
          "losses": 32,
          "matches": 48,
          "winRate": 0.3333,
          "scoreRate": 0.3333
        },
        "attention_memory_v2": {
          "wins": 28,
          "draws": 0,
          "losses": 20,
          "matches": 48,
          "winRate": 0.5833,
          "scoreRate": 0.5833
        },
        "attention_memory_v3": {
          "wins": 24,
          "draws": 0,
          "losses": 24,
          "matches": 48,
          "winRate": 0.5,
          "scoreRate": 0.5
        },
        "rules_baseline": {
          "wins": 24,
          "draws": 0,
          "losses": 24,
          "matches": 48,
          "winRate": 0.5,
          "scoreRate": 0.5
        }
      }
    },
    {
      "theater": "v4_supply_lines",
      "routedDoctrine": "rules_baseline",
      "matches": 120,
      "decisiveMatches": 114,
      "seat0Bias": 0.1833,
      "avgTotalDeaths": 416.3,
      "eloMle": {
        "theater_meta_router_v1": 1496.08,
        "attention_memory_trained": 1312.96,
        "attention_memory_v2": 1617.12,
        "attention_memory_v3": 1577.75,
        "rules_baseline": 1496.08
      },
      "winRates": {
        "theater_meta_router_v1": 0.4583,
        "attention_memory_trained": 0.1875,
        "attention_memory_v2": 0.6667,
        "attention_memory_v3": 0.6042,
        "rules_baseline": 0.4583
      },
      "wdl": {
        "theater_meta_router_v1": {
          "wins": 22,
          "draws": 3,
          "losses": 23,
          "matches": 48,
          "winRate": 0.4583,
          "scoreRate": 0.4896
        },
        "attention_memory_trained": {
          "wins": 9,
          "draws": 2,
          "losses": 37,
          "matches": 48,
          "winRate": 0.1875,
          "scoreRate": 0.2083
        },
        "attention_memory_v2": {
          "wins": 32,
          "draws": 2,
          "losses": 14,
          "matches": 48,
          "winRate": 0.6667,
          "scoreRate": 0.6875
        },
        "attention_memory_v3": {
          "wins": 29,
          "draws": 2,
          "losses": 17,
          "matches": 48,
          "winRate": 0.6042,
          "scoreRate": 0.625
        },
        "rules_baseline": {
          "wins": 22,
          "draws": 3,
          "losses": 23,
          "matches": 48,
          "winRate": 0.4583,
          "scoreRate": 0.4896
        }
      }
    }
  ]
};
