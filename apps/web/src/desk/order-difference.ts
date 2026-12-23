/** Pure comparison for both the replay display and the Worker. */
import type { Work } from './comparison.js';

export type Change = { before: Work[]; after: Work[] };
export function sameOrder(x: Work, y: Work) {
  return (
    x.unit === y.unit &&
    x.slot === y.slot &&
    x.task === y.task &&
    x.method === y.method &&
    x.partner === y.partner &&
    x.x === y.x &&
    x.z === y.z
  );
}
export function differences(before: Work[], after: Work[]): Change {
  const changed = (a: Work[], b: Work[]) => a.filter((x) => !b.some((y) => sameOrder(x, y)));
  return { before: changed(before, after), after: changed(after, before) };
}
export const changed = (d: Change) => d.before.length + d.after.length > 0;
