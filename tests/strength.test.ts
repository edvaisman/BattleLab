import { describe, it, expect } from "vitest";
import {
  strengthDesign,
  strengthLabel,
  testStrength,
  strengthReport,
} from "../tools/behavior/strength.js";
import { design, seedSet } from "../tools/behavior/release.js";
describe("wall strength sensitivity", () => {
  it("holds out the new layouts and preserves all initial positions and the random stream", () => {
    const schedule = strengthDesign();
    expect(new Set(schedule.map(strengthLabel)).size).toBe(120);
    const used = new Set(design(seedSet()).map((r) => r.seed));
    expect(schedule.some((j) => used.has(j.seed))).toBe(false);
    const first = strengthDesign(1).map((j) => testStrength(j, 1));
    for (const preset of ["hilltop_siege", "siege_10k"]) {
      const rows = first.filter((r) => r.preset === preset);
      expect(new Set(rows.map((r) => r.input)).size).toBe(1);
      expect(rows.map((r) => r.opened.length)).toEqual([0, 0, 0, 0, 9]);
    }
    expect(() => strengthReport(first, 1)).toThrow(
      "Invalid strength observation",
    );
  });
  it("runs the identical game until the second opening and only then changes its width", () => {
    const plan = strengthDesign(1).filter((r) => r.preset === "hilltop_siege");
    const a = testStrength(plan[2], 1200);
    expect(a.second).not.toBeNull();
    const b = testStrength(plan[3], a.second!);
    expect(b.digestAtChange).toEqual(a.digestAtChange);
    expect(b.idsAtChange).toEqual(a.idsAtChange);
    expect(a.idsAtChange.length).toBeGreaterThanOrEqual(2);
    expect(a.opened.length).toBeLessThan(9);
    expect(b.opened).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
  }, 30000);
});
