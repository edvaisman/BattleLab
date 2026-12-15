import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { studyHash } from "./source.js";
import {
  strengthDesign,
  strengthLabel,
  strengthReport,
  strengthSeries,
  testStrength,
  type StrengthRow,
} from "./strength.js";

const { values } = parseArgs({
  options: { dir: { type: "string", default: "test-results/strength" } },
});
mkdirSync(values.dir, { recursive: true });
const file = join(values.dir, "strength.ndjson");
const header = JSON.stringify({
  series: strengthSeries,
  hash: studyHash(),
  node: process.version,
});
const plan = strengthDesign();
const rows: StrengthRow[] = [];
if (existsSync(file)) {
  const [meta, ...lines] = readFileSync(file, "utf8").trimEnd().split("\n");
  if (meta !== header)
    throw Error("Resume requires identical code and environment");
  for (const line of lines) {
    const row: StrengthRow = JSON.parse(line);
    if (
      !plan[rows.length] ||
      strengthLabel(row) !== strengthLabel(plan[rows.length])
    )
      throw Error("Incorrect order of strength observations");
    rows.push(row);
  }
} else appendFileSync(file, header + "\n", { flag: "wx" });
for (const job of plan.slice(rows.length)) {
  const row = testStrength(job);
  appendFileSync(file, JSON.stringify(row) + "\n");
  rows.push(row);
  console.log(
    rows.length,
    plan.length,
    strengthLabel(row),
    row.first,
    row.second,
    row.winner,
    row.ticks,
    row.digest,
  );
}
console.log("Verified", strengthReport(rows).length, "presets");
