import type { ScenarioV1 } from '@battlelab/scenario-schema';
import type { BattleSimulation } from '@battlelab/simulation-core';

export interface TelemetrySample {
  time: number;
  tick: number;
  army0Alive: number;
  army1Alive: number;
  army0Routing: number;
  army1Routing: number;
  army0Withdrawn: number;
  army1Withdrawn: number;
  army0Morale: number;
  army1Morale: number;
  army0Cohesion: number;
  army1Cohesion: number;
  army0Stamina: number;
  army1Stamina: number;
}

export interface PerformanceTelemetry {
  fps: number;
  frameTimeMs: number;
  simStepMs: number;
  renderMs: number;
  simUpdatesPerSec: number;
  totalRepresented: number;
  individuallySimulated: number;
  aliveAgents: number;
  renderedAgents: number;
  drawCalls: number;
}

export class BattleAnalytics {
  readonly samples: TelemetrySample[] = [];
  private lastSampleTime = -1;
  private readonly sampleIntervalSec: number;

  constructor(sampleIntervalSec = 0.5) {
    this.sampleIntervalSec = sampleIntervalSec;
  }

  reset(): void {
    this.samples.length = 0;
    this.lastSampleTime = -1;
  }

  record(sim: BattleSimulation, force = false): void {
    if (!force && this.lastSampleTime >= 0 && sim.time - this.lastSampleTime < this.sampleIntervalSec - 1e-4) {
      return;
    }
    this.lastSampleTime = sim.time;
    const [a0, a1] = sim.getArmySummaries();
    this.samples.push({
      time: Number(sim.time.toFixed(2)),
      tick: sim.tick,
      army0Alive: a0.alive,
      army1Alive: a1.alive,
      army0Routing: a0.routing,
      army1Routing: a1.routing,
      army0Withdrawn: a0.withdrawn,
      army1Withdrawn: a1.withdrawn,
      army0Morale: Number(a0.avgMorale.toFixed(2)),
      army1Morale: Number(a1.avgMorale.toFixed(2)),
      army0Cohesion: Number(a0.avgCohesion.toFixed(3)),
      army1Cohesion: Number(a1.avgCohesion.toFixed(3)),
      army0Stamina: Number(a0.avgStamina.toFixed(3)),
      army1Stamina: Number(a1.avgStamina.toFixed(3)),
    });
  }

  truncateAfter(time: number): void {
    while (this.samples.length > 0 && this.samples[this.samples.length - 1].time > time + 1e-4) {
      this.samples.pop();
    }
    this.lastSampleTime = this.samples.length > 0 ? this.samples[this.samples.length - 1].time : -1;
  }

  toCSV(): string {
    const header = [
      'time_s',
      'tick',
      'army0_alive',
      'army1_alive',
      'army0_routing',
      'army1_routing',
      'army0_morale',
      'army1_morale',
      'army0_cohesion',
      'army1_cohesion',
      'army0_stamina',
      'army1_stamina',
      'army0_withdrawn',
      'army1_withdrawn',
    ].join(',');
    const rows = this.samples.map((s) =>
      [
        s.time,
        s.tick,
        s.army0Alive,
        s.army1Alive,
        s.army0Routing,
        s.army1Routing,
        s.army0Morale,
        s.army1Morale,
        s.army0Cohesion,
        s.army1Cohesion,
        s.army0Stamina,
        s.army1Stamina,
        s.army0Withdrawn,
        s.army1Withdrawn,
      ].join(','),
    );
    return [header, ...rows].join('\n');
  }

  toJSON(scenario: ScenarioV1, sim: BattleSimulation): string {
    return JSON.stringify(
      {
        exportedAt: new Date().toISOString(),
        scenarioId: scenario.id,
        scenarioName: scenario.name,
        seed: scenario.seed,
        assumptions: sim.assumptions,
        finalTimeSec: sim.time,
        finalTick: sim.tick,
        partialFingerprint: sim.getStateHash(),
        winnerArmyId: sim.winnerArmyId,
        armySummaries: sim.getArmySummaries(),
        samples: this.samples,
      },
      null,
      2,
    );
  }
}
