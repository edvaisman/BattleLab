import { describe, expect, it } from 'vitest';
import { boards, newGame } from '../apps/web/src/battleSetup.js';
import { RULES_REVISION, serializeScenario, parseScenarioJson } from '@battlelab/scenario-schema';
import { storageKey, recoverySlot } from '../apps/web/src/storageKey.js';

describe('parallel review builds', () => {
  it('preserves every ordinary recovery key and gives the command trial a different slot', () => {
    const all = new Set<string>();
    for (let n = 4; n <= RULES_REVISION; n++) {
      const regular = n === 4 ? 'latest' : n === 5 ? 'current-v3' : 'current-v3-r' + n;
      expect(recoverySlot(n, false)).toBe(regular);
      all.add(regular);
      all.add(recoverySlot(n, true));
    }
    expect(all.size).toBe((RULES_REVISION - 3) * 2);
  });

  it('changes just the two requested controllers and preserves ordinary setup defaults', () => {
    const board = boards.find((b) => b.id === 'v3_district')!;
    const game = () => newGame(board, ['default', 'default'], 'authored');
    const baseline = game();
    const trial = newGame(board, ['default', 'default'], 'authored', ['neural-v2', 'command-rules']);
    expect(trial.mission?.generals).toEqual(['neural-v2', 'command-rules']);
    expect(parseScenarioJson(serializeScenario(trial)).value).toEqual(trial);
    trial.mission!.generals = baseline.mission!.generals;
    expect(trial).toEqual(baseline);
    expect(game().mission?.generals).toEqual(['fair', 'fair']);
  });

  it('keeps archived branches, templates, orders and setup recipes separate', () => {
    const main = [
      'battlelab:setup-shelf:v1',
      'battlelab:last-branch',
      'battlelab:continuity:portable',
      'battlelab.library.v1',
    ];
    const saves = new Map(main.map((name) => [name, 'existing']));
    for (const key of main) {
      expect(storageKey(key, false)).toBe(key);
      expect(saves.get(storageKey(key, true))).toBeUndefined();
      saves.set(storageKey(key, true), 'test');
    }
    expect(saves.size).toBe(2 * main.length);
    expect(main.every((k) => saves.get(k) === 'existing' && saves.get(storageKey(k, true)) === 'test')).toBe(
      true,
    );
  });
});
