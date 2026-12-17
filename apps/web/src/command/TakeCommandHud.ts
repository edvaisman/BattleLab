import { chainLabel, sectorName } from './commandTree.js';
import { PLAZA_ORDERS, type Directive, type ScenarioV1 } from '@battlelab/scenario-schema';
import type { BattleSimulation } from '@battlelab/simulation-core';
import type { BatchMember, CommandNotice } from '../playback.js';
import type { ContinuityUiState } from '../continuity/index.js';
import type { Driver } from '../driver.js';
import { MissionMap } from '../missionMap.js';
import { TakeCommandController, type CommandReceipt, type PlayControlMode } from './TakeCommandController.js';
import template from './command.html?raw';
import './command.css';

const get = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const select = (key: string) => get<HTMLSelectElement>('cmd-' + key);
const button = (key: string) => get<HTMLButtonElement>('cmd-' + key);
const labels = {
  join: 'Advance',
  hold: 'Hold here',
  return: 'Return',
  release: 'Hand back',
  leave: 'Withdraw',
};
const text = (id: string, value: string) => {
  const el = get('cmd-' + id);
  if (el.textContent !== value) el.textContent = value;
};
const modes: PlayControlMode[] = ['watch', 'play-0', 'play-1'];
const sideMode = (side?: number | null) => modes[side == null ? 0 : side + 1];
const orderName = (code: Directive, town: boolean) => {
  if (code in labels) return labels[code as keyof typeof labels];
  const index = PLAZA_ORDERS.indexOf(code as (typeof PLAZA_ORDERS)[number]);
  return town ? ['Northwest', 'Northeast', 'Southwest', 'Southeast'][index] : 'Square ' + 'ABCD'[index];
};

interface Hooks {
  pause: () => void;
  playing: () => boolean;
  focus: (index: number) => void;
  pick: (x: number, y: number) => number;
  seek: (tick: number) => void;
  rematch: (s: ScenarioV1, mode: PlayControlMode) => void;
  save: () => void;
}

/** Input and observation only. The existing driver owns the single live game. */
export class TakeCommandHud {
  readonly controller: TakeCommandController;
  readonly root = document.createElement('section');
  private sim!: BattleSimulation;
  private map: MissionMap;
  private canvas: HTMLCanvasElement;
  private focused = 0;
  private additive = false;
  private lastRefresh = -1;
  private trigger = get<HTMLButtonElement>('command-open');
  private badges = new Map<number, HTMLButtonElement>();
  private lastResult = '';
  private batch: CommandReceipt[] = [];
  private review = false;

  constructor(
    private driver: Driver,
    private host: Hooks,
    surface: HTMLCanvasElement,
  ) {
    this.controller = new TakeCommandController(driver.continuity);
    this.root.id = 'take-command-hud';
    this.root.hidden = true;
    this.root.setAttribute('aria-label', 'Take command');
    this.root.innerHTML = template;
    get('briefing').append(this.root);
    this.canvas = get<HTMLCanvasElement>('cmd-map');
    this.map = new MissionMap(
      this.canvas,
      (i) => this.choose(i),
      (post) => {
        if (!this.active) return;
        select('order').value = PLAZA_ORDERS[post];
        this.preview();
      },
    );
    this.trigger.onclick = () => this.open(this.root.hidden);
    get('brief-toggle').addEventListener('click', () => this.open(false));
    get('mission-open').addEventListener('click', () => this.open(false));
    get('victory-command-btn').onclick = () => {
      get('victory-banner').classList.add('hidden');
      this.open(true);
      get<HTMLDetailsElement>('cmd-history').open = true;
      this.debrief();
    };
    select('side').onchange = () => {
      this.controller.setPlayMode(select('side').value as PlayControlMode);
      this.lastResult = '';
      this.batch = [];
      this.groups(true);
      this.persist();
      this.update(true);
    };
    button('pause').onclick = () => this.host.pause();
    button('map-toggle').onclick = () => {
      this.canvas.hidden = !this.canvas.hidden;
      button('map-toggle').setAttribute('aria-expanded', String(!this.canvas.hidden));
      this.update(true);
    };
    button('add').onclick = () => {
      this.additive = !this.additive;
      button('add').setAttribute('aria-pressed', String(this.additive));
      this.preview();
    };
    select('roster').onchange = () => {
      const picker = select('roster');
      if (!picker.value) return;
      const index = this.controller.selectCommand(Number(picker.value), this.sim);
      picker.value = '';
      if (index === undefined) {
        text('result', 'No groups available in that command.');
        return;
      }
      this.focused = index;
      this.host.focus(index);
      this.persist();
      this.update(true);
    };
    select('order').onchange = () => this.preview();
    button('send').onclick = () => this.issue();
    get('cmd-history').ontoggle = () => this.debrief();
    button('previous').onclick = () => {
      const earlier = this.decisions()
        .filter((t) => t < this.sim.tick)
        .at(-1);
      if (earlier !== undefined) this.host.seek(earlier);
    };
    button('latest').onclick = () => this.host.seek(this.driver.history.last);
    button('swap').onclick = () => {
      const setup = this.controller.createSwappedRematch(this.sim);
      this.host.rematch(setup, this.controller.playMode);
    };
    button('save').onclick = () => {
      this.open(false);
      this.host.save();
    };
    this.bindField(surface);
    this.root.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        this.open(false);
        this.trigger.focus();
      }
    });
  }

  get active() {
    return !this.root.hidden && this.controller.controlledSide !== null;
  }

  private bindField(surface: HTMLCanvasElement) {
    const c = this.controller;
    surface.addEventListener('pointerdown', (e) => {
      if (this.active && e.button === 0) c.beginPointer(e.pointerId, e.clientX, e.clientY);
    });
    surface.addEventListener('pointermove', (e) => c.movePointer(e.pointerId, e.clientX, e.clientY));
    for (const event of ['pointercancel', 'lostpointercapture'] as const)
      surface.addEventListener(event, (e) => c.cancelPointer(e.pointerId));
    window.addEventListener('blur', () => c.cancelPointer());
    surface.addEventListener(
      'pointerup',
      (e) => {
        c.movePointer(e.pointerId, e.clientX, e.clientY);
        if (!c.endPointerIsCleanTap(e.pointerId) || !this.active) return;
        const i = this.host.pick(e.clientX, e.clientY);
        if (i >= 0) this.choose(i, e.shiftKey);
      },
      true,
    );
  }

  reset(sim: BattleSimulation, index: number, role: PlayControlMode, restored?: ContinuityUiState) {
    this.sim = sim;
    this.focused = index;
    this.lastRefresh = -1;
    this.lastResult = '';
    this.batch = [];
    this.review = false;
    this.additive = false;
    this.canvas.hidden = true;
    button('map-toggle').setAttribute('aria-expanded', 'false');
    button('add').setAttribute('aria-pressed', 'false');
    get<HTMLDetailsElement>('cmd-history').open = false;
    const enabled = !!sim.mission;
    this.trigger.hidden = !enabled;
    get('victory-command-btn').hidden = !enabled;
    this.controller.reset(!enabled ? 'watch' : restored ? sideMode(restored.controlledSide) : role);
    this.open(false);
    if (!enabled) return;
    const sides = sim.scenario.armies;
    select('side').replaceChildren(
      new Option('Watch both', 'watch'),
      ...sides.map((a, i) => new Option('Lead ' + a.name, modes[i + 1])),
    );
    select('side').value = this.controller.playMode;
    const town = sim.mission!.spec.kind === 'occupation';
    // Withdrawal remains behind the explicit two-tap confirmation in Groups.
    select('order').replaceChildren(
      ...this.controller
        .legalDirectives(sim)
        .filter((o) => o !== 'leave')
        .map((o) => new Option(orderName(o, town), o)),
    );
    select('order').value = 'hold';
    if (restored?.selectedGroupIds)
      for (const id of restored.selectedGroupIds) this.controller.selectGroup(id, true, sim);
    this.groups(!restored?.selectedGroupIds);
    this.persist();
    if (restored?.layout === 'full') this.open(true);
    this.update(true);
  }

  private bindLabel() {
    const side = this.controller.controlledSide;
    this.trigger.textContent = this.root.hidden ? (side === null ? 'Command' : 'Lead ' + 'AB'[side]) : 'Done';
    this.trigger.style.setProperty(
      '--cmd-team',
      side === null ? 'transparent' : this.sim.scenario.armies[side].primaryColor,
    );
    this.trigger.setAttribute('aria-expanded', String(!this.root.hidden));
    this.trigger.setAttribute('aria-label', this.root.hidden ? 'Take command' : 'Close command panel');
  }

  open(value: boolean) {
    if (value && !this.sim?.mission) return;
    if (value && !get('brief-content').hidden) get('brief-toggle').click();
    this.root.hidden = !value;
    if (!value) this.controller.cancelPointer();
    this.bindLabel();
    if (value) this.update(true);
    this.persist();
  }

  focus(index: number) {
    this.focused = index;
    this.persist();
  }

  private persist() {
    const f = this.sim?.formations[this.focused];
    if (!f || !this.sim.mission) return;
    this.driver.setSelection({
      selectedSide: f.armyId,
      selectedGroupId: f.id,
      controlledSide: this.controller.controlledSide,
      selectedGroupIds: [...this.controller.selectedIds],
      layout: this.root.hidden ? 'compact' : 'full',
      paused: !this.host.playing(),
    });
  }

  private groups(pickFirst: boolean) {
    const side = this.controller.controlledSide;
    this.badges.clear();
    get('cmd-groups').replaceChildren();
    get('cmd-player').hidden = side === null;
    this.bindLabel();
    if (side === null) return;
    const own = this.sim.formations.filter((f) => f.armyId === side);
    if (pickFirst) {
      const f = own.find((g) => g.index === this.focused && g.aliveCount) ?? own.find((g) => g.aliveCount);
      if (f) {
        this.controller.selectGroup(f.id, false, this.sim);
        this.focused = f.index;
        this.host.focus(f.index);
      }
    }
    for (const f of own) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = f.name;
      b.onclick = (e) => this.choose(f.index, e.shiftKey);
      this.badges.set(f.index, b);
      get('cmd-groups').append(b);
    }
  }

  private choose(index: number, additive = false) {
    const f = this.sim.formations[index];
    if (!f) return;
    if (
      this.controller.controlledSide !== null &&
      !this.controller.selectGroup(f.id, this.additive || additive, this.sim)
    ) {
      text('result', 'Select a group on the side you lead.');
      return;
    }
    this.host.focus(index);
    this.focused = index;
    this.persist();
    this.update(true);
  }

  private preview() {
    if (!this.active) return;
    const c = this.controller;
    const order = select('order').value as Directive;
    const { eligible, ineligible } = c.previewOrder(this.sim, order, this.driver.history.last);
    button('send').disabled = !eligible.length || this.driver.seeking;
    button('send').textContent =
      (this.review ? 'Branch & send' : 'Send') + (eligible.length ? ' · ' + eligible.length : '');
    const info = ineligible.length
      ? ineligible.length + ' unavailable · ' + ineligible[0].groupName + ' · ' + ineligible[0].reason
      : eligible.length === 0
        ? 'Select a group on the field, map or list.'
        : eligible.length === 1
          ? eligible[0].groupName + ' · ' + eligible[0].reason
          : eligible.length + ' selected · ' + eligible.map((r) => r.groupName).join(', ');
    text('preview', info);
  }

  private issue() {
    if (!this.active || this.driver.seeking || button('send').disabled) return;
    const order = select('order').value as Directive;
    const members: BatchMember[] = [];
    const records = this.controller.issueOrder(
      this.sim,
      order,
      {
        queueOrder: (i, _order, id) => {
          members.push({ groupId: this.sim.formations[i].id, receiptId: id });
          return 'sent';
        },
      },
      this.driver.history.last,
    );
    this.batch = records;
    if (!members.length) return;
    this.lastResult =
      'Sending ' +
      members.length +
      (records.length > members.length ? ' · ' + (records.length - members.length) + ' unavailable' : '');
    this.host.pause();
    this.driver.action({ type: 'orders', order, members });
    this.update(true);
  }

  notify(notice: CommandNotice) {
    if (notice.type === 'branch') {
      this.controller.branch(notice.branch.divergenceTick);
      this.batch = this.batch.filter((r) => this.controller.receipts.includes(r));
      this.lastResult = 'New branch at tick ' + notice.branch.divergenceTick + ' · Previous run in Save';
    } else {
      this.controller.acknowledge(notice.id, notice.tick, notice.error);
      this.lastResult = notice.error ?? 'Queued for tick ' + notice.tick;
    }
  }

  private decisions() {
    const { first, last } = this.driver.history;
    return [...new Set((this.sim.mission?.spec.orders ?? []).map((o) => o.tick - 1))].filter(
      (t) => first <= t && t <= last,
    );
  }

  private debrief() {
    if (!this.sim?.mission || !get<HTMLDetailsElement>('cmd-history').open) return;
    const ctrl = this.controller,
      db = ctrl.buildDebrief(this.sim);
    const decisions = this.decisions();
    const log = get('cmd-log');
    const mission = this.sim.mission;
    // The dated tape includes imports, recovery and orders from the Groups
    // inspector. Session receipts alone would lose those on the first new order.
    const delivered = mission.current.delivered;
    const rows = mission.spec.orders
      .slice(0, delivered)
      .slice(-6)
      .reverse()
      .map((item) => {
        const f = this.sim.formations.find((g) => g.id === item.group);
        return (
          'Tick ' +
          item.tick +
          ' · ' +
          (f?.name ?? item.group) +
          ' · ' +
          orderName(item.order, mission.spec.kind === 'occupation')
        );
      });
    for (const event of db.transitions
      .slice(1)
      .filter((e) => e.tick <= this.sim.tick)
      .slice(-3))
      rows.push(
        'Tick ' +
          event.tick +
          ' · ' +
          (event.leader === -1 ? 'Contested' : this.sim.scenario.armies[event.leader].name + ' leads'),
      );
    const contents = rows.join('\n') || 'No orders issued yet.';
    if (log.textContent !== contents) log.textContent = contents;
    const upcoming = mission.spec.orders.length - delivered;
    text(
      'summary',
      delivered +
        ' delivered' +
        (upcoming ? ' · ' + upcoming + ' scheduled' : '') +
        (!this.review && db.rejectedCount ? ' · ' + db.rejectedCount + ' declined this session' : ''),
    );
    button('previous').disabled = !decisions.some((d) => d < this.sim.tick);
    button('latest').disabled = !this.review;
    button('swap').hidden = this.sim.winnerArmyId < 0 || this.controller.controlledSide === null;
  }

  update(force = false) {
    if (!this.sim?.mission) return;
    const sim = this.sim,
      ctrl = this.controller;
    this.review = sim.tick < this.driver.history.last;
    if (!this.review) ctrl.sync(sim);
    if (this.root.hidden || (!force && sim.tick - this.lastRefresh < 5)) return;
    this.lastRefresh = sim.tick;
    const m = sim.mission!;
    button('pause').disabled = !this.host.playing();
    button('pause').textContent = this.host.playing() ? 'Pause' : 'Paused';
    const side = ctrl.controlledSide;
    const plans = m.current.generalDecision?.sides;
    const mode = (i: number) => m.spec.generals?.[i] ?? 'legacy';
    const label = (i: number) => {
      const chain = chainLabel(mode(i), plans?.[i].neuralFallback);
      if (chain) return chain;
      if (mode(i) === 'neural-v1') return plans?.[i].neuralFallback ? 'Fair fallback' : 'Neural v1 · Reports only';
      return mode(i) === 'full-board' ? 'Full board' : mode(i) === 'fair' ? 'Reports only' : 'Local';
    };
    const names = sim.scenario.armies;
    const plan = (i: number) => label(i) + (plans?.[i].reviewCount ? ' · ' + plans[i].goal : '');
    text(
      'plans',
      side === null ? 'A · ' + plan(0) + '\nB · ' + plan(1) : names[1 - side].name + ' · ' + plan(1 - side),
    );
    const picker = select('roster');
    const chain = side === null ? undefined : plans?.[side].chain;
    picker.hidden = !chain;
    if (side !== null && chain) {
      const roster = chain.commanders.map((c) => {
        const count = ctrl.commandMembers(c.slot, sim).length;
        const label = sectorName(sim, side, c.slot) + ' · ' + count + (count === 1 ? ' group' : ' groups');
        return { label, count, slot: c.slot };
      });
      const signature = side + '/' + roster.map((c) => c.label).join('/');
      if (picker.dataset.roster !== signature) {
        picker.dataset.roster = signature;
        picker.replaceChildren(new Option('Select by commander…', ''), ...roster.map((c) => {
          const option = new Option(c.label, String(c.slot));
          option.disabled = !c.count;
          return option;
        }));
      }
    }
    if (!this.canvas.hidden) this.map.paint(sim, this.focused);
    for (const [index, badge] of this.badges) {
      const f = sim.formations[index];
      const selected = ctrl.selectedIds.has(f.id);
      badge.setAttribute('aria-pressed', String(selected));
      badge.disabled = !f.aliveCount && !selected;
      const lock = m.current.groups[index].lock;
      const name = f.name + ' · ' + f.aliveCount + (lock ? ' •' : '');
      if (name !== badge.textContent) badge.textContent = name;
    }
    this.preview();
    const rec = this.batch.at(-1);
    let result = this.lastResult;
    if (this.review) result = 'Reviewing tick ' + sim.tick + ' · Sending will keep the original in Save.';
    else if (rec && this.batch.length === 1) result = rec.groupName + ' · ' + rec.status + ' · ' + rec.reason;
    else if (rec) {
      const counts = new Map<string, number>();
      for (const r of this.batch) counts.set(r.status, (counts.get(r.status) ?? 0) + 1);
      const rejected = this.batch.find((r) => r.status === 'rejected');
      result =
        [...counts].map(([status, n]) => n + ' ' + status).join(' · ') +
        (rejected ? ' · ' + rejected.groupName + ' · ' + rejected.reason : ' · Tick ' + rec.effectiveTick);
    }
    text('result', result);
    this.debrief();
  }
}
