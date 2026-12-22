import {
  BattleTimelineNavigator,
  filterBattleTimeline,
  type BattleTimelineModel,
  type TimelineFilter,
  type TimelineNavigationHooks,
} from './BattleTimelineModel.js';
import {
  OrderBookmarkNavigator,
  type OrderBookmarkStatusFilter,
  type OrderMomentStep,
} from './orders/index.js';

/** Phone-ready (390x844) & keyboard-accessible DOM view for the after-action
 * and paused-review battle timeline. Renders inside an existing container
 * without creating a second launcher or mutating simulation state. */
export class BattleTimelineView {
  private filter: TimelineFilter = { side: 'all', groupIndex: 'all', category: 'all', orderStatus: 'all' };
  private model: BattleTimelineModel | null = null;
  private navigator: BattleTimelineNavigator | null = null;
  private bookmarkNav: OrderBookmarkNavigator | null = null;
  private activeBookmarkId: string | null = null;
  private statusText = '';

  constructor(
    private readonly root: HTMLElement,
    private readonly hooks: TimelineNavigationHooks,
  ) {
    this.root.classList.add('bl-timeline');
  }

  reset() {
    this.filter = { side: 'all', groupIndex: 'all', category: 'all', orderStatus: 'all' };
    this.model = null;
    this.navigator = null;
    this.bookmarkNav?.clearInspection();
    this.bookmarkNav = null;
    this.activeBookmarkId = null;
    this.statusText = '';
    this.root.replaceChildren();
  }

  setFilter(next: Partial<TimelineFilter>): void {
    const focus = this.root.ownerDocument.activeElement;
    const index = Array.from(this.root.querySelectorAll('select')).findIndex((el) => el === focus);
    this.filter = { ...this.filter, ...next };
    this.statusText = '';
    this.render();
    if (index >= 0) this.root.querySelectorAll('select')[index]?.focus({ preventScroll: true });
  }

  update(model: BattleTimelineModel): void {
    if (!this.bookmarkNav?.inspecting) this.statusText = '';
    this.model = model;
    this.navigator = new BattleTimelineNavigator(model, this.hooks);
    if (!this.bookmarkNav) {
      this.bookmarkNav = new OrderBookmarkNavigator(model.orderBookmarks, {
        seek: (tick) => this.hooks.seek(tick),
        currentTick: () => this.hooks.currentTick?.() ?? model.window.lastTick,
        selectedGroupIndex: this.hooks.selectedGroupIndex,
        selectGroup: this.hooks.selectGroup,
        groupExists: this.hooks.groupExists,
      });
    } else {
      this.bookmarkNav.updateCollection(model.orderBookmarks);
    }
    this.render();
  }

  render(): void {
    const model = this.model;
    this.root.replaceChildren();
    if (!model) return;

    const doc = this.root.ownerDocument;
    const header = doc.createElement('div');
    header.className = 'bl-timeline-head';

    const sideSelect = doc.createElement('select');
    sideSelect.setAttribute('aria-label', 'Filter timeline by side');
    sideSelect.style.minHeight = '40px';
    const sideOptions: Array<[string, string]> = [
      ['all', 'All sides'],
      ['0', model.sideNames[0]],
      ['1', model.sideNames[1]],
    ];
    for (const [val, label] of sideOptions) {
      const opt = doc.createElement('option');
      opt.value = val;
      opt.textContent = label;
      if (String(this.filter.side ?? 'all') === val) opt.selected = true;
      sideSelect.appendChild(opt);
    }
    sideSelect.onchange = () => {
      const v = sideSelect.value;
      this.setFilter({ side: v === 'all' ? 'all' : v === '0' ? 0 : 1 });
    };
    header.appendChild(sideSelect);

    const groupSelect = doc.createElement('select');
    groupSelect.setAttribute('aria-label', 'Filter timeline by group');
    groupSelect.style.minHeight = '40px';
    const allGroupOpt = doc.createElement('option');
    allGroupOpt.value = 'all';
    allGroupOpt.textContent = 'All groups';
    groupSelect.appendChild(allGroupOpt);
    model.groupNames.forEach((name, idx) => {
      const opt = doc.createElement('option');
      opt.value = String(idx);
      opt.textContent = name;
      if (this.filter.groupIndex === idx) opt.selected = true;
      groupSelect.appendChild(opt);
    });
    groupSelect.onchange = () => {
      const v = groupSelect.value;
      this.setFilter({ groupIndex: v === 'all' ? 'all' : Number(v) });
    };
    header.appendChild(groupSelect);

    const category = doc.createElement('select');
    category.setAttribute('aria-label', 'Filter timeline by event');
    for (const [key, title] of [
      ['all', 'All events'], ['objective', 'Objective'], ['contact', 'Contact'],
      ['order', 'Orders'], ['plan', 'Decisions'], ['rally', 'Recovery'],
      ['force-shift', 'Strength'], ['decisive', 'Outcome'],
    ] as const) {
      const item = doc.createElement('option');
      item.value = key;
      item.textContent = title;
      item.selected = this.filter.category === key;
      category.appendChild(item);
    }
    category.onchange = () => this.setFilter({ category: category.value as TimelineFilter['category'] });
    header.appendChild(category);

    const live = doc.createElement('p');
    live.setAttribute('role', 'status');
    live.className = 'bl-timeline-status';
    live.textContent = this.statusText;
    const select = (button?: HTMLButtonElement) => {
      const active = this.root.querySelector('.bl-timeline-row[aria-pressed="true"]');
      active?.setAttribute('aria-pressed', 'false');
      button?.setAttribute('aria-pressed', 'true');
      live.textContent = this.statusText;
    };
    const jumpBtn = doc.createElement('button');
    jumpBtn.type = 'button';
    jumpBtn.textContent = model.hasWinner ? 'Jump to final result' : 'Jump to latest tick';
    jumpBtn.style.minHeight = '40px';
    jumpBtn.onclick = () => {
      this.activeBookmarkId = null;
      this.bookmarkNav?.clearInspection();
      const res = this.navigator?.jumpToFinalResult();
      this.statusText = res?.ok ? `Returned to tick ${res.tick}.` : 'Latest tick unavailable.';
      this.render();
    };
    header.appendChild(jumpBtn);
    this.root.appendChild(header);

    if (model.orderBookmarks.bookmarks.length > 0) {
      const filterRow = doc.createElement('div');
      filterRow.className = 'bl-order-filter-row';
      const statusSelect = doc.createElement('select');
      statusSelect.setAttribute('aria-label', 'Filter order status');
      for (const [val, label] of [
        ['all', 'All order states'],
        ['applied', 'Applied orders'],
        ['scheduled', 'Scheduled orders'],
        ['tape-only', 'Tape entry only'],
        ['canceled-by-branch', 'Canceled by branch'],
        ['rejected', 'Rejected orders'],
        ['unavailable-history', 'Unavailable history'],
      ] as const) {
        const opt = doc.createElement('option');
        opt.value = val;
        opt.textContent = label;
        opt.selected = (this.filter.orderStatus ?? 'all') === val;
        statusSelect.appendChild(opt);
      }
      statusSelect.onchange = () =>
        this.setFilter({ orderStatus: statusSelect.value as OrderBookmarkStatusFilter });
      filterRow.appendChild(statusSelect);
      this.root.appendChild(filterRow);
    }

    this.root.appendChild(live);

    if (model.orderBookmarks.saveNotice) {
      const saveNote = doc.createElement('p');
      saveNote.className = 'bl-timeline-notice';
      saveNote.textContent = model.orderBookmarks.saveNotice;
      this.root.appendChild(saveNote);
    }

    if (model.capped) {
      const note = doc.createElement('p');
      note.className = 'bl-timeline-notice';
      note.textContent = 'Showing ' + model.entries.length + ' highlights from ' + model.totalRawEvents + ' events.';
      this.root.appendChild(note);
    }

    if (model.window.notice) {
      const notice = doc.createElement('p');
      notice.className = 'bl-timeline-notice';
      notice.textContent = model.window.notice;
      this.root.appendChild(notice);
    }

    const activeBmId = this.activeBookmarkId ?? this.bookmarkNav?.activeId ?? null;
    const activeBookmark = activeBmId
      ? model.orderBookmarks.bookmarks.find((b) => b.id === activeBmId)
      : undefined;
    if (activeBookmark || this.bookmarkNav?.inspecting) {
      const bar = doc.createElement('section');
      bar.className = 'bl-order-bar';
      bar.setAttribute('role', 'region');
      bar.setAttribute('aria-label', 'Order bookmark inspector');

      const meta = doc.createElement('p');
      meta.className = 'bl-order-bar-meta';
      if (activeBookmark) {
        const phys = activeBookmark.physicalSummary ? ` · ${activeBookmark.physicalSummary}` : '';
        meta.textContent = `${activeBookmark.orderLabel} · ${activeBookmark.groupName} (${activeBookmark.sideLabel}) · ${activeBookmark.statusLabel} · ${activeBookmark.sourceDetail}${phys}`;
      } else {
        const cur = this.hooks.currentTick?.() ?? model.window.lastTick;
        meta.textContent = `Inspecting tick ${cur} (${(cur / 20).toFixed(1)}s)`;
      }
      bar.appendChild(meta);

      if (activeBookmark?.unavailableMoments.length) {
        const unavail = doc.createElement('p');
        unavail.className = 'bl-order-bar-unavail';
        unavail.textContent = activeBookmark.unavailableMoments.map((u) => u.reason).join(' ');
        bar.appendChild(unavail);
      }

      const actions = doc.createElement('div');
      actions.className = 'bl-order-actions';

      const refocusAction = (actionKey: string) => {
        this.render();
        this.root
          .querySelector<HTMLButtonElement>(`button[data-order-action="${actionKey}"]`)
          ?.focus({ preventScroll: true });
      };

      const makeBtn = (
        actionKey: string,
        label: string,
        disabled: boolean,
        title: string | undefined,
        onClick: () => void,
      ) => {
        const b = doc.createElement('button');
        b.type = 'button';
        b.dataset.orderAction = actionKey;
        b.textContent = label;
        b.disabled = disabled;
        if (title) b.title = title;
        b.onclick = onClick;
        actions.appendChild(b);
      };

      const runMoment = (moment: OrderMomentStep, actionKey: string) => {
        if (!activeBookmark || !this.bookmarkNav) return;
        const res = this.bookmarkNav.inspectBookmark(activeBookmark.id, moment, {
          selectTargetGroup: false,
        });
        this.statusText = res.ok
          ? `Moved to ${moment} moment (tick ${res.tick}) for ${activeBookmark.orderLabel}.`
          : (res.reason ?? 'Moment unavailable.');
        refocusAction(actionKey);
      };

      const beforeReason = activeBookmark?.unavailableMoments.find((u) => u.moment === 'before')?.reason;
      const eventReason = activeBookmark?.unavailableMoments.find((u) => u.moment === 'event')?.reason;
      const afterReason = activeBookmark?.unavailableMoments.find((u) => u.moment === 'after')?.reason;

      makeBtn(
        'before',
        'Before (-1)',
        !activeBookmark || activeBookmark.beforeTick === null,
        beforeReason,
        () => runMoment('before', 'before'),
      );
      makeBtn(
        'event',
        'At order',
        !activeBookmark || activeBookmark.eventTick === null,
        eventReason,
        () => runMoment('event', 'event'),
      );
      makeBtn(
        'after',
        'After (+1)',
        !activeBookmark || activeBookmark.afterTick === null,
        afterReason,
        () => runMoment('after', 'after'),
      );
      if (activeBookmark?.physicalTick !== undefined) {
        const physAvail =
          activeBookmark.physicalTick >= model.window.firstTick &&
          activeBookmark.physicalTick <= model.window.lastTick;
        makeBtn(
          'physical',
          'Physical shift',
          !physAvail,
          physAvail ? activeBookmark.physicalSummary : `Tick ${activeBookmark.physicalTick} outside retained history`,
          () => runMoment('physical', 'physical'),
        );
      }
      makeBtn('step-back', '-1 tick', false, 'Step 1 tick earlier', () => {
        const res = this.bookmarkNav?.stepRelative(-1);
        this.statusText = res?.ok ? `Stepped to tick ${res.tick}.` : (res?.reason ?? 'Cannot step earlier.');
        refocusAction('step-back');
      });
      makeBtn('step-forward', '+1 tick', false, 'Step 1 tick later', () => {
        const res = this.bookmarkNav?.stepRelative(1);
        this.statusText = res?.ok ? `Stepped to tick ${res.tick}.` : (res?.reason ?? 'Cannot step later.');
        refocusAction('step-forward');
      });
      const savedTick = this.bookmarkNav?.savedPlayheadTick;
      makeBtn(
        'return',
        savedTick !== null && savedTick !== undefined ? `Return to tick ${savedTick}` : 'Return to playhead',
        !this.bookmarkNav?.inspecting,
        savedTick !== null && savedTick !== undefined ? `Restore playhead at tick ${savedTick}` : undefined,
        () => {
          const res = this.bookmarkNav?.returnToPlayhead();
          this.activeBookmarkId = null;
          this.statusText = res?.ok
            ? `Returned to original playhead tick ${res.tick}.`
            : (res?.reason ?? 'Original playhead unavailable.');
          this.render();
        },
      );

      bar.appendChild(actions);
      this.root.appendChild(bar);
    }

    const rows = filterBattleTimeline(model, this.filter);
    if (!rows.length) {
      const empty = doc.createElement('p');
      empty.className = 'bl-timeline-empty';
      empty.textContent = 'No observed turning points recorded for the active filter.';
      this.root.appendChild(empty);
      return;
    }

    const list = doc.createElement('ul');
    list.setAttribute('role', 'list');
    list.className = 'bl-timeline-list';

    rows.forEach((entry, idx) => {
      const li = doc.createElement('li');
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'bl-timeline-row';
      btn.style.minHeight = '44px';
      btn.dataset.entryId = entry.id;
      btn.dataset.tick = String(entry.tick);
      btn.dataset.seekable = String(entry.seekable);
      if (entry.bookmarkId) {
        btn.dataset.bookmarkId = entry.bookmarkId;
        if (entry.bookmarkStatus) btn.dataset.bookmarkStatus = entry.bookmarkStatus;
        if (entry.sequenceIndex !== undefined) btn.dataset.seq = String(entry.sequenceIndex);
      }
      const isPressed = entry.bookmarkId
        ? activeBmId === entry.bookmarkId
        : this.navigator?.activeId === entry.id;
      btn.setAttribute('aria-pressed', String(isPressed));

      const suffix = entry.collapsedCount > 1 ? ` (×${entry.collapsedCount})` : '';
      btn.textContent = `${entry.actionLabel} · ${entry.actor} — ${entry.observedChange}${suffix}`;
      btn.onclick = () => {
        if (entry.bookmarkId && this.bookmarkNav) {
          this.activeBookmarkId = entry.bookmarkId;
          const res = this.bookmarkNav.inspectBookmark(entry.bookmarkId, 'event', {
            selectTargetGroup: entry.groupIndex >= 0,
          });
          if (res.ok && res.bookmark) {
            this.hooks.onObserve?.(entry);
            this.statusText = `Inspecting ${res.bookmark.orderLabel} (${res.bookmark.statusLabel} · ${res.bookmark.sourceLabel}) at ${res.bookmark.timeSec}s.`;
          } else {
            this.statusText = res.reason ?? 'Moment unavailable in current replay window.';
          }
          this.render();
          this.root
            .querySelector<HTMLButtonElement>(`.bl-timeline-row[data-bookmark-id="${entry.bookmarkId}"]`)
            ?.focus({ preventScroll: true });
          return;
        }
        this.activeBookmarkId = null;
        const res = this.navigator?.inspectEntry(entry.id);
        this.statusText = res?.ok
          ? `Inspecting ${entry.actor} at ${entry.timeSec}s.`
          : (res?.reason ?? 'Entry outside scrub window.');
        select(btn);
      };
      btn.onkeydown = (ev) => {
        const buttons = Array.from(list.querySelectorAll<HTMLButtonElement>('button.bl-timeline-row'));
        if (ev.key === 'ArrowDown' && idx + 1 < buttons.length) {
          ev.preventDefault();
          buttons[idx + 1].focus();
        } else if (ev.key === 'ArrowUp' && idx > 0) {
          ev.preventDefault();
          buttons[idx - 1].focus();
        } else if (ev.key === 'Home' && buttons.length) {
          ev.preventDefault();
          buttons[0].focus();
        } else if (ev.key === 'End' && buttons.length) {
          ev.preventDefault();
          buttons[buttons.length - 1].focus();
        }
      };
      li.appendChild(btn);
      list.appendChild(li);
    });

    this.root.appendChild(list);
  }
}
