import type { BattleSimulation } from '../../BattleSimulation.js';
import { LifecycleState, unpackArmyId, unpackLifecycle } from '../../types.js';
import { consumeMedkits } from './logistics.js';
import type {
  D124DaySpec,
  D124FriendlyOpsMode,
  D124RescueEvent,
  D124SupplyLedger,
} from './types.js';

export interface D124DownedSoldierRecord {
  agentIndex: number;
  downedTick: number;
  bleedoutTicksRemaining: number;
  stabilized: boolean;
  evacuated: boolean;
  kia: boolean;
  deathCause: 'none' | 'combat_kia' | 'bleedout';
}

export interface D124RescueTickOutcome {
  newDowns: number;
  rescuedCount: number;
  evacuatedCount: number;
  /** True bleedout deaths where the soldier expired while still alive in BattleSimulation. */
  bleedoutDeathCount: number;
  /** Downed soldiers subsequently killed by combat (already counted in sim.deaths). */
  combatKiaWhileDownedCount: number;
  events: D124RescueEvent[];
}

/**
 * Tracks downed Blue soldiers with non-overlapping death attribution:
 *   - combat_kia_while_downed: soldier died in BattleSimulation (already in sim.deaths)
 *   - bleedout_kia: soldier expired from untreated bleedout while still alive in sim
 *   - evacuated: rescued and evacuated off-field on evac days (counts as veteran survivor)
 *   - stabilized: rescued and stabilized on-field
 *   - remaining active downs at end-of-day: non-evacuated wounded
 */
export class D124DownedRescueController {
  private readonly records = new Map<number, D124DownedSoldierRecord>();
  private readonly bleedoutLimitTicks: number;
  private readonly evacModulus: number;
  private readonly medkitsPerRescue = 1;

  constructor(bleedoutLimitTicks = 22, evacModulus = 5) {
    this.bleedoutLimitTicks = Math.max(8, bleedoutLimitTicks);
    this.evacModulus = Math.max(2, evacModulus);
  }

  getActiveDownCount(): number {
    let n = 0;
    for (const r of this.records.values()) {
      if (!r.stabilized && !r.evacuated && !r.kia) n++;
    }
    return n;
  }

  /**
   * Returns active unstabilized, unevacuated, non-KIA downed records remaining at day end,
   * excluding any soldier who died in BattleSimulation on the final tick.
   */
  getNonEvacuatedWoundedAtDayEnd(sim: BattleSimulation): number {
    let n = 0;
    for (const r of this.records.values()) {
      if (r.stabilized || r.evacuated || r.kia) continue;
      const life = unpackLifecycle(sim.identityPacked[r.agentIndex]);
      if (life > LifecycleState.ROUTING && life !== LifecycleState.WITHDRAWN) {
        r.kia = true;
        r.deathCause = 'combat_kia';
        continue;
      }
      n++;
    }
    return n;
  }

  step(
    sim: BattleSimulation,
    day: D124DaySpec,
    supply: D124SupplyLedger,
    friendlyOpsMode: D124FriendlyOpsMode,
  ): D124RescueTickOutcome {
    const rescueEnabled = friendlyOpsMode === 'mlp_v4_plus_rescue_logistics';
    let newDowns = 0;
    let rescuedCount = 0;
    let evacuatedCount = 0;
    let bleedoutDeathCount = 0;
    let combatKiaWhileDownedCount = 0;
    const events: D124RescueEvent[] = [];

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
          deathCause: 'none',
        });
        newDowns++;
      }
    }

    const ambushTarget = sim.tick === day.dailyAmbushTick ? day.ambushDownTarget : 0;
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
          deathCause: 'none',
        });
        newDowns++;
        inflicted++;
      }
    }

    for (const rec of this.records.values()) {
      if (rec.stabilized || rec.evacuated || rec.kia) continue;
      const i = rec.agentIndex;
      const life = unpackLifecycle(sim.identityPacked[i]);
      if (life > LifecycleState.ROUTING && life !== LifecycleState.WITHDRAWN) {
        // Already dead in BattleSimulation (counted in sim.deaths / permanentKia).
        // Do NOT double-count as bleedout death!
        rec.kia = true;
        rec.deathCause = 'combat_kia';
        combatKiaWhileDownedCount++;
        events.push({
          dayNumber: day.dayNumber,
          tick: sim.tick,
          agentIndex: i,
          outcome: 'combat_kia_while_downed',
          medkitsUsed: 0,
        });
        continue;
      }

      if (rescueEnabled && sim.tick - rec.downedTick >= 3) {
        const used = consumeMedkits(supply, this.medkitsPerRescue);
        if (used > 0) {
          const evacuate = day.isEvacDay && rec.agentIndex % this.evacModulus === 0;
          if (evacuate) {
            rec.evacuated = true;
            evacuatedCount++;
            sim.hp[i] = Math.min(sim.maxHp[i], Math.max(sim.hp[i], 55));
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
            sim.hp[i] = Math.min(sim.maxHp[i], Math.max(sim.hp[i], 72));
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
        rec.deathCause = 'bleedout';
        bleedoutDeathCount++;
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
      bleedoutDeathCount,
      combatKiaWhileDownedCount,
      events,
    };
  }
}
