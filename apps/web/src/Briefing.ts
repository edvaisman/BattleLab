import {
  COMMAND_STYLES,
  commanderName,
  type ArmyId,
  type CommanderTraits,
  type ScenarioV1,
} from '@battlelab/scenario-schema';
import { FIXED_DT, type BattleSimulation } from '@battlelab/simulation-core';
import { briefing, orderLabel } from './briefingData.js';
import './briefing.css';

const sides = [0, 1] as const;
const traits = ['aggression', 'creativity', 'discipline'] as const;
const hints = {
  aggression: 'Opening pace and how soon formations move',
  creativity: 'Variation in position, shape and orders',
  discipline: 'Spacing and willingness to regroup',
};
const get = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const count = (n: number) => n.toLocaleString('en-US');
type Change = (side: ArmyId | null, traits: CommanderTraits | null) => void;

function toggle(button: string, panel: string, open: boolean) {
  get(button).setAttribute('aria-expanded', String(open));
  get(panel).hidden = !open;
}

export class Briefing {
  private locked = false;
  private current!: ScenarioV1;
  private historyStamp = '';
  private draft?: { side: ArmyId; traits: CommanderTraits };
  private timer?: number;
  constructor(private change: Change) {
    get('brief-toggle').onclick = () => this.open(get('brief-content').hidden);
    get('brief-restore').onclick = () => {
      this.cancel();
      change(null, null);
    };
    get('brief-compare').onclick = get('brief-breakdown').onclick = () => {
      this.compare(get('brief-details').hidden);
    };
    for (const side of sides) {
      const panel = document.createElement('section');
      panel.setAttribute('aria-labelledby', 'brief-name-' + side);
      panel.className = 'brief-army';
      // All imported strings are assigned separately through textContent.
      panel.innerHTML = `
        <div class="brief-army-line"><i class="color-dot"></i><strong id="brief-name-${side}"></strong><span id="brief-count-${side}"></span></div>
        <div class="brief-headline" id="brief-headline-${side}"></div>
        <p class="brief-plan" id="brief-plan-${side}"></p>
        <div class="brief-picker">
          <select class="select-input" id="general-${side}" aria-label="Army ${side + 1} general personality"></select>
          <button class="ghost-btn" id="tune-${side}" type="button" aria-label="Tune army ${side + 1} general" aria-expanded="false" aria-controls="tuning-${side}">Tune</button>
        </div>
        <div id="tuning-${side}" class="brief-tuning" hidden></div>
        <p id="brief-note-${side}" class="brief-note" hidden></p>
        <div class="brief-log" id="brief-log-${side}" aria-live="polite"></div>`;
      get('brief-sides').appendChild(panel);
      const column = document.createElement('div');
      column.id = 'breakdown-' + side;
      get('brief-totals').appendChild(column);
      const select = get<HTMLSelectElement>('general-' + side);
      for (const key of ['Original', ...Object.keys(COMMAND_STYLES), 'Custom']) {
        const option = new Option(key, key);
        option.disabled = key === 'Custom';
        select.add(option);
      }
      select.onchange = () => {
        this.cancel();
        this.change(
          side,
          select.value === 'Original'
            ? null
            : { ...COMMAND_STYLES[select.value as keyof typeof COMMAND_STYLES] },
        );
      };
      const tuning = get('tuning-' + side);
      const hint = document.createElement('p');
      hint.id = 'trait-hint-' + side;
      hint.textContent =
        'Aggression sets pace. Creativity varies the layout. Discipline shapes spacing and regrouping.';
      tuning.appendChild(hint);
      get('tune-' + side).onclick = () => {
        toggle('tune-' + side, 'tuning-' + side, tuning.hidden);
      };
      for (const trait of traits) {
        const label = document.createElement('label');
        label.title = hints[trait];
        label.innerHTML = `<span>${trait}</span><input type="range" min="0" max="100" step="1" id="${trait}-${side}" aria-label="Army ${side + 1} ${trait}"><output for="${trait}-${side}" id="${trait}-${side}-val"></output>`;
        tuning.appendChild(label);
        const input = get<HTMLInputElement>(trait + '-' + side);
        input.setAttribute('aria-describedby', hint.id);
        input.oninput = () => {
          if (this.locked) return;
          const t = { ...(this.current.commanders?.sides[side] ?? COMMAND_STYLES.Balanced) };
          for (const key of traits) t[key] = get<HTMLInputElement>(key + '-' + side).valueAsNumber;
          select.value = commanderName(t);
          get(trait + '-' + side + '-val').textContent = String(t[trait]);
          // A drag previews as soon as the finger settles. Never spawn a
          // new Worker or rebuild 10k soldiers for every pointer sample.
          this.draft = { side, traits: t };
          clearTimeout(this.timer);
          this.timer = window.setTimeout(() => this.flush(), 120);
        };
        input.onchange = () => this.flush();
      }
    }
    // The dock wraps at narrow widths and can grow with the safe area.
    const reposition = () => {
      const root = get('briefing').style;
      root.setProperty(
        '--dock-clearance',
        Math.ceil(innerHeight - get('bottom-dock').getBoundingClientRect().top + 8) + 'px',
      );
      root.setProperty(
        '--bar-clearance',
        Math.ceil(get('top-bar').getBoundingClientRect().bottom + 8) + 'px',
      );
    };
    const observer = new ResizeObserver(reposition);
    observer.observe(get('bottom-dock'));
    observer.observe(get('top-bar'));
    window.addEventListener('resize', reposition);
    reposition();
  }

  flush() {
    const pending = this.draft;
    this.cancel();
    if (pending && !this.locked) this.change(pending.side, pending.traits);
  }
  private cancel() {
    clearTimeout(this.timer);
    this.draft = undefined;
  }
  private open(visible: boolean) {
    toggle('brief-toggle', 'brief-content', visible);
    get('briefing').classList.toggle('folded', !visible);
  }
  private compare(visible: boolean) {
    toggle('brief-breakdown', 'brief-details', visible);
    get('brief-compare').setAttribute('aria-expanded', String(visible));
    get('brief-compare').textContent = visible ? 'Hide breakdown' : 'Plan & unit mix';
  }
  reset() {
    this.cancel();
    this.compare(false);
    this.open(innerHeight > 530);
    for (const side of sides) toggle('tune-' + side, 'tuning-' + side, false);
  }
  lock(locked: boolean) {
    if (this.locked === locked) return;
    this.locked = locked;
    if (locked) {
      this.cancel();
      this.open(false);
      this.compare(false);
      for (const side of sides) toggle('tune-' + side, 'tuning-' + side, false);
    } else this.open(innerHeight > 530);
    get('brief-readonly').hidden = !locked;
    get('brief-restore').hidden = locked || !this.current?.commanders;
    get('brief-content')
      .querySelectorAll<HTMLInputElement | HTMLSelectElement>('input,select')
      .forEach((node) => (node.disabled = locked));
  }

  update(s: ScenarioV1, sim: BattleSimulation) {
    this.current = s;
    this.historyStamp = '';
    const stats = briefing(s, sim.deployment);
    const bars = get('brief-breakdown').querySelectorAll<HTMLElement>('i');
    get('brief-restore').hidden = this.locked || !s.commanders;
    for (const side of sides) {
      const a = s.armies[side],
        data = stats[side];
      const color = a.primaryColor;
      const name = get('brief-name-' + side);
      name.textContent = name.title = a.name;
      name.parentElement!.querySelector<HTMLElement>('.color-dot')!.style.background = color;
      get('share-' + side).textContent =
        data.share === 0 ? '<1%' : data.share === 100 ? '>99%' : data.share + '%';
      bars[side].style.background = color;
      bars[side].style.width = (100 * data.strength) / (stats[0].strength + stats[1].strength) + '%';
      get('brief-count-' + side).textContent = count(data.total);
      get('brief-headline-' + side).textContent = data.headline;
      get('brief-plan-' + side).textContent = data.detail;
      const breakdown = get('breakdown-' + side);
      breakdown.replaceChildren();
      const line = (tag: string, message: string) => {
        const element = document.createElement(tag);
        element.textContent = message;
        breakdown.appendChild(element);
      };
      line('strong', a.name + ' · ' + count(data.strength) + ' HP');
      line('p', data.mix.map((item) => count(item.n) + ' ' + item.label).join(' · '));
      line('p', data.plan.map((item) => item.label + ' ' + count(item.n)).join(' · '));
      line(
        'p',
        data.mainShape +
          ' · ' +
          data.formations +
          (data.formations === 1 ? ' group · ' : ' groups · ') +
          data.pace.toFixed(2) +
          '× pace',
      );
      const select = get<HTMLSelectElement>('general-' + side);
      select.value = data.style;
      select.setAttribute('aria-label', a.name + ' general personality');
      select.title = 'General’s style · Original keeps the authored layout and orders';
      const config = s.commanders?.sides[side] ?? COMMAND_STYLES.Balanced;
      for (const key of traits) {
        const id = key + '-' + side;
        get<HTMLInputElement>(id).value = String(config[key]);
        get(id + '-val').textContent = String(config[key]);
      }
      const note = get('brief-note-' + side);
      const notes = [];
      if (data.pinned) notes.push(data.pinned + ' pinned');
      if (data.edgeAdjusted) notes.push(data.edgeAdjusted + ' moved inside the map edge');
      if (data.constrained) notes.push(data.constrained + ' kept in place for lack of space');
      note.hidden = !notes.length;
      note.textContent = notes.join(' · ');
    }
    this.history(sim);
  }

  history(sim: BattleSimulation) {
    const stamp = sim.orders.map((side) => side.at(-1)?.tick ?? 0).join('/');
    if (stamp === this.historyStamp) return;
    this.historyStamp = stamp;
    let total = 0;
    for (const side of sides) {
      const log = get('brief-log-' + side);
      log.replaceChildren();
      for (const order of sim.orders[side]) {
        const item = document.createElement('p');
        item.textContent =
          order.tick * FIXED_DT +
          's · ' +
          sim.formations[order.formationIndex].name +
          ' · ' +
          orderLabel[order.stance] +
          '. ' +
          order.reason;
        log.prepend(item);
        total++;
      }
    }
    get('brief-status').textContent = total
      ? 'Recent orders · ' + total
      : this.current?.commanders
        ? 'General orders'
        : 'Generals';
  }
}
