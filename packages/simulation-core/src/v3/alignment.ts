import type { BattleSimulation } from '../BattleSimulation.js';
import { localScaleX, localScaleZ } from '../maneuver.js';
import { LifecycleState, unpackLifecycle, type FormationRuntimeState as Group } from '../types.js';
import { normalizeAngle } from '../formationMath.js';
import { heading } from './numeric.js';

/**
 * Fit one rotation to the occupied slots (the planar orthogonal Procrustes
 * problem). A stalled turn leaves the people rotated relative to the guide.
 * Bringing both partway together reduces unnecessary crossings. Translation
 * is removed from the fit, so a trailing centroid never requests a U-turn.
 *
 * One bounded pass at the start of a regroup only. Slot ownership and poses
 * are read-only. The usual angular speed and local movement limits apply.
 */
export function recoveryHeading(w: BattleSimulation, f: Group) {
  const m = f.movement;
  if (
    f.aliveCount < 8 ||
    m.trace.length ||
    m.gateSide ||
    m.breadth < 0.95 ||
    m.blend ||
    w.mission!.current.groups[f.index].crews.length
  )
    return f.facing;
  const sx = localScaleX(m),
    sz = localScaleZ(m);
  let n = 0,
    lx = 0,
    lz = 0,
    px = 0,
    pz = 0,
    real = 0,
    imag = 0,
    sl = 0,
    sp = 0;
  for (let i = f.startAgentIdx; i < f.startAgentIdx + f.initialCount; i++) {
    if (unpackLifecycle(w.identityPacked[i]) !== LifecycleState.ALIVE) continue;
    const j = w.slotIndex[i];
    const u = f.slotLocalX[j] * sx,
      v = f.slotLocalZ[j] * sz;
    const x = w.kinematicsA[4 * i] - f.anchorX,
      z = w.kinematicsA[4 * i + 1] - f.anchorZ;
    n++;
    lx += u;
    lz += v;
    px += x;
    pz += z;
    real += x * u + z * v;
    imag += x * v - z * u;
    sl += u * u + v * v;
    sp += x * x + z * z;
  }
  if (n < 8) return f.facing;
  real -= (px * lx + pz * lz) / n;
  imag -= (px * lz - pz * lx) / n;
  sl -= (lx * lx + lz * lz) / n;
  sp -= (px * px + pz * pz) / n;
  // Degenerate or scattered groups do not have a reliable heading.
  if (sl <= 0 || sp <= 0 || real * real + imag * imag < 0.25 * sl * sp) return f.facing;
  const difference = normalizeAngle(heading(imag, real) - f.facing);
  if (Math.abs(difference) < Math.PI / 36 || Math.abs(difference) > Math.PI * 0.55) return f.facing;
  return normalizeAngle(f.facing + Math.max(-Math.PI / 4, Math.min(Math.PI / 4, difference * 0.5)));
}
