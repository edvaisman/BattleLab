# Team 10 Failure Cases & Diagnostic Notes

- Total wall-clock runtime: **128.22s**
- Promoted generation: **Gen 2** (dev win rate vs frozen rival: `0.4167`, margin: `-0.2546`)
- Sealed evaluation failures across 4 variants (48 games): **18**

## Rejected / Losing Dev Evaluation Games (sample)

| Game | Map | Seed | Side | Winner | Reason | End Tick | Score Margin |
|---|---|---|---|---|---|---:|---:|
| `gen1_dev_eval_s0_m1_g0` | `neon_salt_plain_standard` | `102401000` | 0 | 1 | `alone` | 1937 | -1.558 |
| `gen1_dev_eval_s0_m1_g1` | `neon_salt_plain_standard` | `102401010` | 0 | 1 | `alone` | 1614 | -1.445 |
| `gen1_dev_eval_s0_m2_g1` | `neon_long_orchard_wooded` | `102402010` | 0 | 1 | `alone` | 2053 | -1.588 |
| `gen1_dev_eval_s1_m0_g1` | `neon_four_bells_standard` | `102400011` | 1 | 0 | `alone` | 2304 | -1.438 |
| `gen3_dev_eval_s0_m1_g0` | `neon_salt_plain_standard` | `102401000` | 0 | 1 | `alone` | 1937 | -1.558 |
| `gen3_dev_eval_s0_m1_g1` | `neon_salt_plain_standard` | `102401010` | 0 | 1 | `alone` | 1614 | -1.445 |
| `gen3_dev_eval_s0_m2_g1` | `neon_long_orchard_wooded` | `102402010` | 0 | 1 | `alone` | 2053 | -1.588 |
| `gen3_dev_eval_s1_m0_g1` | `neon_four_bells_standard` | `102400011` | 1 | 0 | `alone` | 2304 | -1.438 |

## Sealed Evaluation Losses (sample across 4 variants)

| Variant | Game | Map | Seed | Side | Winner | Reason | End Tick | Score Margin |
|---|---|---|---|---|---|---|---:|---:|
| `general_only` | `sealed_general_only_s0_m1_g1` | `neon_salt_plain_standard` | `102851010` | 0 | 1 | `alone` | 1892 | -1.623 |
| `general_only` | `sealed_general_only_s0_m2_g0` | `neon_long_orchard_wooded` | `102852000` | 0 | 1 | `alone` | 2253 | -1.221 |
| `general_only` | `sealed_general_only_s0_m2_g1` | `neon_long_orchard_wooded` | `102852010` | 0 | 1 | `alone` | 1902 | -1.551 |
| `general_only` | `sealed_general_only_s1_m2_g0` | `neon_long_orchard_wooded` | `102852001` | 1 | 0 | `alone` | 1581 | -1.464 |
| `commander_only` | `sealed_commander_only_s0_m1_g1` | `neon_salt_plain_standard` | `102851010` | 0 | 1 | `alone` | 1892 | -1.623 |
| `commander_only` | `sealed_commander_only_s0_m2_g0` | `neon_long_orchard_wooded` | `102852000` | 0 | 1 | `alone` | 2253 | -1.221 |
| `commander_only` | `sealed_commander_only_s0_m2_g1` | `neon_long_orchard_wooded` | `102852010` | 0 | 1 | `alone` | 1902 | -1.551 |
| `commander_only` | `sealed_commander_only_s1_m1_g1` | `neon_salt_plain_standard` | `102851011` | 1 | 0 | `alone` | 1843 | -1.093 |
| `commander_only` | `sealed_commander_only_s1_m2_g0` | `neon_long_orchard_wooded` | `102852001` | 1 | 0 | `alone` | 1581 | -1.464 |
| `paired` | `sealed_paired_s0_m0_g0` | `neon_four_bells_standard` | `102850000` | 0 | 1 | `control-target` | 5993 | -1.228 |
| `paired` | `sealed_paired_s0_m1_g1` | `neon_salt_plain_standard` | `102851010` | 0 | 1 | `alone` | 1892 | -1.623 |
| `paired` | `sealed_paired_s0_m2_g0` | `neon_long_orchard_wooded` | `102852000` | 0 | 1 | `alone` | 2253 | -1.221 |
| `paired` | `sealed_paired_s0_m2_g1` | `neon_long_orchard_wooded` | `102852010` | 0 | 1 | `alone` | 1902 | -1.551 |
| `paired` | `sealed_paired_s1_m1_g1` | `neon_salt_plain_standard` | `102851011` | 1 | 0 | `alone` | 1843 | -1.093 |
| `paired` | `sealed_paired_s1_m2_g0` | `neon_long_orchard_wooded` | `102852001` | 1 | 0 | `alone` | 1581 | -1.464 |
| `no_memory` | `sealed_no_memory_s0_m1_g1` | `neon_salt_plain_standard` | `102851010` | 0 | 1 | `alone` | 1892 | -1.623 |
