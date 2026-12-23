import { generalLabels, isNeonTeam, neonTeamLabels, isProfile, type ArmyId, type ScenarioV1 } from '@battlelab/scenario-schema';
import type { SetupShelfStore } from '../SetupShelfStore.js';
import {
  checkSavedSideCompatibility,
  formatSavedSideOption,
  listSavedSides,
  transferSavedSide,
} from './savedSideCore.js';
import type { SavedSideSummary, SavedSideTransferResult } from './types.js';

export interface SavedSidePickerHooks {
  getTargetScenario: () => ScenarioV1;
  onPreview: (result: SavedSideTransferResult | null) => void;
  onApply: (
    result: SavedSideTransferResult,
    meta: {
      source: ScenarioV1;
      sourceSide: ArmyId;
      targetSide: ArmyId;
      recipeId: string;
      recipeName: string;
      summary: SavedSideSummary;
    },
  ) => void;
}

function el<K extends keyof HTMLElementTagNameMap>(kind: K, text = '', className = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(kind);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

/** Folded saved-side picker backed exclusively by the #91 SetupShelfStore.
 * Never parses storage until opened and treats all saved names as untrusted plain text. */
export class SavedSidePicker {
  private readonly targetSelect = el('select');
  private readonly sourceSelect = el('select');
  private readonly refreshBtn = el('button', 'Refresh');
  private readonly previewBtn = el('button', 'Preview');
  private readonly applyBtn = el('button', 'Apply side');
  private readonly cancelBtn = el('button', 'Cancel preview');
  private readonly status = el('p', '', 'saved-side-status');
  private readonly previewBox = el('div', '', 'saved-side-preview');
  private entries: SavedSideSummary[] = [];
  private currentResult: SavedSideTransferResult | null = null;
  private previewingKey: string | null = null;
  private loadedSource: ScenarioV1 | null = null;

  constructor(
    root: HTMLElement,
    private readonly store: SetupShelfStore,
    private readonly hooks: SavedSidePickerHooks,
  ) {
    this.targetSelect.id = 'saved-side-target';
    const targetLabel = el('label', 'Replace side');
    targetLabel.htmlFor = this.targetSelect.id;

    this.sourceSelect.id = 'saved-side-source';
    const sourceLabel = el('label', 'Saved army');
    sourceLabel.htmlFor = this.sourceSelect.id;

    this.refreshBtn.type = 'button';
    this.refreshBtn.id = 'saved-side-refresh';
    this.previewBtn.type = 'button';
    this.previewBtn.id = 'saved-side-preview-btn';
    this.applyBtn.type = 'button';
    this.applyBtn.id = 'saved-side-apply-btn';
    this.cancelBtn.type = 'button';
    this.cancelBtn.id = 'saved-side-cancel-btn';
    this.cancelBtn.hidden = true;

    this.status.id = 'saved-side-status';
    this.status.setAttribute('role', 'status');
    this.previewBox.id = 'saved-side-preview';

    const targetRow = el('div', '', 'saved-side-field');
    targetRow.append(targetLabel, this.targetSelect);
    const sourceRow = el('div', '', 'saved-side-field');
    sourceRow.append(sourceLabel, this.sourceSelect);

    const actions = el('div', '', 'saved-side-actions');
    actions.append(this.refreshBtn, this.previewBtn, this.applyBtn, this.cancelBtn);

    root.append(
      el(
        'p',
        'Keep this map, objective and opposing army.',
        'saved-side-hint',
      ),
      targetRow,
      sourceRow,
      this.previewBox,
      actions,
      this.status,
    );

    this.targetSelect.onchange = () => {
      this.clearPreview();
      this.inspectSelection();
    };
    this.sourceSelect.onchange = () => {
      this.clearPreview();
      this.inspectSelection();
    };
    this.refreshBtn.onclick = () => {
      this.clearPreview();
      if (!this.store.isStorageUnavailable) this.store.reload();
      this.refresh();
    };
    this.previewBtn.onclick = () => this.runPreview();
    this.applyBtn.onclick = () => this.runApply();
    this.cancelBtn.onclick = () => {
      this.clearPreview();
      this.setStatus('Preview cancelled. Draft unchanged.');
    };
  }

  get isPreviewing(): boolean {
    return this.previewingKey !== null;
  }

  refresh(): void {
    const target = this.hooks.getTargetScenario();
    const prevTarget = this.targetSelect.value;
    this.targetSelect.replaceChildren(
      new Option(`Side A · ${target.armies[0].name}`, '0'),
      new Option(`Side B · ${target.armies[1].name}`, '1'),
    );
    this.targetSelect.value = prevTarget === '1' ? '1' : '0';

    const prevKey = this.sourceSelect.value;
    const catalog = listSavedSides(this.store);
    this.entries = catalog.entries;
    this.sourceSelect.replaceChildren(
      ...this.entries.map((entry) => new Option(formatSavedSideOption(entry), entry.key)),
    );
    if (this.entries.some((entry) => entry.key === prevKey)) {
      this.sourceSelect.value = prevKey;
    }

    const notes: string[] = [];
    if (catalog.storageUnavailable) {
      notes.push('Local storage unavailable. Save or import a setup in More battles for this tab.');
    }
    if (catalog.skippedCorrupt > 0) {
      notes.push(`Skipped ${catalog.skippedCorrupt} unreadable setup${catalog.skippedCorrupt === 1 ? '' : 's'}.`);
    }
    if (!this.entries.length) {
      this.sourceSelect.disabled = true;
      this.previewBtn.disabled = true;
      this.applyBtn.disabled = true;
      this.loadedSource = null;
      this.currentResult = null;
      this.previewBox.replaceChildren(
        el(
          'p',
          catalog.storageUnavailable
            ? 'Saved setups cannot be read from device storage right now.'
            : 'No saved custom setups yet. Save or import one in More battles → Saved custom setups.',
          'saved-side-empty',
        ),
      );
      this.setStatus(notes.join(' '));
      return;
    }

    this.sourceSelect.disabled = false;
    this.setStatus(notes.join(' '));
    this.inspectSelection();
  }

  clearPreview(): void {
    if (this.previewingKey === null) return;
    this.previewingKey = null;
    this.cancelBtn.hidden = true;
    this.hooks.onPreview(null);
  }

  private selectedTargetSide(): ArmyId {
    return this.targetSelect.value === '1' ? 1 : 0;
  }

  private selectedSummary(): SavedSideSummary | undefined {
    return this.entries.find((e) => e.key === this.sourceSelect.value);
  }

  private inspectSelection(): void {
    this.currentResult = null;
    this.loadedSource = null;
    const summary = this.selectedSummary();
    if (!summary) {
      this.previewBtn.disabled = true;
      this.applyBtn.disabled = true;
      this.previewBox.replaceChildren();
      return;
    }
    const loaded = this.store.loadScenario(summary.recipeId);
    if (!loaded.ok || !loaded.scenario) {
      this.previewBtn.disabled = true;
      this.applyBtn.disabled = true;
      this.previewBox.replaceChildren(el('p', loaded.error ?? 'Could not read saved setup.', 'saved-side-error'));
      return;
    }
    this.loadedSource = loaded.scenario;
    const target = this.hooks.getTargetScenario();
    const targetSide = this.selectedTargetSide();
    const compat = checkSavedSideCompatibility(
      target,
      targetSide,
      loaded.scenario,
      summary.sourceSide,
      summary.recipeName,
    );
    this.previewBtn.disabled = !compat.compatible;
    this.applyBtn.disabled = !compat.compatible;
    this.renderSummaryCard(summary, compat.compatible, compat.reasons, compat.excluded, compat.warnings);
  }

  private computeTransfer(): SavedSideTransferResult | null {
    const summary = this.selectedSummary();
    if (!summary || !this.loadedSource) return null;
    const target = this.hooks.getTargetScenario();
    const targetSide = this.selectedTargetSide();
    const result = transferSavedSide(target, targetSide, this.loadedSource, summary.sourceSide, {
      recipeId: summary.recipeId,
      recipeName: summary.recipeName,
    });
    this.currentResult = result;
    return result;
  }

  private runPreview(): void {
    const summary = this.selectedSummary();
    if (!summary) return;
    const result = this.computeTransfer();
    if (!result) return;
    if (!result.ok) {
      this.clearPreview();
      this.applyBtn.disabled = true;
      this.renderSummaryCard(summary, false, result.reasons, result.excluded, result.compatibility.warnings);
      this.setStatus(result.reasons[0] ?? 'Cannot place this saved army on the current board.');
      return;
    }
    this.previewingKey = `${summary.key}->${this.selectedTargetSide()}`;
    this.cancelBtn.hidden = false;
    this.applyBtn.disabled = false;
    this.renderSummaryCard(
      summary,
      true,
      [],
      result.excluded,
      result.compatibility.warnings,
      result.preserved,
    );
    this.hooks.onPreview(result);
    this.setStatus(
      `Preview for Side ${this.selectedTargetSide() === 0 ? 'A' : 'B'}. Apply or cancel to continue.`,
    );
  }

  private runApply(): void {
    const summary = this.selectedSummary();
    if (!summary || !this.loadedSource) return;
    const targetSide = this.selectedTargetSide();
    const result =
      this.previewingKey === `${summary.key}->${targetSide}` && this.currentResult?.ok
        ? this.currentResult
        : this.computeTransfer();
    if (!result || !result.ok) {
      this.clearPreview();
      this.applyBtn.disabled = true;
      const reasons = result?.reasons ?? ['Cannot transfer this saved army.'];
      this.renderSummaryCard(summary, false, reasons, result?.excluded ?? [], result?.compatibility.warnings ?? []);
      this.setStatus(reasons[0]);
      return;
    }
    const source = structuredClone(this.loadedSource);
    this.previewingKey = null;
    this.cancelBtn.hidden = true;
    this.hooks.onApply(result, {
      source,
      sourceSide: summary.sourceSide,
      targetSide,
      recipeId: summary.recipeId,
      recipeName: summary.recipeName,
      summary,
    });
    this.refresh();
    this.setStatus(
      `Applied ${summary.armyName} (${summary.totalCount.toLocaleString('en-US')}) to Side ${targetSide === 0 ? 'A' : 'B'}.`,
    );
  }

  private renderSummaryCard(
    summary: SavedSideSummary,
    compatible: boolean,
    reasons: string[],
    excluded: string[],
    warnings: string[],
    preserved?: string[],
  ): void {
    const mode = summary.generalMode;
    const general = isNeonTeam(mode) ? neonTeamLabels[mode] : isProfile(mode) ? generalLabels[mode].name :
      mode === 'neural-v2' ? 'Trained pair' : mode === 'neural-v1' ? 'Neural v1' :
      mode === 'command-rules' ? 'Commanders' : mode === 'full-board' ? 'Full board · diagnostic' :
      mode === 'legacy' ? 'Local orders' : mode === 'fair' ? 'Fair' : 'Keep current General';
    const card = document.createDocumentFragment();
    const head = el('div', '', 'saved-side-card-head');
    const swatch = el('span', '', 'saved-side-swatch');
    swatch.style.backgroundColor = summary.primaryColor;
    swatch.setAttribute('aria-hidden', 'true');
    head.append(swatch, el('strong', summary.armyName));
    card.append(head);

    card.append(
      el(
        'p',
        `${summary.totalCount.toLocaleString('en-US')} people · ${summary.groupCount} group${summary.groupCount === 1 ? '' : 's'} · ${summary.unitSummary}`,
        'saved-side-meta',
      ),
      el(
        'p',
        `From “${summary.recipeName}” · Side ${summary.sourceSide === 0 ? 'A' : 'B'} · ${general}`,
        'saved-side-meta',
      ),
    );
    if (preserved?.length) {
      card.append(el('p', 'Equipment, duties and command traits come with the army.', 'saved-side-meta'));
    }
    if (excluded.length) {
      card.append(el('p', excluded.join(' '), 'saved-side-excluded'));
    }
    if (warnings.length) {
      card.append(el('p', warnings.join(' '), 'saved-side-warning'));
    }
    if (!compatible && reasons.length) {
      const list = el('ul', '', 'saved-side-reasons');
      for (const reason of reasons) list.append(el('li', reason));
      card.append(list);
    }
    this.previewBox.replaceChildren(card);
  }

  private setStatus(message: string): void {
    this.status.textContent = message;
  }
}
