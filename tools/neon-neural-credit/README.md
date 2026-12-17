# What did the first decision buy?

This diagnostic for [#104](https://github.com/edvaisman/BattleLab/pull/104) uses the frozen update-40 network and an unmodified Fair opponent. Each of 12 **development** seeds from 15100000 through 15100011 runs once per seat in each condition. All 96 games use the normal Market District roster order and reach an official result. [Each row](district.jsonl) contains all four games for one seed and seat, plus the separate deployed check.

| First review at tick 20 | Later reviews | Wins A | Wins B | Total W–D–L | Mean point margin | Accepted | Arrived | Leading |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Keep | Keep | 5 | 2 | 7–0–17 | −126.88 | 0 | 0 | 0 |
| Keep | Neural | 8 | 8 | 16–0–8 | +125.63 | 7.29 | 3.71 | 3.58 |
| Release | Keep | 9 | 8 | 17–0–7 | +155.04 | 4 | 3.17 | 3.00 |
| Release | Neural | 8 | 10 | 18–0–6 | +198.75 | 6.46 | 3.71 | 3.54 |

Each side has 12 starts. The last three columns are per-game means. Accepted counts orders that passed dispatch. For new secure or relieve orders to groups outside the objective, Arrived requires the group to maintain quorum inside it for 20 ticks. Leading adds the requirement that its side lead throughout. A group can receive more than one assignment. These counts do not allocate team points to individuals.

The network preferred a legal release in every opening. When constrained to keep at tick 20 and then given control, it sent orders at the next review, tick 120, in all 24 games. The second row therefore tests a brief delay. It cannot tell us how the policy would do with reserves permanently withheld.

- Follow-up decisions increased the average margin by 252.50 points after keeping, and by 43.71 points after releasing. The interaction (second difference) is −208.79 points, or −33.33 percentage points for win rate. The corresponding marginal effects averaged over the other factor are +177.52 points for release and +148.10 for follow-up. All contrasts use unrounded game values.
- Following a release, later decisions turned three losses into wins and two wins into losses. Seven margins declined. In seed 15100001, A went from +49 to −24 after the first different accepted order at tick 2220. On the same seed B went from −28 to +7 with its first difference at tick 2420. These are differences in whole continuations. They cannot isolate the effect of one order.
- The study uses a small, paired development sample. The selection and final benchmark in [#99](https://github.com/edvaisman/BattleLab/pull/99) are unchanged.

## Checks and reproduction

The sampler computes the actual forward pass and changes only the chosen index. All four arms matched on first recurrent state. For every seed and seat a fifth, ordinary game ran with the deployed General and no sampler. Its accepted assignments, first recurrent state and final snapshot matched the forced release with neural follow-up. The comparison removes only the offline-versus-deployed model tag from a copy of the snapshot. Each run's raw digest retains that tag.

Salt Plain had no opening release in four seed/seat checks. Both pairs of corresponding arms matched exactly on state and orders. All four 500-tick lock probes kept the selected reserve under player control.

From the repository root with the installed dependencies, run

```sh
pnpm typecheck
pnpm exec vitest run tests/neon-neural-credit.test.ts
node --import tsx tools/neon-neural-credit/run.ts
node --import tsx tools/neon-neural-credit/run.ts --jsonl | cmp - tools/neon-neural-credit/district.jsonl
node --import tsx tools/neon-neural-credit/run.ts --first-seed 15100001 --count 1 --skip-controls
```

The JSON output includes both per-seat summaries, individual margins, order differences, controls and adverse outcomes. Use `--jsonl` for just the 24 matched rows. The actor SHA-256 is `52859f59085928388e1e73e505dc60cbbea1093cf18dec0c735510d755386f90`.
