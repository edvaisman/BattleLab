/** Preflight for both timeline restores and externally resumed missions.
 * Validate storage before touching the world. Command authority and mission
 * semantics are checked separately in resumeMission. */
import type { BattleSimulation } from './BattleSimulation.js';
import { LifecycleState, unpackLifecycle, type SimSnapshot } from './types.js';

const columns = [
  'kinematicsA',
  'kinematicsB',
  'prevPose',
  'steeringMeta',
  'identityPacked',
  'animLive',
  'hp',
  'stamina',
  'attackCooldown',
  'chargeTimer',
  'deathTimer',
  'targetId',
  'slotIndex',
  'ammo',
  'agentKills',
] as const;
const projectiles = { projPos: 3, projPrev: 3, projVel: 3, projMeta: 4, projFlags: 1 } as const;

const numbers = [
  'aliveCount',
  'routingCount',
  'engagedCount',
  'kills',
  'deaths',
  'anchorX',
  'anchorZ',
  'centroidX',
  'centroidZ',
  'facing',
  'targetFacing',
  'colsEff',
  'cohesion',
  'avgStamina',
  'morale',
  'routLockTimer',
  'flankedFactor',
  'recentKillsEma',
  'recentDeathsEma',
  'targetFormationIdx',
  'flankPhase',
  'lastCloseRanksTick',
] as const satisfies ReadonlyArray<keyof SimSnapshot['formations'][number]>;
const stances = new Set(['advance', 'hold', 'charge', 'flank_left', 'flank_right', 'skirmish', 'bombard']);
const morale = new Set(['eager', 'steady', 'shaken', 'wavering', 'routing', 'shattered']);

function check(ok: unknown, name: string): asserts ok {
  if (!ok) throw new RangeError('Invalid snapshot ' + name);
}
function checkArray(values: ArrayBufferView, expected: string, length: number, name: string) {
  // Worker and test realms may not share constructors.
  check(
    ArrayBuffer.isView(values) &&
      Object.prototype.toString.call(values) === expected &&
      'length' in values &&
      values.length === length,
    name,
  );
  if (expected === '[object Float32Array]' || expected === '[object Float64Array]') {
    const a = values as Float32Array | Float64Array;
    for (let i = 0; i < a.length; i++)
      if (!Number.isFinite(a[i])) throw new RangeError('Nonfinite snapshot ' + name);
  }
}

export function checkSnapshotShape(w: BattleSimulation, s: SimSnapshot) {
  check(s && Number.isSafeInteger(s.tick) && s.tick >= 0 && Number.isFinite(s.time) && s.time >= 0, 'clock');
  check(Number.isInteger(s.rngState) && s.rngState >= 0 && s.rngState <= 0xffffffff, 'random state');
  check(Number.isInteger(s.winnerArmyId) && s.winnerArmyId >= -1 && s.winnerArmyId <= 2, 'winner');
  check(
    Number.isInteger(s.projCount) && s.projCount >= 0 && s.projCount <= w.projFlags.length,
    'projectile count',
  );
  for (const k of columns) checkArray(s[k], Object.prototype.toString.call(w[k]), w[k].length, k);
  for (const k of Object.keys(projectiles) as (keyof typeof projectiles)[])
    checkArray(s[k], Object.prototype.toString.call(w[k]), s.projCount * projectiles[k], k);
  checkArray(s.fortHp, '[object Float64Array]', w.terrain.fortifications.length, 'fortifications');
  check(Array.isArray(s.formations) && s.formations.length === w.formations.length, 'formations');
  // The top four bits encode lifecycle. All other identity fields stay
  // fixed for this soldier for the entire match, including withdrawal.
  for (let i = 0; i < w.agentCount; i++) {
    const id = s.identityPacked[i];
    check(
      ((id ^ w.identityPacked[i]) & 0x0fffffff) === 0 && unpackLifecycle(id) <= LifecycleState.WITHDRAWN,
      'soldier identity',
    );
  }
  const keys = Object.keys(w.assumptions) as (keyof typeof w.assumptions)[];
  check(
    s.assumptions &&
      Object.keys(s.assumptions).length === keys.length &&
      keys.every(
        (k) =>
          Object.hasOwn(s.assumptions, k) &&
          (k === 'friendlyFire' ? typeof s.assumptions[k] === 'boolean' : Number.isFinite(s.assumptions[k])),
      ),
    'assumptions',
  );
  if (s.orders) {
    check(Array.isArray(s.orders) && s.orders.length === 2, 'order history');
    for (const [army, orders] of s.orders.entries()) {
      check(Array.isArray(orders), 'order list');
      for (const d of orders)
        check(
          d &&
            Number.isSafeInteger(d.tick) &&
            d.tick >= 0 &&
            d.tick <= s.tick &&
            w.formations[d.formationIndex]?.armyId === army &&
            stances.has(d.stance) &&
            typeof d.reason === 'string',
          'order history',
        );
    }
  }
  for (const [i, f] of s.formations.entries()) {
    // Restore uses Object.assign on an existing formation. Admit exactly
    // the mutable fields that captureFormations writes. Owner, roster,
    // type, equipment and all other immutable properties stay local.
    check(
      f &&
        Object.keys(f).length === numbers.length + 5 &&
        numbers.every((k) => Object.hasOwn(f, k) && Number.isFinite(f[k])) &&
        ['movement', 'isRouting', 'isShattered', 'stance', 'moraleBand'].every((k) => Object.hasOwn(f, k)) &&
        typeof f.isRouting === 'boolean' &&
        typeof f.isShattered === 'boolean' &&
        stances.has(f.stance) &&
        morale.has(f.moraleBand),
      'formation state',
    );
    check(
      Number.isInteger(f.aliveCount) &&
        f.aliveCount >= 0 &&
        f.aliveCount <= w.formations[i].initialCount &&
        Number.isInteger(f.targetFormationIdx) &&
        f.targetFormationIdx >= -1 &&
        f.targetFormationIdx < s.formations.length,
      'formation counts',
    );
    const m = f.movement;
    check(
      m &&
        Array.isArray(m.trace) &&
        m.trace.every(Number.isFinite) &&
        typeof m.phase === 'string' &&
        (m.blend === undefined || Number.isFinite(m.blend)),
      'formation path',
    );
    for (const key of Object.keys(w.formations[i].movement) as (keyof typeof m)[]) {
      if (key !== 'trace' && key !== 'phase' && key !== 'blend')
        check(Number.isFinite(m[key]), 'formation movement');
    }
  }
  if (w.mission) {
    check(s.mission && s.missionFlags, 'mission state');
    checkArray(s.missionFlags, '[object Uint8Array]', w.agentCount, 'mission flags');
    const groups = s.mission.groups;
    check(Array.isArray(groups) && groups.length === w.formations.length, 'mission groups');
    for (const g of groups) {
      check(Array.isArray(g?.crews), 'mission crews');
      for (const c of g.crews)
        check(
          c && Number.isInteger(c.passenger) && c.passenger >= -1 && c.passenger < w.agentCount,
          'passenger',
        );
    }
  } else check(!s.mission && !s.missionFlags, 'unexpected mission');
  check(
    !!s.v4Movement === !!w.v4Movement?.config.enabled &&
      (!s.v4Movement || s.v4Movement.config?.enabled === true),
    'traffic state',
  );
  check(!!s.convoy === !!w.convoy, 'convoy state');
}
