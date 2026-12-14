# Simulation Assumptions & Mathematical Models (V1)

BattleLab is an experimental sandbox, not a predictive military simulator. Every core mechanic below is parameterized, inspectable in the UI, and explicitly labeled by epistemic category:

- **[Empirically Informed]**: Grounded in physical constraints (gravity, human walking/running speeds, slope energy cost, crowd packing limits).
- **[Historical Interpretation]**: Inspired by historical military accounts and classic tactical reconstructions, where primary sources leave significant uncertainty.
- **[Game Abstraction]**: Simplified mathematical rules chosen for legibility, emergent collective dynamics, and real-time performance.

---

## 1. Movement, Crowd Interaction & Terrain

| Parameter | Default | Category | Formula / Effect |
|---|---|---|---|
| Fixed Timestep `DT` | `0.05 s` (20 Hz) | Game Abstraction | Fixed-step integration ensures reproducibility across frame rates. |
| Separation Gain `CORR_GAIN` | `0.15` | Empirically Informed | Positional overlap correction kept `< 1/6` (inspired by `flanks`) so 6-neighbor hexagonal packing never oscillates. |
| Scalar Density Braking | `r ∈ [0.9, 1.35] m` | Empirically Informed | Sums scalar neighbor closeness so dense rear ranks smoothly yield instead of compressing front ranks into overlap. |
| Turn Rate Cap | `π rad/s` (180°/s) | Empirically Informed | Prevents instantaneous whip-around; makes flank & rear maneuvers physically meaningful. |
| Terrain Slope Penalty | `terrainSlopeEffect = 1.0` | Empirically Informed | Steep uphill slows movement down to `0.45×`; downhill accelerates up to `1.15×` and grants up to `+25%` melee impact. |
| Forest Movement & Cover | `0.78×` speed, `30%` arrow block | Historical Interpretation | Wooded areas break cavalry momentum and attenuate incoming volleys. |
| River Crossing | Shallow ford `0.58×`, Deep impassable | Empirically Informed | Formations steer via crossing waypoints across bridges and shallow fords, narrowing their effective frontage (`colsEff`). |

---

## 2. Formations & Cohesion

- Each formation tracks a centroid/anchor, facing angle, shape (`line`, `shieldwall`, `phalanx`, `wedge`, `loose`, `square`, `column`), effective column width, and **Cohesion** (`0..1`, derived from mean normalized distance of alive soldiers from their assigned slots).
- **Rank Closing**: When front-rank casualties accumulate, rear-rank living soldiers in the same file shift forward to plug gaps.
- **Cohesion Strength (`cohesionStrength`, default `1.0`, [Game Abstraction])**: Scales the attraction spring pulling soldiers back into formation slots versus chasing nearby enemies.

---

## 3. Fatigue & Stamina

- Individual `stamina ∈ [0, 1]` drains during sprinting, charging, melee swings, and uphill movement, scaled by global `fatigueRate` (default `1.0`, **[Historical Interpretation]**), and recovers slowly while stationary or walking.
- Low stamina progressively reduces movement speed (down to `0.70×`), increases attack cooldown (up to `1.45×`), weakens melee impact, and applies a morale penalty (up to `-8` when exhausted).

---

## 4. Morale, Flanking & Routing

Inspired by the recomputed-level morale model in `flanks` (**[Historical Interpretation + Game Abstraction]**), each formation computes a target morale level each second (modulated by `moraleImpact`, default `1.0`):

$$\text{Morale}_{\text{eff}} = \text{Base} + M_{\text{casualties}} + M_{\text{exchange}} + M_{\text{flanked}} + M_{\text{contagion}} + M_{\text{support}} + M_{\text{fatigue}} + M_{\text{cohesion}} + M_{\text{routLock}}$$

- **Casualty Ladder** (size-invariant): `-2` at 10% loss, `-4` at 25%, `-8` at 50%, `-12` at 80%.
- **8-Sector Flank / Encirclement Detection**: Samples hostile density in 8 directional sectors around the formation. Attacks from the flank (`±60°–120°`) or rear (`>120°`) multiply damage (`flankingBonus`, default `1.5×`) and apply a strong morale shock (`-6` to `-14` when encircled).
- **Rout Contagion**: Nearby routing allies within `65 m` penalize morale (mitigated by unit discipline), while routing enemies boost morale.
- **Bands & Rallying**: `Steady` (`> -3`), `Shaken` (`≤ -3`), `Wavering` (`≤ -7`), `Routing` (`≤ -11` sustained). Routing formations flee away from nearby enemies; after a cooldown (`8 s`) and safe distance, surviving disciplined formations can **rally** if casualties are below `80%`.

---

## 5. Combat, Charges & Ballistic Projectiles

- **Directional Melee** (**[Game Abstraction]**): Damage scales by `(attack / (attack + armor * (1 - pierce)))`, shield block probability inside the front `±60°` arc, elevation differential, fatigue, and flank/rear multipliers.
- **Cavalry Charge & Braced Spears** (**[Historical Interpretation]**): Sprinting cavalry builds `chargeTimer` up to `chargeMultiplier` (default `2.5×`) impact damage + knockback impulse. Stationary braced spear/phalanx units facing a charging rider trigger anti-cavalry impalement counter-damage (`2.2×` bonus).
- **Ballistic Missiles** (**[Empirically Informed + Game Abstraction]**): Arrows, javelins, and siege boulders integrate 3D gravity (`9.81 m/s²`) with lead prediction, dispersion, high-ground range extension, forest attenuation, shield blocks, and destructible fortification damage (walls collapse into passable rubble breaches when HP reaches zero).
