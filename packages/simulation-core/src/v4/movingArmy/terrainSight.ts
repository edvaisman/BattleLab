import type {
  SightCheckResult,
  TerrainEffectSample,
  TerrainFeatureKind,
  TerrainZone,
  UnitKind,
} from './types.js';

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function insideZone(x: number, z: number, zone: TerrainZone, tick: number): boolean {
  if (zone.activeFromTick !== undefined && tick < zone.activeFromTick) return false;
  return (
    Math.abs(x - zone.x) <= zone.radiusX &&
    Math.abs(z - zone.z) <= zone.radiusZ
  );
}

/**
 * Sample woodland, mud, gradient, constriction, and road-cut effects at (x, z)
 * for both MOTION (speed, fatigue, straggler risk) and SIGHT (range attenuation).
 */
export function sampleTerrainEffects(
  x: number,
  z: number,
  dirX: number,
  dirZ: number,
  kind: UnitKind,
  zones: readonly TerrainZone[],
  tick: number,
): TerrainEffectSample {
  let speedMultiplier = 1.0;
  let fatigueMultiplier = 1.0;
  let sightRangeMultiplier = 1.0;
  let stragglerRisk = 0.0;
  let inWoodland = false;
  let inMud = false;
  let inGradient = false;
  let inConstriction = false;
  let isBlocked = false;
  let slope = 0;
  let cover = 0;
  let mudDepth = 0;
  let constrictionWidth: number | null = null;
  let surfaceTag: TerrainFeatureKind = 'road' as TerrainFeatureKind;

  const isMounted = kind === 'cavalry' || kind === 'scout';
  const isWagon = kind === 'wagon';

  for (const zone of zones) {
    if (!insideZone(x, z, zone, tick)) continue;
    const inten = clamp(zone.intensity, 0, 1);

    if (zone.kind === 'road_cut' && zone.blocked !== false) {
      isBlocked = true;
      speedMultiplier = 0;
      surfaceTag = 'water';
      continue;
    }

    if (zone.kind === 'woodland') {
      inWoodland = true;
      cover = Math.max(cover, inten);
      const speedPenalty = isWagon ? 0.52 : isMounted ? 0.44 : 0.24;
      speedMultiplier *= Math.max(0.32, 1 - inten * speedPenalty);
      fatigueMultiplier *= 1 + inten * (isWagon ? 0.35 : 0.22);
      // Canopy attenuates sightlines directly.
      sightRangeMultiplier *= Math.max(0.28, 1 - inten * 0.65);
      stragglerRisk += inten * (isMounted ? 0.22 : 0.14);
      if (surfaceTag === 'road' || surfaceTag === 'grass') surfaceTag = 'woodland';
    } else if (zone.kind === 'mud') {
      inMud = true;
      mudDepth = Math.max(mudDepth, inten);
      const speedPenalty = isWagon ? 0.68 : isMounted ? 0.5 : 0.38;
      speedMultiplier *= Math.max(0.22, 1 - inten * speedPenalty);
      fatigueMultiplier *= 1 + inten * (isWagon ? 0.85 : isMounted ? 0.6 : 0.52);
      // Mist / churned footing gives mild sight drop at heavy mud.
      sightRangeMultiplier *= Math.max(0.75, 1 - inten * 0.15);
      stragglerRisk += inten * (isWagon ? 0.45 : isMounted ? 0.3 : 0.36);
      if (surfaceTag === 'road' || surfaceTag === 'grass') surfaceTag = 'mud';
    } else if (zone.kind === 'gradient') {
      inGradient = true;
      // Positive dirZ moves along the road (+Z or -Z); approximate uphill as
      // facing into the zone crest from its southern approach.
      const dirLen = Math.hypot(dirX, dirZ) || 1;
      const ndz = dirZ / dirLen;
      const signedSlope = ndz * inten * 0.35; // up to ~35% grade
      slope = Math.max(slope, Math.abs(signedSlope));
      if (signedSlope >= 0) {
        // Uphill: slower + much more tiring
        speedMultiplier *= Math.max(0.36, 1 - inten * (isWagon ? 0.62 : 0.45));
        fatigueMultiplier *= 1 + inten * (isWagon ? 0.95 : 0.7);
        stragglerRisk += inten * 0.25;
        surfaceTag = 'steep_uphill';
      } else {
        // Downhill: slight speed gain except wagons must brake
        speedMultiplier *= isWagon ? Math.max(0.65, 1 - inten * 0.28) : Math.min(1.12, 1 + inten * 0.12);
        fatigueMultiplier *= 1 + inten * 0.15;
        surfaceTag = 'steep_downhill';
      }
      // Steep crests constrain forward visibility.
      sightRangeMultiplier *= Math.max(0.42, 1 - inten * 0.48);
    } else if (zone.kind === 'constriction') {
      inConstriction = true;
      const w = Math.max(4, zone.width ?? 10);
      constrictionWidth = constrictionWidth === null ? w : Math.min(constrictionWidth, w);
      const narrowFactor = clamp(w / 24, 0.35, 1.0);
      speedMultiplier *= narrowFactor;
      fatigueMultiplier *= 1 + (1 - narrowFactor) * 0.3;
      // Flank walls / bridge railings limit side sight.
      sightRangeMultiplier *= clamp(0.55 + narrowFactor * 0.45, 0.55, 1.0);
      stragglerRisk += (1 - narrowFactor) * 0.28;
      if (surfaceTag !== 'water') surfaceTag = 'constriction';
    }
  }

  return {
    x,
    z,
    speedMultiplier: clamp(speedMultiplier, 0, 1.2),
    fatigueMultiplier: clamp(fatigueMultiplier, 0.5, 3.0),
    sightRangeMultiplier: clamp(sightRangeMultiplier, 0.2, 1.25),
    stragglerRisk: clamp(stragglerRisk, 0, 1.0),
    surfaceTag,
    inWoodland,
    inMud,
    inGradient,
    inConstriction,
    isBlocked,
    slope,
    cover,
    mudDepth,
    constrictionWidth,
  };
}

/**
 * Evaluate line-of-sight between observer (ox, oz) and target (tx, tz),
 * factoring in woodland canopy occlusion, gradient crest occlusion, and
 * constriction walls.
 */
export function checkLineOfSight(
  ox: number,
  oz: number,
  tx: number,
  tz: number,
  baseSightRange: number,
  zones: readonly TerrainZone[],
  tick: number,
  samples = 8,
): SightCheckResult {
  const distance = Math.hypot(tx - ox, tz - oz);
  if (distance <= 1e-6) {
    return { visible: true, effectiveRange: baseSightRange, distance: 0, blockedBy: 'none', occlusionFactor: 0 };
  }

  let occlusion = 0;
  let blockedBy: SightCheckResult['blockedBy'] = 'none';
  let maxWood = 0;
  let maxGrad = 0;
  let maxConst = 0;

  for (let i = 1; i < samples; i++) {
    const t = i / samples;
    const sx = ox + (tx - ox) * t;
    const sz = oz + (tz - oz) * t;
    for (const z of zones) {
      if (!insideZone(sx, sz, z, tick)) continue;
      const inten = clamp(z.intensity, 0, 1);
      if (z.kind === 'woodland') {
        const occ = inten * 0.22;
        occlusion += occ;
        maxWood += occ;
      } else if (z.kind === 'gradient') {
        const occ = inten * 0.28;
        occlusion += occ;
        maxGrad += occ;
      } else if (z.kind === 'constriction') {
        const narrow = clamp(1 - (z.width ?? 10) / 24, 0, 1);
        const occ = narrow * 0.14;
        occlusion += occ;
        maxConst += occ;
      }
    }
  }

  occlusion = clamp(occlusion, 0, 0.85);
  const effectiveRange = baseSightRange * (1 - occlusion);
  const visible = distance <= effectiveRange;

  if (!visible) {
    if (occlusion < 0.05) {
      blockedBy = 'range';
    } else if (maxWood >= maxGrad && maxWood >= maxConst) {
      blockedBy = 'woodland';
    } else if (maxGrad >= maxConst) {
      blockedBy = 'gradient';
    } else {
      blockedBy = 'constriction';
    }
  }

  return {
    visible,
    effectiveRange,
    distance,
    blockedBy,
    occlusionFactor: occlusion,
  };
}
