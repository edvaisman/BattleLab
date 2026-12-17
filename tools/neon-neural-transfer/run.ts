import fs from 'node:fs';
import { loadGame } from '../../apps/web/src/battleSetup.js';
import {
  assertDevelopmentSeed,
  generalsForSeat,
  reverseTeamBlocks,
  runControl,
  runTransferStudy,
  traceDivergence,
  type MatchupKind,
} from './control.js';

const args = process.argv.slice(2);

if (args[0] === '--trace') {
  const id = args[1] ?? 'neon_reed_crossing';
  const seed = Number(args[2] ?? '15000000');
  const matchup = (args[3] ?? 'fair-vs-fair') as MatchupKind;
  const side = Number(args[4] ?? '0') as 0 | 1;
  assertDevelopmentSeed(seed);
  const game = loadGame(id);
  if (!game) throw new Error(`Unknown game: ${id}`);
  game.seed = seed;
  const trace = traceDivergence(game, reverseTeamBlocks(game), generalsForSeat(matchup, side), {
    id,
    seed,
    matchup,
    side,
  });
  console.log(JSON.stringify(trace, null, 2));
} else if (args[0] === '--study') {
  let maps = ['neon_reed_crossing', 'neon_valley_seals'];
  let count = 12;
  let startSeed = 15_000_000;
  let outPath: string | null = null;
  for (let i = 1; i < args.length; i++) {
    if (args[i] === '--maps' && args[i + 1]) maps = args[++i].split(',');
    else if (args[i] === '--seeds' && args[i + 1]) count = Number(args[++i]);
    else if (args[i] === '--start' && args[i + 1]) startSeed = Number(args[++i]);
    else if (args[i] === '--out' && args[i + 1]) outPath = args[++i];
  }
  const report = runTransferStudy({ maps, count, startSeed });
  const json = JSON.stringify(report, null, 2);
  if (outPath) {
    fs.writeFileSync(outPath, json + '\n');
    console.log(
      JSON.stringify(
        { outPath, weights: report.weights, summary: report.summary, controls: report.controls },
        null,
        2,
      ),
    );
  } else {
    console.log(json);
  }
} else {
  const [id = 'neon_reed_crossing', seed = '15000000', matchup = 'neural-vs-fair'] = args;
  console.log(JSON.stringify(runControl(id, Number(seed), matchup as MatchupKind), null, 2));
}
