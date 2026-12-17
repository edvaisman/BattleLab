# Independent V3 Action Animation Truth Audit (`#22`)

**Auditor:** Gemini Neon (`feat/neon-action-audit`)  
**Baseline commit:** `0485c90d7e8a88c08cbe183bcf268b9c3c67dcb8` (`feat/astra-v3` branch base)  
**Comparison target:** `8e18cd9f3207613ba50a93b816f9ca338c1e2827` (PR `#21` runtime freeze)  
**`feat/astra-v3` HEAD parity:** `a0ac38360dc00b15e9182f9e518efa9ef1b80a5d` has **zero runtime diff** vs `8e18cd9` (`git diff --name-only 8e18cd9 a0ac383 -- apps/web/src packages` is empty).  
**Evidence artifacts:** [`benchmarks/action-audit/results.json`](../../benchmarks/action-audit/results.json) (deterministic 3-stage JSON) and [`benchmarks/action-audit/contact-sheet.html`](../../benchmarks/action-audit/contact-sheet.html) (self-contained offline SVG/HTML filmstrip).

---

## 1. Executive Verdict

Both commits were audited side by side across **12 deterministic scenarios** covering guard, relay, support, and mounted roles across imported packs (`rome.glb`, `han_archer.glb`, `outrider.glb`), procedural fallbacks, near `LOD0` ↔ far `LOD3` impostor switches, 3-tick frame skips, loss-of-contact / `DYING` / `WITHDRAWN` exits, and real `Playback` pause / seek / generation-2 reset with reused agent IDs.

- **Baseline `0485c90`:** `4/12` clean, **`8/12` with defects** (`12/12` Stage 3 WebGL2 measured, repeat-deterministic `true`).
- **PR `#21` runtime freeze `8e18cd9` (identical runtime to `a0ac383`):** `7/12` clean, **`5/12` with remaining defects** (`12/12` Stage 3 WebGL2 measured, repeat-deterministic `true`).

`8e18cd9` genuinely resolved **five** baseline defects from `0485c90` (stationary historical guard playing `ATTACK` at near/far LODs, 3-tick skipped-frame drop of 1-tick close actions, relay shots fired at empty split-formation banner centroids, empty-stock specialist melee swings, and mid-action `Playback` seek loss).

However, **two reproducible high-impact defects and one medium warning remain open in `8e18cd9`** — all confirmed across both Stage 2 CPU GPU attributes and Stage 3 automated Chromium WebGL2 rendered pixels (`gl.readPixels`):

1. **P0 (Defect — Open in `8e18cd9`):** One-shot `ATTACK` / `SHOOT` **outgoing 150 ms blend plays the entire action in reverse over sub-tick `alpha ∈ (0, 1)`** (e.g., `aAnim.w: -0.9001 → -0.4501 → 0.0`, producing a sharp rendered pixel jump `dFrame = 0.1950` on `rome.glb`, `0.1739` on `han_archer.glb`, and `0.2395` on contact-loss cancellation) **and then snaps to an arbitrary cyclic phase for the remaining 100 ms** (`aAnim.w = 0` falls out of `aAnim.w < 0.` into `fract(aAnim.y / 2π) * 8.0`).
2. **P1 (Defect — Open in `8e18cd9`):** Stationary **procedural fallback guards still play `ATTACK` into empty space at far `LOD3` impostors** (`Crowd.ts:363-366` only applies `historicalFootClip` when `historical === true`, while `Impostors.ts:114` still maps `BLOCK (4) > 2.5` to attack column `8`; confirmed in Stage 3 WebGL2 pixels: `LOD0` is static `block_pose` with `dFrame = 0.0000`, switching to `LOD3` produces active arm cycling `dIdle = 0.1509 > idleEnv = 0.0000, dFrame = 0.0150`).
3. **P2 (Warning — Open in `8e18cd9`):** **`SHOOT` one-shot persists over `leave` intent** (`BattleSimulation.ts:1305` cancels `ATTACK` on `leave` via `faceLocal` cleared at line 944, but omits `company.intent !== 'leave'` for `SHOOT`, allowing up to `0.95 s` of bow pose while retreating).
4. **P3 (Minor polish — Open in `8e18cd9`):** `HistoricalModels.ts:99` wraps `b = (a + 1) % 8` during the final 12.5% (`f ∈ [7, 8)`) of a one-shot action instead of clamping `min(a + 1, 7)`, and `Impostors.ts:119` omits a `clipId` guard on `if (aAnim.w < 0.)` so sub-tick negative `w` interpolation also scrubs `IDLE`/`MARCH` impostor frames.

---

## 2. Three-Stage Evidence Separation

Every trace point in [`benchmarks/action-audit/results.json`](../../benchmarks/action-audit/results.json) records three strictly independent stages:

| Stage | Source | What It Measures | Never Confused With |
| --- | --- | --- | --- |
| **Stage 1 (`authoritative`)** | `BattleSimulation`, `MarkerGame`, `Playback` | Exact tick, lifecycle, intent, speed, `stats.close` / `stats.spent` deltas, `sim.animLive[0..3]` | Never assumes CPU upload or shader matches `sim.animLive` |
| **Stage 2 (`cpu_instance`)** | `applyFrame`, `DisplayMotion`, `Crowd.sync()` | Exact interleaved `aPose` / `aAnim` buffers uploaded to GPU, LOD selection, `displayPath`, exact shader clip/blend/frame resolution | Never assumes pixel output without Stage 3 |
| **Stage 3 (`rendered_webgl2`)** | Automated Chromium WebGL2 (`tools/action-audit/webgl-audit.mjs`) loading real shipped GLBs (`rome.glb`, `han_archer.glb`, `outrider.glb`) and shaders | `gl.readPixels` at `160×160`: `foregroundPixels`, `diffFromIdleRms`, rig-measured 8-phase `idleCycleEnvelopeRms`, `consecutiveFrameDiffRms`, `weaponZoneDeltaPixels`, pure pixel `observedMotionState` | Explicitly marked `measured: false` in CPU-only Vitest runs; never inferred from `aAnim.x` |

---

## 3. Side-by-Side Comparison (`0485c90` vs `8e18cd9` / `a0ac383`)

| # | Audit Case | Role / Pack | `0485c90` Outcome | `8e18cd9` Outcome | Key Stage 1 / 2 / 3 Evidence |
| --- | --- | --- | --- | --- | --- |
| 1 | `guard_hist_stationary_near_and_far` | Guard (`rome`, `LOD0→3`) | **DEFECT** (`unmatched_action` + `impostor_guard_attack`, S2+S3) | **CLEAN** | `0485c90`: `aAnim.x=4` played `ATTACK` (`LOD0` `dIdle=0.1271 > 0.0778`, `LOD3` `dIdle=0.2097 > 0.0973`). `8e18cd9`: `historicalFootClip` remaps `4→0`, pixels remain within idle breathing envelope. |
| 2 | `guard_proc_stationary_near_and_far` | Guard (`procedural`, `LOD0→3`) | **DEFECT** (`impostor_guard_attack` at `LOD3`, S2+S3) | **OPEN DEFECT** (`impostor_guard_attack` at `LOD3`, S2+S3) | Near `LOD0` holds static `block_pose` (`dFrame=0.0000`). Pulling out to `LOD3` leaks `aAnim.x=4` into `Impostors.ts:114` attack col `8` (`dIdle=0.1509 > idleEnv=0.0000`, `dFrame=0.0150`). |
| 3 | `guard_one_shot_close_and_outgoing_blend` | Guard (`rome`, `α=0.5/1.0`, `skip3`) | **DEFECT** (`skipped_frame_dropped_event` `0/1` + `outgoing_blend_phase_jump`) | **OPEN DEFECT** (skip fixed `1/1`; `outgoing_blend_rewind` S2+S3 + `outgoing_blend_phase_jump`) | `8e18cd9` preserves one-shot across 3-tick skips (`0.50 s` duration), but ending tick `t14_a0.5` interpolates `aAnim.w=-0.4501` (rewinding swing backward, S3 `dFrame=0.1950`, `dIdle=0.2372`), and `t14_a1.0..t16` jump to cyclic `frame 3.8672`. |
| 4 | `guard_one_shot_procedural` | Guard (`procedural`) | **CLEAN** (`0.05 s`, 1 tick) | **CLEAN** (`0.50 s` bounded arc) | Procedural shader runs single `-1.9*sin(-deathP*π)` swing and ignores `aAnim.z` outgoing blend. |
| 5 | `guard_repeated_separated_events` | Guard (`rome`, 2 events `1.05 s` apart) | **DEFECT** (`outgoing_blend_phase_jump`; 2:2 match) | **OPEN DEFECT** (`outgoing_blend_phase_jump`; 2:2 match) | Clean 2:2 event-to-window correspondence and idle separation; each exit hits `outgoing_blend_phase_jump`. |
| 6a | `relay_empty_banner_centroid_control` | Relay (`han_archer`, split target) | **DEFECT** (`4` shots fired at empty centroid, S1+S2+S3) | **CLEAN** | Split target at `(-14,-14)` and `(+14,-14)` creates empty centroid `(0,-14)`. `0485c90` fired `4` markers (`dIdle=0.1719 > 0.0853`, `dFrame=0.1531`). `8e18cd9` `occupant()` prevents firing (`ev=0`). |
| 6b | `relay_isolated_shot_and_leave_interrupt` | Relay (`han_archer`, `leave` mid-shot) | **WARNING** (`shoot_persists_over_leave`) | **OPEN DEFECT + WARNING** (`outgoing_blend_rewind` S2+S3 + `outgoing_blend_phase_jump` + `shoot_persists_over_leave`) | `8e18cd9` keeps `SHOOT` active while `intent === 'leave'` (`simAnimFall=-0.350`), then rewinds backward on `t24_a0.5` (`aAnim.w=-0.4751`, S3 `dFrame=0.1739`) and jumps to cyclic `frame 6.0163`. |
| 7 | `support_empty_stock_negative_control` | Support (`siege_onager`, `0` tokens) | **DEFECT** (`2` melee swings, S1+S2+S3) | **CLEAN** | `0485c90` swung generic melee (`dIdle=0.0941`, `dFrame=0.0941`). `8e18cd9` `specialist(p)` gate keeps `ev=0`, `IDLE` (`dFrame=0.0000`). |
| 8a | `mounted_outrider_gaits_and_absent_action_clip` | Mounted (`outrider.glb`, `LOD0→3`) | **CLEAN** (all 5 gaits + 1 shot + absent clip noted) | **CLEAN** | Verified real `idle → trot → gallop → walk → settle` (`aAnim.w: 1.0 → 0.8333`) + `LOD3` impostor; mounted marker shot (`ev=1`) intentionally does not write an unsupported action clip. |
| 8b | `mounted_procedural_fallback_gaits_and_impostor` | Mounted (`cavalry` procedural, `LOD0→3`) | **CLEAN** | **CLEAN** | Verified `TROT→MARCH` mapping and zeroed alive `aAnim.w` across near `LOD0` and far `LOD3`. |
| 9 | `loss_of_contact_and_exit_mid_action` | Guard (`rome`, cancel + `DYING` + `WITHDRAWN`) | **DEFECT** (`outgoing_blend_phase_jump`) | **OPEN DEFECT** (`outgoing_blend_rewind` S2+S3 + `outgoing_blend_phase_jump`; cancel & exits clean) | `8e18cd9` cleanly cancels `ATTACK` upon contact loss (`0.30 s` vs `0.65 s`), enters `DYING/FALL`, and hides `WITHDRAWN` (`rendered=false`); cancellation tick rewinds `aAnim.w=-0.2000` (S3 `dFrame=0.2395`) and snaps to `frame 1.9667`. |
| 10 | `pause_seek_replay_and_reset_reused_ids` | Guard (`rome`, real `Playback`) | **DEFECT** (`outgoing_blend_phase_jump`; 1-tick gesture gone by `evTick+2`) | **CLEAN** | `8e18cd9` freezes `aAnim` bit-for-bit across pause, clears before-event seek, restores exact mid-action `-progress` on `seek(evTick+2)`, and resets reused agent ID `0` cleanly on generation 2. |

---

## 4. Ranked Repair List for Astra (Runtime Owned by Astra)

> Per `#22` ownership rules, this audit branch does **not** edit runtime code under `apps/` or `packages/`. Below are exact root causes and minimal fix directions for Astra's integration pass.

### P0 — One-Shot Outgoing Blend Rewind & Arbitrary Cyclic Phase Jump
- **Where:**
  - `packages/renderer/src/Crowd.ts:351` (`const fall = prevFall + (nowFall - prevFall) * alpha;` linearly interpolates negative one-shot progress `-0.9001 → 0.0` backward on the tick the one-shot ends or cancels).
  - `apps/web/src/playback.ts:184-191` (sets `view.animLive[j+2] = previousClip + 0.5` for a 150 ms / 3-tick outgoing blend from `ATTACK (3)` / `SHOOT (5)` while `view.animLive[j+3]` is already `0`).
  - `packages/renderer/src/HistoricalModels.ts:98` (`float f = ((clipId==3.||clipId==5.)&&aAnim.w<0.) ? -aAnim.w*8. : fract(aAnim.y/6.2831853)*8.;` switches from one-shot progress to arbitrary cyclic phase as soon as `aAnim.w === 0`).
- **Observed impact (Stage 2 + Stage 3):** On `t14_a0.5` (ending tick), the Roman legionary's sword arm jumps backward from waist finish back up to mid-swing (`aAnim.w = -0.4501`, WebGL2 `dFrame = 0.1950`), then on `t14_a1.0..t16_a1.0` jumps to arbitrary cyclic frame `3.87` (producing a visible ghost re-swing during fade-out). Same on `han_archer` (`dFrame = 0.1739`, cyclic frame `6.02`) and contact-loss cancel (`dFrame = 0.2395`, cyclic frame `1.97`).
- **Minimal repair direction:**
  1. In `apps/web/src/playback.ts` (or `DisplayMotion`), either **skip outgoing `aAnim.z` blend when leaving a completed one-shot** (since `ATTACK`/`SHOOT` already terminates near its recovery frame `7`) OR hold a terminal sentinel (e.g., `fall = -1.0` clamped to frame `7`) while blending out, AND
  2. In `Crowd.ts:351`, do **not** lerp `prevFall < 0` toward `nowFall >= 0` (when `prevFall < 0 && nowFall >= 0`, snap `fall = nowFall` or hold `-1` when outgoing-blending from an action clip).

### P1 — Procedural Fallback Stationary Guards Play `ATTACK` at Far `LOD3` Impostors
- **Where:**
  - `packages/renderer/src/Crowd.ts:363-366` (`historicalFootClip()` only runs when `historical && g.unit !== 'cavalry'`, leaving `BLOCK (4)` unchanged on procedural groups).
  - `packages/renderer/src/Impostors.ts:49, 114` (`Impostors.ts:49` bakes only 4 clips `[idle, march, attack, fall]`, and `Impostors.ts:114` maps `aAnim.x > 2.5 ? 8. : 0.`, turning `BLOCK (4)` into attack column `8`!).
- **Observed impact (Stage 2 + Stage 3):** Any procedural fallback unit on `guard` intent (`light_infantry`, `archers`, `model: 'procedural'`, or GLB fallback) displays a calm shield-raised `block_pose` up close (`LOD0`, `dFrame = 0.0000`), then suddenly starts swinging its weapon arm into empty air as soon as the camera pulls back to `LOD3` (`dIdle = 0.1509 > idleEnv = 0.0000`, `dFrame = 0.0150`).
- **Minimal repair direction:** In `Impostors.ts:114`, explicitly exclude `BLOCK (4)` from the `attack` column (`bool action = (aAnim.x > 2.5 && aAnim.x < 3.5) || (aAnim.x > 4.5 && aAnim.x < 5.5); float clip = falling ? 12. : (walking ? 4. : (action ? 8. : 0.));`) — OR map `BLOCK (4) → IDLE (0)` for all `lod === 3` impostor draws in `Crowd.ts`.

### P2 — One-Shot `SHOOT` Persists Over `leave` Intent (Warning)
- **Where:** `packages/simulation-core/src/BattleSimulation.ts:1305-1308`.
- **Root cause:** `ATTACK` is cancelled on `leave` indirectly because `faceLocal` is cleared at `BattleSimulation.ts:944` (`company.intent === 'leave'`), whereas `SHOOT` only checks `company.intent !== 'guard' && company.intent !== 'wait' && company.intent !== 'reform'`, allowing a retreating relay/support unit to keep playing `SHOOT` for up to `0.95 s`.
- **Minimal repair direction:** Add `company.intent !== 'leave'` to the one-shot continuation guard at `BattleSimulation.ts:1305`.

### P3 — Minor One-Shot Tail Wrap & Impostor `aAnim.w < 0` Clip Guard
- **Where:**
  - `packages/renderer/src/HistoricalModels.ts:99`: `int b = (a + 1) % 8;` wraps the final 12.5% (`f ∈ [7, 8)`) of a one-shot action back toward frame `0` instead of clamping `min(a + 1, 7)` (unlike `ProceduralUnitGeometry.ts:705` which uses `sin(-deathP * π)`).
  - `packages/renderer/src/Impostors.ts:119`: `if (aAnim.w < 0.) pose = -aAnim.w * 4.;` lacks an `action` clip guard, so any sub-tick negative `aAnim.w` interpolation also scrubs `IDLE`/`MARCH` impostor frames backward.

---

## 5. False Positives & Intentional Clip-Support Boundaries

To avoid conflating legitimate animation behavior with defects, the evaluator explicitly distinguishes:

| Category | Observed Behavior | Why It Is **Not** a Defect |
| --- | --- | --- |
| **Idle breathing envelope** | Historical `rome.glb` (`idleEnv = 0.0778` near, `0.0973` far) and `han_archer.glb` (`idleEnv = 0.0853`) sway gently during `IDLE`. | Stage 3 measures each rig's own 8-phase `idle` cycle RMS envelope first; stationary controls only fail when pixels cycle **outside** `idleEnv + 0.035`. |
| **Legitimate finite follow-through** | One-shot `ATTACK` lasts `0.50 s` (`10` ticks) and `SHOOT` lasts `1.00 s` (`20` ticks) after a real authoritative event. | Explicitly allowed by `allowFiniteFollowThroughSec` (proven by synthetic `legitimate_follow_through` vs `stuck_clip` test). |
| **Static procedural guard pose** | Procedural `LOD0` `BLOCK (4)` differs from `IDLE` (`dIdle = 0.1696`) with zero frame-to-frame motion (`dFrame = 0.0000`). | `ProceduralUnitGeometry.ts:712` intentionally renders a static shield-raised guard pose (`intentionally_static`). |
| **Absent mounted action clip** | `outrider.glb` / `warden.glb` fire real marker shots while riding (`ev = 1`) without switching out of gait clips. | `MountedModels.ts:141-153` supports only `idle`, `walk`, `trot`, `gallop`, `settle`; `markers.ts:166, 200` intentionally skips writing `ATTACK`/`SHOOT` while `g.riding === true` (`absent_support`). |
| **Shared procedural mounted gaits** | Procedural cavalry maps `TROT (8) → MARCH (1)` and zeroes alive `aAnim.w` (`Crowd.ts:357-358`). | Intentionally prevents alive procedural horses from entering the procedural fall tilt (`intentionally_shared`). |

---

## 6. Minimal Reproductions & Commands

All commands run offline from repo root with zero external network dependencies:

```bash
# 1. Offline CI-safe Vitest suite (synthetic evaluator + live determinism + 0485c90 reproductions + archived 0485c90 vs 8e18cd9 validation)
pnpm exec vitest run tests/neon-action-audit.test.ts

# 2. Re-run full side-by-side 3-stage audit (CPU repeat determinism + Chromium WebGL2 Stage 3 on both 0485c90 and isolated 8e18cd9 worktree)
node --import tsx tools/action-audit/run-audit.ts

# 3. Fast CPU-only comparative run (marks Stage 3 honestly as unmeasured)
node --import tsx tools/action-audit/run-audit.ts --skip-webgl
```

Synthetic evaluator proof (`buildSyntheticEvaluatorTests()` in [`tools/action-audit/evaluator.ts`](../../tools/action-audit/evaluator.ts)) verifies that the checker flags `orphaned_event`, `stuck_clip`, `wrong_reset_phase`, and `duplicate_start` while cleanly passing `legitimate_follow_through`.

---

## 7. Honest Verification & Environment Limits

- **Software WebGL2 only:** Stage 3 ran on headless **Chromium `158.0.8127.36`** with **`ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)`** (`WebGL 2.0`). No physical GPU, mobile browser, WebKit/Safari, or real-device touch check is claimed here.
- **Controlled studio framing:** Stage 3 renders each role/LOD draw through the exact shipped shaders, GLB packs, and GPU-baked `Impostor` atlases at `160×160` on a fixed 3/4 weapon-arm studio camera so pixel RMS cleanly isolates limb/weapon motion without battlefield camera drift. Full-scene visual polish and real-device perception remain for owner hands-on verification.
- **No PNG bloat in git:** Diagnostic PNG contact strips are written only to untracked `test-results/action-audit/` during local runs; only compact deterministic JSON and the self-contained SVG/HTML filmstrip are committed under `benchmarks/action-audit/`.

---

## 8. Proposed `HANDOVER.md` & `CHANGELOG.md` Entries (For Astra to Integrate)

> Per `#22` ownership rules, `HANDOVER.md` and `CHANGELOG.md` were **not** edited on this branch. Astra can paste or adapt the snippets below during integration.

### Proposed `HANDOVER.md` snippet
```markdown
### Independent V3 Action Animation Audit (#22)
- Added independent 3-stage action animation audit harness (`tools/action-audit/`), offline Vitest suite (`tests/neon-action-audit.test.ts`), deterministic comparative evidence (`benchmarks/action-audit/results.json`), self-contained offline SVG/HTML filmstrip (`benchmarks/action-audit/contact-sheet.html`), and ranked review (`docs/reviews/neon-action-audit.md`).
- Compared baseline `0485c90` (`4/12` clean, `8/12` with defects) side by side against PR `#21` runtime freeze `8e18cd9` / `a0ac383` (`7/12` clean, `5/12` with remaining defects), with repeat determinism and Chromium SwiftShader WebGL2 Stage 3 `gl.readPixels` measurements on all `12/12` cases.
- Verified fixed in `8e18cd9`: stationary historical guard near/far `BLOCK→IDLE`, 3-tick skipped-frame survival of one-shot close actions, empty-banner-centroid `occupant()` guard, empty-stock specialist melee guard, and mid-action `Playback` seek/reset restoration.
- Remaining runtime items queued for Astra: (P0) one-shot outgoing 150 ms blend backward rewind + arbitrary cyclic phase jump (`Crowd.ts:351`, `playback.ts:184-191`, `HistoricalModels.ts:98`), (P1) procedural fallback stationary guard playing `ATTACK` at far `LOD3` impostors (`Crowd.ts:363-366`, `Impostors.ts:114`), (P2) `SHOOT` persisting over `leave` intent (`BattleSimulation.ts:1305`), and (P3) one-shot tail wrap (`HistoricalModels.ts:99`) + impostor `aAnim.w < 0` clip guard (`Impostors.ts:119`).
```

### Proposed `CHANGELOG.md` snippet
```markdown
- Added independent V3 action animation truth audit harness, offline Vitest verification (`tests/neon-action-audit.test.ts`), deterministic side-by-side `0485c90` vs `8e18cd9` three-stage evidence (`benchmarks/action-audit/results.json`), offline SVG/HTML contact sheet (`benchmarks/action-audit/contact-sheet.html`), and ranked findings review (`docs/reviews/neon-action-audit.md`) (#22).
```
