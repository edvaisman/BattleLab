import type { ScenarioV1 } from '@battlelab/scenario-schema';
import {
  compareSetups,
  type SemanticDiffItem,
  type SetupShelfStore,
} from './SetupShelfStore.js';

export interface SetupShelfViewHooks {
  onSelectSetup: (scenario: ScenarioV1) => void;
  onDownloadFallback?: (filename: string, json: string) => void;
}

/** Phone-ready (390x844) accessible DOM view for user-created setup recipes.
 * Keeps all user-supplied strings inert (textContent only, never innerHTML). */
export class SetupShelfView {
  private query = '';
  private compareLeftId: string | null = null;
  private compareRightId: string | null = null;
  private status = '';

  constructor(
    private readonly root: HTMLElement,
    private readonly store: SetupShelfStore,
    private readonly hooks: SetupShelfViewHooks,
  ) {
    this.root.classList.add('bl-setup-shelf');
    this.render();
  }

  setComparePair(leftId: string | null, rightId: string | null): SemanticDiffItem[] {
    this.compareLeftId = leftId;
    this.compareRightId = rightId;
    this.render();
    if (!leftId || !rightId) return [];
    const l = this.store.loadScenario(leftId);
    const r = this.store.loadScenario(rightId);
    if (!l.ok || !l.scenario || !r.ok || !r.scenario) return [];
    return compareSetups(l.scenario, r.scenario);
  }

  render(): void {
    const doc = this.root.ownerDocument;
    this.root.replaceChildren();

    const search = doc.createElement('input');
    search.type = 'search';
    search.placeholder = 'Search saved setups…';
    search.setAttribute('aria-label', 'Search saved custom setups');
    search.style.minHeight = '44px';
    search.value = this.query;
    search.oninput = () => {
      this.query = search.value;
      this.render();
    };
    this.root.appendChild(search);

    if (this.store.isStorageUnavailable) {
      const warn = doc.createElement('p');
      warn.textContent = 'Local storage is unavailable or full — use Export JSON to save recipes.';
      this.root.appendChild(warn);
    }

    if (this.store.canUndoRemove) {
      const undo = doc.createElement('button');
      undo.type = 'button';
      undo.textContent = 'Undo last remove';
      undo.style.minHeight = '44px';
      undo.onclick = () => {
        this.store.undoLastRemove();
        this.status = 'Restored removed setup.';
        this.render();
      };
      this.root.appendChild(undo);
    }

    const items = this.store.search(this.query);
    const list = doc.createElement('ul');
    list.setAttribute('role', 'list');
    for (const item of items) {
      const li = doc.createElement('li');
      const title = doc.createElement('span');
      title.textContent = item.corrupt ? `${item.name} (corrupt: ${item.corruptReason})` : item.name;
      li.appendChild(title);

      const loadBtn = doc.createElement('button');
      loadBtn.type = 'button';
      loadBtn.textContent = 'Load';
      loadBtn.style.minHeight = '44px';
      loadBtn.disabled = !!item.corrupt;
      loadBtn.onclick = () => {
        const res = this.store.loadScenario(item.id);
        if (res.ok && res.scenario) {
          this.hooks.onSelectSetup(res.scenario);
          this.status = `Loaded ${item.name}.`;
        } else {
          this.status = res.error ?? 'Failed to load setup.';
        }
        this.render();
      };
      li.appendChild(loadBtn);

      const exportBtn = doc.createElement('button');
      exportBtn.type = 'button';
      exportBtn.textContent = 'Export JSON';
      exportBtn.style.minHeight = '44px';
      exportBtn.disabled = !!item.corrupt;
      exportBtn.onclick = () => {
        const ex = this.store.exportRecipeJson(item.id);
        if (ex.ok && ex.filename && ex.json) {
          this.hooks.onDownloadFallback?.(ex.filename, ex.json);
        }
      };
      li.appendChild(exportBtn);

      const rmBtn = doc.createElement('button');
      rmBtn.type = 'button';
      rmBtn.textContent = 'Remove';
      rmBtn.style.minHeight = '44px';
      rmBtn.onclick = () => {
        this.store.removeRecipe(item.id);
        this.status = `Removed ${item.name}.`;
        this.render();
      };
      li.appendChild(rmBtn);
      list.appendChild(li);
    }
    this.root.appendChild(list);

    if (this.compareLeftId && this.compareRightId) {
      const l = this.store.loadScenario(this.compareLeftId);
      const r = this.store.loadScenario(this.compareRightId);
      if (l.ok && l.scenario && r.ok && r.scenario) {
        const diffs = compareSetups(l.scenario, r.scenario);
        const diffBox = doc.createElement('div');
        diffBox.setAttribute('aria-label', 'Setup comparison');
        for (const d of diffs) {
          const row = doc.createElement('p');
          row.textContent = `${d.label}: ${d.left} → ${d.right}`;
          diffBox.appendChild(row);
        }
        this.root.appendChild(diffBox);
      }
    }

    if (this.status) {
      const live = doc.createElement('p');
      live.setAttribute('aria-live', 'polite');
      live.textContent = this.status;
      this.root.appendChild(live);
    }
  }
}
