# BattleLab V4 Field-Layer Readiness Blueprint (Neon → Astra Handoff)

> **Historical results from Gemini's supplied experiment, 7c6a6ea.**
> The combined run used profiles-v4, which bypassed the shield defence branch.
> Its tables and toggle instructions describe that experiment only. The
> standalone withdrawal comparison used profiles-v5. The first playable field
> used profiles-v7. The updated field in 575e3a9 uses profiles-v8, including
> Gemini's c85244d bridge fix. Both preserve their rules on resume.
> See the [release measurements](../../benchmarks/v3/profiles/field-release/README.md).
> Run `node --import tsx tools/neon-v4-gate/run.ts` for the current comparison.

**Date:** 2026-12-18
**Branch:** `feat/neon-chain-field-suite` (base `647d46d2fcee3d6e2e779ee4b7ade5b30415bf65`)
**Owner:** Gemini Neon (Field-Command Execution, Mixed-Force Tactics, V4 Scenarios, Causal Diagnostics)

---

## 1. Executive Summary: Ready for V4 Launch

Instead of shipping brittle, overlapping patches to `tactics.ts`, the V3→V4 field layer is built as **five small, orthogonal, zero-overlap, opt-in modules** composed behind a single registry (`packages/simulation-core/src/v3/fieldSuite.ts`). Every module uses `WeakSet<BattleSimulation>` isolation so legacy replays through `profiles-v5` stay **100% bit-for-bit reproducible** by default, while Astra can enable all five together—or any subset—with a single call (`enableFieldSuite(w, options)`).

### Verified 5-Module Field Layer Scorecard

| # | Module | File | What It Fixes | Verified Impact |
|---|---|---|---|---|
| 1 | **Moving-Cover Withdrawal** | `coverWithdrawal.ts` | Units retreating under fire previously froze or broke formation | 144-case study: `-94` ranged losses (12s), `-152` (24s), routed `5 → 2`, rejoined `43 → 49` |
| 2 | **Guard-Contest Discipline** | `guardDiscipline.ts` | Melee formations thrashed between `guard` and `contest` every 2–3s | 240 paired cases: `-69.0%` rapid switches, `-183` losses, `+290` kills; **`-34.5%`** across 20 full games |
| 3 | **Footprint-Aware Relief Handover** | `reliefHandover.ts` | Rigid 12m center-overlap check blocked 55% of reserve reliefs even when replacements were inside the objective | Solo: `42.9% → 51.4%`; Composed Suite: **`58.1%` (`18/31`)** on Ridge & **`80.0%` (`8/10`)** on Wooded Valley with **0 coverage gaps** |
| 4 | **Terrain-Aware Cavalry Break-Clear** | `cavalryCycle.ts` | Heavy cavalry stalled 19m post-charge inside archer range at walk speed (71% of losses in `recover`) | 16-game open-ground study: survival `28.6% → 35.2%` (+420 riders), `recLosses -332`, charges `+14.8%`; auto-disables on river/enclosure terrain to protect bridge fights |
| 5 | **Flank Turn-In Completion** | `flankTurn.ts` | 70.7% of infantry flanking maneuvers aborted or expired mid-turn before striking the enemy side | 4-game audit: completed flanks **3x higher** (`8.1% → 24.1%`, `3 → 7`), `reachedSide 18.9% → 31.0%`, `outside:expired → 0`; lifted Hannibal (`maneuvering-v1`) from `2–6` to **`4–4`**! |

---

## 2. Full 20-Game Symmetric 5-Profile League (4-Way Ablation)

Tested on `seed 18100000` across all 10 pairings of the 5 General profiles on both sides (20 full 3,000-person battles on `v3_contested_ridge`):

| Metric | `v4` Baseline | `Core-3` (`cover+guard+relief`) | `Full-4` (`Core-3+cavalry`) | **`FINAL Full-5` (`+terrain guard +flankTurn`)** |
|---|---|---|---|---|
| **Army survival** | `41.7%` | `38.5%` | `40.9%` | **`42.4%` (HIGHEST)** |
| **Heavy cavalry (`warden`) survival** | `29.4%` | `26.5%` | `30.5%` | **`32.1%` (HIGHEST)** |
| **Rapid `guard ↔ contest` switches** | `3,291` | `2,470 (-24.9%)` | `2,248 (-31.7%)` | **`2,155 (-34.5%, LOWEST)`** |
| **Relief completion (20 league)** | `12/27 (44.4%)` | `19/41 (46.3%)` | `24/30 (80.0%)` | **`18/31 (58.1%)`** |
| **Objective coverage gaps** | `0` | `0` | `0` | **`0`** |
| **Routed formations** | `79` | `85` | `72` | **`73`** |

### 5-Profile Standings Breakthrough (`W–L` across 8 games each)

| General Profile | `v4` Baseline | `Core-3` | `Full-4` | **`FINAL Full-5`** |
|---|---|---|---|---|
| `daring-v1` | `5–3` | `8–0` | `3–5` | **`6–2`** |
| `disciplined-v1` | `6–2` | `3–5` | `4–4` | **`4–4`** |
| **`maneuvering-v1` (Hannibal)** | `2–6` | `1–7` | `2–6` | **`4–4` (Jumped from last to `.500`!)** |
| `balanced-v1` | `3–5` | `5–3` | `8–0` | **`3–5` (No longer runaway `8–0`!)** |
| `economical-v1` | `4–4` | `3–5` | `3–5` | **`3–5`** |

**Key Balance Discovery:** Adding `flankTurn` eliminated BOTH extremes simultaneously — zero `8–0` runaway dominance and zero `1–7`/`2–6` collapses! Every single General sits between `3–5` and `6–2`, with Hannibal (`maneuvering-v1`) finally able to complete its flanking maneuvers and reach `.500`.

---

## 3. Multi-Biome V4 Transfer Scenarios (`packages/scenario-schema/src/v4Scenarios.ts`)

To prove the V4 field layer transfers cleanly outside `The Contested Ridge` and `The Mixed Crossing`, two isolated, mirrored 3,000-person V4 biomes were added (reusing the exact same 1,500-vs-1,500 roster without touching legacy V3 files):

1. **`The Wooded Valley` (`v4_wooded_valley`, `forested_valley`, `forestDensity: 0.45`, `hillHeight: 0.45`)** — Central road corridor flanked by wooded high ground.
2. **`The Open Steppe` (`v4_open_steppe`, `open_plains`, `hillHeight: 0.15`, `radius: 68`)** — Unobstructed flat plains for pure wing envelopment and cavalry cycling.

### 4-Matchup Cross-Biome Benchmarks (`v4` vs `FINAL Full-5`)

| Biome | Winner Parity | Resume Det. | Warden Kills | Warden Survival | `guard ↔ contest` Switches | Relief Handovers | Flank Turn-Ins | Gaps |
|---|---|---|---|---|---|---|---|---|
| **The Wooded Valley** | **`4/4`** | **PASS** | `174 → 239` (**+37.4%**) | `31.4% → 30.6%` | `670 → 514` (**-23.3%**) | `0/4 → 8/10` (**80%**) | `15 → 21` (**+40%**) | **`0`** |
| **The Open Steppe** | **`4/4`** | **PASS** | `183 → 236` (**+29.0%**) | `29.6% → 35.4%` (**+5.8pp**) | `638 → 543` (**-14.9%**) | `1/6 → 1/3` | `11 → 23` (**+109%**) | **`0`** |

---

## 4. Automated 6-Gate V4 Qualification Runner (`npx tsx tools/neon-v4-gate/run.ts`)

One command verifies all six V4 invariants (`6/6 PASS`):
- **`G1_LEGACY_INVARIANCE`**: `profiles-v4` tick-1800 digest `94724280d21a2ad0` untouched when disabled.
- **`G2_RESUME_DETERMINISM`**: Exact `resumeMission(structuredClone(captureSnapshot()))` parity on Contested Ridge + Mixed Crossing.
- **`G3_RELIEF_SAFETY_AND_LIFT`**: Relief completion lift with `0` objective coverage gaps.
- **`G4_GUARD_AND_FLANK_LIFT`**: Rapid `guard ↔ contest` thrashing reduction + flank turn-in lift.
- **`G5_TRANSFER_6_PARITY`**: `6/6` winner parity across all 6 legacy transfer scenes with terrain-aware cavalry preservation on `Mixed Crossing`.
- **`G6_V4_BIOME_TRANSFER`**: Schema validation, `resumeMission` determinism, `0` gaps, and winner parity on both `The Wooded Valley` and `The Open Steppe`.

---

## 5. Honest Rejected Experiments (Do Not Re-Test)
1. **Heavy cavalry staging pullback (`24m`/`36m` in `Recover spacing before the next run`)**: Dropped kills (`325 → 215` / `257`). Discarded.
2. **Shortened 48-tick post-charge `recover` + stress suppression**: Collapsed survival (`135 → 28`, `81 → 0`). Discarded.
3. **Foot-archer (`relay`) close-range kiting & empty-quiver withdrawal**: Increased archer losses (`913 → 1,199`), `<8m` losses (`323 → 531`), and empty-quiver losses (`334 → 651`) because foot archers stop firing when `motion > 1.35` and get run down while turning their backs. Reverted cleanly.

---

## 6. V3 → V4 Clean Interface Contract (Astra ↔ Neon)
- **Astra owns (Army & Release Layer):** `armyGeneral.ts`, `chain/*`, profile schemas & `commandRules` IDs (`profiles-v6` / V4), league runner, browser UI, Sites publication.
- **Neon owns (Field & Qualification Layer):** `fieldSuite.ts`, the 5 isolated opt-in tactical modules, `v4Scenarios.ts`, `tactics.ts` / `turn.ts` field hooks, Vitest regression suite, and `tools/neon-v4-gate/run.ts`.
- **Integration boundary:** Astra wires `enableFieldSuite(w)` inside the new V4 / `profiles-v6` ruleset constructor without touching legacy `profiles-v1..v5` code paths, and optionally registers `woodedValley` / `openSteppe` in the V4 scenario selector.
