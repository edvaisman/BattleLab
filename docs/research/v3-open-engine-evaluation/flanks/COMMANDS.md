# Exact FLANKS execution record

All files and changes were confined to `/workspace/scratch/2a7a15bafccd/v3-research/flanks`. No production project edits or remote writes. The final FLANKS Git working tree was clean.

## Source retrieval and toolchain

From `/workspace/scratch/2a7a15bafccd`:

```sh
GIT_LFS_SKIP_SMUDGE=1 git \
  -c http.sslCAInfo=/opt/codex/browser-runtime/acs-proxy-ca-bundle.pem \
  clone --depth 1 --single-branch https://github.com/ggand0/flanks.git v3-research/flanks/repo
```

`git rev-parse HEAD` returned `7250037cb8321078dfc39bc71cc45d460f772406`. No `AGENTS.md` was present in the tree.

Rustup was downloaded from `https://static.rust-lang.org/rustup/dist/x86_64-unknown-linux-gnu/rustup-init` using the runtime CA bundle and run from the FLANKS research directory:

```sh
CARGO_HOME=/workspace/scratch/2a7a15bafccd/v3-research/flanks/cargo \
RUSTUP_HOME=/workspace/scratch/2a7a15bafccd/v3-research/flanks/rustup \
./rustup-init -y --profile minimal --default-toolchain 1.95.0 --no-modify-path
```

Verified `rustc 1.95.0 (59807616e 2026-04-14)`.

## Build

The first build failed on missing `wayland-client.pc`; the second on its missing `libffi.pc` dependency. `python setup-native.py` downloaded and extracted five official Debian development packages locally. Exact URLs, bytes, SHA-256 values and runtime-link targets are recorded in `native-setup-result.json`. No global package installation was performed.

The final build invocation from `repo/` used these environment values:

```sh
export CARGO_HOME=/workspace/scratch/2a7a15bafccd/v3-research/flanks/cargo
export RUSTUP_HOME=/workspace/scratch/2a7a15bafccd/v3-research/flanks/rustup
export CARGO_HTTP_CAINFO=/opt/codex/browser-runtime/acs-proxy-ca-bundle.pem
export PKG_CONFIG_PATH=/workspace/scratch/2a7a15bafccd/v3-research/flanks/native/usr/lib/x86_64-linux-gnu/pkgconfig
export PKG_CONFIG_SYSROOT_DIR=/workspace/scratch/2a7a15bafccd/v3-research/flanks/native
export LIBRARY_PATH=/workspace/scratch/2a7a15bafccd/v3-research/flanks/native/usr/lib/x86_64-linux-gnu
/workspace/scratch/2a7a15bafccd/v3-research/flanks/cargo/bin/cargo \
  test --locked --test headless \
  --config 'profile.dev.package."*".opt-level=0' \
  --config 'profile.dev.opt-level=0' \
  --config 'profile.dev.debug=0' --jobs 4
```

Build completed in 3m29s of cached compilation. That invocation's six tests initially failed because inherited logging suppressed required INFO output and one necessary map asset was still a Git LFS text pointer. The complete build-and-test output is in `headless-tests-initial-setup-failure.log`.

## Corrected pinned asset and test run

From `repo/`:

```sh
GIT_SSL_CAINFO=/opt/codex/browser-runtime/acs-proxy-ca-bundle.pem \
git -c http.sslCAInfo=/opt/codex/browser-runtime/acs-proxy-ca-bundle.pem \
  lfs pull --include=assets/terrain/hill_height.png --exclude=
git lfs install --local --skip-smudge
git lfs checkout assets/terrain/hill_height.png
sha256sum assets/terrain/hill_height.png
RUST_LOG=info ./target/debug/deps/headless-adf725de97461fc1
```

The first LFS pull downloaded but did not check out the object because the isolated clone did not yet have a local LFS filter; the subsequent local install and checkout completed it. SHA-256 matched the pinned LFS object identifier:

```text
381bb27f625a316488686bb26374f62025e9ab6b93761a5332266b1d852d9e94
```

This final command executes the exact integration test binary produced by the successful locked Cargo build, with no recompilation or source edits. Result:

```text
test result: ok. 6 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 67.97s
```

The target binary hash in its filename is local-build-specific. A normal reproduction uses the same locked Cargo test command with `RUST_LOG=info` and the LFS heightmap available.

## Additional contact observation

From the research directory:

```sh
python run-contact.py
```

This runs the unchanged game binary with `--headless --ticks 2700 --seed 1` and explicit environment values recorded in `front-contact-result.json`. The startup log establishes `FL_UNITS=2000` means **2,000 per side / 4,000 total**, with 10 regiments per side and 200 soldiers per regiment.

```text
[front-test] all regiments ordered into contact
[front-test] regiment 6 held near the front, NO order — watching drift
[front-test] held regiment 6 drift over 20s: 2.23 m
[front-test] salient regiment 6 ordered through the line
[hash] tick 2700 n 1890 state cb56c601b6b21361
[run] ticks 2700 wall 32.64 s (2699 ticks timed) 82.7 ticks/s result undecided
```

Exit 0, all requested stages reached. The `n` field is unit records, not an independently verified living/casualty count. Drift is measured without a pass/fail threshold. Timing is not a cross-engine performance comparison: this is an unoptimized diagnostic build, with some overlap with integration test execution and no rendered frames.

## BattleLab branch verification

Read-only `git ls-remote` with the same trusted CA returned:

```text
e3e0a6b463c5fd8f059292938c0b971243c4cdd8 refs/heads/feat/astra-v2.1
d46f6b1408df8c5b1cec2e87c3ecb55e242c01a2 refs/heads/main
```

No newer committed core changes since the prior e3 review. The capability matrix and exact source links are in `BATTLELAB_GAP_MEMO.md`.
