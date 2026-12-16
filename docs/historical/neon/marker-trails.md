# Flight View — Simulated Marker Projectile Trails (Issue #42)

## Overview
`FlightView` (`packages/renderer/src/FlightView.ts`) is an optional, purely read-only spectator overlay for simulated marker projectile flights. It is disabled by default, mutates zero simulation state, works without any new art packs, and disposes all GPU buffers cleanly when toggled off.

## How to Launch & Toggle
- **Enable**: `renderer.setFlightView(true)` (or `renderer.setFlightView(true, groupIndex)` to focus a single group while dimming other flights).
- **Disable**: `renderer.setFlightView(false)` (immediately clears history and disposes line geometry/materials).
- **Inspect stats**: `renderer.getFlightViewStats()` reports `{ enabled, lastTick, authoritativeActiveCount, trackedActiveCount, trackedFadingCount, sampledFlightsTotal, unsampledGapCount, renderedSegments, focusGroup, stopCauseSource }`.

## Honesty & Safety Guarantees
- **No fabricated stop causes**: `advanceFlights()` in `packages/simulation-core/src/v3/flights.ts` does not emit stop-cause events. When a flight leaves the compacted pool, `FlightView` marks `stopCause: 'unknown_unemitted'` and never guesses a hit from disappearing near an agent or extends a line to an intended target.
- **No pooled-slot cross-wiring**: continuing flights are matched by `(sourceAgentId, side, maxDuration, vx, vz)`, strictly increasing `age`, and `projPrev == lastPos` (on contiguous ticks). Reused slots or same-tick launches never connect.
- **No lines across unsampled gaps or barriers**: sparse worker updates (`tickDelta > 1`) set `unsampledBefore = true` and omit the unrecorded bridge; every rendered segment is checked against `sim.terrain.barrierTime(..., 0.12)` and skipped if a real barrier lies in between.
- **Phone & contrast legibility**: dual-stroke dark slate casing (`#0f172a`) beneath high-contrast team cores (`#ff9f1c` vs `#38bdf8`) reads cleanly over both pale streets and dark roofs at `390x844` and `1280x720`.

## Minimal Read-Only Interface Proposal (Optional Future Worker Hook)
If Astra later wants exact stop-cause labels (`'contact' | 'barrier' | 'expired'`) in the playback worker without sending full world state every frame, a minimal read-only ring buffer of `{ tick, sourceAgentId, side, endX, endZ, cause }` (capped at 64 entries per tick, drained by the UI) would let `FlightView` replace `'unknown_unemitted'` with authoritative causes.
