import type { BattleSimulation } from '@battlelab/simulation-core';
type Member = ReturnType<BattleSimulation['inspectSlots']>[number];
type History = BattleSimulation['historyStats'];
const item = <T extends HTMLElement = HTMLElement>(key: string) =>
  document.getElementById('m-chart-' + key) as T;

/** Built only for the selected, paused group. All data comes from the same
 * display frame, including ownership after a rank closes or a seek restores it. */
export class FormationChart {
  private readonly panel = item<HTMLDetailsElement>('panel');
  private readonly canvas = item<HTMLCanvasElement>('map');
  private points: Member[] = [];
  private index = -1;
  private active = -1;
  private zoom = 1;
  private cx = 0;
  private cz = 0;
  private current = 0;
  private start = 0;
  private end = 0;

  constructor(refresh: () => void, seek: (tick: number) => void) {
    this.panel.ontoggle = () => {
      if (this.panel.open) refresh();
      else this.points = [];
    };
    item('back').onclick = () => seek(Math.max(this.start, this.current - 20));
    item('next').onclick = () => seek(Math.min(this.end, this.current + 20));
    item('last').onclick = () => seek(this.end);
    this.canvas.onclick = (event) => {
      const box = this.canvas.getBoundingClientRect();
      const x = ((event.clientX - box.left) / box.width) * this.canvas.width;
      const z = ((event.clientY - box.top) / box.height) * this.canvas.height;
      let best = Infinity;
      for (const p of this.points) {
        const d = (x - this.x(p.x)) ** 2 + (z - this.y(p.z)) ** 2;
        if (d < best) {
          best = d;
          this.active = p.member;
        }
      }
      this.draw();
    };
    item('largest').onclick = () => {
      this.active = -1;
      this.draw();
    };
  }
  reset() {
    this.points = [];
    this.index = this.active = -1;
    this.panel.open = false;
  }
  private x(x: number) {
    return this.canvas.width * 0.5 + (x - this.cx) * this.zoom;
  }
  private y(z: number) {
    return this.canvas.height * 0.5 + (z - this.cz) * this.zoom;
  }

  refresh(w: BattleSimulation, i: number, h: History) {
    if (!this.panel.open) return;
    if (i !== this.index) this.active = -1;
    this.index = i;
    this.current = w.tick;
    this.start = h.first;
    this.end = h.last;
    item<HTMLButtonElement>('back').disabled = w.tick <= h.first;
    item<HTMLButtonElement>('next').disabled = item<HTMLButtonElement>('last').disabled = w.tick >= h.last;
    item('time').textContent =
      'Tick ' + w.tick + ' · ' + (w.tick / 20).toFixed(2) + ' s' + (w.tick < h.last ? ' · reviewing' : '');
    this.points = w.inspectSlots(i);
    const f = w.formations[i];
    this.ax = f.anchorX;
    this.az = f.anchorZ;
    this.angle = f.facing;
    let x0 = this.ax,
      x1 = x0,
      z0 = this.az,
      z1 = z0,
      near = 0,
      seated = 0;
    for (const p of this.points) {
      x0 = Math.min(x0, p.x, p.targetX);
      x1 = Math.max(x1, p.x, p.targetX);
      z0 = Math.min(z0, p.z, p.targetZ);
      z1 = Math.max(z1, p.z, p.targetZ);
      if (p.distance < 4) near++;
      if (p.seated) seated++;
    }
    this.cx = 0.5 * (x0 + x1);
    this.cz = 0.5 * (z0 + z1);
    const { width, height } = this.canvas;
    this.zoom = Math.min((width - 64) / Math.max(x1 - x0, 12), (height - 64) / Math.max(z1 - z0, 8));
    const label =
      near +
      ' of ' +
      this.points.length +
      ' within 4 units of their own slots' +
      (seated ? ' · ' + seated + ' riding in carts' : '');
    item('summary').textContent = this.points.length ? label : 'Nobody remains in this group.';
    this.canvas.setAttribute('aria-label', 'Formation positions at tick ' + w.tick + '. ' + label);
    item<HTMLButtonElement>('largest').disabled = !this.points.length;
    this.draw();
  }
  private ax = 0;
  private az = 0;
  private angle = 0;

  private draw() {
    const c = this.canvas.getContext('2d')!;
    const { width, height } = this.canvas;
    c.fillStyle = '#111d23';
    c.fillRect(0, 0, width, height);
    item('picked').textContent = '';
    if (!this.points.length) return;
    const radius = Math.max(1.6, Math.min(6.5, this.zoom * 0.29));
    let selected = this.points[0];
    c.lineWidth = 1.3;
    c.strokeStyle = '#f8af589c';
    c.beginPath();
    for (const p of this.points) {
      if (p.distance > selected.distance) selected = p;
      if (p.distance < 4) continue;
      c.moveTo(this.x(p.x), this.y(p.z));
      c.lineTo(this.x(p.targetX), this.y(p.targetZ));
    }
    c.stroke();
    c.strokeStyle = '#faf4d694';
    for (const p of this.points)
      c.strokeRect(this.x(p.targetX) - radius, this.y(p.targetZ) - radius, 2 * radius, 2 * radius);
    c.fillStyle = '#74e0c7';
    c.beginPath();
    for (const p of this.points) {
      const x = this.x(p.x),
        y = this.y(p.z);
      c.moveTo(x + radius, y);
      c.arc(x, y, radius, 0, Math.PI * 2);
    }
    c.fill();
    // Arrow points along the group's actual heading. Canvas +y is board +z.
    c.save();
    c.translate(this.x(this.ax), this.y(this.az));
    c.rotate(-this.angle);
    c.beginPath();
    c.moveTo(0, 18);
    c.lineTo(-10, -9);
    c.lineTo(0, -5);
    c.lineTo(10, -9);
    c.closePath();
    c.fillStyle = '#f8edbc';
    c.fill();
    c.lineWidth = 3;
    c.strokeStyle = '#152027';
    c.stroke();
    c.restore();
    const chosen = this.points.find((p) => p.member === this.active);
    const p = chosen ?? selected;
    c.beginPath();
    c.moveTo(this.x(p.x), this.y(p.z));
    c.lineTo(this.x(p.targetX), this.y(p.targetZ));
    c.lineWidth = 4;
    c.strokeStyle = '#fff';
    c.stroke();
    c.strokeRect(this.x(p.targetX) - 8, this.y(p.targetZ) - 8, 16, 16);
    c.beginPath();
    c.arc(this.x(p.x), this.y(p.z), 12, 0, Math.PI * 2);
    c.stroke();
    const prefix = chosen ? 'Selected' : this.active < 0 ? 'Largest gap' : 'Selection absent · largest gap';
    item('picked').textContent =
      prefix +
      ' · Person ' +
      (p.member + 1) +
      (p.seated ? ' in cart' : '') +
      ' · Slot ' +
      (p.slot + 1) +
      ' · ' +
      p.distance.toFixed(1) +
      ' units';
  }
}
