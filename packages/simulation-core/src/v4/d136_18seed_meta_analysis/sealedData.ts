import type { SealedDropRecord } from './types.js';

export const D136_SEALED_DROPS: readonly SealedDropRecord[] = [
  {
    "dropId": "D116",
    "delivery": 116,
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
    "totalMatches": 216,
    "decisiveMatches": 211,
    "drawMatches": 5,
    "totalDecisions": 7344,
    "violations": {
      "conservation": 0,
      "trueDead": 0,
      "fogLeak": 0,
      "nan": 0
    },
    "sideSwapFairness": {
      "pairedMatches": 108,
      "seat0Wins": 95,
      "seat1Wins": 116,
      "draws": 5,
      "seat0Bias": -0.0972,
      "consistentPairFlipRate": 0.2407
    },
    "reportDigest": "0de3fa49bc23683d",
    "v3ParityDigest": "261fe2f9743dce02",
    "paramCounts": {
      "attention_memory_trained": 495,
      "rules_baseline": 0,
      "attention_memory_v2": 495,
      "attention_memory_v3": 495
    },
    "latency": {
      "attention_memory_trained": {
        "medianMs": 0.017269499599933624,
        "p95Ms": 0.047668999060988426
      },
      "rules_baseline": {
        "medianMs": 0.008523499593138695,
        "p95Ms": 0.026280000805854797
      },
      "attention_memory_v2": {
        "medianMs": 0.018904500640928745,
        "p95Ms": 0.05384700000286102
      },
      "attention_memory_v3": {
        "medianMs": 0.018699999898672104,
        "p95Ms": 0.05408100038766861
      }
    },
    "h2h": {
      "attention_memory_v3": {
        "attention_memory_v2": {
          "wins": 16,
          "draws": 0,
          "losses": 20
        },
        "attention_memory_trained": {
          "wins": 18,
          "draws": 0,
          "losses": 18
        },
        "rules_baseline": {
          "wins": 16,
          "draws": 1,
          "losses": 19
        }
      },
      "attention_memory_v2": {
        "attention_memory_v3": {
          "wins": 20,
          "draws": 0,
          "losses": 16
        },
        "attention_memory_trained": {
          "wins": 19,
          "draws": 0,
          "losses": 17
        },
        "rules_baseline": {
          "wins": 15,
          "draws": 1,
          "losses": 20
        }
      },
      "attention_memory_trained": {
        "attention_memory_v3": {
          "wins": 18,
          "draws": 0,
          "losses": 18
        },
        "attention_memory_v2": {
          "wins": 17,
          "draws": 0,
          "losses": 19
        },
        "rules_baseline": {
          "wins": 19,
          "draws": 3,
          "losses": 14
        }
      },
      "rules_baseline": {
        "attention_memory_v3": {
          "wins": 19,
          "draws": 1,
          "losses": 16
        },
        "attention_memory_v2": {
          "wins": 20,
          "draws": 1,
          "losses": 15
        },
        "attention_memory_trained": {
          "wins": 14,
          "draws": 3,
          "losses": 19
        }
      }
    },
    "perTheater": [
      {
        "theater": "v3_contested_ridge",
        "matches": 72,
        "decisiveMatches": 72,
        "draws": 0,
        "seat0Wins": 53,
        "seat1Wins": 19,
        "seat0Bias": 0.4722,
        "avgTotalDeaths": 412.2,
        "wdl": {
          "attention_memory_v3": {
            "wins": 17,
            "draws": 0,
            "losses": 19
          },
          "attention_memory_v2": {
            "wins": 14,
            "draws": 0,
            "losses": 22
          },
          "attention_memory_trained": {
            "wins": 25,
            "draws": 0,
            "losses": 11
          },
          "rules_baseline": {
            "wins": 16,
            "draws": 0,
            "losses": 20
          }
        }
      },
      {
        "theater": "v3_mixed_crossing",
        "matches": 72,
        "decisiveMatches": 72,
        "draws": 0,
        "seat0Wins": 21,
        "seat1Wins": 51,
        "seat0Bias": -0.4167,
        "avgTotalDeaths": 358.7,
        "wdl": {
          "attention_memory_v3": {
            "wins": 18,
            "draws": 0,
            "losses": 18
          },
          "attention_memory_v2": {
            "wins": 21,
            "draws": 0,
            "losses": 15
          },
          "attention_memory_trained": {
            "wins": 15,
            "draws": 0,
            "losses": 21
          },
          "rules_baseline": {
            "wins": 18,
            "draws": 0,
            "losses": 18
          }
        }
      },
      {
        "theater": "v4_supply_lines",
        "matches": 72,
        "decisiveMatches": 67,
        "draws": 5,
        "seat0Wins": 21,
        "seat1Wins": 46,
        "seat0Bias": -0.3472,
        "avgTotalDeaths": 414.1,
        "wdl": {
          "attention_memory_v3": {
            "wins": 15,
            "draws": 1,
            "losses": 20
          },
          "attention_memory_v2": {
            "wins": 19,
            "draws": 1,
            "losses": 16
          },
          "attention_memory_trained": {
            "wins": 14,
            "draws": 3,
            "losses": 19
          },
          "rules_baseline": {
            "wins": 19,
            "draws": 5,
            "losses": 12
          }
        }
      }
    ],
    "perSeed": [
      {
        "seed": 184500001,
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
            "matches": 18
          },
          {
            "commanderId": "rules_baseline",
            "rank": 2,
            "eloMle": 1528.81,
            "wins": 10,
            "draws": 0,
            "losses": 8,
            "matches": 18
          },
          {
            "commanderId": "attention_memory_trained",
            "rank": 3,
            "eloMle": 1500.1,
            "wins": 9,
            "draws": 0,
            "losses": 9,
            "matches": 18
          },
          {
            "commanderId": "attention_memory_v3",
            "rank": 4,
            "eloMle": 1442.28,
            "wins": 7,
            "draws": 0,
            "losses": 11,
            "matches": 18
          }
        ]
      },
      {
        "seed": 184500002,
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
            "matches": 18
          },
          {
            "commanderId": "attention_memory_trained",
            "rank": 2,
            "eloMle": 1543.41,
            "wins": 10,
            "draws": 1,
            "losses": 7,
            "matches": 18
          },
          {
            "commanderId": "attention_memory_v3",
            "rank": 3,
            "eloMle": 1456.59,
            "wins": 7,
            "draws": 1,
            "losses": 10,
            "matches": 18
          },
          {
            "commanderId": "rules_baseline",
            "rank": 4,
            "eloMle": 1456.59,
            "wins": 6,
            "draws": 3,
            "losses": 9,
            "matches": 18
          }
        ]
      },
      {
        "seed": 184500003,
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
            "matches": 18
          },
          {
            "commanderId": "attention_memory_v3",
            "rank": 2,
            "eloMle": 1500,
            "wins": 9,
            "draws": 0,
            "losses": 9,
            "matches": 18
          },
          {
            "commanderId": "rules_baseline",
            "rank": 3,
            "eloMle": 1500,
            "wins": 9,
            "draws": 0,
            "losses": 9,
            "matches": 18
          },
          {
            "commanderId": "attention_memory_trained",
            "rank": 4,
            "eloMle": 1471.48,
            "wins": 8,
            "draws": 0,
            "losses": 10,
            "matches": 18
          }
        ]
      },
      {
        "seed": 184500004,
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
            "matches": 18
          },
          {
            "commanderId": "rules_baseline",
            "rank": 2,
            "eloMle": 1485.38,
            "wins": 8,
            "draws": 1,
            "losses": 9,
            "matches": 18
          },
          {
            "commanderId": "attention_memory_v3",
            "rank": 3,
            "eloMle": 1470.94,
            "wins": 8,
            "draws": 0,
            "losses": 10,
            "matches": 18
          },
          {
            "commanderId": "attention_memory_v2",
            "rank": 4,
            "eloMle": 1470.94,
            "wins": 8,
            "draws": 0,
            "losses": 10,
            "matches": 18
          }
        ]
      },
      {
        "seed": 184500005,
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
            "matches": 18
          },
          {
            "commanderId": "attention_memory_v3",
            "rank": 2,
            "eloMle": 1529.44,
            "wins": 10,
            "draws": 0,
            "losses": 8,
            "matches": 18
          },
          {
            "commanderId": "attention_memory_v2",
            "rank": 3,
            "eloMle": 1500.32,
            "wins": 9,
            "draws": 0,
            "losses": 9,
            "matches": 18
          },
          {
            "commanderId": "attention_memory_trained",
            "rank": 4,
            "eloMle": 1411.32,
            "wins": 6,
            "draws": 0,
            "losses": 12,
            "matches": 18
          }
        ]
      },
      {
        "seed": 184500006,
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
            "matches": 18
          },
          {
            "commanderId": "rules_baseline",
            "rank": 2,
            "eloMle": 1514.42,
            "wins": 9,
            "draws": 1,
            "losses": 8,
            "matches": 18
          },
          {
            "commanderId": "attention_memory_v3",
            "rank": 3,
            "eloMle": 1500.07,
            "wins": 9,
            "draws": 0,
            "losses": 9,
            "matches": 18
          },
          {
            "commanderId": "attention_memory_v2",
            "rank": 4,
            "eloMle": 1442.21,
            "wins": 7,
            "draws": 0,
            "losses": 11,
            "matches": 18
          }
        ]
      }
    ]
  },
  {
    "dropId": "D123",
    "delivery": 123,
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
    "totalMatches": 360,
    "decisiveMatches": 354,
    "drawMatches": 6,
    "totalDecisions": 12240,
    "violations": {
      "conservation": 0,
      "trueDead": 0,
      "fogLeak": 0,
      "nan": 0
    },
    "sideSwapFairness": {
      "pairedMatches": 180,
      "seat0Wins": 194,
      "seat1Wins": 160,
      "draws": 6,
      "seat0Bias": 0.0944,
      "consistentPairFlipRate": 0.3556
    },
    "reportDigest": "f11a5fef6a8109e3",
    "v3ParityDigest": "261fe2f9743dce02",
    "paramCounts": {
      "attention_memory_v3": 495,
      "attention_memory_v2": 495,
      "theater_meta_router_v1": 990,
      "rules_baseline": 0,
      "attention_memory_trained": 495
    },
    "latency": {
      "attention_memory_v3": {
        "medianMs": 0.01780450064688921,
        "p95Ms": 0.038666000589728355
      },
      "attention_memory_v2": {
        "medianMs": 0.01771100051701069,
        "p95Ms": 0.04181499965488911
      },
      "theater_meta_router_v1": {
        "medianMs": 0.025689500384032726,
        "p95Ms": 0.0671560000628233
      },
      "rules_baseline": {
        "medianMs": 0.009839500300586224,
        "p95Ms": 0.028417998924851418
      },
      "attention_memory_trained": {
        "medianMs": 0.017601000145077705,
        "p95Ms": 0.046344999223947525
      }
    },
    "h2h": {
      "theater_meta_router_v1": {
        "attention_memory_trained": {
          "wins": 25,
          "draws": 1,
          "losses": 10
        },
        "attention_memory_v2": {
          "wins": 15,
          "draws": 1,
          "losses": 20
        },
        "attention_memory_v3": {
          "wins": 15,
          "draws": 1,
          "losses": 20
        },
        "rules_baseline": {
          "wins": 18,
          "draws": 0,
          "losses": 18
        }
      },
      "attention_memory_trained": {
        "theater_meta_router_v1": {
          "wins": 10,
          "draws": 1,
          "losses": 25
        },
        "attention_memory_v2": {
          "wins": 11,
          "draws": 0,
          "losses": 25
        },
        "attention_memory_v3": {
          "wins": 13,
          "draws": 0,
          "losses": 23
        },
        "rules_baseline": {
          "wins": 14,
          "draws": 1,
          "losses": 21
        }
      },
      "attention_memory_v2": {
        "theater_meta_router_v1": {
          "wins": 20,
          "draws": 1,
          "losses": 15
        },
        "attention_memory_trained": {
          "wins": 25,
          "draws": 0,
          "losses": 11
        },
        "attention_memory_v3": {
          "wins": 17,
          "draws": 0,
          "losses": 19
        },
        "rules_baseline": {
          "wins": 20,
          "draws": 1,
          "losses": 15
        }
      },
      "attention_memory_v3": {
        "theater_meta_router_v1": {
          "wins": 20,
          "draws": 1,
          "losses": 15
        },
        "attention_memory_trained": {
          "wins": 23,
          "draws": 0,
          "losses": 13
        },
        "attention_memory_v2": {
          "wins": 19,
          "draws": 0,
          "losses": 17
        },
        "rules_baseline": {
          "wins": 21,
          "draws": 1,
          "losses": 14
        }
      },
      "rules_baseline": {
        "theater_meta_router_v1": {
          "wins": 18,
          "draws": 0,
          "losses": 18
        },
        "attention_memory_trained": {
          "wins": 21,
          "draws": 1,
          "losses": 14
        },
        "attention_memory_v2": {
          "wins": 15,
          "draws": 1,
          "losses": 20
        },
        "attention_memory_v3": {
          "wins": 14,
          "draws": 1,
          "losses": 21
        }
      }
    },
    "perTheater": [
      {
        "theater": "v3_contested_ridge",
        "matches": 120,
        "decisiveMatches": 120,
        "draws": 0,
        "seat0Wins": 98,
        "seat1Wins": 22,
        "seat0Bias": 0.6333,
        "avgTotalDeaths": 401.1,
        "wdl": {
          "theater_meta_router_v1": {
            "wins": 23,
            "draws": 0,
            "losses": 25
          },
          "attention_memory_trained": {
            "wins": 23,
            "draws": 0,
            "losses": 25
          },
          "attention_memory_v2": {
            "wins": 22,
            "draws": 0,
            "losses": 26
          },
          "attention_memory_v3": {
            "wins": 30,
            "draws": 0,
            "losses": 18
          },
          "rules_baseline": {
            "wins": 22,
            "draws": 0,
            "losses": 26
          }
        }
      },
      {
        "theater": "v3_mixed_crossing",
        "matches": 120,
        "decisiveMatches": 120,
        "draws": 0,
        "seat0Wins": 28,
        "seat1Wins": 92,
        "seat0Bias": -0.5333,
        "avgTotalDeaths": 354.9,
        "wdl": {
          "theater_meta_router_v1": {
            "wins": 28,
            "draws": 0,
            "losses": 20
          },
          "attention_memory_trained": {
            "wins": 16,
            "draws": 0,
            "losses": 32
          },
          "attention_memory_v2": {
            "wins": 28,
            "draws": 0,
            "losses": 20
          },
          "attention_memory_v3": {
            "wins": 24,
            "draws": 0,
            "losses": 24
          },
          "rules_baseline": {
            "wins": 24,
            "draws": 0,
            "losses": 24
          }
        }
      },
      {
        "theater": "v4_supply_lines",
        "matches": 120,
        "decisiveMatches": 114,
        "draws": 6,
        "seat0Wins": 68,
        "seat1Wins": 46,
        "seat0Bias": 0.1833,
        "avgTotalDeaths": 416.3,
        "wdl": {
          "theater_meta_router_v1": {
            "wins": 22,
            "draws": 3,
            "losses": 23
          },
          "attention_memory_trained": {
            "wins": 9,
            "draws": 2,
            "losses": 37
          },
          "attention_memory_v2": {
            "wins": 32,
            "draws": 2,
            "losses": 14
          },
          "attention_memory_v3": {
            "wins": 29,
            "draws": 2,
            "losses": 17
          },
          "rules_baseline": {
            "wins": 22,
            "draws": 3,
            "losses": 23
          }
        }
      }
    ],
    "perSeed": [
      {
        "seed": 191500001,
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
            "matches": 24
          },
          {
            "commanderId": "attention_memory_v3",
            "rank": 2,
            "eloMle": 1574.22,
            "wins": 15,
            "draws": 0,
            "losses": 9,
            "matches": 24
          },
          {
            "commanderId": "theater_meta_router_v1",
            "rank": 3,
            "eloMle": 1512.24,
            "wins": 12,
            "draws": 1,
            "losses": 11,
            "matches": 24
          },
          {
            "commanderId": "attention_memory_trained",
            "rank": 4,
            "eloMle": 1400.09,
            "wins": 7,
            "draws": 2,
            "losses": 15,
            "matches": 24
          },
          {
            "commanderId": "rules_baseline",
            "rank": 5,
            "eloMle": 1386.92,
            "wins": 7,
            "draws": 1,
            "losses": 16,
            "matches": 24
          }
        ]
      },
      {
        "seed": 191500002,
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
            "matches": 24
          },
          {
            "commanderId": "attention_memory_v2",
            "rank": 2,
            "eloMle": 1573.99,
            "wins": 15,
            "draws": 0,
            "losses": 9,
            "matches": 24
          },
          {
            "commanderId": "theater_meta_router_v1",
            "rank": 3,
            "eloMle": 1500,
            "wins": 12,
            "draws": 0,
            "losses": 12,
            "matches": 24
          },
          {
            "commanderId": "attention_memory_trained",
            "rank": 4,
            "eloMle": 1426.01,
            "wins": 9,
            "draws": 0,
            "losses": 15,
            "matches": 24
          },
          {
            "commanderId": "rules_baseline",
            "rank": 5,
            "eloMle": 1373.83,
            "wins": 7,
            "draws": 0,
            "losses": 17,
            "matches": 24
          }
        ]
      },
      {
        "seed": 191500003,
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
            "matches": 24
          },
          {
            "commanderId": "attention_memory_v3",
            "rank": 2,
            "eloMle": 1548.53,
            "wins": 14,
            "draws": 0,
            "losses": 10,
            "matches": 24
          },
          {
            "commanderId": "rules_baseline",
            "rank": 3,
            "eloMle": 1548.53,
            "wins": 14,
            "draws": 0,
            "losses": 10,
            "matches": 24
          },
          {
            "commanderId": "theater_meta_router_v1",
            "rank": 4,
            "eloMle": 1452.85,
            "wins": 10,
            "draws": 0,
            "losses": 14,
            "matches": 24
          },
          {
            "commanderId": "attention_memory_trained",
            "rank": 5,
            "eloMle": 1377.19,
            "wins": 7,
            "draws": 0,
            "losses": 17,
            "matches": 24
          }
        ]
      },
      {
        "seed": 191500004,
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
            "matches": 24
          },
          {
            "commanderId": "attention_memory_v3",
            "rank": 2,
            "eloMle": 1549.95,
            "wins": 14,
            "draws": 0,
            "losses": 10,
            "matches": 24
          },
          {
            "commanderId": "theater_meta_router_v1",
            "rank": 3,
            "eloMle": 1537.66,
            "wins": 13,
            "draws": 1,
            "losses": 10,
            "matches": 24
          },
          {
            "commanderId": "attention_memory_v2",
            "rank": 4,
            "eloMle": 1452.13,
            "wins": 9,
            "draws": 2,
            "losses": 13,
            "matches": 24
          },
          {
            "commanderId": "attention_memory_trained",
            "rank": 5,
            "eloMle": 1346.84,
            "wins": 6,
            "draws": 0,
            "losses": 18,
            "matches": 24
          }
        ]
      },
      {
        "seed": 191500005,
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
            "matches": 24
          },
          {
            "commanderId": "rules_baseline",
            "rank": 2,
            "eloMle": 1523.09,
            "wins": 13,
            "draws": 0,
            "losses": 11,
            "matches": 24
          },
          {
            "commanderId": "attention_memory_v2",
            "rank": 3,
            "eloMle": 1499.91,
            "wins": 12,
            "draws": 0,
            "losses": 12,
            "matches": 24
          },
          {
            "commanderId": "attention_memory_trained",
            "rank": 4,
            "eloMle": 1453.36,
            "wins": 10,
            "draws": 0,
            "losses": 14,
            "matches": 24
          },
          {
            "commanderId": "attention_memory_v3",
            "rank": 5,
            "eloMle": 1453.36,
            "wins": 10,
            "draws": 0,
            "losses": 14,
            "matches": 24
          }
        ]
      },
      {
        "seed": 191500006,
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
            "matches": 24
          },
          {
            "commanderId": "attention_memory_v3",
            "rank": 2,
            "eloMle": 1546.61,
            "wins": 13,
            "draws": 2,
            "losses": 9,
            "matches": 24
          },
          {
            "commanderId": "theater_meta_router_v1",
            "rank": 3,
            "eloMle": 1488.51,
            "wins": 11,
            "draws": 1,
            "losses": 12,
            "matches": 24
          },
          {
            "commanderId": "rules_baseline",
            "rank": 4,
            "eloMle": 1488.51,
            "wins": 11,
            "draws": 1,
            "losses": 12,
            "matches": 24
          },
          {
            "commanderId": "attention_memory_trained",
            "rank": 5,
            "eloMle": 1429.76,
            "wins": 9,
            "draws": 0,
            "losses": 15,
            "matches": 24
          }
        ]
      }
    ]
  },
  {
    "dropId": "D130",
    "delivery": 130,
    "seedsUsed": [
      198500001,
      198500002,
      198500003,
      198500004,
      198500005,
      198500006
    ],
    "commanders": [
      "theater_meta_router_v2",
      "attention_memory_v3",
      "attention_memory_v2",
      "rules_baseline",
      "theater_meta_router_v1"
    ],
    "theaters": [
      "v3_contested_ridge",
      "v3_mixed_crossing",
      "v4_supply_lines"
    ],
    "totalMatches": 360,
    "decisiveMatches": 351,
    "drawMatches": 9,
    "totalDecisions": 12240,
    "violations": {
      "conservation": 0,
      "trueDead": 0,
      "fogLeak": 0,
      "nan": 0
    },
    "sideSwapFairness": {
      "pairedMatches": 180,
      "seat0Wins": 138,
      "seat1Wins": 213,
      "draws": 9,
      "seat0Bias": -0.2083,
      "consistentPairFlipRate": 0.1611
    },
    "reportDigest": "2a98db9407c58579",
    "v3ParityDigest": "261fe2f9743dce02",
    "paramCounts": {
      "rules_baseline": 0,
      "theater_meta_router_v1": 990,
      "theater_meta_router_v2": 990,
      "attention_memory_v2": 495,
      "attention_memory_v3": 495
    },
    "latency": {
      "rules_baseline": {
        "medianMs": 0.010661999927833676,
        "p95Ms": 0.027036000043153763
      },
      "theater_meta_router_v1": {
        "medianMs": 0.028080000076442957,
        "p95Ms": 0.06254200008697808
      },
      "theater_meta_router_v2": {
        "medianMs": 0.029641499975696206,
        "p95Ms": 0.06926399981603026
      },
      "attention_memory_v2": {
        "medianMs": 0.01906700013205409,
        "p95Ms": 0.045692999847233295
      },
      "attention_memory_v3": {
        "medianMs": 0.018863500095903873,
        "p95Ms": 0.04797300021164119
      }
    },
    "h2h": {
      "theater_meta_router_v2": {
        "attention_memory_v3": {
          "wins": 18,
          "draws": 1,
          "losses": 17
        },
        "attention_memory_v2": {
          "wins": 18,
          "draws": 2,
          "losses": 16
        },
        "rules_baseline": {
          "wins": 15,
          "draws": 0,
          "losses": 21
        },
        "theater_meta_router_v1": {
          "wins": 18,
          "draws": 0,
          "losses": 18
        }
      },
      "attention_memory_v3": {
        "theater_meta_router_v2": {
          "wins": 17,
          "draws": 1,
          "losses": 18
        },
        "attention_memory_v2": {
          "wins": 18,
          "draws": 1,
          "losses": 17
        },
        "rules_baseline": {
          "wins": 13,
          "draws": 1,
          "losses": 22
        },
        "theater_meta_router_v1": {
          "wins": 16,
          "draws": 1,
          "losses": 19
        }
      },
      "attention_memory_v2": {
        "theater_meta_router_v2": {
          "wins": 16,
          "draws": 2,
          "losses": 18
        },
        "attention_memory_v3": {
          "wins": 17,
          "draws": 1,
          "losses": 18
        },
        "rules_baseline": {
          "wins": 17,
          "draws": 0,
          "losses": 19
        },
        "theater_meta_router_v1": {
          "wins": 16,
          "draws": 0,
          "losses": 20
        }
      },
      "rules_baseline": {
        "theater_meta_router_v2": {
          "wins": 21,
          "draws": 0,
          "losses": 15
        },
        "attention_memory_v3": {
          "wins": 22,
          "draws": 1,
          "losses": 13
        },
        "attention_memory_v2": {
          "wins": 19,
          "draws": 0,
          "losses": 17
        },
        "theater_meta_router_v1": {
          "wins": 19,
          "draws": 3,
          "losses": 14
        }
      },
      "theater_meta_router_v1": {
        "theater_meta_router_v2": {
          "wins": 18,
          "draws": 0,
          "losses": 18
        },
        "attention_memory_v3": {
          "wins": 19,
          "draws": 1,
          "losses": 16
        },
        "attention_memory_v2": {
          "wins": 20,
          "draws": 0,
          "losses": 16
        },
        "rules_baseline": {
          "wins": 14,
          "draws": 3,
          "losses": 19
        }
      }
    },
    "perTheater": [
      {
        "theater": "v3_contested_ridge",
        "matches": 120,
        "decisiveMatches": 119,
        "draws": 1,
        "seat0Wins": 92,
        "seat1Wins": 27,
        "seat0Bias": 0.5417,
        "avgTotalDeaths": 404.4,
        "wdl": {
          "theater_meta_router_v2": {
            "wins": 22,
            "draws": 0,
            "losses": 26
          },
          "attention_memory_v3": {
            "wins": 22,
            "draws": 0,
            "losses": 26
          },
          "attention_memory_v2": {
            "wins": 19,
            "draws": 0,
            "losses": 29
          },
          "rules_baseline": {
            "wins": 33,
            "draws": 1,
            "losses": 14
          },
          "theater_meta_router_v1": {
            "wins": 23,
            "draws": 1,
            "losses": 24
          }
        }
      },
      {
        "theater": "v3_mixed_crossing",
        "matches": 120,
        "decisiveMatches": 120,
        "draws": 0,
        "seat0Wins": 0,
        "seat1Wins": 120,
        "seat0Bias": -1,
        "avgTotalDeaths": 355.5,
        "wdl": {
          "theater_meta_router_v2": {
            "wins": 24,
            "draws": 0,
            "losses": 24
          },
          "attention_memory_v3": {
            "wins": 24,
            "draws": 0,
            "losses": 24
          },
          "attention_memory_v2": {
            "wins": 24,
            "draws": 0,
            "losses": 24
          },
          "rules_baseline": {
            "wins": 24,
            "draws": 0,
            "losses": 24
          },
          "theater_meta_router_v1": {
            "wins": 24,
            "draws": 0,
            "losses": 24
          }
        }
      },
      {
        "theater": "v4_supply_lines",
        "matches": 120,
        "decisiveMatches": 112,
        "draws": 8,
        "seat0Wins": 46,
        "seat1Wins": 66,
        "seat0Bias": -0.1667,
        "avgTotalDeaths": 415.7,
        "wdl": {
          "theater_meta_router_v2": {
            "wins": 23,
            "draws": 3,
            "losses": 22
          },
          "attention_memory_v3": {
            "wins": 18,
            "draws": 4,
            "losses": 26
          },
          "attention_memory_v2": {
            "wins": 23,
            "draws": 3,
            "losses": 22
          },
          "rules_baseline": {
            "wins": 24,
            "draws": 3,
            "losses": 21
          },
          "theater_meta_router_v1": {
            "wins": 24,
            "draws": 3,
            "losses": 21
          }
        }
      }
    ],
    "perSeed": [
      {
        "seed": 198500001,
        "matches": 60,
        "decisiveMatches": 52,
        "seat0Bias": -0.3,
        "avgTotalDeaths": 389.3,
        "winner": "theater_meta_router_v2",
        "top2": [
          "theater_meta_router_v2",
          "theater_meta_router_v1"
        ],
        "rankings": [
          {
            "commanderId": "theater_meta_router_v2",
            "rank": 1,
            "eloMle": 1534.71,
            "wins": 12,
            "draws": 3,
            "losses": 9,
            "matches": 24
          },
          {
            "commanderId": "theater_meta_router_v1",
            "rank": 2,
            "eloMle": 1534.71,
            "wins": 12,
            "draws": 3,
            "losses": 9,
            "matches": 24
          },
          {
            "commanderId": "rules_baseline",
            "rank": 3,
            "eloMle": 1511.58,
            "wins": 11,
            "draws": 3,
            "losses": 10,
            "matches": 24
          },
          {
            "commanderId": "attention_memory_v3",
            "rank": 4,
            "eloMle": 1477.01,
            "wins": 9,
            "draws": 4,
            "losses": 11,
            "matches": 24
          },
          {
            "commanderId": "attention_memory_v2",
            "rank": 5,
            "eloMle": 1441.99,
            "wins": 8,
            "draws": 3,
            "losses": 13,
            "matches": 24
          }
        ]
      },
      {
        "seed": 198500002,
        "matches": 60,
        "decisiveMatches": 60,
        "seat0Bias": 0.3,
        "avgTotalDeaths": 387.7,
        "winner": "rules_baseline",
        "top2": [
          "rules_baseline",
          "theater_meta_router_v2"
        ],
        "rankings": [
          {
            "commanderId": "rules_baseline",
            "rank": 1,
            "eloMle": 1522.85,
            "wins": 13,
            "draws": 0,
            "losses": 11,
            "matches": 24
          },
          {
            "commanderId": "theater_meta_router_v2",
            "rank": 2,
            "eloMle": 1500,
            "wins": 12,
            "draws": 0,
            "losses": 12,
            "matches": 24
          },
          {
            "commanderId": "attention_memory_v3",
            "rank": 3,
            "eloMle": 1500,
            "wins": 12,
            "draws": 0,
            "losses": 12,
            "matches": 24
          },
          {
            "commanderId": "attention_memory_v2",
            "rank": 4,
            "eloMle": 1500,
            "wins": 12,
            "draws": 0,
            "losses": 12,
            "matches": 24
          },
          {
            "commanderId": "theater_meta_router_v1",
            "rank": 5,
            "eloMle": 1477.15,
            "wins": 11,
            "draws": 0,
            "losses": 13,
            "matches": 24
          }
        ]
      },
      {
        "seed": 198500003,
        "matches": 60,
        "decisiveMatches": 59,
        "seat0Bias": -0.3833,
        "avgTotalDeaths": 393.7,
        "winner": "rules_baseline",
        "top2": [
          "rules_baseline",
          "theater_meta_router_v1"
        ],
        "rankings": [
          {
            "commanderId": "rules_baseline",
            "rank": 1,
            "eloMle": 1582.04,
            "wins": 15,
            "draws": 1,
            "losses": 8,
            "matches": 24
          },
          {
            "commanderId": "theater_meta_router_v1",
            "rank": 2,
            "eloMle": 1488.17,
            "wins": 11,
            "draws": 1,
            "losses": 12,
            "matches": 24
          },
          {
            "commanderId": "theater_meta_router_v2",
            "rank": 3,
            "eloMle": 1476.6,
            "wins": 11,
            "draws": 0,
            "losses": 13,
            "matches": 24
          },
          {
            "commanderId": "attention_memory_v3",
            "rank": 4,
            "eloMle": 1476.6,
            "wins": 11,
            "draws": 0,
            "losses": 13,
            "matches": 24
          },
          {
            "commanderId": "attention_memory_v2",
            "rank": 5,
            "eloMle": 1476.6,
            "wins": 11,
            "draws": 0,
            "losses": 13,
            "matches": 24
          }
        ]
      },
      {
        "seed": 198500004,
        "matches": 60,
        "decisiveMatches": 60,
        "seat0Bias": -0.7,
        "avgTotalDeaths": 398.7,
        "winner": "theater_meta_router_v1",
        "top2": [
          "theater_meta_router_v1",
          "rules_baseline"
        ],
        "rankings": [
          {
            "commanderId": "theater_meta_router_v1",
            "rank": 1,
            "eloMle": 1546.22,
            "wins": 14,
            "draws": 0,
            "losses": 10,
            "matches": 24
          },
          {
            "commanderId": "rules_baseline",
            "rank": 2,
            "eloMle": 1523.01,
            "wins": 13,
            "draws": 0,
            "losses": 11,
            "matches": 24
          },
          {
            "commanderId": "theater_meta_router_v2",
            "rank": 3,
            "eloMle": 1500,
            "wins": 12,
            "draws": 0,
            "losses": 12,
            "matches": 24
          },
          {
            "commanderId": "attention_memory_v2",
            "rank": 4,
            "eloMle": 1476.99,
            "wins": 11,
            "draws": 0,
            "losses": 13,
            "matches": 24
          },
          {
            "commanderId": "attention_memory_v3",
            "rank": 5,
            "eloMle": 1453.78,
            "wins": 10,
            "draws": 0,
            "losses": 14,
            "matches": 24
          }
        ]
      },
      {
        "seed": 198500005,
        "matches": 60,
        "decisiveMatches": 60,
        "seat0Bias": 0,
        "avgTotalDeaths": 387.5,
        "winner": "attention_memory_v2",
        "top2": [
          "attention_memory_v2",
          "theater_meta_router_v2"
        ],
        "rankings": [
          {
            "commanderId": "attention_memory_v2",
            "rank": 1,
            "eloMle": 1546.59,
            "wins": 14,
            "draws": 0,
            "losses": 10,
            "matches": 24
          },
          {
            "commanderId": "theater_meta_router_v2",
            "rank": 2,
            "eloMle": 1523.26,
            "wins": 13,
            "draws": 0,
            "losses": 11,
            "matches": 24
          },
          {
            "commanderId": "attention_memory_v3",
            "rank": 3,
            "eloMle": 1523.26,
            "wins": 13,
            "draws": 0,
            "losses": 11,
            "matches": 24
          },
          {
            "commanderId": "rules_baseline",
            "rank": 4,
            "eloMle": 1476.99,
            "wins": 11,
            "draws": 0,
            "losses": 13,
            "matches": 24
          },
          {
            "commanderId": "theater_meta_router_v1",
            "rank": 5,
            "eloMle": 1429.9,
            "wins": 9,
            "draws": 0,
            "losses": 15,
            "matches": 24
          }
        ]
      },
      {
        "seed": 198500006,
        "matches": 60,
        "decisiveMatches": 60,
        "seat0Bias": -0.1667,
        "avgTotalDeaths": 394.3,
        "winner": "rules_baseline",
        "top2": [
          "rules_baseline",
          "theater_meta_router_v1"
        ],
        "rankings": [
          {
            "commanderId": "rules_baseline",
            "rank": 1,
            "eloMle": 1652.23,
            "wins": 18,
            "draws": 0,
            "losses": 6,
            "matches": 24
          },
          {
            "commanderId": "theater_meta_router_v1",
            "rank": 2,
            "eloMle": 1547.31,
            "wins": 14,
            "draws": 0,
            "losses": 10,
            "matches": 24
          },
          {
            "commanderId": "attention_memory_v2",
            "rank": 3,
            "eloMle": 1449.98,
            "wins": 10,
            "draws": 0,
            "losses": 14,
            "matches": 24
          },
          {
            "commanderId": "theater_meta_router_v2",
            "rank": 4,
            "eloMle": 1425.24,
            "wins": 9,
            "draws": 0,
            "losses": 15,
            "matches": 24
          },
          {
            "commanderId": "attention_memory_v3",
            "rank": 5,
            "eloMle": 1425.24,
            "wins": 9,
            "draws": 0,
            "losses": 15,
            "matches": 24
          }
        ]
      }
    ]
  }
];
