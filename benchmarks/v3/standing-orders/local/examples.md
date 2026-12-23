# A report from the center

In this [private field exercise](https://battlelab-v3-playtest.edvaisman.chatgpt.site/desk.html?field=v3_contested_ridge&side=0&start=920&seed=56001000&rival=balanced-v1), leave the trained plan in place at 0:46. Choose **Set a standing order**, keep **Any command**, **Pressure**, **Reinforce** and **60 seconds**. Check **Use local troops if help is unavailable** and choose **Compare both battles**. Select either score to watch its replay. Return to 0:46 to try waiting for a transfer instead.

## What to watch

* At 0:57 the Center Spears report pressure. Headquarters gets the report at 0:58. No matching reinforcement is available when the General decides at 1:01. The only legal local choice is Press center. It replaces Protect left. No formation changes command.
* The Right Archers still receive a cover order. Their two targets are 28.80 m apart. The replay markers match at all 39 half-second samples after the decision and before the 20-second limit. The Left Archers receive a new cover order only in the original battle. Their markers separate by up to 1.29 m in nine half-second samples before the next review.
* The first sampled difference in any formation's movement comes at 1:01.25. The casualty counts first differ at 1:06.15. The opposing army issues its first different orders at 1:31. In the changed battle, its Reserve Wardens hold with Left Spears. In the original the Right Spears brace instead. The opposing Left Archers cover different posts in the two battles. Our next different orders after those come at 1:36. The control totals first differ at 2:09.50.
* With the instruction, the opponent reaches 120 seconds of control at 3:15.30. The player loses 0–120 with 678 casualties. Without it, the player wins 120–112 at 6:36.05 with 941 casualties. The shorter battle costs 263 fewer lives. A transfer-only instruction expires without a match and produces the original ending exactly.

The score displays whole seconds. The two runs change one General decision and allow both armies to react from then on. They do not isolate either archer order, and matching markers do not prove the individual soldiers did identical things. Neither side gets the comparison while playing.

[Separate the two archer orders](archers.md). The center commander can choose either right post under both General decisions. We tested all four combinations through the end of the battle.

## Other checks

Try [the other seat against Daring](https://battlelab-v3-playtest.edvaisman.chatgpt.site/desk.html?field=v3_contested_ridge&side=1&start=920&seed=56000000&rival=daring-v1). Both Press and Protect are legal. The General already chose Protect left at 0:56. The instruction is used once, and the accepted work, final state and 120–38 victory are identical. From [the first seat](https://battlelab-v3-playtest.edvaisman.chatgpt.site/desk.html?field=v3_contested_ridge&side=0&start=920&seed=56000000&rival=daring-v1), real help is available. Both versions send Center Spears to the left at 0:51.

These three demonstrations reuse the earlier study. The [separate trial](plan.md) uses 64 fresh starts, with no demonstration counted toward the results.

## Reproduce the examples

Run from the repository root with the frozen dependencies installed. Use a new temporary directory for each independent repeat.

```sh
folder="$(mktemp -d)"
for i in 0 1 8
do
  node --import tsx tools/field-lessons/desk/local/run.ts "$folder" "$i" 64 --example
done
python3 -B tools/field-lessons/desk/local/review.py --pilot "$folder"
diff -r benchmarks/v3/standing-orders/local/examples "$folder"
python3 -B -m unittest discover -s tools/field-lessons/desk/local
```

To check the interface, build with `VITE_COMMAND_DESK=1 pnpm v3:build`. Run `node tools/field-lessons/desk/smoke.mjs` once per option with `--local`, `--agree` and `--standing` using Chromium and WebKit. These check the change, independent agreement and the ordinary transfer path. The same selection is restored after each comparison. The saved notes are a readable account of both battles.
