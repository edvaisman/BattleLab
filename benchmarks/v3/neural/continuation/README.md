# Where did play first change after the common opening?

The two games of a pair share the same roster and seed. Both sides release reserves at tick 20. In one game A keeps Neural and B changes to the ordinary Fair General. In the other game A takes Fair and B keeps Neural. Both players use the same reports-only vision. No person moves to the other team.

The [full comparison](../README.md#what-if-fair-takes-over-after-the-same-opening) covers 200 pairs. To show both directions of the result, take the first seed on each map where Fair wins from both seats and the first where Neural wins from both. These four pairs were chosen by outcome. They illustrate differences in play and cannot estimate how often a given order helps.

| Game | Seed | Won both | First different order | First different motion | First different public points | Final A–B with Neural on A | Final A–B with Neural on B |
| --- | ---: | --- | ---: | --- | ---: | ---: | ---: |
| Market District | 23000006 | Fair | 4320 | 4320 · `side1_12` | 5028 | 445–480 | 480–450 |
| Market District | 23000029 | Neural | 2720 | 2720 · `side0_15` | 3087 | 480–382 | 476–480 |
| Long Orchard, wooded | 23000002 | Fair | 420 | 420 · `m_2` | 442 | 27–27 | 37–6 |
| Long Orchard, wooded | 23000001 | Neural | 420 | 420 · `v_2` | 463 | 51–30 | 5–31 |

- **District 23000006** reached 232–285 before the first different order. When Fair played B, it dispatched `side1_12` to square A. With Neural on B the group stayed on its existing assignment. A kept its plan in both games. The first difference in public points appeared 708 ticks later.
- **District 23000029** illustrates the opposite outcome. At 90–70, Fair sent `side1_4` toward square C in one game and `side0_15` to square B in the other. Neural kept its current plan in both games. Neural eventually won from both seats, including a 476–480 finish on B.
- **Wooded 23000002** reached a 27–27 finish with Neural on A. The engine awarded B the win as the sole remaining side. A tie in points is not enough to classify a draw.
- **Wooded 23000001** had different recipients on both sides at tick 420. The first public point difference followed 43 ticks later.

The first differing order is a timing observation. The two policies can issue further commands after that point. A single change here cannot explain the entire result by itself.

## Reproduce the trace

```sh
node --import tsx benchmarks/v3/neural/continuation/review.mjs > /tmp/neural-continuation.json
cmp /tmp/neural-continuation.json benchmarks/v3/neural/continuation/review.json
```

The [reader](review.mjs) runs both worlds in parallel, compares accepted order histories at each review, and checks the motion buffer and public whole points every tick until they first differ. The first reported member is the first change in storage order. Motion covers position and velocity. The script checks the opening digest, all accepted orders on each side, final digest, score, finish tick, reason and official winner in all eight games against [the original rows](pairs.jsonl).

[Review data](review.json) includes both teams' choices when commands first differ and every subsequent review with an accepted order. Each accepted assignment records the group ID, task, post, target X and Z and partner ID. The `left` and `right` scores show the games with Neural on A and on B respectively.
