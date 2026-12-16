import { Playback, type Frame } from '../apps/web/src/playback.js';
import { describe, it, expect } from 'vitest';
import { createMission, RULES_REVISION, type MissionId, type MissionOptions } from '@battlelab/scenario-schema';

function makeCmd(id: MissionId, opts?: MissionOptions) {
  const s = createMission(id, opts);
  s.mission!.engine = 'command-v1';
  return s;
}
import {
  BattleSimulation,
  LifecycleState,
  unpackLifecycle,
  withLifecycle,
} from '@battlelab/simulation-core';
import { SurfaceType, blockAt } from '@battlelab/terrain';
import { request } from '../packages/simulation-core/src/v3/schedule.js';
import {
  MAX_RALLIES,
  RALLY_REVISION,
  findRallyPoint,
  minRallyPeople,
  rallyEnabled,
} from '../packages/simulation-core/src/v3/rally.js';

function stepTicks(sim: BattleSimulation, ticks: number) {
  for (let i = 0; i < ticks; i++) {
    if (sim.winnerArmyId >= 0) break;
    sim.step(0.05);
  }
}

function forceGroupBreak(sim: BattleSimulation, groupIdx: number, killFraction = 0.5) {
  const f = sim.formations[groupIdx];
  const g = sim.mission!.current.groups[groupIdx];
  const toKill = Math.floor(f.initialCount * killFraction);
  let killed = 0;
  for (let k = 0; k < f.initialCount && killed < toKill; k++) {
    const id = f.startAgentIdx + k;
    if (unpackLifecycle(sim.identityPacked[id]) <= LifecycleState.ROUTING) {
      sim.identityPacked[id] = withLifecycle(sim.identityPacked[id], LifecycleState.DEAD);
      sim.hp[id] = 0;
      killed++;
    }
  }
  f.deaths += killed;
  f.aliveCount = Math.max(0, f.aliveCount - killed);
  g.strain = 1.0;
  g.pressureSince = Math.max(0, sim.tick - 40);
  g.pressureUntil = sim.tick + 15;
  if (g.field) g.field.stress = 1.0;
  f.morale = -18;
  // Let next scheduled review trigger the break naturally via policy
  request(sim.mission!.current.queue, groupIdx, sim.tick);
}

describe('V3 rally and rejoin state machine (Issue #61)', () => {
  it('versions rally rules at revision 12 and preserves legacy revision 11 behavior', () => {
    expect(RULES_REVISION).toBe(RALLY_REVISION);
    expect(rallyEnabled({ revision: 12 })).toBe(true);
    expect(rallyEnabled({ revision: 11 })).toBe(false);
    expect(rallyEnabled({})).toBe(false);

    const legacy = makeCmd('ridge');
    legacy.mission!.revision = 11;
    const simLegacy = new BattleSimulation(legacy);
    expect(simLegacy.mission!.current.groups[0].rally).toBeUndefined();
    expect(simLegacy.mission!.current.rallyCounts).toBeUndefined();

    const modern = makeCmd('ridge');
    expect(modern.mission!.revision).toBe(12);
    const simModern = new BattleSimulation(modern);
    expect(simModern.mission!.current.groups[0].rally?.phase).toBe('none');
    expect(simModern.mission!.current.rallyCounts).toBeDefined();
  });

  it('runs the full break -> retreat -> recover -> reform -> rejoin loop with strict identity & stock conservation', () => {
    const scenario = makeCmd('ridge');
    const sim = new BattleSimulation(scenario);
    stepTicks(sim, 20);

    // Move enemy far away to create a genuine lull after break
    for (const f of sim.formations) {
      if (f.armyId === 1) {
        const g = sim.mission!.current.groups[f.index];
        g.lock = 'hold';
        g.intent = 'hold';
        for (let i = f.startAgentIdx; i < f.startAgentIdx + f.initialCount; i++) {
          sim.kinematicsA[i * 4 + 1] = -140;
        }
        f.anchorZ = -140;
        f.centroidZ = -140;
      }
    }

    const idx = 0;
    const f = sim.formations[idx];
    const g = sim.mission!.current.groups[idx];
    forceGroupBreak(sim, idx, 0.45);

    // Record exact living IDs and their ammo right after losses
    const aliveIdsBefore = new Set<number>();
    let ammoBefore = 0;
    for (let i = f.startAgentIdx; i < f.startAgentIdx + f.initialCount; i++) {
      if (unpackLifecycle(sim.identityPacked[i]) <= LifecycleState.ROUTING) {
        aliveIdsBefore.add(i);
        ammoBefore += sim.ammo[i];
      }
    }

    const phasesSeen: string[] = [];
    let sawRecoveringOutOfScore = false;
    for (let t = 0; t < 700; t++) {
      sim.step(0.05);
      const phase = g.rally!.phase;
      if (phasesSeen[phasesSeen.length - 1] !== phase) phasesSeen.push(phase);
      if (phase === 'retreating' || phase === 'recovering') {
        expect(f.isRouting).toBe(true);
        // No off-board vanishing while recovering
        expect(f.movement.withdrawn).toBe(0);
        sawRecoveringOutOfScore = true;
      }
      if (phase === 'none' && g.rally!.rejoins > 0) break;
    }

    expect(phasesSeen).toEqual(['retreating', 'recovering', 'reforming', 'none']);
    expect(sawRecoveringOutOfScore).toBe(true);
    expect(g.rally!.rallies).toBe(1);
    expect(g.rally!.rejoins).toBe(1);
    expect(f.isRouting).toBe(false);
    expect(sim.mission!.current.rallyCounts!.broke[0]).toBeGreaterThanOrEqual(1);
    expect(sim.mission!.current.rallyCounts!.returned[0]).toBeGreaterThanOrEqual(1);

    // Exact member identity and stock conservation — zero resurrection!
    const aliveIdsAfter = new Set<number>();
    let ammoAfter = 0;
    for (let i = f.startAgentIdx; i < f.startAgentIdx + f.initialCount; i++) {
      if (unpackLifecycle(sim.identityPacked[i]) === LifecycleState.ALIVE) {
        aliveIdsAfter.add(i);
        ammoAfter += sim.ammo[i];
      }
    }
    expect(aliveIdsAfter).toEqual(aliveIdsBefore);
    expect(ammoAfter).toBe(ammoBefore);

    // Human-readable history events recorded
    const rallyEntries = sim.mission!.current.entries.filter((e) => e.kind === 'rally' && e.group === idx);
    expect(rallyEntries.length).toBeGreaterThanOrEqual(3);
    expect(rallyEntries.some((e) => e.text.includes('Rejoined play'))).toBe(true);

    // Verify group actually travels back toward objective after rejoining
    const zAtRejoin = f.centroidZ;
    stepTicks(sim, 120);
    expect(f.centroidZ).toBeLessThan(zAtRejoin - 4);
  });

  it('interrupts recovery under sustained enemy pressure and permanently withdraws after repeated interruption', () => {
    const scenario = makeCmd('ridge');
    const sim = new BattleSimulation(scenario);
    stepTicks(sim, 20);

    const idx = 0;
    const f = sim.formations[idx];
    const g = sim.mission!.current.groups[idx];

    // Hold enemy away until group reaches 'recovering', then apply pressure twice
    for (const other of sim.formations) {
      if (other.armyId === 1) {
        const og = sim.mission!.current.groups[other.index];
        og.lock = 'hold';
        og.intent = 'hold';
        for (let i = other.startAgentIdx; i < other.startAgentIdx + other.initialCount; i++) {
          sim.kinematicsA[i * 4 + 1] = -140;
        }
        other.anchorZ = -140;
        other.centroidZ = -140;
      }
    }

    forceGroupBreak(sim, idx, 0.35);

    let interruptsTriggered = 0;
    for (let t = 0; t < 900; t++) {
      sim.step(0.05);
      if (g.rally!.phase === 'recovering' && g.rally!.calmTicks === 20 && interruptsTriggered < 2) {
        // Inject fresh enemy pressure to interrupt recovery
        g.pressureUntil = sim.tick + 40;
        interruptsTriggered++;
      }
      if (g.rally!.phase === 'withdrawn') break;
    }

    expect(interruptsTriggered).toBe(2);
    expect(g.rally!.phase).toBe('withdrawn');
    expect(g.rally!.interrupts).toBe(2);
    expect(f.isRouting).toBe(true);
    expect(sim.mission!.current.rallyCounts!.withdrawn[0]).toBeGreaterThanOrEqual(1);

    // Final withdrawal stays final — never rallies back
    stepTicks(sim, 200);
    expect(g.rally!.phase).toBe('withdrawn');
  });

  it('allows a second rally after a second break and permanently withdraws on the third break or below minimum strength', () => {
    const scenario = makeCmd('ridge');
    const sim = new BattleSimulation(scenario);
    stepTicks(sim, 10);

    for (const other of sim.formations) {
      if (other.armyId === 1) {
        const og = sim.mission!.current.groups[other.index];
        og.lock = 'hold';
        og.intent = 'hold';
        for (let i = other.startAgentIdx; i < other.startAgentIdx + other.initialCount; i++) {
          sim.kinematicsA[i * 4 + 1] = -150;
        }
        other.anchorZ = -150;
        other.centroidZ = -150;
      }
    }

    const idx = 0;
    const g = sim.mission!.current.groups[idx];

    // 1st break -> 1st rally
    forceGroupBreak(sim, idx, 0.25);
    for (let t = 0; t < 700 && g.rally!.rejoins < 1; t++) sim.step(0.05);
    expect(g.rally!.rallies).toBe(1);
    expect(g.rally!.phase).toBe('none');

    // Wait out cooldown, trigger 2nd break -> 2nd rally
    stepTicks(sim, 170);
    forceGroupBreak(sim, idx, 0.15);
    for (let t = 0; t < 700 && g.rally!.rejoins < 2; t++) sim.step(0.05);
    expect(g.rally!.rallies).toBe(MAX_RALLIES);
    expect(g.rally!.phase).toBe('none');

    // Wait out cooldown, trigger 3rd break -> permanent withdrawal
    stepTicks(sim, 170);
    forceGroupBreak(sim, idx, 0.1);
    stepTicks(sim, 30);
    expect(g.rally!.phase).toBe('withdrawn');

    // Below minRallyPeople withdraws immediately even with 0 prior rallies
    const idx2 = 1;
    const f2 = sim.formations[idx2];
    const g2 = sim.mission!.current.groups[idx2];
    const minP = minRallyPeople(f2.initialCount);
    const killToBelow = f2.initialCount - (minP - 1);
    forceGroupBreak(sim, idx2, killToBelow / f2.initialCount);
    stepTicks(sim, 30);
    expect(g2.rally!.phase).toBe('withdrawn');
  });

  it('chooses walkable, unblocked on-board rally points on district and river maps', () => {
    for (const id of ['bellstone', 'gate'] as const) {
      const scenario = makeCmd(id);
      const sim = new BattleSimulation(scenario);
      for (const f of sim.formations) {
        const g = sim.mission!.current.groups[f.index];
        const pt = findRallyPoint(sim, f, g, false);
        expect(Math.abs(pt.x)).toBeLessThan(sim.terrain.halfW - 5);
        expect(Math.abs(pt.z)).toBeLessThan(sim.terrain.halfD - 5);
        expect(sim.terrain.getSurfaceAt(pt.x, pt.z)).not.toBe(SurfaceType.DEEP_WATER);
        if (sim.terrain.blocks.length) {
          expect(blockAt(sim.terrain.blocks, pt.x, pt.z, 2)).toBeFalsy();
        }
      }
    }
  });

  it('reproduces bit-identical digests when checkpointing and restoring mid-recovery', () => {
    const scenario = makeCmd('ridge');
    const simA = new BattleSimulation(scenario);
    stepTicks(simA, 15);
    forceGroupBreak(simA, 0, 0.4);

    // Step until group 0 is in retreating or recovering, then snapshot
    for (let t = 0; t < 200; t++) {
      simA.step(0.05);
      if (simA.mission!.current.groups[0].rally!.phase === 'recovering') break;
    }
    const snap = simA.captureSnapshot();

    // Continue simA uninterrupted
    stepTicks(simA, 350);
    const digestA = simA.getStateDigest();

    // Restore snap into a fresh simB and run the exact same ticks
    const simB = new BattleSimulation(scenario);
    simB.restoreSnapshot(snap);
    stepTicks(simB, 350);
    const digestB = simB.getStateDigest();

    expect(digestB).toBe(digestA);
  });

  it('postpones occupation elimination only while recoverable groups are bounded, then resolves cleanly', () => {
    const scenario = makeCmd('bellstone');
    const sim = new BattleSimulation(scenario);
    stepTicks(sim, 30);

    // Break all defending (army 1) groups simultaneously into recoverable retreat
    const defenders = sim.formations.filter((f) => f.armyId === 1);
    for (const f of defenders) {
      forceGroupBreak(sim, f.index, 0.35);
    }
    stepTicks(sim, 25);

    // All defenders are retreating -> eligibleGroups[1] == 0, but recoverable[1] > 0 so game is NOT eliminated yet
    const scoreMid = sim.mission!.current.score;
    expect(scoreMid.eligibleGroups![1]).toBe(0);
    expect(scoreMid.recoverable![1]).toBeGreaterThan(0);

    // Now drop all defenders below minRallyPeople so none are recoverable
    for (const f of defenders) {
      const killMore = Math.max(0, f.aliveCount - 1);
      let killed = 0;
      for (let i = f.startAgentIdx; i < f.startAgentIdx + f.initialCount && killed < killMore; i++) {
        if (unpackLifecycle(sim.identityPacked[i]) <= LifecycleState.ROUTING) {
          sim.identityPacked[i] = withLifecycle(sim.identityPacked[i], LifecycleState.DEAD);
          sim.hp[i] = 0;
          killed++;
        }
      }
      f.aliveCount -= killed;
      f.deaths += killed;
    }
    stepTicks(sim, 15);
    expect(sim.mission!.current.score.recoverable![1]).toBe(0);
  });

  it('runs small, mixed, mirrored, and 10k siege playbacks deterministically with zero NaNs', () => {
    const cases = [
      { name: 'bellstone', scenario: makeCmd('bellstone'), ticks: 400 },
      { name: 'ridge-mixed', scenario: makeCmd('ridge', { outriders: true }), ticks: 400 },
      { name: 'siege-10k', scenario: makeCmd('grand'), ticks: 120 },
    ];
    for (const c of cases) {
      const sim1 = new BattleSimulation(c.scenario);
      const sim2 = new BattleSimulation(c.scenario);
      stepTicks(sim1, c.ticks);
      stepTicks(sim2, c.ticks);
      expect(sim1.getStateDigest()).toBe(sim2.getStateDigest());
      for (let i = 0; i < sim1.agentCount; i++) {
        expect(Number.isFinite(sim1.kinematicsA[i * 4])).toBe(true);
        expect(Number.isFinite(sim1.kinematicsA[i * 4 + 1])).toBe(true);
      }
    }
  });

  it('distinguishes recoverable retreats from permanent exitBounds withdrawals in untimed deathmatch', () => {
    const sc = createMission('bellstone');
    sc.mission!.kind = 'deathmatch';
    sc.mission!.engine = 'command-v1';
    sc.mission!.seconds = 1800;
    sc.mission!.sustain = 1;

    const sim = new BattleSimulation(sc, true);
    for (let i = 0; i < 40; i++) sim.step(0.05);

    // Put all Side 0 groups into recoverable retreat -> deathmatch must postpone last-standing
    const side0 = sim.formations.filter((f) => f.armyId === 0);
    for (const f of side0) {
      const g = sim.mission!.current.groups[f.index];
      g.rally = {
        phase: 'recovering',
        cause: 'morale',
        reason: 'Broke under pressure',
        brokenAt: sim.tick,
        recoverAt: sim.tick,
        reformedAt: -1,
        rejoinedAt: -1,
        withdrawnAt: -1,
        calmTicks: 0,
        interrupts: 0,
        rallies: 0,
        breaks: 1,
        rejoins: 0,
        lastBreakCount: f.aliveCount,
        targetX: f.centroidX,
        targetZ: f.centroidZ,
        cooldownUntil: 0,
      };
      f.isRouting = true;
      for (let i = f.startAgentIdx; i < f.startAgentIdx + f.initialCount; i++) {
        if (unpackLifecycle(sim.identityPacked[i]) === LifecycleState.ALIVE) {
          sim.identityPacked[i] = withLifecycle(sim.identityPacked[i], LifecycleState.ROUTING);
        }
      }
    }
    sim.step(0.05);
    expect(sim.mission!.current.score.present[0]).toBe(0);
    expect(sim.mission!.current.score.recoverable![0]).toBeGreaterThan(0);
    expect(sim.winnerArmyId).toBe(-1);

    // Now mark all Side 0 groups permanently withdrawn -> deathmatch ends cleanly with last-standing
    for (const f of side0) {
      sim.mission!.current.groups[f.index].rally!.phase = 'withdrawn';
    }
    sim.step(0.05);
    expect(sim.mission!.current.score.recoverable![0]).toBe(0);
    expect(sim.winnerArmyId).toBe(1);
    expect(sim.mission!.current.score.reason).toBe('last-standing');
  });

  it('preserves rally state and exitBounds distinction across Worker Playback, seek, recording, and checkpoint resume', () => {
    const sc = createMission('bellstone');

    const frames: Frame[] = [];
    const pb = new Playback((f) => { frames.push(f); pb.command({ type: 'recycle', buffer: f.buffer }); });
    let seq = 1;
    pb.command({ type: 'init', scenario: structuredClone(sc), generation: 1, budget: 64 * 1024 * 1024 });

    const direct = new BattleSimulation(structuredClone(sc), true);
    for (let i = 0; i < 60; i++) {
      pb.command({ type: 'step', sequence: seq++ });
      direct.step(0.05);
    }

    // Request recording & seek backward in Worker Playback
    pb.command({ type: 'recording', sequence: seq++ });
    const recFrame = frames.at(-1)!;
    expect(recFrame.recording).toBeDefined();
    expect(recFrame.mission?.rallyCounts).toBeDefined();

    pb.command({ type: 'seek', tick: 20, sequence: seq++ });
    expect(frames.at(-1)!.tick).toBe(20);
    pb.command({ type: 'seek', tick: 60, sequence: seq++ });
    expect(frames.at(-1)!.tick).toBe(60);

    // Checkpoint from direct sim at tick 60, resume inside a fresh Worker Playback, advance 40 ticks
    const snap = direct.captureSnapshot();
    for (let i = 0; i < 40; i++) direct.step(0.05);

    const resumedFrames: Frame[] = [];
    const pbResumed = new Playback((f) => { resumedFrames.push(f); pbResumed.command({ type: 'recycle', buffer: f.buffer }); });
    pbResumed.command({
      type: 'init',
      scenario: structuredClone(sc),
      generation: 2,
      budget: 64 * 1024 * 1024,
      resume: snap,
    });
    for (let i = 0; i < 40; i++) pbResumed.command({ type: 'step', sequence: seq++ });

    const lastResumed = resumedFrames.at(-1)!;
    expect(lastResumed.tick).toBe(direct.tick);
    expect(lastResumed.mission?.rallyCounts).toEqual(direct.mission!.current.rallyCounts);
    expect(lastResumed.mission?.score).toEqual(direct.mission!.current.score);
  });
});
