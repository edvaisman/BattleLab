import type { FormationPlacement as Placement, UnitTypeId } from './types.js';
import type { Opponent } from './missions.js';

type Entry = Pick<Placement, 'unitType' | 'count'> &
  Partial<Pick<Placement, 'shape' | 'drill' | 'duty' | 'platforms' | 'rider'>>;

/** The small challenge uses integer shares of the same game roles. A full
 * row has eight groups, 1,000 people and all its own seats. Larger games
 * append intact rows without moving existing groups or changing the first
 * forty. The exercise makes no assertion about historical establishments. */
export function challengeRows(style: Exclude<Opponent, 'peer'>, count: number) {
  const result: Entry[] = [];
  for (let row = 0; row < count; row += 1000) {
    const n = Math.min(1000, count - row);
    function put(type: UnitTypeId, size: number, howMany: number, extra: Partial<Entry> = {}) {
      for (let i = 0; i < howMany; i++) {
        const people = Math.floor(((i + 1) * size) / howMany) - Math.floor((i * size) / howMany);
        const duty = row > 0 && result.length % 8 === 7 ? 'reserve' : 'line';
        result.push({ unitType: type, count: people, duty, ...extra });
      }
    }
    if (style === 'classical') {
      put('spear_phalanx', n, Math.max(2, Math.ceil(n / 125)), { shape: 'phalanx', drill: 'close' });
    } else if (style === 'mounted') {
      const wardens = Math.round(0.3 * n);
      put('cavalry', n - wardens, Math.max(1, Math.ceil(n * 0.006)), { rider: 'outrider' });
      put('cavalry', wardens, Math.ceil(n / 500), { rider: 'warden', shape: 'column' });
    } else if (style === 'medieval') {
      put('heavy_infantry', (n * 2) / 5, Math.ceil(n * 0.003));
      put('archers', (n * 2) / 5, Math.ceil(n * 0.003));
      put('cavalry', n / 5, Math.ceil(n / 500), { rider: 'warden', shape: 'column' });
    } else if (style === 'line') {
      const platforms = Math.max(1, Math.round(n / 400));
      const mobile = Math.round(n * 0.15),
        relay = Math.round(n * 0.21);
      put('han_archers', platforms * 4, 1, { platforms, duty: 'relief' });
      put('sword_cohort', n - platforms * 4 - mobile - relay, Math.ceil(n / 250), { drill: 'variable' });
      put('archers', relay, Math.ceil(n / 500));
      put('cavalry', mobile, 1, { rider: 'warden', shape: 'column' });
    } else {
      put('modern_light_infantry', n, Math.max(2, Math.ceil(n / 125)), { drill: 'pairs', shape: 'column' });
      const start = (row / 1000) * 8;
      const parts = result.length - start;
      const carts = Math.round(n * 0.03);
      for (let i = 0; i < parts; i++) {
        const capacity = Math.floor(((i + 1) * carts) / parts) - Math.floor((i * carts) / parts);
        if (capacity) result[start + i].platforms = capacity;
      }
    }
  }
  return result;
}
