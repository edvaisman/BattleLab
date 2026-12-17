import {
  REPERTOIRE_BOARDS,
  REPERTOIRE_SEATS,
  REPERTOIRE_SEEDS,
  runRepertoireStudy,
} from './study.js';

const report = runRepertoireStudy(REPERTOIRE_BOARDS, REPERTOIRE_SEEDS, REPERTOIRE_SEATS);
console.log(JSON.stringify(report, null, 2));
