# Replay the frozen command trial

The [six examples](https://battlelab-v3-playtest.edvaisman.chatgpt.site/command-replays.html) use regular play on separate demonstration seeds. Choose an order, follow a formation and inspect the other members of its command. The map reads one-second samples of individual positions with an extra frame at the finish. The game behind **Play this battle** starts at the beginning. **Copy game** exposes the scenario as selected text if clipboard access fails. Paste it under Mission → Save → Paste JSON. These games use the [optional command trial](https://battlelab-v3-playtest.edvaisman.chatgpt.site/command.html?setup). The five-profile game has a separate save and different field rules.

The first example shows a late change in command. Lumen 7 reported pressure at tick 2580. The report arrived at 2600. At 2620 the General moved Lumen 1 from Square B to Square D. The new commander ordered a push. The team moved, but the destination was 179.5 m away. Its closest approach before the finish was 80.2 m. An accepted order, a new commander or a moving team alone does not show that help arrived.

## Rebuild the examples

From the repository root on the command trial branch, use an empty directory and Node 24 with this workspace installed. The recording command refuses to overwrite an existing file.

```sh
out=/tmp/battlelab-command-demo
mkdir -p "$out/maps"
node --import tsx tools/command-chain/record.ts --game v3_district --seed 17480000 --out "$out/maps/live-district.json"
node --import tsx tools/command-chain/record.ts --game v3_district --seed 17480000 --rules --out "$out/maps/rules-district.json"
for game in peer challenge mixed
do
  node --import tsx tools/command-chain/record.ts --game "$game" --out "$out/maps/live-$game.json"
done
node --import tsx tools/command-chain/record.ts --game peer --rules --out "$out/maps/rules-peer.json"
node --import tsx tools/command-chain/review/launch.ts "$out"
python3 -B tools/command-chain/review/assemble.py "$out" "$out/replays.html" --replays-only
node tools/command-chain/review/test.mjs "$out/replays.html"
```

The launch check creates each link using the shell’s own serializer, reads it back and requires the same setup, controllers, seed, final tick, winner and full world digest. The browser check uses Chromium and WebKit at 320, 390, 768 and 1280 pixels. It exercises time controls, the unit picker, every example, the copy fallback and a file download. Set `V3_CAPTURES` for screenshots. `CHROMIUM_PATH` and `WEBKIT_PATH` override Playwright’s installed executables. Mobile sizes do not cover physical phones, tablets or embedded launches.

The separate scorecard takes the full matching evaluation and control files. `report.py` checks the selection, weights, trial rows, event totals, replay digests and training ledger before including any results. The map-only page needs none of the tournament files.
