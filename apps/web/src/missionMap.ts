import {
  type BattleSimulation,
  LifecycleState,
  unpackLifecycle,
  withdrawalExits,
} from '@battlelab/simulation-core';

/** Spectator only. Map selection never writes to the rules engine. */
export class MissionMap {
  private destinations: Array<{ x: number; y: number; radius: number }> = [];
  private points: Array<{ x: number; y: number; id: number }> = [];
  constructor(
    private readonly canvas: HTMLCanvasElement,
    choose: (index: number) => void,
    chooseGoal?: (post: number) => void,
  ) {
    canvas.onclick = (e) => {
      const rect = canvas.getBoundingClientRect();
      const x = ((e.clientX - rect.left) / rect.width) * canvas.width;
      const y = ((e.clientY - rect.top) / rect.height) * canvas.height;
      let best = -1,
        distance = Infinity;
      for (const point of this.points) {
        const d = (point.x - x) ** 2 + (point.y - y) ** 2;
        if (d < distance) {
          best = point.id;
          distance = d;
        }
      }
      if (chooseGoal && distance > 18 ** 2) {
        const hit = this.destinations.findIndex((z) => Math.hypot(x - z.x, y - z.y) <= z.radius);
        if (hit >= 0) return chooseGoal(hit);
        if (distance > 32 ** 2) return;
      }
      if (best >= 0) choose(best);
    };
  }
  paint(w: BattleSimulation, selected: number) {
    const m = w.scenario.mission!,
      canvas = this.canvas,
      ctx = canvas.getContext('2d')!;
    const colors = w.scenario.armies.map((a) => a.primaryColor);
    const { width, height } = canvas;
    // Fit the actual groups plus the goal at a common scale. A full-map
    // overview would hide most of the courtyard inside an empty margin.
    const exits = withdrawalExits(w);
    const zones = m.kind === 'withdraw' ? [] : w.mission!.current.score.zones;
    let x0 = zones.length ? zones[0].x - m.radius : 0,
      x1 = zones.length ? zones.at(-1)!.x + m.radius : 0,
      z0 = zones.length ? zones[0].z - m.radius : 0,
      z1 = zones.length ? zones[0].z + m.radius : 0;
    for (const e of exits) {
      x0 = Math.min(x0, e.x - e.halfX);
      x1 = Math.max(x1, e.x + e.halfX);
      z0 = Math.min(z0, e.z - e.halfZ);
      z1 = Math.max(z1, e.z + e.halfZ);
    }
    for (const f of w.formations)
      if (f.aliveCount) {
        x0 = Math.min(x0, f.centroidX - f.width * 0.4);
        x1 = Math.max(x1, f.centroidX + f.width * 0.4);
        z0 = Math.min(z0, f.centroidZ - f.depth * 0.4);
        z1 = Math.max(z1, f.centroidZ + f.depth * 0.4);
      }
    const s = Math.min((width - 50) / (x1 - x0 + 10), (height - 50) / (z1 - z0 + 10));
    const X = (x: number) => width * 0.5 + (x - (x0 + x1) * 0.5) * s;
    const Y = (z: number) => height * 0.5 + (z - (z0 + z1) * 0.5) * s;
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = '#273b3c';
    ctx.fillRect(X(-w.terrain.halfW), Y(-w.terrain.halfD), w.terrain.width * s, w.terrain.depth * s);
    if (w.terrain.hasRiver) {
      ctx.beginPath();
      for (let x = -w.terrain.halfW; x <= w.terrain.halfW; x += 4)
        ctx.lineTo(X(x), Y(w.terrain.getRiverCenterZ(x)));
      ctx.strokeStyle = '#42647c';
      ctx.lineWidth = Math.max(s * 6, 6);
      ctx.stroke();
    }
    ctx.fillStyle = '#6d7473';
    for (const b of w.terrain.blocks)
      ctx.fillRect(X(b.x - b.halfX), Y(b.z - b.halfZ), b.halfX * 2 * s, b.halfZ * 2 * s);
    for (const b of w.terrain.fortifications)
      if (!b.breached) {
        ctx.strokeStyle = b.isGate ? '#ffb356' : '#c8c3af';
        ctx.lineWidth = Math.max(s * b.thickness, 4);
        ctx.beginPath();
        ctx.moveTo(X(b.x0), Y(b.z0));
        ctx.lineTo(X(b.x1), Y(b.z1));
        ctx.stroke();
      }
    ctx.fillStyle = '#fed67823';
    ctx.strokeStyle = '#f5cd73';
    ctx.lineWidth = 3;
    for (const e of exits) {
      ctx.strokeStyle = selected === e.group ? '#fff3c9' : '#f5cd73';
      ctx.lineWidth = selected === e.group ? 4 : 2;
      ctx.strokeRect(X(e.x - e.halfX), Y(e.z - e.halfZ), 2 * e.halfX * s, 2 * e.halfZ * s);
    }
    this.destinations = zones.length === 4 ?
      zones.map((z) => ({ x: X(z.x), y: Y(z.z), radius: s*z.radius })) : [];
    for (const [i, zone] of zones.entries()) {
      ctx.beginPath();
      const neutral = zone.ward && !zone.ward.groups.every(Boolean) ? '#879293' : '#f5cd73';
      const edge = zone.leader === -1 ? neutral : colors[zone.leader];
      if (zone.ward) {
        ctx.rect(X(zone.x - zone.radius), Y(zone.z - zone.radius), 2 * s * zone.radius, 2 * s * zone.radius);
        ctx.fillStyle = edge + '32';
      } else ctx.arc(X(zone.x), Y(zone.z), s * zone.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = edge;
      ctx.stroke();
      if (zones.length > 1) {
        ctx.save();
        ctx.textAlign = 'center';
        ctx.fillStyle = '#fff0cd';
        ctx.font = 'bold 19px system-ui';
        if (zone.ward) {
          const left = zone.x < 0;
          ctx.textAlign = left ? 'right' : 'left';
          ctx.fillText(
            ['NW', 'NE', 'SW', 'SE'][i],
            X(zone.x + (left ? -1 : 1) * zone.radius) + (left ? -7 : 7),
            Y(zone.z) + 6,
          );
        } else ctx.fillText('ABCD'[i], X(zone.x), Y(zone.z - zone.radius) - 5);
        ctx.restore();
      }
    }
    for (const f of w.formations) {
      ctx.fillStyle = colors[f.armyId];
      for (let id = f.startAgentIdx; id < f.startAgentIdx + f.initialCount; id++) {
        if (unpackLifecycle(w.identityPacked[id]) > LifecycleState.ROUTING || w.mission!.carried[id])
          continue;
        const r = w.agentCount > 2000 ? 2 : 4;
        ctx.fillRect(X(w.kinematicsA[id * 4]) - r / 2, Y(w.kinematicsA[id * 4 + 1]) - r / 2, r, r);
      }
    }
    this.points = [];
    for (const f of w.formations)
      if (f.aliveCount) {
        const x = X(f.centroidX),
          y = Y(f.centroidZ),
          r = f.index === selected ? 11 : 7;
        this.points.push({ x, y, id: f.index });
        if (selected === f.index) {
          ctx.setLineDash([7, 6]);
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(X(f.movement.nextX), Y(f.movement.nextZ));
          ctx.strokeStyle = '#ffeaa7';
          ctx.lineWidth = 3;
          ctx.stroke();
          ctx.setLineDash([]);
        }
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fillStyle = colors[f.armyId];
        ctx.fill();
        ctx.strokeStyle = f.index === selected ? '#fff1ba' : '#e3e7ed';
        ctx.lineWidth = f.index === selected ? 4 : 2;
        ctx.stroke();
      }
  }
}
