import { chainLabel, sectorName, planSummary } from './commandTree.js';
import { REINFORCE_ORDERS, isReinforcement, fieldRequest, isFieldRequest, CROSSINGS, COVER_ROUTE, isCoverOrder, isCrossingOrder, PLAZA_ORDERS, SUPPLY_ORDERS, SUPPLY_POSTS, type Directive, type ScenarioV1 } from '@battlelab/scenario-schema';
import type { BattleSimulation } from '@battlelab/simulation-core';
import type { BatchMember, CommandNotice } from '../playback.js';
import type { ContinuityUiState } from '../continuity/index.js';
import type { Driver } from '../driver.js';
import { MissionMap } from '../missionMap.js';
import {
  OrderBookmarkNavigator,
  buildOrderBookmarks,
  type OrderBookmarkCollection,
  type OrderMomentStep,
} from '../timeline/orders/index.js';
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
  if (isReinforcement(code)) return 'On losses · ' + SUPPLY_POSTS[REINFORCE_ORDERS.indexOf(code)].name;
  if (isFieldRequest(code)) return 'Commander · ' + fieldRequest[code].label;
  if (isCoverOrder(code)) return 'After cover · ' + CROSSINGS[COVER_ROUTE[code]].label;
  if (isCrossingOrder(code)) return 'Cross via ' + CROSSINGS[code].label;
  const post = SUPPLY_ORDERS.findIndex(o => o === code);
  if (post >= 0) return 'To ' + SUPPLY_POSTS[post].name;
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
  private bookmarkNav: OrderBookmarkNavigator | null = null;
  private activeBookmarkId: string | null = null;
  private bookmarkStatus = '';
  private bookmarkCollection: OrderBookmarkCollection | null = null;
  private bookmarkWindowKey = '';
  private lastDebriefRenderKey = '';
  private bookmarkResultTick?: number;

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
        select('order').value = this.sim.mission!.spec.supply ? SUPPLY_ORDERS[post] : PLAZA_ORDERS[post];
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
      this.bookmarkNav?.clearInspection();
      this.activeBookmarkId = null;
      this.bookmarkStatus = '';
      this.bookmarkWindowKey = '';
      this.lastDebriefRenderKey = '';
      this.groups(true);
      this.persist();
      this.update(true);
      this.debrief();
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
      this.ensureBookmarkCollection(true);
      const col = this.bookmarkCollection;
      if (!col || !this.bookmarkNav) return;
      const target = col.bookmarks
        .filter((b) => {
          const t = b.beforeTick ?? b.eventTick;
          return t !== null && t < this.sim.tick;
        })
        .at(-1);
      if (!target) return;
      this.activeBookmarkId = target.id;
      const moment: OrderMomentStep = target.beforeTick !== null ? 'before' : 'event';
      const res = this.bookmarkNav.inspectBookmark(target.id, moment, { selectTargetGroup: false });
      this.bookmarkStatus = res.ok
        ? `Inspecting ${target.orderLabel} (${target.statusLabel}) at tick ${res.tick}.`
        : (res.reason ?? 'Moment unavailable.');
      this.lastDebriefRenderKey = '';
      this.debrief();
    };
    button('latest').onclick = () => {
      if (this.bookmarkNav?.inspecting) {
        const res = this.bookmarkNav.returnToPlayhead();
        this.activeBookmarkId = null;
        this.bookmarkStatus = res.ok
          ? `Returned to playhead tick ${res.tick}.`
          : (res.reason ?? 'Original playhead unavailable.');
        this.lastDebriefRenderKey = '';
        this.debrief();
        return;
      }
      this.activeBookmarkId = null;
      this.host.seek(this.driver.history.last);
    };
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
    this.bookmarkNav?.clearInspection();
    this.bookmarkNav = null;
    this.activeBookmarkId = null;
    this.bookmarkStatus = '';
    this.bookmarkCollection = null;
    this.bookmarkWindowKey = '';
    this.lastDebriefRenderKey = '';
    this.bookmarkResultTick = undefined;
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
    text('preview', isReinforcement(order) && eligible.length ?
      'Stay under command until another group defending this post has lost 20%. Then move there once under your orders. Hand back to cancel. ' + info :
      isFieldRequest(order) && eligible.length ?
      'One review only. The commander may decline. ' + info : info);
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
      this.bookmarkNav?.clearInspection();
      this.activeBookmarkId = null;
      this.bookmarkStatus = '';
      this.bookmarkWindowKey = '';
      this.lastDebriefRenderKey = '';
      this.lastResult = 'New branch at tick ' + notice.branch.divergenceTick + ' · Previous run in Save';
    } else {
      this.controller.acknowledge(notice.id, notice.tick, notice.error);
      this.lastResult = notice.error ?? 'Queued for tick ' + notice.tick;
    }
  }

  private ensureBookmarkCollection(preserveExisting = true) {
    if (!this.sim?.mission) return;
    if (this.sim.winnerArmyId >= 0 && this.bookmarkResultTick === undefined) {
      this.bookmarkResultTick = Math.max(this.sim.tick, this.driver.history.last);
    }
    const history = this.driver.history;
    const visibleSide = this.controller.controlledSide ?? 'all';
    const branches = this.driver.archivedBranches;
    const key = [
      history.first,
      history.last,
      history.checkpoints,
      this.sim.mission.spec.orders.length,
      branches.length,
      this.controller.receipts.length,
      visibleSide,
      this.bookmarkResultTick ?? -1,
    ].join('/');
    if (
      preserveExisting &&
      key === this.bookmarkWindowKey &&
      this.bookmarkCollection
    ) {
      return;
    }
    this.bookmarkWindowKey = key;
    this.bookmarkCollection = buildOrderBookmarks({
      sim: this.sim,
      history,
      visibleSide,
      receipts: this.controller.receipts,
      branches,
      observer: this.driver.orderObserver,
      resultTick: this.bookmarkResultTick,
    });
    if (!this.bookmarkNav) {
      this.bookmarkNav = new OrderBookmarkNavigator(this.bookmarkCollection, {
        seek: (tick) => this.host.seek(tick),
        currentTick: () => this.sim?.tick ?? 0,
        selectedGroupIndex: () => this.focused,
        selectGroup: (index) => {
          if (this.sim && index >= 0 && index < this.sim.formations.length) {
            this.focused = index;
            this.host.focus(index);
          }
        },
        groupExists: (index) => !!this.sim && index >= 0 && index < this.sim.formations.length,
      });
    } else {
      this.bookmarkNav.updateCollection(this.bookmarkCollection);
    }
  }

  private decisions() {
    this.ensureBookmarkCollection(true);
    const col = this.bookmarkCollection;
    if (!col) return [];
    return [
      ...new Set(
        col.bookmarks
          .map((b) => b.beforeTick ?? b.eventTick)
          .filter((t): t is number => t !== null),
      ),
    ];
  }

  private debrief() {
    if (!this.sim?.mission || !get<HTMLDetailsElement>('cmd-history').open) return;
    const ctrl = this.controller,
      db = ctrl.buildDebrief(this.sim);
    this.ensureBookmarkCollection(true);
    const col = this.bookmarkCollection!;
    const decisions = this.decisions();
    const log = get('cmd-log');
    const doc = log.ownerDocument;
    const activeBmId = this.activeBookmarkId ?? this.bookmarkNav?.activeId ?? null;
    const activeBm = activeBmId ? col.bookmarks.find((b) => b.id === activeBmId) : undefined;
    const savedPlayhead = this.bookmarkNav?.savedPlayheadTick ?? null;

    const renderKey = [
      this.bookmarkWindowKey,
      this.sim.tick,
      activeBmId ?? '',
      savedPlayhead ?? -1,
      this.bookmarkStatus,
      db.transitions.length,
      this.review ? 1 : 0,
    ].join('|');

    if (renderKey !== this.lastDebriefRenderKey) {
      this.lastDebriefRenderKey = renderKey;
      const nodes: HTMLElement[] = [];

      if (col.saveNotice) {
        const notice = doc.createElement('p');
        notice.textContent = col.saveNotice;
        nodes.push(notice);
      }

      if (activeBm || this.bookmarkNav?.inspecting) {
        const bar = doc.createElement('div');
        bar.className = 'cmd-bookmark-bar';
        const info = doc.createElement('p');
        if (activeBm) {
          const phys = activeBm.physicalSummary ? ` · ${activeBm.physicalSummary}` : '';
          info.textContent = `${activeBm.orderLabel} · ${activeBm.groupName} · ${activeBm.statusLabel} · ${activeBm.sourceDetail}${phys}`;
        } else {
          info.textContent = `Inspecting tick ${this.sim.tick}`;
        }
        bar.appendChild(info);

        if (activeBm?.unavailableMoments.length) {
          const unavail = doc.createElement('p');
          unavail.textContent = activeBm.unavailableMoments.map((u) => u.reason).join(' ');
          bar.appendChild(unavail);
        } else if (this.bookmarkStatus) {
          const msg = doc.createElement('p');
          msg.textContent = this.bookmarkStatus;
          bar.appendChild(msg);
        }

        const steps = doc.createElement('div');
        steps.className = 'cmd-bookmark-steps';

        const addStepBtn = (
          action: string,
          label: string,
          disabled: boolean,
          onClick: () => void,
        ) => {
          const btn = doc.createElement('button');
          btn.type = 'button';
          btn.dataset.cmdOrderAction = action;
          btn.textContent = label;
          btn.disabled = disabled;
          btn.onclick = () => {
            onClick();
            this.lastDebriefRenderKey = '';
            this.debrief();
            log
              .querySelector<HTMLButtonElement>(`button[data-cmd-order-action="${action}"]`)
              ?.focus({ preventScroll: true });
          };
          steps.appendChild(btn);
        };

        const runBmStep = (moment: OrderMomentStep) => {
          if (!activeBm || !this.bookmarkNav) return;
          const res = this.bookmarkNav.inspectBookmark(activeBm.id, moment, { selectTargetGroup: false });
          this.bookmarkStatus = res.ok
            ? `Inspecting tick ${res.tick} (${moment}).`
            : (res.reason ?? 'Moment unavailable.');
        };

        addStepBtn('before', 'Before (-1)', !activeBm || activeBm.beforeTick === null, () =>
          runBmStep('before'),
        );
        addStepBtn('event', 'At order', !activeBm || activeBm.eventTick === null, () => runBmStep('event'));
        addStepBtn('after', 'After (+1)', !activeBm || activeBm.afterTick === null, () =>
          runBmStep('after'),
        );
        if (activeBm?.physicalTick !== undefined) {
          const avail =
            activeBm.physicalTick >= col.window.firstTick &&
            activeBm.physicalTick <= col.window.lastTick;
          addStepBtn('physical', 'Shift', !avail, () => runBmStep('physical'));
        }
        addStepBtn('step-back', '-1 tick', false, () => {
          const res = this.bookmarkNav?.stepRelative(-1);
          this.bookmarkStatus = res?.ok ? `Tick ${res.tick}.` : (res?.reason ?? 'At start.');
        });
        addStepBtn('step-forward', '+1 tick', false, () => {
          const res = this.bookmarkNav?.stepRelative(1);
          this.bookmarkStatus = res?.ok ? `Tick ${res.tick}.` : (res?.reason ?? 'At latest.');
        });
        bar.appendChild(steps);
        nodes.push(bar);
      }

      const recent = col.bookmarks.slice(-8).reverse();
      if (recent.length) {
        for (const bm of recent) {
          const btn = doc.createElement('button');
          btn.type = 'button';
          btn.className = 'cmd-bookmark-item';
          btn.dataset.cmdBookmarkId = bm.id;
          btn.dataset.seq = String(bm.sequenceIndex);
          btn.setAttribute('aria-pressed', String(activeBmId === bm.id));
          btn.textContent = `Tick ${bm.tick} · ${bm.groupName} · ${bm.orderLabel} · ${bm.statusLabel} (${bm.sourceLabel})`;
          btn.onclick = () => {
            if (!this.bookmarkNav) return;
            this.activeBookmarkId = bm.id;
            const res = this.bookmarkNav.inspectBookmark(bm.id, 'event', { selectTargetGroup: false });
            this.bookmarkStatus = res.ok
              ? `Inspecting ${bm.orderLabel} (${bm.statusLabel}) at tick ${res.tick}.`
              : (res.reason ?? 'Moment unavailable.');
            this.lastDebriefRenderKey = '';
            this.debrief();
            log
              .querySelector<HTMLButtonElement>(`button[data-cmd-bookmark-id="${bm.id}"]`)
              ?.focus({ preventScroll: true });
          };
          nodes.push(btn);
        }
      }

      const transitions = db.transitions
        .slice(1)
        .filter((e) => e.tick <= this.sim.tick)
        .slice(-3);
      for (const event of transitions) {
        const p = doc.createElement('p');
        p.textContent =
          'Tick ' +
          event.tick +
          ' · ' +
          (event.leader === -1 ? 'Contested' : this.sim.scenario.armies[event.leader].name + ' leads');
        nodes.push(p);
      }

      if (!nodes.length) {
        const empty = doc.createElement('p');
        empty.textContent = 'No orders issued yet.';
        nodes.push(empty);
      }
      log.replaceChildren(...nodes);
    }

    const parts = [`${col.counts.applied} applied`];
    if (col.counts.scheduled) parts.push(`${col.counts.scheduled} scheduled`);
    if (col.counts.rejected) parts.push(`${col.counts.rejected} rejected`);
    if (col.counts['canceled-by-branch']) parts.push(`${col.counts['canceled-by-branch']} branched`);
    if (col.counts['tape-only']) parts.push(`${col.counts['tape-only']} unconfirmed`);
    if (col.counts.unavailableMoments) parts.push(`${col.counts.unavailableMoments} partial history`);
    text('summary', parts.join(' · '));

    button('previous').disabled = !decisions.some((d) => d < this.sim.tick);
    button('latest').disabled = !this.review && !this.bookmarkNav?.inspecting;
    button('latest').textContent =
      savedPlayhead !== null ? `Return to tick ${savedPlayhead}` : 'Latest';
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
    text('plans', planSummary(sim, side, label));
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
    if (!this.canvas.hidden) this.map.paint(sim, this.focused, side);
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
