import {
  runTimingStudy,
  TIMING_BOARDS,
  TIMING_SEATS,
  TIMING_SEEDS,
} from './study.js';

const includeOrders = process.argv.includes('--orders');
const report = runTimingStudy(TIMING_BOARDS, TIMING_SEEDS, TIMING_SEATS);

const output = includeOrders
  ? report
  : {
      boards: report.boards,
      seeds: report.seeds,
      seats: report.seats,
      runs: report.runs,
      totals: report.totals,
      witnesses: report.witnesses,
    };

console.log(JSON.stringify(output, null, 2));
