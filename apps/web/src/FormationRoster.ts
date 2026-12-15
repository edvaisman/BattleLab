import type { BattleSimulation, FormationRuntimeState, MovementPhase } from '@battlelab/simulation-core';

const action: Record<MovementPhase, string> = {
  ready: 'Ready',
  gate: 'Contesting the gate',
  guard: 'Defending the courtyard',
  blocked: 'No open passage',
  advance: 'Advancing',
  wide: 'Moving wide',
  crossing: 'At the passage',
  contact: 'In contact',
  hold: 'Holding',
  waiting: 'Giving way',
  regroup: 'Regrouping',
  skirmish: 'Skirmishing',
  fallback: 'Falling back',
  withdrawn: 'Off the field',
  defeated: 'Defeated',
};

export function movementLabel(f: FormationRuntimeState, sim: BattleSimulation) {
  const m = f.movement;
  if (m.withdrawn) return m.withdrawn.toLocaleString() + ' withdrew alive';
  if (!f.aliveCount) return action.defeated;
  if (m.phase === 'fallback') return f.isShattered ? 'Withdrawing' : 'Falling back to rally';
  if (
    sim.terrain.enclosure &&
    f.armyId === 0 &&
    f.stance === 'bombard' &&
    sim.terrain.fortifications.filter((w) => w.breached).length >= 2
  )
    return 'Openings secured · standing by';
  const target = sim.formations[f.targetFormationIdx];
  const active = target && !target.isRouting && target.aliveCount;
  const verb =
    m.phase === 'hold' && f.stance === 'bombard'
      ? m.ammo
        ? 'Bombard order'
        : 'Out of ammunition'
      : m.phase === 'crossing'
        ? sim.terrain.hasRiver
          ? 'River crossing'
          : 'Passing the wall'
        : m.phase === 'advance' && f.stance === 'charge'
          ? 'Charging'
          : action[m.phase];
  if (!active || m.phase === 'waiting' || m.phase === 'regroup' || m.phase === 'hold') return verb;
  return verb + ' · ' + target.name;
}

function setText(element: HTMLElement, text: string) {
  if (element.textContent !== text) element.textContent = text;
}

function makeRow(index: number, onSelect: (index: number) => void) {
  const row = document.createElement('button');
  row.type = 'button';
  row.className = 'live-form-row';
  row.innerHTML = `
    <span class="row-between">
      <span class="form-row-left">
        <span class="color-dot"></span>
        <span class="form-row-title"></span>
      </span>
      <span class="morale-pill"></span>
    </span>
    <span class="live-order"></span>
    <span class="row-between mono-num live-counts">
      <span></span><span></span><span></span><span></span>
    </span>`;
  const dot = row.querySelector<HTMLElement>('.color-dot')!;
  const name = row.querySelector<HTMLElement>('.form-row-title')!;
  const morale = row.querySelector<HTMLElement>('.morale-pill')!;
  const order = row.querySelector<HTMLElement>('.live-order')!;
  const stats = row.querySelectorAll<HTMLElement>('.live-counts span');
  row.addEventListener('click', () => onSelect(index));
  return {
    row,
    update(sim: BattleSimulation, selected: number) {
      const f = sim.formations[index];
      const band = f.movement.withdrawn ? 'withdrew' : !f.aliveCount ? 'defeated' : f.moraleBand;
      row.disabled = !f.aliveCount;
      row.setAttribute('aria-pressed', String(index === selected));
      dot.style.backgroundColor = sim.scenario.armies[f.armyId].primaryColor;
      setText(name, f.name);
      setText(morale, band);
      morale.className = 'morale-pill ' + band;
      const current = movementLabel(f, sim);
      setText(order, current);
      order.title = current;
      setText(stats[0], f.aliveCount + '/' + f.initialCount + ' here');
      setText(stats[1], 'Coh ' + Math.round(f.cohesion * 100) + '%');
      setText(stats[2], 'Stam ' + Math.round(f.avgStamina * 100) + '%');
      setText(stats[3], 'Kills ' + f.kills);
    },
  };
}

// Preserve focus, scrolling and pointer-down between worker frames.
export class FormationRoster {
  private readonly rows: ReturnType<typeof makeRow>[] = [];
  constructor(
    private readonly container: HTMLElement,
    private readonly onSelect: (index: number) => void,
  ) {}
  render(sim: BattleSimulation, selected: number) {
    while (this.rows.length > sim.formations.length) this.rows.pop()!.row.remove();
    while (this.rows.length < sim.formations.length) {
      const item = makeRow(this.rows.length, this.onSelect);
      this.rows.push(item);
      this.container.appendChild(item.row);
    }
    this.rows.forEach((item) => item.update(sim, selected));
  }
}
