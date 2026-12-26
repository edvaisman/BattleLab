import { describe, expect, it } from 'vitest';
import { profileGame, supplyLines } from '@battlelab/scenario-schema';
import {
  BattleSimulation,
  digestState,
  evaluateReliefChoice,
  verifyAndGuardReliefHandover,
  seedSuccessionFromSimulation,
  replaceIncapacitatedOfficer,
  advanceSuccessionTick,
  auditSuccessionInvariants,
} from '@battlelab/simulation-core';
import { S3CommandPostAdapter } from '../apps/web/src/command/s3CommandPostAdapter.js';
import {
  D66_INCLUDED_DELIVERIES,
  D66_MANIFEST_VERSION,
  D66_SEED_DEV_MAX,
  D66_SEED_MAX,
  D66_SEED_MIN,
  D66_SEED_SEALED_MIN,
  assertD66Seed,
  d50Logistics,
  d51ThinkingOpponent,
  d52SeasonCampaign,
  d59CommandRoom,
  d63ChokeRecovery,
} from '../packages/simulation-core/src/v4/ch5/d66_unified_manifest/index.js';

// STRICT Neon Delivery 66 seed range: 134,000,000–134,999,999 ONLY
// Dev: 134,000,000–134,849,999 | Sealed: 134,850,000–134,999,999
const D66_DEV_SEED_INTENT = 134_000_101;
const D66_DEV_SEED_RELIEF = 134_000_202;
const D66_DEV_SEED_SUCCESSION = 134_000_303;
const D66_DEV_SEED_CHOKE = 134_000_404;
const D66_DEV_SEED_LOGISTICS = 134_000_505;
const D66_DEV_SEED_OPPONENT = 134_000_606;
const D66_DEV_SEED_SEASON = 134_000_707;
const D66_SEALED_SEED_SMOKE = 134_850_101;

describe('Neon Delivery 66 — Master Unified #164 E2E Campaign Smoke', () => {
  it('enforces D66 manifest metadata and 134M seed partition', () => {
    expect(D66_MANIFEST_VERSION).toBe('neon-d66-master-unified-v1');
    expect(D66_INCLUDED_DELIVERIES).toContain('44a');
    expect(D66_INCLUDED_DELIVERIES).toContain('61');
    expect(D66_INCLUDED_DELIVERIES).toContain('63');
    expect(D66_INCLUDED_DELIVERIES).toContain('66');
    expect(() => assertD66Seed(D66_SEED_MIN, 'dev')).not.toThrow();
    expect(() => assertD66Seed(D66_SEED_DEV_MAX, 'dev')).not.toThrow();
    expect(() => assertD66Seed(D66_SEED_SEALED_MIN, 'sealed')).not.toThrow();
    expect(() => assertD66Seed(D66_SEED_MAX, 'sealed')).not.toThrow();
    expect(() => assertD66Seed(67_500_000, 'any')).toThrow();
  });

  it('exercises D45 intent order + D46 relief choice with D61 guard + D47 succession deterministically', () => {
    // 1. D45: One-tap intent order with engine-backed receipt
    const simD45 = new BattleSimulation(supplyLines(D66_DEV_SEED_INTENT), false);
    while (simD45.tick < 20) simD45.step();
    const adapter = new S3CommandPostAdapter({ side: 0 });
    const plans = adapter.getIntentPlans();
    expect(plans.length).toBeGreaterThanOrEqual(3);
    const entriesBefore = simD45.mission!.current.entries.length;
    const intentRes = adapter.submitOneTapIntentPlan(simD45, plans[0].id);
    expect(intentRes.ok).toBe(true);
    expect(intentRes.changed).toBe(true);
    expect(intentRes.engineEvent).not.toBeNull();
    expect(simD45.mission!.current.entries.length).toBeGreaterThanOrEqual(entriesBefore + 1);

    // Determinism check for digestState
    const simD45Repeat = new BattleSimulation(supplyLines(D66_DEV_SEED_INTENT), false);
    while (simD45Repeat.tick < 20) simD45Repeat.step();
    const adapterRepeat = new S3CommandPostAdapter({ side: 0 });
    adapterRepeat.submitOneTapIntentPlan(simD45Repeat, plans[0].id);
    expect(digestState(simD45Repeat)).toBe(digestState(simD45));

    // 2. D46 + D61: Relief choice evaluation with D61 early-abandonment guard
    const ridgeCfg = profileGame('v3_contested_ridge', D66_DEV_SEED_RELIEF)!;
    ridgeCfg.mission!.commandRules = 'profiles-v4';
    const simD46 = new BattleSimulation(ridgeCfg, false);
    const rs = simD46.mission!.current;
    const inc = simD46.formations[1];
    const incG = rs.groups[1];
    inc.centroidX = 0;
    inc.centroidZ = 6;
    inc.avgStamina = 0.24;
    incG.field!.inside = 30;
    incG.field!.stress = 0.3;

    const freshSpear = simD46.formations[8];
    const freshSpearG = rs.groups[8];
    freshSpear.centroidX = 8;
    freshSpear.centroidZ = 22;
    freshSpear.avgStamina = 0.9;
    freshSpearG.released = false;
    freshSpearG.field!.stress = 0.02;

    const decision = evaluateReliefChoice(simD46, rs, {
      tick: 600,
      armyId: 0,
      incumbentIndex: 1,
      incumbentPost: 0,
      arrivalWindowTicks: 2400,
      tomorrowReserveWeight: 1.0,
      incumbentPressured: true,
    });
    expect(decision.candidates.length).toBeGreaterThan(0);

    const guarded = verifyAndGuardReliefHandover(simD46, rs, inc.index, freshSpear.index);
    expect(guarded).toBeDefined();

    // 3. D47: Command succession & invariant audit
    const succCfg = profileGame('v3_contested_ridge', D66_DEV_SEED_SUCCESSION)!;
    succCfg.mission!.commandRules = 'profiles-v4';
    const simD47 = new BattleSimulation(succCfg, false);
    const succState = seedSuccessionFromSimulation(simD47);
    const activeOfficers = Object.values(succState.officers).filter((o) => o.status === 'active');
    expect(activeOfficers.length).toBeGreaterThanOrEqual(2);
    replaceIncapacitatedOfficer(succState, activeOfficers[0].id, activeOfficers[1].id);
    advanceSuccessionTick(succState, 1);
    const audit = auditSuccessionInvariants(succState);
    expect(audit.ok).toBe(true);
  });

  it('exercises D63 choke recovery + D50 logistics conservation + D51 thinking opponent', () => {
    // 4. D63: Choke-point engineer convoy recovery
    const d63Cfg = d63ChokeRecovery.buildD63Scenario('choke_point', D66_DEV_SEED_CHOKE, {
      enabled: true,
      primitives: d63ChokeRecovery.createAllEnabledPrimitives(),
      d63Features: d63ChokeRecovery.createAllEnabledD63Features(),
    });
    const d63Res = d63ChokeRecovery.runD63Simulation('choke_point', d63Cfg, 'd66_e2e_choke');
    expect(d63Res.ticksExecuted).toBeGreaterThan(0);
    expect(d63Res.digest).toBeTruthy();

    // 5. D50: Logistics conservation invariant (134M seed constructed directly)
    const stateD50: d50Logistics.Ch2LogisticsState = {
      version: 'neon-d50-ch2-logistics-v1',
      seed: D66_DEV_SEED_LOGISTICS,
      tick: 0,
      formations: [
        {
          id: 'vanguard-0',
          name: '1st Vanguard Column',
          owner: 0,
          isReserve: false,
          x: 100,
          z: 0,
          activeOrder: 'HOLD_DEPOT',
          exhaustion: 120,
          personnel: {
            effectives: 120,
            engineers: 12,
            wounded: 10,
            casualties: 2,
            rescueCapacity: 18,
          },
          resources: { ammunition: 300, mounts: 18, stock: 25 },
          recoveryJob: null,
        },
      ],
      depots: [
        {
          id: 'depot-alpha',
          name: 'Alpha Forward Depot',
          owner: 0,
          x: 95,
          z: 0,
          integrity: 1000,
          resources: { ammunition: 200, mounts: 12, stock: 20 },
          engineersAssigned: 0,
          woundedHeld: 0,
          rescueCapacity: 24,
          repairJob: null,
        },
      ],
      convoys: [],
      sinks: {
        spentAmmo: 0,
        abandonedAmmo: 0,
        destroyedAmmo: 0,
        lostMounts: 0,
        abandonedMounts: 0,
        consumedStock: 0,
        abandonedStock: 0,
        destroyedStock: 0,
        evacuatedEffectives: 0,
        evacuatedEngineers: 0,
        evacuatedWounded: 0,
        sinkCasualties: 0,
      },
      baselineTotals: {
        people: 144,
        ammunition: 500,
        mounts: 30,
        stock: 45,
      },
      orderChanges: [],
      ownershipChanges: [],
      choices: [],
      events: [],
      lateConvoyImpacted: false,
      controlMode: false,
    };
    d50Logistics.transferDepotToFormation(stateD50, 'depot-alpha', 'vanguard-0', {
      ammunition: 40,
      mounts: 2,
      stock: 5,
    });
    d50Logistics.stepCh2Logistics(stateD50, 5);
    const inv = d50Logistics.checkConservationInvariant(stateD50);
    expect(inv.ok).toBe(true);

    // 6. D51: Thinking opponent lawful observation & decision trace
    const memory = d51ThinkingOpponent.createInitialMemory();
    const ownForce = d51ThinkingOpponent.createBalancedOwnForce();
    const profile = d51ThinkingOpponent.getOpponentProfile('counterpunch_tactician');
    const sanitized = d51ThinkingOpponent.sanitizeLegalObservations(
      [
        {
          tick: 15,
          sector: 'left',
          estimatedStrength: 1.4,
          confidence: 0.85,
          movementTrend: 'advancing',
          source: 'scout',
          isLegal: true,
        },
      ],
      15,
    );
    const decision = d51ThinkingOpponent.decideThinkingAction({
      currentTick: 15,
      observations: sanitized.accepted,
      ownForce,
      memory,
      profile,
      seed: D66_DEV_SEED_OPPONENT,
    });
    expect(decision.chosenAction).toBeTruthy();
    expect(decision.targetSector).toBeTruthy();
  });

  it('exercises D52 8-day Ashford Valley season + D59 responsive command room layout contract', () => {
    // 7. D52: 8-engagement Ashford Valley season campaign on 134M seed
    const campaign = d52SeasonCampaign.createSeasonCampaign(D66_DEV_SEED_SEASON);
    expect(campaign.theaterId).toBe('ashford_valley_theater');
    expect(d52SeasonCampaign.SEASON_ENGAGEMENTS.length).toBeGreaterThanOrEqual(8);
    const firstId = d52SeasonCampaign.SEASON_ENGAGEMENTS[0].id;
    const seasonRun = d52SeasonCampaign.runSeasonSequence(D66_DEV_SEED_SEASON, [firstId], {
      maxTicksPerEngagement: 120,
      seedStride: 17,
    });
    expect(seasonRun.history.length).toBe(1);

    // 8. D59: Responsive Command Room layout contracts (320px mobile & 1280px desktop)
    expect(typeof d59CommandRoom.CommandRoomController).toBe('function');
    const mobile = d59CommandRoom.computeLayoutContract(
      d59CommandRoom.MOBILE_320_WIDTH,
      d59CommandRoom.MOBILE_320_HEIGHT,
      'map',
    );
    const desktop = d59CommandRoom.computeLayoutContract(
      d59CommandRoom.DESKTOP_1280_WIDTH,
      d59CommandRoom.DESKTOP_1280_HEIGHT,
      'map',
    );
    expect(mobile.breakpoint).toBe('mobile-320');
    expect(desktop.breakpoint).toBe('desktop-1280');
    expect(
      mobile.tapTargets.every(
        (t) => t.rect.width >= t.minTouchPx && t.rect.height >= t.minTouchPx,
      ),
    ).toBe(true);

    // Sealed smoke seed sanity check (within 134,850,000–134,999,999)
    expect(() => assertD66Seed(D66_SEALED_SEED_SMOKE, 'sealed')).not.toThrow();
    const sealedSim = new BattleSimulation(supplyLines(D66_SEALED_SEED_SMOKE), false);
    for (let i = 0; i < 10; i++) sealedSim.step();
    expect(sealedSim.tick).toBe(10);
  });
});
