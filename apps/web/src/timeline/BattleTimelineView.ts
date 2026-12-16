import {
  BattleTimelineNavigator,
  filterBattleTimeline,
  type BattleTimelineModel,
  type TimelineFilter,
  type TimelineNavigationHooks,
} from './BattleTimelineModel.js';

/** Phone-ready (390x844) & keyboard-accessible DOM view for the after-action
 * and paused-review battle timeline. Renders inside an existing container
 * without creating a second launcher or mutating simulation state. */
export class BattleTimelineView {
  private filter: TimelineFilter = { side: 'all', groupIndex: 'all', category: 'all' };
  private model: BattleTimelineModel | null = null;
  private navigator: BattleTimelineNavigator | null = null;
  private statusText = '';

  constructor(
    private readonly root: HTMLElement,
    private readonly hooks: TimelineNavigationHooks,
  ) {
    this.root.classList.add('bl-timeline');
  }

  reset() {
    this.filter = { side: 'all', groupIndex: 'all', category: 'all' };
    this.model = null;
    this.navigator = null;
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
    this.statusText = '';
    this.model = model;
    this.navigator = new BattleTimelineNavigator(model, this.hooks);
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
      const res = this.navigator?.jumpToFinalResult();
      this.statusText = res?.ok ? `Returned to tick ${res.tick}.` : 'Latest tick unavailable.';
      select();
    };
    header.appendChild(jumpBtn);
    this.root.appendChild(header);
    this.root.appendChild(live);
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
      btn.setAttribute('aria-pressed', String(this.navigator?.activeId === entry.id));

      const suffix = entry.collapsedCount > 1 ? ` (×${entry.collapsedCount})` : '';
      btn.textContent = `${entry.actionLabel} · ${entry.actor} — ${entry.observedChange}${suffix}`;
      btn.onclick = () => {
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
