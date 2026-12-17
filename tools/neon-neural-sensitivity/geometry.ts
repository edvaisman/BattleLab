/** On District 15500001, compare actual movement before the first observed
 * sight discrepancy. Match people by formation ID and within-group ordinal.
 * This diagnostic never writes to either world's arrays. */
import assert from 'node:assert/strict';
import { BattleSimulation } from '@battlelab/simulation-core';
import { loadGame } from '../../apps/web/src/battleSetup.js';
import { reverseTeamBlocks } from '../neon-neural-transfer/control.js';

function contact(w: BattleSimulation, index: number) {
  const p = w.prevPose;
  const k = index * 4;
  let nearest = -1,
    distance = Infinity;
  for (let j = 0; j < w.agentCount; j++) {
    if (j === index || w.grid.agentCell[j] < 0) continue;
    const d = Math.hypot(p[j * 4] - p[k], p[j * 4 + 1] - p[k + 1]);
    if (d < distance) {
      distance = d;
      nearest = j;
    }
  }
  const other = w.formations.find(
    (g) => nearest >= g.startAgentIdx && nearest < g.startAgentIdx + g.initialCount,
  )!;
  const degrees = ((index * 2654435761) >>> 0) % 360;
  return {
    index,
    nearest,
    other: other.id,
    ordinal: nearest - other.startAgentIdx,
    distance,
    degrees,
    previous: [...p.slice(k, k + 2)],
    position: [...w.kinematicsA.slice(k, k + 2)],
  };
}

export function firstMovementDifference(seat: 0 | 1, duplicate = false) {
  const setup = loadGame('v3_district')!;
  setup.seed = 15_500_001;
  setup.mission!.generals = ['fair', 'fair'];
  setup.mission!.generals[seat] = 'neural-v1';
  const a = new BattleSimulation(structuredClone(setup), false);
  const b = new BattleSimulation(duplicate ? structuredClone(setup) : reverseTeamBlocks(setup), false);
  const rows = a.formations.map((f) => {
    const r = b.formations.find((g) => f.id === g.id)!;
    assert.equal(f.armyId, r.armyId);
    assert.equal(f.initialCount, r.initialCount);
    return { f, r };
  });
  for (let tick = 0; tick <= 682; tick++) {
    if (tick) {
      a.step();
      b.step();
    }
    assert.equal(a.tick, tick);
    assert.equal(b.tick, tick);
    assert.equal(a.rng.getState(), b.rng.getState());
    for (const { f, r } of rows) {
      for (let offset = 0; offset < f.initialCount; offset++) {
        const i = f.startAgentIdx + offset,
          j = r.startAgentIdx + offset;
        assert.equal(a.hp[i], b.hp[j]);
        assert.equal(a.stamina[i], b.stamina[j]);
        for (let q = 0; q < 4; q++) {
          const k = 4 * i + q,
            l = 4 * j + q;
          assert.equal(a.steeringMeta[k], b.steeringMeta[l]);
          if (a.kinematicsA[k] !== b.kinematicsA[l]) {
            const normal = contact(a, i),
              reversed = contact(b, j);
            const displacement = normal.position.map((value, axis) => value - reversed.position[axis]);
            // Prediction for this stationary member with no obstacle correction
            // and unsaturated separation. The two final coordinates are float32.
            const predicted = [Math.cos, Math.sin].map(
              (trig) =>
                0.15 *
                0.25 *
                (trig((normal.degrees * Math.PI) / 180) - trig((reversed.degrees * Math.PI) / 180)),
            );
            return { seat, tick, id: f.id, offset, normal, reversed, displacement, predicted };
          }
          assert.equal(a.kinematicsB[k], b.kinematicsB[l]);
        }
      }
    }
  }
  return null;
}
