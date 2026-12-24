import type { BattleSimulation } from '../../BattleSimulation.js';
import { LifecycleState, unpackArmyId, unpackLifecycle } from '../../types.js';
import { consumeMedkits } from './logistics.js';
import type {
  D105DaySpec,
  D105FriendlyOpsMode,
  D105RescueEvent,
  D105SupplyLedger,
} from './types.js';

export interface D105DownedSoldierRecord {
  agentIndex: number;
  downedTick: number;
  bleedoutTicksRemaining: number;
  stabilized: boolean;
  evacuated: boolean;
  kia: boolean;
}

export interface D105RescueTickOutcome {
  newDowns: number;
  rescuedCount: number;
  evacuatedCount: number;
  bleedoutKiaCount: number;
  events: D105RescueEvent[];
}

/**
 * Tracks downed blue soldiers at division scale (5,000 Blue veterans).
 * Under `mlp_v4_plus_rescue_logistics`, nearby medics stabilize and evacuate downed soldiers
 * consuming exact integer medkits from the supply ledger.
 * Under `rules_gate_no_rescue`, downed soldiers bleed out with zero rescue intervention.
 */
export class D105DownedRescueController {
  private readonly records = new Map<number, D105DownedSoldierRecord>();
  private readonly bleedoutLimitTicks: number;
  private readonly medkitsPerRescue = 1;

  constructor(bleedoutLimitTicks = 18) {
    this.bleedoutLimitTicks = Math.max(6, bleedoutLimitTicks);
  }

  getActiveDownCount(): number {
    let n = 0;
    for (const r of this.records.values()) {
      if (!r.stabilized && !r.evacuated && !r.kia) n++;
    }
    return n;
  }

  step(
    sim: BattleSimulation,
    day: D105DaySpec,
    supply: D105SupplyLedger,
    friendlyOpsMode: D105FriendlyOpsMode,
  ): D105RescueTickOutcome {
    const rescueEnabled = friendlyOpsMode === 'mlp_v4_plus_rescue_logistics';
    let newDowns = 0;
    let rescuedCount = 0;
    let evacuatedCount = 0;
    let bleedoutKiaCount = 0;
    const events: D105RescueEvent[] = [];

    // 1) Detect newly downed/critically wounded living blue soldiers
    for (let i = 0; i < sim.agentCount; i++) {
      const id = sim.identityPacked[i];
      if (unpackArmyId(id) !== 0) continue;
      const life = unpackLifecycle(id);
      if (life > LifecycleState.ROUTING && life !== LifecycleState.WITHDRAWN) continue;
      const hp = sim.hp[i];
      if (hp > 0 && hp <= 42 && !this.records.has(i)) {
        this.records.set(i, {
          agentIndex: i,
          downedTick: sim.tick,
          bleedoutTicksRemaining: this.bleedoutLimitTicks,
          stabilized: false,
          evacuated: false,
          kia: false,
        });
        newDowns++;
      }
    }

    // 2) Division-scale ambush downings (~3.33x D103's battalion counts)
    const ambushTarget =
      day.dayNumber === 3 && sim.tick === day.dailyAmbushTick
        ? 120
        : day.dayNumber === 1 && sim.tick === day.dailyAmbushTick
          ? 60
          : day.dayNumber === 4 && sim.tick === day.dailyAmbushTick
            ? 80
            : 0;
    if (ambushTarget > 0) {
      let inflicted = 0;
      for (let i = 0; i < sim.agentCount && inflicted < ambushTarget; i++) {
        const id = sim.identityPacked[i];
        if (unpackArmyId(id) !== 0) continue;
        const life = unpackLifecycle(id);
        if (life > LifecycleState.ROUTING) continue;
        if (this.records.has(i)) continue;
        if (sim.hp[i] > 28) {
          sim.hp[i] = 28;
        }
        sim.stamina[i] = Math.min(sim.stamina[i], 0.2);
        this.records.set(i, {
          agentIndex: i,
          downedTick: sim.tick,
          bleedoutTicksRemaining: this.bleedoutLimitTicks,
          stabilized: false,
          evacuated: false,
          kia: false,
        });
        newDowns++;
        inflicted++;
      }
    }

    // 3) Advance bleedout timers and perform rescues
    for (const rec of this.records.values()) {
      if (rec.stabilized || rec.evacuated || rec.kia) continue;
      const i = rec.agentIndex;
      const life = unpackLifecycle(sim.identityPacked[i]);
      if (life > LifecycleState.ROUTING) {
        rec.kia = true;
        bleedoutKiaCount++;
        events.push({
          dayNumber: day.dayNumber,
          tick: sim.tick,
          agentIndex: i,
          outcome: 'bleedout_kia',
          medkitsUsed: 0,
        });
        continue;
      }

      if (rescueEnabled && sim.tick - rec.downedTick >= 2) {
        const used = consumeMedkits(supply, this.medkitsPerRescue);
        if (used > 0) {
          const evacuate = day.dayNumber === 3 && rec.agentIndex % 5 === 0;
          if (evacuate) {
            rec.evacuated = true;
            evacuatedCount++;
            sim.hp[i] = Math.max(sim.hp[i], 55);
            events.push({
              dayNumber: day.dayNumber,
              tick: sim.tick,
              agentIndex: i,
              outcome: 'evacuated',
              medkitsUsed: used,
            });
          } else {
            rec.stabilized = true;
            rescuedCount++;
            sim.hp[i] = Math.max(sim.hp[i], 72);
            sim.stamina[i] = Math.max(sim.stamina[i], 0.45);
            events.push({
              dayNumber: day.dayNumber,
              tick: sim.tick,
              agentIndex: i,
              outcome: 'stabilized',
              medkitsUsed: used,
            });
          }
          continue;
        }
      }

      rec.bleedoutTicksRemaining--;
      if (rec.bleedoutTicksRemaining <= 0) {
        rec.kia = true;
        bleedoutKiaCount++;
        events.push({
          dayNumber: day.dayNumber,
          tick: sim.tick,
          agentIndex: i,
          outcome: 'bleedout_kia',
          medkitsUsed: 0,
        });
      }
    }

    return {
      newDowns,
      rescuedCount,
      evacuatedCount,
      bleedoutKiaCount,
      events,
    };
  }
}
