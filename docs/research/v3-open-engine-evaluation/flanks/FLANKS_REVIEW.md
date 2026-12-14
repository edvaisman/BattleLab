# FLANKS candidate review

## Scope and pin

Reviewed unchanged upstream `ggand0/flanks`, `main` commit **7250037cb8321078dfc39bc71cc45d460f772406**, dated 2026-12-05. The checked-out tree has no `AGENTS.md`. Source was shallow-cloned with Git LFS smudging disabled, using the runtime's trusted CA bundle; TLS verification remained enabled. This is a read-only candidate audit plus local build and execution attempts.

The repository describes itself as an **early prototype**, not a finished battle engine. Its 200,000-soldier performance figure is the author's RTX 3090 claim; this review has not reproduced it. [README](https://github.com/ggand0/flanks/blob/7250037cb8321078dfc39bc71cc45d460f772406/README.md#L3-L33).

**Executed result: native build succeeded; all six upstream headless integration tests passed; the additional 4,000-soldier contact/hold/salient observation completed 90 simulated seconds.** Details are in `research-result.json`, with raw output in `headless-tests.log` and `front-contact.log`. These are bounded tests, not a claim of general tactical correctness or production readiness.

## Eligibility under a free/open-source requirement

The code is dual-licensed **MIT OR Apache-2.0**, with Rust/Bevy dependencies, so the runtime/code meets that requirement. The pinned manifest is Bevy **0.19**, wgpu **29**, edition 2024, and asks for Rust **1.95+**. It is a native Rust game, with no documented browser build path in the reviewed README. It is not an API-compatible replacement for BattleLab's TypeScript core. [Cargo.toml](https://github.com/ggand0/flanks/blob/7250037cb8321078dfc39bc71cc45d460f772406/Cargo.toml), [README licensing](https://github.com/ggand0/flanks/blob/7250037cb8321078dfc39bc71cc45d460f772406/README.md#L63-L76).

Assets need separate treatment. The README identifies original project models, CC0 Poly Haven terrain textures, and ElevenLabs/Pixabay sound files under separate licenses. Do not describe the entire asset bundle as open-source. A code-only prototype can omit or replace audio. Models and textures are Git LFS objects, skipped for the headless attempt; no graphics or asset-loading result is implied by a successful simulation run.

## What is concretely closer to Eduardo's desired behavior

| Area | Inspected implementation | Important limit |
|---|---|---|
| Formation control | Explicit move/attack/hold orders, shield and spear walls, loose order, lane slots, group path planning and individual route/steering modules. Embedded tests include lane reassignment, block spacing, path plans and contact geometry. | This is still bespoke game code. It must be proved against BattleLab's maps, scales and acceptance cases, not treated as a generic mature navigation service. |
| Contact and defense | Per-unit attack/defense state, charge and brace handling, front/side/rear defensive sectors, shield-side distinctions, and distinct block/parry motion signals. | Four current foot roles; no heavy cavalry or horse-archer doctrine to inherit. |
| Projectile collision | `arrows.rs` sweeps the prior-to-new projectile segment through nearby soldiers, computes a fractional hit position and height, checks wall contact order, and rechecks live deaths. | This demonstrates the missing algorithm in BattleLab exists here; it is not a tested firearm or general modern-combat system. |
| Missile defense | Missile damage uses shield protection from the front and left side, with armor everywhere. | Directionality does not by itself establish a persistent shield-overhead posture under incoming arrows. |
| Animation relation | Unit clips include separate block/parry slots; shared guard timing is passed to GPU unit posing. | Animation is richer, but this review has not visually inspected the pinned build. Joint animation is not the same as a rigid-body joint physics simulation. |
| Testable simulation seam | `SimPlugins` and `ViewPlugins` are separated. `--headless` runs Bevy `MinimalPlugins` with manual fixed time and asserts exactly one simulation tick per app update. | Cargo still compiles Bevy's default view/audio/window dependencies because there is no independent headless Cargo feature. Runtime separation is better than build-graph separation. |

Source references:

- [Sim and view plugin groups](https://github.com/ggand0/flanks/blob/7250037cb8321078dfc39bc71cc45d460f772406/src/shells.rs#L14-L62), [headless shell](https://github.com/ggand0/flanks/blob/7250037cb8321078dfc39bc71cc45d460f772406/src/shells.rs#L118-L139), [one-tick assertion](https://github.com/ggand0/flanks/blob/7250037cb8321078dfc39bc71cc45d460f772406/src/shells.rs#L183-L217).
- [Swept arrow/body collision](https://github.com/ggand0/flanks/blob/7250037cb8321078dfc39bc71cc45d460f772406/src/arrows.rs#L515-L610), [directional missile protection](https://github.com/ggand0/flanks/blob/7250037cb8321078dfc39bc71cc45d460f772406/src/arrows.rs#L673-L710).
- [Formation tests](https://github.com/ggand0/flanks/blob/7250037cb8321078dfc39bc71cc45d460f772406/src/formation.rs#L1288-L1510), [navigation](https://github.com/ggand0/flanks/blob/7250037cb8321078dfc39bc71cc45d460f772406/src/nav.rs), [individual/group routes](https://github.com/ggand0/flanks/blob/7250037cb8321078dfc39bc71cc45d460f772406/src/sim/route.rs).
- [Unit block/parry clips](https://github.com/ggand0/flanks/blob/7250037cb8321078dfc39bc71cc45d460f772406/src/unit_glb.rs#L1062-L1101), [guard timing shared with the renderer](https://github.com/ggand0/flanks/blob/7250037cb8321078dfc39bc71cc45d460f772406/src/render_units_gpu.rs#L239-L246).

## Current content and extension burden

The unit kinds are exactly **heavy foot, light foot, spear foot and archer foot**. The code explicitly documents a two-bit kind field in the spatial grid and says a fifth kind requires widening it. Ranged stats remain global archer-only constants. The current weapon enum is sword/spear; a bow is a separate ranged behavior. There are no implemented cavalry, mounted-archer, firearm, multiweapon-inventory or modern-suppression capabilities to assume from this review. [Unit kinds and weapon enum](https://github.com/ggand0/flanks/blob/7250037cb8321078dfc39bc71cc45d460f772406/src/unit_types.rs#L1-L33).

Bow ammunition, draw time and reload already have discrete states: 30 arrows, 45 draw ticks and 240 reload ticks at 30 Hz. These are bow-cycle semantics informed by Medieval II: Total War, not evidence of firearm magazine/reload or historical calibration across eras. [Missile constants](https://github.com/ggand0/flanks/blob/7250037cb8321078dfc39bc71cc45d460f772406/src/unit_types.rs#L33-L91).

Adoption would bring useful infantry, formation and animation machinery, but also require broad changes to kinds, equipment, mobility, scenarios, rendering/import integration and BattleLab's UI/rewind/data model. Selective borrowing or a proof branch is more justified than declaring this a ready all-era foundation. The permissive licenses make either possible while preserving notices.

## Actual test coverage versus apparent coverage

The tree contains **143 source-level `#[test]` declarations**, including one ignored bracing/contact diagnostic, and **6 integration tests** in `tests/headless.rs`. These are source counts; only tests reported as executed in the result JSON may be counted as passed.

The six integration tests cover deterministic repeats of a 260-man wall path scene, a 4,000-man AI battle, a 4,000-man scripted front scene, invariance under six worker threads, CLI exits/final hashes and army-size limits. `FL_UNITS=2000` means 2,000 per team, as independently confirmed by the startup log. Their maximum horizon is **600 ticks = 20 simulated seconds**. They compare hashes and exit status; they do not assert good tactical choices or a battle winner. [Integration tests](https://github.com/ggand0/flanks/blob/7250037cb8321078dfc39bc71cc45d460f772406/tests/headless.rs), [30 Hz clock](https://github.com/ggand0/flanks/blob/7250037cb8321078dfc39bc71cc45d460f772406/src/game_state.rs#L259-L268).

A particularly useful gap: the front scenario orders contact after 3 seconds, holds a regiment at 35 seconds, and measures 20 seconds of drift before a salient order at 55 seconds. The 20-second integration run never reaches either the hold or salient checks. Even the later drift measurement is logged rather than asserted against an acceptance threshold. This is a reason to run the requested longer small contact case, not a reason to discount the determinism tests. [Front scenario](https://github.com/ggand0/flanks/blob/7250037cb8321078dfc39bc71cc45d460f772406/src/scenes/front.rs#L13-L105).

## Build attempt and reproduction

No Rust toolchain was initially installed. An isolated Rust 1.95.0 minimal toolchain was installed under this research directory. The pinned source was built with `--locked`; development optimization was set to zero and debug info disabled to bound the first compile. This is not a performance build.

The first build stopped at absent `wayland-client.pc`, before tests ran. A cached retry after locally extracting development files found Wayland and then stopped at missing transitive `libffi.pc`. `setup-native.py` records the official Debian package URLs, hashes and local extraction. It makes no system installation and leaves the FLANKS source unchanged. The final build with all five development packages succeeded in 3m29s of cached compilation.

The first execution of all six tests then failed for two setup reasons: the host's inherited `RUST_LOG=warn,codex_exec_server::remote=info` suppressed the hash lines asserted by four tests; two wall-path tests needed the actual `hill_height.png` LFS object and instead tried to decode its text pointer as a PNG. The complete initial test failures are preserved in `headless-tests-initial-setup-failure.log`. The 114,536-byte pinned heightmap was retrieved from Git LFS and verified against SHA-256 `381bb27f625a316488686bb26374f62025e9ab6b93761a5332266b1d852d9e94`; the corrected invocation explicitly sets `RUST_LOG=info`. The final run completed with **6 passed, 0 failed, 0 ignored in 67.97 seconds**, exit 0. These initial failures must not be represented as combat or movement failures. The 143 embedded source tests were inventoried but not run in this task.

The extra contact observation completed on the unchanged source: **4,000 initial soldiers, 2,700 ticks / 90 simulated seconds**, exit 0; contact, hold and salient stages all ran. The held regiment's centroid moved **2.23 metres over 20 seconds**. The end hash was `cb56c601b6b21361`, with 1,890 unit records remaining and outcome `undecided`. The reported run took 32.64 wall-clock seconds (32.995 including process startup). This unoptimized, diagnostic-heavy run partly overlapped the integration test run, so its speed is not a comparative performance benchmark. The measured drift is an observation without an imposed acceptance threshold.

To reproduce after a normal Linux Rust/Bevy development setup:

```sh
git checkout 7250037cb8321078dfc39bc71cc45d460f772406
RUST_LOG=info cargo test --locked --test headless
RUST_LOG=info FL_TEST_FRONT=1 FL_UNITS=2000 FL_REG_SIZE=200 FL_HASH=150 NO_COLOR=1 \
  target/debug/flanks --headless --ticks 2700 --seed 1
```

The final command is a 90-simulated-second formation/contact observation. Completion and a logged drift value are useful measurements; they do not establish that every regiment maneuvered correctly. A successful headless test also says nothing about windowed GPU rendering, input usability, browser portability, audio licensing, or a 10,000–200,000-agent performance target.
