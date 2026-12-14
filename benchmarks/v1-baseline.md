# BattleLab V1 Measured Benchmarks (`v1.0.0`)

All numbers below were **directly measured** via `pnpm bench` and active-combat scripts — no fabricated or extrapolated metrics.

## Measurement Environment

- **Runtime**: Node.js `v22.23.5` (Linux x64)
- **CPU**: Intel(R) Xeon(R) CPU @ 2.30 GHz (2 virtual cores, single-threaded JS execution)
- **Fixed Timestep**: `20 Hz` (`DT = 0.05 s`, **50.0 ms real-time budget per simulation tick**)
- **GPU Caveat**: This cloud development VM has no hardware GPU (headless Chrome uses software SwiftShader), so **GPU WebGL2 frame rates are intentionally not reported here**. Run `pnpm dev` or open the deployed GitHub Pages app on your own hardware and inspect the **Lab & Stats → Engine** tab for live local GPU FPS, frame time, and draw-call readouts.

---

## Headless CPU Simulation Benchmarks

| Scenario | Individually Simulated Agents | Window | Avg Step (ms) | p95 Step (ms) | Ticks / sec | Speed vs 20 Hz RT | State Hash |
|---|---:|---|---:|---:|---:|---:|---|
| Headless Benchmark (1,000) | 1,000 | ticks 10–310 (cold JIT start) | 5.87 ms | 21.26 ms | 170.3 | 8.52× RT | `6ebb0f68` |
| Cannae-Inspired Envelopment | 2,400 | ticks 10–310 (active melee + arrows) | 4.41 ms | 7.01 ms | 226.6 | 11.33× RT | `f9e7020a` |
| Headless Benchmark (5,000) | 5,000 | ticks 10–250 (maneuver + approach) | 7.11 ms | 9.55 ms | 140.7 | 7.03× RT | `6c6318d5` |
| Clash of Empires (10,000) — Approach | 10,000 | ticks 10–170 (maneuver + approach) | 13.44 ms | 15.13 ms | 74.4 | 3.72× RT | `62ec2b30` |
| Clash of Empires (10,000) — Active Clash | 10,000 | ticks 400–600 (902 arrows in flight + clash) | 25.77 ms | 46.98 ms | 38.8 | 1.94× RT | `4459143b` |

## Reproducing Locally

```bash
pnpm bench
```

For quick CI regression checks (1,000 agents, 120 ticks):

```bash
pnpm bench -- --quick
```
