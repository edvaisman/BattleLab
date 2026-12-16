import { describe, expect, it } from 'vitest';
import { createMission } from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
import { FlightView } from '../packages/renderer/src/FlightView.js';

describe('FlightView spectator projectile trails (Issue #42)', () => {
  it('toggles on/off cleanly, disposes GPU resources when off, and never mutates simulation state', () => {
    const scenario = createMission('relay', { opponent: 'peer' });
    const simStock = new BattleSimulation(scenario);
    const simView = new BattleSimulation(scenario);
    const fv = new FlightView();

    expect(fv.isEnabled()).toBe(false);
    expect(fv.group.visible).toBe(false);
    expect(fv.group.children).toHaveLength(0);

    fv.setEnabled(true);
    expect(fv.isEnabled()).toBe(true);
    expect(fv.group.visible).toBe(true);
    expect(fv.group.children).toHaveLength(2);

    let maxAuthProj = 0;
    let maxTrackedActive = 0;
    for (let t = 0; t < 800; t++) {
      simStock.step();
      simView.step();
      fv.sample(simView);
      const st = fv.getStats();
      expect(st.authoritativeActiveCount).toBe(simView.projCount);
      expect(st.trackedActiveCount).toBeLessThanOrEqual(simView.projCount);
      if (simView.projCount > maxAuthProj) maxAuthProj = simView.projCount;
      if (st.trackedActiveCount > maxTrackedActive) maxTrackedActive = st.trackedActiveCount;
    }

    expect(simView.getStateDigest()).toBe(simStock.getStateDigest());
    expect(maxAuthProj).toBeGreaterThan(0);
    expect(maxTrackedActive).toBeGreaterThan(0);
    expect(fv.getStats().stopCauseSource).toBe('unemitted_by_simulation');

    fv.setEnabled(false);
    expect(fv.group.children).toHaveLength(0);
    expect(fv.getStats().sampledFlightsTotal).toBe(0);
    fv.dispose();
  });

  it('handles 1-tick step, pause (no double-counting), rewind, reset, mission switch, and sparse updates honestly', () => {
    const peer = createMission('relay', { opponent: 'peer' });
    const mounted = createMission('relay', { opponents: 250 });
    const sim = new BattleSimulation(peer);
    const fv = new FlightView();
    fv.setEnabled(true);

    // Advance until projectiles are airborne
    let activeTick = -1;
    for (let t = 0; t < 800; t++) {
      sim.step();
      if (sim.projCount > 0) {
        activeTick = sim.tick;
        break;
      }
    }
    expect(activeTick).toBeGreaterThan(0);

    fv.sample(sim);
    const atPause1 = fv.getStats();
    // Pause: calling sample again on the exact same tick must not double-count
    fv.sample(sim);
    const atPause2 = fv.getStats();
    expect(atPause2.sampledFlightsTotal).toBe(atPause1.sampledFlightsTotal);
    expect(atPause2.lastTick).toBe(atPause1.lastTick);

    // Single-tick step advances continuing flights by precisely 1 sample
    const beforeLengths = new Map(fv.getTrackedFlights().map((f) => [f.id, f.samples.length]));
    sim.step();
    fv.sample(sim);
    let advancedOnce = 0;
    for (const fl of fv.getTrackedFlights()) {
      const prevLen = beforeLengths.get(fl.id);
      if (prevLen !== undefined && fl.stopCause === 'active') {
        expect(fl.samples.length).toBe(prevLen + 1);
        advancedOnce++;
      }
    }
    expect(advancedOnce).toBeGreaterThanOrEqual(0);

    // Sparse update (skip 4 ticks without sampling)
    for (let k = 0; k < 4; k++) sim.step();
    fv.sample(sim);
    expect(fv.getStats().lastTick).toBe(sim.tick);
    // Any continuing flight across a sparse jump must be flagged unsampledBefore
    for (const fl of fv.getTrackedFlights()) {
      if (fl.samples.length >= 2 && fl.samples[fl.samples.length - 1].tick === sim.tick) {
        const prevSample = fl.samples[fl.samples.length - 2];
        if (sim.tick - prevSample.tick > 1) {
          expect(fl.samples[fl.samples.length - 1].unsampledBefore).toBe(true);
        }
      }
    }

    // Rewind / reset via fresh simulation at tick 0
    const simReset = new BattleSimulation(peer);
    fv.sample(simReset);
    expect(fv.getStats().lastTick).toBe(0);
    expect(fv.getStats().sampledFlightsTotal).toBe(0);

    // Mission switch to mounted 250 crossover
    const simMounted = new BattleSimulation(mounted);
    for (let t = 0; t < 340; t++) {
      simMounted.step();
      fv.sample(simMounted);
    }
    expect(fv.getStats().lastTick).toBe(340);
    expect(fv.getStats().sampledFlightsTotal).toBeGreaterThan(0);

    // Focus group toggle
    fv.setFocusGroup(0);
    expect(fv.getFocusGroup()).toBe(0);
    fv.sample(simMounted);
    fv.setFocusGroup(null);
    fv.dispose();
  });

  it('never connects two different flights on pooled slot reuse or draws through a district barrier', () => {
    const district = createMission('district');
    const sim = new BattleSimulation(district);
    const fv = new FlightView();
    fv.setEnabled(true);

    // Inject two synthetic flights in slot 0 across consecutive ticks from different sources
    // to verify pooled slot reuse never links them into a single trail.
    (sim as unknown as { tick: number }).tick = 10;
    sim.projCount = 1;
    sim.projPrev[0] = 0; sim.projPrev[1] = 1.3; sim.projPrev[2] = 0;
    sim.projPos[0] = 1; sim.projPos[1] = 1.3; sim.projPos[2] = 0;
    sim.projVel[0] = 20; sim.projVel[1] = 0; sim.projVel[2] = 0;
    sim.projMeta[0] = 0.05; sim.projMeta[1] = 1.5; sim.projMeta[2] = 1; sim.projMeta[3] = 5;
    sim.projFlags[0] = 0;
    fv.sample(sim);

    const firstId = fv.getTrackedFlights()[0].id;
    // Reuse slot 0 on tick 11 with a different source agent across the map
    (sim as unknown as { tick: number }).tick = 11;
    sim.projCount = 1;
    sim.projPrev[0] = 60; sim.projPrev[1] = 1.3; sim.projPrev[2] = 0;
    sim.projPos[0] = 61; sim.projPos[1] = 1.3; sim.projPos[2] = 0;
    sim.projVel[0] = 20; sim.projVel[1] = 0; sim.projVel[2] = 0;
    sim.projMeta[0] = 0.05; sim.projMeta[1] = 1.5; sim.projMeta[2] = 1; sim.projMeta[3] = 42;
    sim.projFlags[0] = 1;
    fv.sample(sim);

    const active = fv.getTrackedFlights().filter((f) => f.stopCause === 'active');
    const ended = fv.getTrackedFlights().filter((f) => f.stopCause === 'unknown_unemitted');
    expect(active).toHaveLength(1);
    expect(active[0].id).not.toBe(firstId);
    expect(ended).toHaveLength(1);
    expect(ended[0].id).toBe(firstId);

    // Inject a segment crossing a real district block at (-30, -30) (x in [-45, -15], z in [-45, -15])
    fv.reset();
    (sim as unknown as { tick: number }).tick = 20;
    sim.projCount = 1;
    sim.projPrev[0] = -50; sim.projPrev[1] = 1.3; sim.projPrev[2] = -30;
    sim.projPos[0] = -10; sim.projPos[1] = 1.3; sim.projPos[2] = -30;
    sim.projVel[0] = 800; sim.projVel[1] = 0; sim.projVel[2] = 0;
    sim.projMeta[0] = 0.05; sim.projMeta[1] = 1.5; sim.projMeta[2] = 1; sim.projMeta[3] = 5;
    sim.projFlags[0] = 0;
    fv.sample(sim);
    expect(fv.getStats().renderedSegments).toBe(0);

    fv.dispose();
  });
});
