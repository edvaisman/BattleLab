# Command challenge

Choose **Try the command challenge** in the private battle setup or open `challenge.html`. Tap a friendly symbol or use Inspect. Read the latest report, choose an order and compare the two complete endings. Use **Next move** and **Enemy orders** to jump to the first subsequent reviews where each army accepted different work. Open the orders panel and tap a formation to follow it. You can switch recordings at the same time, or compare both finishes. The round summary remembers first answers until reset or reload.

Six links start the original battle in the regular browser game. These links start at deployment. No recording can issue an order in a live game. The experimental late switch runs only in the recorder. Nothing here changes the live policies, grants extra vision, sends data to a model service or saves player history.

## How to read the evidence

Each pair changes a single legal choice. A General's directive goes through the field commanders. They select the actual assignments. A commander's choice can issue several orders or leave units alone. Even an accepted order can be delayed, interrupted or overtaken by events. Jump buttons compare assignments including goals, methods and partners. A later difference is an effect of the changed history, without proving what an opponent intended.

| Anchor | Field and viewpoint | Time | Decision |
| --- | --- | --- | --- |
| #flank | Ridge, Indigo vs Daring, 51300001 | 0:46 | Protect or press on the right |
| #ridge | Ridge, Indigo vs Daring, 9410000 | 0:36 | Choose the left commander's line |
| #valley46 | Valley, Vermilion vs Disciplined, 51300002 | 0:46 | Balance speed and losses |
| #return | Ridge, Indigo vs Daring, 9410001 | 0:21 | Screen alone or add spears |
| #turn | Ridge, Vermilion vs trained pair, 19380000 | 3:01 | Switch a rule-based General from left to center |
| #steppe | Steppe, Vermilion vs Daring, 51300004 | 0:46 | Close a gap on the clock |
| #gap | Ridge, Vermilion vs Balanced, 51300000 | 0:46 | Reconsider a right-wing attack |

Gemini Neon's search and maneuver teams supplied the discoveries behind the four 46-second comparisons and the experimental late switch. Astra replayed the search openings on the player's actual `profiles-v8` menus, isolated the late directive and built the challenge. The two earlier commander comparisons reuse [verified field recordings](../README.md). These handpicked cases cannot estimate the strength of a policy. No search can read a full simulation in the player.

* On Ridge 51300001, Right Outriders saw contact at 43.85 s. Headquarters received it at 45 s. At 46 s protection sent Right Spears to brace. Pressing sent Reserve Wardens on a sweep with those spears. At 81 s the opposing assignments first differed. Facing protection, Daring used Left Archers and Reserve Spears. Facing the attack, Daring ordered Right Outriders to screen. The attack won at the time limit by 5.05 control seconds, with 14 more deaths. On Ridge 51300000 the advance instead cost 84 lives and a win.
* At 181 s on Ridge 19380000 the single switch directs the center commander's Right Archers forward. It wins 2400–360 control ticks instead of losing 148–2400. This is a replay of a simplified Team 7 procedure. A clock alone reproduced the original plan in the companion trial. There is no evidence here of recognizing or fooling a particular opponent.

## Verification and packaging

Use an empty scratch directory. The first recorder also supplies the original comparison page. Source-controlled inputs generate the compressed recordings. Keep generated files out of Git.

```sh
mkdir -p /tmp/battlelab-round/lessons /tmp/battlelab-round/decisions
node --import tsx tools/field-lessons/record.ts /tmp/battlelab-round/lessons
node --import tsx tools/field-lessons/decision/capture.ts /tmp/battlelab-round/decisions
node --import tsx tools/field-lessons/decision/late.ts /tmp/battlelab-round/decisions
VITE_COMMAND_REPORT=1 VITE_DECISIONS=1 VITE_BUILD_REVISION=$(git rev-parse --short HEAD) pnpm v3:build
node tools/field-lessons/stage.mjs /tmp/battlelab-round/lessons
node tools/field-lessons/decision/stage.mjs /tmp/battlelab-round/decisions
pnpm exec vitest run tests/v3-field-decision.test.ts
node tools/field-lessons/decision/smoke.mjs --webkit
```

For the owner release also include `VITE_ARCHER_REPORT=1` and retain prior viewers. Use the matching browser executables for Playwright. To inspect a subset, pass `--widths=390,320`, `--safari` for WebKit only, or `--quick` for the first decision.

1. The briefing comes from the side's legal request at decision time. It contains public terrain, scores, the friendly roster, membership, menu and at most one delivered contact under six seconds old. A displaced marker has a leader line to its actual location. It does not show current opposing troops. The viewer requests the answer text and both recordings only after a choice. This is a learning exercise. Someone with site access can inspect the static assets directly.
2. Compare the pre-choice state, menu, opponent, membership and accepted work. Verify full terminal hashes. For the six ordinary links compare the launch configuration, orders, sampled positions, score frames and terminal state using the normal controllers. The offline experiment puts one controller identifier on both armies. Verify that tag on a detached copy before comparing. Keep the original in-game digest.
3. Inflate all fourteen recordings. Compare prior frames, verify both jobs exist, reconcile every living person, withdrawal and death at each sample and check each ending against the pinned run. Playback samples at intervals of up to one second with positions rounded to half a meter. Control totals come from exact simulation ticks at 20 Hz. The display never infers a win from an unfinished recording.
4. Exercise both answers, formation inspection, score rows, replay switching and scrubbing, accepted-order links, first-choice recap, navigation, restart, phone layouts and the six worker launches in local browsers. A phone-sized viewport is an emulation check.
