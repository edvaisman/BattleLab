import { MAX_JSON_BYTES, type ScenarioV1 } from '@battlelab/scenario-schema';
import {
  MAX_SHELF_RECIPES,
  compareSetups,
  safeRecipeFilename,
  type SaveRecipeResult,
  type SetupRecipeEntry,
  type SetupShelfStore,
} from './SetupShelfStore.js';
import './shelf.css';

export interface SetupShelfViewHooks {
  onSelectSetup: (scenario: ScenarioV1) => void;
  download: (filename: string, json: string) => void;
}

function tag<K extends keyof HTMLElementTagNameMap>(kind: K, value = '', className = '') {
  const el = document.createElement(kind);
  if (value) el.textContent = value;
  if (className) el.className = className;
  return el;
}
function action(text: string, run: () => void, id?: string) {
  const el = tag('button', text);
  el.type = 'button';
  el.onclick = run;
  if (id) el.id = id;
  return el;
}
function input(label: string) {
  const el = tag('input');
  el.placeholder = label;
  el.setAttribute('aria-label', label);
  el.maxLength = 96;
  el.autocomplete = 'off';
  return el;
}

/** One library for clean starts. Existing scenario files stay portable, and
 * saving the active game never writes to its checkpoint or order history. */
export class SetupShelfView {
  private readonly source = tag('select');
  private readonly name = input('Name this setup');
  private readonly search = input('Search saved setups');
  private readonly status = tag('p', '', 'shelf-notice');
  private readonly fallback = tag('div');
  private readonly listing = tag('div', '', 'shelf-list');
  private readonly compare = tag('section', '', 'shelf-comparison');
  private readonly undo = action('Undo remove', () => this.restore(), 'shelf-undo');
  private readonly counter = tag('span');
  private sources: ScenarioV1[] = [];
  private pair: string[] = [];

  constructor(
    root: HTMLElement,
    private readonly store: SetupShelfStore,
    private readonly hooks: SetupShelfViewHooks,
  ) {
    this.status.setAttribute('role', 'status');
    this.status.id = 'shelf-status';
    this.source.id = 'shelf-source';
    this.source.setAttribute('aria-label', 'Save setup from');
    this.source.onchange = () => this.suggestName();
    this.name.id = 'shelf-name';
    const bar = tag('div', '', 'shelf-save');
    const save = action(
      'Save setup',
      () => this.saved(this.store.saveRecipe(this.name.value, this.current)),
      'launch-shelf-save',
    );
    this.name.onkeydown = (event) => {
      if (event.key === 'Enter' && !event.isComposing) {
        event.preventDefault();
        save.click();
      }
    };
    bar.append(this.name, save);
    const json = tag('input');
    json.id = 'shelf-file';
    json.type = 'file';
    json.accept = '.json,application/json';
    json.hidden = true;
    json.onchange = async () => {
      const file = json.files?.[0];
      json.value = '';
      if (!file) return;
      if (file.size > MAX_JSON_BYTES) return this.report('Choose a setup of 256 KiB or less.');
      try {
        this.saved(this.store.importRecipeJson(await file.text()));
      } catch {
        this.report('Could not read this file. Choose a BattleLab setup JSON.');
      }
    };
    const tools = tag('div', '', 'shelf-tools');
    tools.append(
      action('Import JSON', () => json.click(), 'shelf-import'),
      json,
      this.undo,
      this.counter,
    );
    this.search.type = 'search';
    this.search.id = 'shelf-search';
    this.search.oninput = () => this.renderList();
    this.compare.id = 'shelf-compare';
    root.append(
      tag(
        'p',
        'Clean starts on this device. Orders, replays and checkpoints stay separate. Matching names get a number.',
      ),
      this.source,
      bar,
      tools,
      this.status,
      this.fallback,
      this.search,
      this.compare,
      this.listing,
    );
  }
  private get current() {
    return this.sources[this.source.selectedIndex];
  }
  private suggestName() {
    this.name.value = this.current?.name ?? '';
  }

  open(draft: ScenarioV1, current?: ScenarioV1) {
    this.sources = current ? [draft, current] : [draft];
    this.source.replaceChildren(
      ...this.sources.map(
        (s, i) => new Option((i ? 'On the field · ' : 'New battle · ') + s.name, String(i)),
      ),
    );
    this.suggestName();
    this.pair = [];
    this.search.value = '';
    this.report('');
    this.render();
  }
  private report(message: string) {
    this.fallback.replaceChildren();
    this.status.textContent = [
      message,
      this.store.isStorageUnavailable
        ? 'Local storage unavailable or changed. Edits are temporary. Export to keep them.'
        : '',
    ]
      .filter(Boolean)
      .join(' ');
  }
  private saved(r: SaveRecipeResult) {
    const name = r.entry?.name ?? this.name.value;
    this.report(
      r.entry
        ? (r.persistedToStorage ? 'Saved ' : 'Kept for this tab · ') +
            name +
            '. ' +
            r.entry.excludedNotes.join(' ')
        : r.error || 'Could not save this setup.',
    );
    if (r.downloadFallbackJson)
      this.fallback.append(
        action(
          'Download setup JSON',
          () => this.hooks.download(safeRecipeFilename(name), r.downloadFallbackJson!),
          'shelf-download',
        ),
      );
    if (r.ok) this.search.value = '';
    this.render();
    this.status.scrollIntoView({ block: 'nearest' });
  }
  private restore() {
    const entry = this.store.undoLastRemove();
    this.report(entry ? 'Restored ' + entry.name + '.' : 'Make room to restore the removed setup.');
    this.search.value = '';
    this.render();
  }
  private row(entry: SetupRecipeEntry) {
    const { id, name } = entry;
    const row = tag('article');
    row.setAttribute('aria-label', name);
    const header = tag('div', '', 'shelf-row');
    const controls = tag('details');
    controls.append(tag('summary', 'Manage'));
    const remove = action('Remove', () => {
      if (!this.store.removeRecipe(id)) return;
      this.pair = this.pair.filter((key) => key !== id);
      this.report('Removed ' + name + '.');
      this.render();
      this.undo.focus();
    });
    const label = tag('strong', name);
    header.append(label);
    if (entry.corrupt) {
      row.append(header, tag('p', entry.corruptReason ?? 'Unreadable setup'), remove);
      return row;
    }
    const load = action('Load', () => {
      const loaded = this.store.loadScenario(id);
      if (loaded.scenario) this.hooks.onSelectSetup(loaded.scenario);
      else this.report(loaded.error || 'Could not load setup.');
    });
    load.title = 'Load this setup paused at the start';
    const selected = this.pair.includes(id);
    const compare = action(selected ? 'Selected' : 'Compare', () => {
      this.pair = selected ? this.pair.filter((x) => x !== id) : [...this.pair.slice(-1), id];
      this.render();
      if (this.pair.length === 2) this.compare.scrollIntoView({ block: 'nearest' });
      else
        this.listing.querySelector<HTMLElement>('button[aria-pressed=true]')?.focus({ preventScroll: true });
    });
    compare.setAttribute('aria-pressed', String(selected));
    header.append(load, compare);
    const rename = input('New setup name');
    rename.value = name;
    const actions = tag('div', '', 'shelf-tools');
    actions.append(
      action('Rename', () => {
        const r = this.store.renameRecipe(id, rename.value);
        this.report(r.ok ? 'Renamed to ' + r.name + '.' : (r.error ?? 'Choose another name.'));
        if (r.ok) {
          this.search.value = '';
          this.render();
        }
        this.status.scrollIntoView({ block: 'nearest' });
      }),
      action('Duplicate', () => this.saved(this.store.duplicateRecipe(id))),
      action('Export', () => {
        const file = this.store.exportRecipeJson(id);
        if (file.json && file.filename) this.hooks.download(file.filename, file.json);
        else this.report(file.error || 'Export unavailable.');
      }),
      remove,
    );
    controls.append(rename, actions);
    row.append(header, controls);
    return row;
  }
  private renderList() {
    const matches = this.store.search(this.search.value);
    this.listing.replaceChildren(...matches.map((entry) => this.row(entry)));
    if (!matches.length)
      this.listing.append(
        tag('p', this.search.value ? 'No setups match.' : 'Save a draft or import a setup to begin.'),
      );
  }
  private render() {
    const entries = this.store.list();
    this.counter.textContent = entries.length + ' / ' + MAX_SHELF_RECIPES;
    this.undo.hidden = !this.store.canUndoRemove;
    this.search.hidden = !entries.length;
    this.renderList();
    this.compare.hidden = !this.pair.length;
    this.compare.replaceChildren();
    if (!this.pair.length) return;
    const names = this.pair.map((id) => entries.find((e) => e.id === id)?.name ?? '');
    const clear = action('Clear comparison', () => {
      this.pair = [];
      this.render();
    });
    if (this.pair.length === 1) {
      this.compare.append(tag('p', names[0] + ' selected. Choose one more setup to compare.'), clear);
      return;
    }
    const [left, right] = this.pair.map((id) => this.store.loadScenario(id).scenario);
    if (!left || !right) return;
    const table = tag('table');
    const head = table.createTHead().insertRow();
    for (const name of names) {
      const th = tag('th', name);
      th.scope = 'col';
      head.append(th);
    }
    const diffs = compareSetups(left, right);
    for (const diff of diffs) {
      const group = table.createTBody();
      const label = tag('th', diff.label);
      label.scope = 'rowgroup';
      label.colSpan = 2;
      group.insertRow().append(label);
      group.insertRow().append(tag('td', diff.left), tag('td', diff.right));
    }
    this.compare.append(
      clear,
      tag(
        'p',
        diffs.length
          ? diffs.length === 1
            ? '1 setup difference'
            : diffs.length + ' setup differences'
          : 'Same starting conditions.',
      ),
      table,
    );
  }
}
