import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { Recorder, reviewHTML } from '@battlelab/analytics';
import { BattleSimulation } from '@battlelab/simulation-core';
import { parseScenarioJson, createMission, isMissionId, validateScenario } from '@battlelab/scenario-schema';
import { fixtures } from './v3-lab/manifest.js';

const { values: v } = parseArgs({
  options: {
    mission: { type: 'string' },
    case: { type: 'string' },
    input: { type: 'string' },
    ticks: { type: 'string' },
    out: { type: 'string' },
    large: { type: 'boolean' },
  },
});
if (
  [v.mission, v.case, v.input].filter(Boolean).length !== 1 ||
  !v.out?.endsWith('.html') ||
  (v.large && !v.mission)
)
  throw Error('Choose --mission ID [--large], --case ID or --input FILENAME and --out FILE.html');
const source = v.input
  ? parseScenarioJson(readFileSync(v.input, 'utf8')).value
  : v.case
    ? fixtures().find((f) => f.id === v.case)?.scene
    : v.mission && isMissionId(v.mission)
      ? createMission(v.mission, { large: v.large })
      : undefined;
const setup = validateScenario(source);
if (!setup.value?.mission) throw Error('Expected a valid V3 scenario. ' + setup.errors.join(', '));
const max = Number(v.ticks ?? setup.value.mission.seconds * 20);
if (!Number.isSafeInteger(max) || max < 1 || max > setup.value.mission.seconds * 20)
  throw RangeError('Out of range tick limit');
const w = new BattleSimulation(setup.value, false),
  recorder = new Recorder(w);
while (w.tick < max && w.winnerArmyId === -1) {
  w.step();
  recorder.capture(w);
  if (w.tick % 1200 === 0) console.log('Seconds', w.tick / 20);
}
const data = recorder.export(w);
const html = reviewHTML(readFileSync('apps/web/src/review.html', 'utf8'), data);
writeFileSync(v.out, html, { flag: 'wx' });
console.log(
  JSON.stringify({
    tick: w.tick,
    digest: w.getStateDigest(),
    winner: w.winnerArmyId,
    reason: w.mission!.current.score.reason,
    frames: data.frames.length,
    interval: data.interval,
    events: data.events.length,
    bytes: Buffer.byteLength(html),
    path: v.out,
  }),
);
