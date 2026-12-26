import { archerTrial, fieldRelease, matchupTrial } from './storageKey.js';
import { addProfiles, aliasLabel, preferenceHint } from './profileSetup.js';
import { controlRule, serializeScenario, type GeneralMode, type ScenarioV1 } from '@battlelab/scenario-schema';
import {
  boards,
  firstBoard,
  supplyPreview,
  boardTemplate,
  catalog,
  loadGame,
  modeOptions,
  quickPicks,
  setupSides,
  sideCount,
  sideOptions,
  type GameMode,
} from './battleSetup.js';
import { SetupMap } from './setupMap.js';
import { DeploymentEditorController, DeploymentEditorView } from './deployment/index.js';
import { SavedSidePicker, SetupShelfStore, SetupShelfView } from './shelf/index.js';
import type { PlayControlMode } from './command/TakeCommandController.js';
import {
  cancelPendingSetupChange,
  hasSavedRoster,
  commitDeploymentDraft,
  confirmPendingSetupChange,
  createSetupTransactionState,
  requestSetupChange,
  resetToFreshStart,
  syncFromCustomizedScenario,
  type SetupChangeRequest,
  type SetupControlId,
  type SetupRole,
  type SetupTransactionState,
} from './setupChanges/index.js';
import markup from './launcher.html?raw';
import './launcher.css';
import ferry from '../../../content/scenarios/neon-last-ferry/emblem.svg?url';
import closing from '../../../content/scenarios/neon-closing-time/emblem.svg?url';
import train from '../../../content/scenarios/neon-lantern-train/emblem.svg?url';
import banner from '../../../content/scenarios/neon-missing-banner/emblem.svg?url';

export type SetupOpenMode = 'preserve' | 'customize' | 'fresh';

const emblems = new Map([
  ['neon_d1_last_ferry_', ferry],
  ['neon_d2_missing_banner_', banner],
  ['neon_d3_lantern_train_', train],
  ['neon_d4_closing_time_', closing],
]);

const node = <T extends HTMLElement = HTMLElement>(id: string) =>
  document.getElementById('launch-' + id) as T;
const select = (id: string) => node<HTMLSelectElement>(id);
function choices(id: string, options: Map<string, string>) {
  select(id).replaceChildren(...Array.from(options, ([key, label]) => new Option(label, key)));
}
const count = (n: number) => n.toLocaleString('en-US');

function explain(game: ScenarioV1) {
  const { kind, sustain } = game.mission!;
  if (game.mission!.scoring === 'cumulative') return controlRule(game.mission!);
  const a = game.armies[0].name;
  switch (kind) {
    case 'deathmatch':
      return 'The last side with active members wins. No time limit.';
    case 'occupation':
      return (
        a +
        ' must occupy the same three wards for ' +
        sustain +
        ' seconds. A defending group can contest a ward.'
      );
    case 'hold':
      return (
        a +
        ' must take and hold the objective for ' +
        sustain +
        ' seconds. The defenders win at the deadline.'
      );
    case 'control':
      return 'Either side can win by holding the objective for ' + sustain + ' seconds.';
    case 'plazas':
      return 'Hold three of the four squares for ' + sustain + ' seconds to win.';
    case 'passage':
      return a + ' must get half its members to the exit before time runs out.';
    case 'escort':
      return (
        'Keep the first staffed cart and five visitors together at the goal for ' + sustain + ' seconds.'
      );
    case 'reinforce':
      return 'Bring half the first reserve and another group to the objective for ' + sustain + ' seconds.';
    case 'withdraw':
      return a + ' must get 60% of its starting roster off the field before the deadline.';
  }
}

/** Catalog browsing never alters a running setup. Only a pick, Go or
 * Customize passes a fresh scenario back to the ordinary application. */
export class Launcher {
  private readonly dialog = document.createElement('dialog');
  private readonly map: SetupMap;
  private readonly more: string;
  private deployView: DeploymentEditorView | null = null;
  private shelfStore?: SetupShelfStore;
  private tx: SetupTransactionState | null = null;
  private sideOptionsBoard = '';
  private modeOptionsKey = '';
  private lastFieldJson = '';
  private shelfView?: SetupShelfView;
  private savedSidePicker?: SavedSidePicker;
  private previewGame?: ScenarioV1;
  private current?: ScenarioV1;
  constructor(
    private launch: (game: ScenarioV1, action: 'go' | 'edit' | 'load', role: PlayControlMode, showMap: boolean) => void,
    download: (filename: string, body: string, mime: string) => void,
  ) {
    if (fieldRelease) document.title = supplyPreview ? 'BattleLab · V4 preview' : 'BattleLab · Valley and Steppe';
    this.dialog.id = 'battle-launcher';
    this.dialog.innerHTML = markup;
    document.body.append(this.dialog);
    if (archerTrial || import.meta.env?.VITE_ARCHER_REPORT === '1') {
      const link = document.createElement('a');
      link.href = './archers.html#renewal';
      link.textContent = archerTrial ? 'Back to the archer comparison' : 'Compare archer orders';
      link.style.cssText = 'display:block;color:#edc988;font-size:13px;padding:6px 0;text-underline-offset:3px';
      node('rule').after(link);
      if (archerTrial) {
        document.title = 'BattleLab · Archer comparison';
        node('title').textContent = 'New standard battle';
      }
    }
    if (import.meta.env?.VITE_COMMAND_REPORT === '1') {
      const link = document.createElement('a');
      link.id = 'launch-orders';
      link.href = './orders.html';
      link.textContent = 'One order, two battles';
      link.style.cssText = 'display:block;color:#edc988;font-size:13px;padding:6px 0;text-underline-offset:3px';
      node('rule').after(link);
    }
    if (import.meta.env?.VITE_DECISIONS === '1') {
      const link = document.createElement('a');
      link.id = 'launch-challenge';
      link.href = './challenge.html';
      link.textContent = 'Try the command challenge';
      link.style.cssText = 'display:block;color:#edc988;font-size:13px;padding:6px 0;text-underline-offset:3px';
      node('rule').after(link);
    }
    if (import.meta.env?.VITE_COMMAND_DESK === '1') {
      const link = document.createElement('a');
      const supply = document.createElement('a');
      supply.id = 'launch-supply';
      supply.href = './supply.html';
      supply.textContent = 'Supply Lines · Choose the next order';
      if (supplyPreview) node('title').textContent = 'V4 preview';
      supply.style.cssText = 'display:block;color:#ffdb93;font-size:14px;font-weight:650;padding:6px 0;text-underline-offset:3px';
      link.id = 'launch-desk';
      link.href = './desk.html';
      link.textContent = 'Take command of 1,500 troops';
      link.style.cssText = 'display:block;color:#ffdb93;font-size:14px;font-weight:650;padding:6px 0;text-underline-offset:3px';
      const call = document.createElement('a');
      call.id = 'launch-fieldcall';
      call.href = './?fieldcall=signal';
      call.textContent = 'Live decision · Help at the center';
      call.style.cssText = supply.style.cssText;
      const orchard = document.createElement('a');
      orchard.id = 'launch-orchard';
      orchard.href = './?fieldcall=orchard';
      orchard.textContent = 'Self-play · The Long Orchard';
      orchard.style.cssText = supply.style.cssText;
      const riders = document.createElement('a');
      riders.id = 'launch-riders';
      riders.href = './?fieldcall=riders';
      riders.textContent = 'Live decision · Spears or cavalry?';
      riders.style.cssText = supply.style.cssText;
      const room = document.createElement('a');
      room.id = 'launch-command-room';
      room.href = './command-room.html';
      room.textContent = 'V4 Command Room · Lead 1,500 troops on the ridge';
      room.style.cssText = 'display:block;color:#b7efe0;font-size:15px;font-weight:700;padding:10px 0;text-underline-offset:4px';
      node('rule').after(room, riders, call, orchard, supply, link);
    }
    this.map = new SetupMap(node<HTMLCanvasElement>('map-view'));
    this.more = node('more').innerHTML;
    const list = fieldRelease
      ? [...boards.filter((b) => b.id.startsWith('v4_')), ...boards.filter((b) => !b.id.startsWith('v4_'))]
      : boards;
    choices('map', new Map(list.map((b) => [b.id, b.name])));
    select('map').value = firstBoard;
    if (matchupTrial || fieldRelease) {
      if (matchupTrial) node('title').textContent = 'Team trial';
      const role = select('role');
      role.options[0].textContent = 'Watch map';
      role.append(new Option('Watch 3D', 'watch-3d'));
      if (matchupTrial) {
        node('approaches').querySelector('summary')!.textContent = 'Team choices and saves';
        node('approaches').querySelector('small')!.textContent =
          'Trial saves stay separate. Swap Generals to replay the same start from the other side.';
      }
    }
    for (const side of [0, 1] as const) {
      const key = 'general' + side;
      const picker = select(key);
      addProfiles(picker, true);
      const controls = document.createElement('optgroup');
      controls.label = 'Existing controls';
      for (const [value, title] of [
        ['fair', 'Fair'],
        ['command-rules', 'Commanders'],
        ['neural-v1', 'Neural v1'],
        ['legacy', 'Local orders'],
        ['full-board', 'Full board · diagnostic'],
      ])
        controls.append(new Option(title, value));
      picker.append(controls);
      picker.onchange = () =>
        this.applyRequest({
          kind: 'general',
          side,
          general: picker.value as GeneralMode,
          controlId: side === 0 ? 'general0' : 'general1',
        });
    }
    node('swap').onclick = () => this.applyRequest({ kind: 'swap-generals', controlId: 'swap' });
    select('role').onchange = () =>
      this.applyRequest({ kind: 'role', role: select('role').value as SetupRole, controlId: 'role' });
    select('map').onchange = () =>
      this.applyRequest({ kind: 'map', map: select('map').value, controlId: 'map' });
    for (const side of [0, 1] as const) {
      const id = side === 0 ? 'side0' : 'side1';
      select(id).onchange = () =>
        this.applyRequest({ kind: 'side', side, roster: select(id).value, controlId: id });
    }
    select('mode').onchange = () =>
      this.applyRequest({ kind: 'mode', mode: select('mode').value as GameMode, controlId: 'mode' });
    node('reset').onclick = () => this.applyRequest({ kind: 'reset-sides', controlId: 'reset' });
    node('warning-cancel').onclick = () => this.cancelWarning();
    node('warning-confirm').onclick = () => this.confirmWarning();
    node('more').onclick = () => {
      this.clearPendingWarning();
      this.view(node('archive').hidden);
    };
    node('close').onclick = () => {
      if (this.deployView) return this.deployView.cancel();
      this.clearPendingWarning();
      this.dialog.close();
    };
    node('go').onclick = () => this.choose(this.game, 'go');
    node('custom').onclick = () => this.choose(this.game, 'edit');
    node('deploy').onclick = () => this.toggleDeploy();
    node('search').oninput = () => this.browse();
    const wrap = node<HTMLDetailsElement>('shelf-wrap');
    wrap.ontoggle = () => {
      if (!wrap.open) return;
      // Never parse the saved library on the quick-start path.
      this.shelfView ??= new SetupShelfView(node('shelf'), this.getShelfStore(), {
        onSelectSetup: (scenario) => this.choose(scenario, 'load'),
        download: (filename, json) => download(filename, json, 'application/json'),
      });
      this.shelfView.open(this.game, this.current);
      wrap.scrollTop = 0;
    };
    const savedSideWrap = node<HTMLDetailsElement>('saved-side-wrap');
    savedSideWrap.ontoggle = () => {
      if (!savedSideWrap.open) {
        this.savedSidePicker?.clearPreview();
        return;
      }
      this.clearPendingWarning();
      this.savedSidePicker ??= new SavedSidePicker(node('saved-side'), this.getShelfStore(), {
        getTargetScenario: () => this.game,
        onPreview: (result) => {
          this.previewGame = result?.scenario;
          this.renderPreviewState(this.previewGame ?? this.game, Boolean(this.previewGame));
        },
        onApply: (result) => {
          if (!result.scenario || !this.tx) return;
          // A shelf transfer has already validated the new IDs and army.
          // Store it in the same draft used for Deploy and Customize.
          const synced = syncFromCustomizedScenario(this.tx, result.scenario, { matchupTrial });
          if (!synced.synced) return;
          this.tx = synced.state;
          this.previewGame = undefined;
          this.syncUi();
        },
      });
      this.savedSidePicker.refresh();
    };
    select('section').onchange = () => this.browse();
    this.dialog.oncancel = (event) => {
      if (this.deployView) {
        event.preventDefault();
        this.deployView.cancel();
      } else if (this.tx?.pending) {
        event.preventDefault();
        this.cancelWarning();
      } else if (savedSideWrap.open) {
        event.preventDefault();
        this.savedSidePicker?.clearPreview();
        savedSideWrap.open = false;
        savedSideWrap.querySelector('summary')!.focus();
      } else if (wrap.open) {
        event.preventDefault();
        wrap.open = false;
        wrap.querySelector('summary')!.focus();
      } else if (!node('archive').hidden) {
        event.preventDefault();
        this.view(false);
      }
    };
    new ResizeObserver(() => {
      if (this.deployView) this.deployView.redraw();
      else if (this.dialog.open && this.tx && !node('config').hidden) this.map.draw(this.previewGame ?? this.tx.draft);
    }).observe(node('map-view'));
  }
  private get game(): ScenarioV1 {
    if (!this.tx) this.tx = createSetupTransactionState(firstBoard, { matchupTrial });
    return this.tx.draft;
  }
  private getShelfStore() {
    this.shelfStore ??= new SetupShelfStore();
    return this.shelfStore;
  }
  continueFrom(name: string, tick: number, restore: () => void) {
    const b = node<HTMLButtonElement>('continue');
    const seconds = Math.floor(tick / 20);
    b.hidden = false;
    b.title = name;
    b.textContent = 'Continue · ' + Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
    b.setAttribute('aria-label', 'Continue ' + name + ' at tick ' + tick);
    b.onclick = () => {
      this.clearPendingWarning();
      this.dialog.close();
      restore();
    };
  }
  get openNow() {
    return this.dialog.open;
  }
  open(archive = false, current?: ScenarioV1, openMode: SetupOpenMode = 'preserve') {
    this.current = current;
    node<HTMLInputElement>('search').value = '';
    select('section').value = '';
    this.dialog.showModal();
    if (!this.tx || openMode === 'fresh') {
      this.tx =
        openMode === 'fresh'
          ? resetToFreshStart(firstBoard, { matchupTrial })
          : createSetupTransactionState(firstBoard, { matchupTrial });
      this.lastFieldJson = current ? serializeScenario(current) : '';
    } else if (openMode === 'customize' && current) {
      const currentJson = serializeScenario(current);
      if (currentJson !== this.lastFieldJson) {
        const res = syncFromCustomizedScenario(this.tx, current, { matchupTrial });
        this.tx = res.synced ? res.state : resetToFreshStart(firstBoard, { matchupTrial });
        this.lastFieldJson = currentJson;
      } else if (this.tx.pending) {
        this.tx = cancelPendingSetupChange(this.tx);
      }
    } else if (this.tx.pending) {
      this.tx = cancelPendingSetupChange(this.tx);
    }
    this.syncUi();
    this.view(archive);
  }
  private view(archive: boolean) {
    this.savedSidePicker?.clearPreview();
    node<HTMLDetailsElement>('saved-side-wrap').open = false;
    node<HTMLDetailsElement>('shelf-wrap').open = false;
    node('config').hidden = node('actions').hidden = archive;
    node('archive').hidden = !archive;
    this.dialog.setAttribute('aria-labelledby', archive ? 'launch-archive-title' : 'launch-title');
    this.dialog.scrollTop = 0;
    if (archive) {
      node('more').textContent = '‹ New battle';
      this.browse();
      node('more').focus({ preventScroll: true });
    } else {
      node('more').innerHTML = this.more;
      // Visiting the archive or reopening setup must keep applied positions.
      this.map.draw(this.game);
      select('map').focus({ preventScroll: true });
    }
  }
  private applyRequest(request: SetupChangeRequest) {
    if (!this.tx) this.tx = createSetupTransactionState(firstBoard, { matchupTrial });
    if (this.tx.pending) this.tx = cancelPendingSetupChange(this.tx);
    const outcome = requestSetupChange(this.tx, request, { matchupTrial });
    this.tx = outcome.state;
    this.syncUi();
    if (outcome.status === 'confirm-required' || outcome.status === 'invalid') {
      this.dialog.scrollTop = 0;
      node('change-warning').scrollIntoView({ block: 'nearest' });
      node<HTMLButtonElement>('warning-cancel').focus({ preventScroll: true });
    }
  }
  private clearPendingWarning() {
    if (!this.tx?.pending) return;
    this.tx = cancelPendingSetupChange(this.tx);
    this.renderWarning();
  }
  private cancelWarning() {
    if (!this.tx) return;
    const controlId = this.tx.pending?.controlId;
    this.tx = cancelPendingSetupChange(this.tx);
    this.syncUi();
    this.focusControl(controlId);
  }
  private renderPreviewState(game: ScenarioV1, isPreview = false) {
    const [a,b] = game.mission!.generals ?? ['legacy','legacy'];
    node('approaches').hidden = !preferenceHint(a) && !preferenceHint(b);
    for (const key of ['go','custom','deploy']) node<HTMLButtonElement>(key).disabled = isPreview;
    for (const side of [0,1] as const) {
      const mode = side === 0 ? a : b;
      const name = game.armies[side].name;
      const hint = preferenceHint(mode);
      node('label' + side).textContent = (side === 0 ? 'A · ' : 'B · ') + (aliasLabel(mode) ?? name);
      node('hint' + side).textContent = hint ? name + ' · ' + hint : '';
      select('general' + side).title = hint;
      const menu = select('side' + side);
      menu.querySelector('[data-transferred]')?.remove();
      if (hasSavedRoster(game, side)) {
        const saved = new Option('Saved · ' + name, 'saved');
        saved.dataset.transferred = '';
        saved.disabled = true;
        menu.append(saved);
        menu.value = saved.value;
      } else if (this.tx) {
        menu.value = this.tx.selection.sides[side];
      }
    }
    node('reset').hidden = this.tx?.selection.sides.every(key => key === 'default') === true &&
      !hasSavedRoster(game, 0) && !hasSavedRoster(game, 1);
    for (const [i, army] of game.armies.entries())
      select('side' + i).parentElement!.style.setProperty('--team', army.primaryColor);
    for (const side of [0, 1] as const) {
      const army = game.armies[side];
      select('role').options[side + 1].textContent = 'Lead ' + army.name;
    }
    node('rule').textContent = explain(game);
    node('count').textContent =
      count(sideCount(game, 0)) +
      ' vs ' +
      count(sideCount(game, 1)) +
      '  ·  ' +
      game.formations.length +
      ' groups' +
      (isPreview ? '  ·  Preview' : '');
    this.map.draw(game);
  }
  private confirmWarning() {
    if (!this.tx) return;
    const controlId = this.tx.pending?.controlId;
    const outcome = confirmPendingSetupChange(this.tx);
    this.tx = outcome.state;
    this.syncUi();
    if (outcome.status === 'invalid') {
      node<HTMLButtonElement>('warning-cancel').focus({ preventScroll: true });
    } else {
      this.focusControl(controlId);
    }
  }
  private focusControl(controlId?: SetupControlId) {
    const target = controlId ? node(controlId) : null;
    if (target && !target.hidden && !('disabled' in target && (target as HTMLButtonElement).disabled)) {
      target.focus({ preventScroll: true });
    } else {
      select('map').focus({ preventScroll: true });
    }
  }
  private renderWarning() {
    const box = node('change-warning');
    const pending = this.tx?.pending ?? null;
    box.hidden = !pending;
    if (!pending) return;
    node('warning-title').textContent = pending.title;
    node('warning-summary').textContent = pending.summary;
    const list = node('warning-list');
    list.hidden = !pending.lostEdits.length;
    list.replaceChildren(
      ...pending.lostEdits.map((item) => {
        const li = document.createElement('li');
        const label = document.createElement('strong');
        label.textContent = item.label;
        li.append(label, document.createTextNode(' — ' + item.detail));
        return li;
      }),
    );
    const kept = node('warning-kept');
    kept.hidden = !pending.preservedSummary;
    kept.textContent = pending.preservedSummary ?? '';
    const confirmBtn = node<HTMLButtonElement>('warning-confirm');
    confirmBtn.hidden = !pending.canConfirm;
  }
  private syncUi() {
    this.savedSidePicker?.clearPreview();
    this.previewGame = undefined;
    if (!this.tx) this.tx = createSetupTransactionState(firstBoard, { matchupTrial });
    const { selection, draft } = this.tx;
    const board = boards.find((b) => b.id === selection.map)!;
    const base = boardTemplate(board);

    select('map').value = board.id;
    node('name').textContent = board.name;
    node('terrain').textContent = board.detail;

    if (this.sideOptionsBoard !== board.id) {
      for (const side of [0, 1] as const) choices('side' + side, sideOptions(base, side));
      this.sideOptionsBoard = board.id;
    }
    select('side0').value = selection.sides[0];
    select('side1').value = selection.sides[1];

    const modeOpts = modeOptions(board, setupSides(board, selection.sides));
    const nextModeKey = board.id + ':' + [...modeOpts.keys()].join(',');
    if (this.modeOptionsKey !== nextModeKey) {
      choices('mode', modeOpts);
      this.modeOptionsKey = nextModeKey;
    }
    select('mode').value = modeOpts.has(selection.mode) ? selection.mode : 'deathmatch';

    const [a, b] = selection.generals;
    select('general0').value = a;
    select('general1').value = b;
    select('role').value = selection.role;

    this.renderPreviewState(draft);
    this.renderWarning();
    if (node<HTMLDetailsElement>('saved-side-wrap').open) this.savedSidePicker?.refresh();
  }
  private toggleDeploy() {
    if (this.deployView) return this.deployView.cancel();
    this.clearPendingWarning();
    this.savedSidePicker?.clearPreview();
    const panel = node('deploy-panel');
    const canvas = node<HTMLCanvasElement>('map-view');
    const ctrl = new DeploymentEditorController(this.game, {
      onCommit: (committed) => {
        if (this.tx) {
          const res = commitDeploymentDraft(this.tx, committed);
          if (res.ok) this.tx = res.state;
        }
        this.closeDeploy();
        this.syncUi();
      },
      onCancel: () => this.closeDeploy(),
    });
    panel.hidden = false;
    this.dialog.classList.add('deploying');
    this.dialog.setAttribute('aria-labelledby', 'deploy-title');
    node('deploy').setAttribute('aria-expanded', 'true');
    this.deployView = new DeploymentEditorView(
      panel,
      ctrl,
      canvas,
      (draft, overlay) => this.map.draw(draft, overlay),
      () => window.confirm('Discard unsaved formation changes?'),
    );
  }

  private closeDeploy() {
    this.deployView?.dispose();
    this.deployView = null;
    this.dialog.classList.remove('deploying');
    this.dialog.setAttribute('aria-labelledby', 'launch-title');
    const panel = node('deploy-panel');
    panel.hidden = true;
    panel.replaceChildren();
    node('deploy').setAttribute('aria-expanded', 'false');
    node('deploy').focus({ preventScroll: true });
    this.map.draw(this.game);
  }

  private choose(game: ScenarioV1, action: 'go' | 'edit' | 'load') {
    if (this.deployView) return;
    this.savedSidePicker?.clearPreview();
    this.previewGame = undefined;
    this.clearPendingWarning();
    this.lastFieldJson = serializeScenario(game);
    this.dialog.close();
    const role = select('role').value as PlayControlMode | 'watch-3d';
    this.launch(
      game,
      action,
      action === 'load' || role === 'watch-3d' ? 'watch' : role,
      (matchupTrial || fieldRelease) && role === 'watch' && action === 'go',
    );
  }
  private browse() {
    const query = node<HTMLInputElement>('search').value.trim().toLowerCase();
    const filter = select('section').value,
      list = node('list');
    list.replaceChildren();
    for (const item of catalog) {
      if (filter && item.section !== filter) continue;
      if (query && !(item.name + ' ' + item.detail + ' ' + item.id).toLowerCase().includes(query)) continue;
      const button = document.createElement('button'),
        name = document.createElement('strong'),
        detail = document.createElement('span');
      button.type = 'button';
      button.dataset.game = item.id;
      name.textContent = item.name;
      detail.textContent = item.section + '  ·  ' + item.detail;
      for (const [prefix, src] of emblems) {
        if (!item.id.startsWith(prefix)) continue;
        const emblem = new Image(38, 38);
        emblem.src = src;
        emblem.alt = '';
        button.className = 'has-emblem';
        button.append(emblem);
      }
      button.append(name, detail);
      button.onclick = () => {
        const game = loadGame(item.id);
        if (game) this.choose(game, 'load');
      };
      list.append(button);
    }
    if (!list.childElementCount)
      list.textContent = 'No matching battles. Try a different name or collection.';
    list.scrollTop = 0;
  }
}

/** Preserve the selected game when it is outside the short list. */
export function gameMenu(menu: HTMLSelectElement, active: ScenarioV1) {
  const options = [new Option('New battle…', 'new')];
  if (!quickPicks.some((id) => active.id === id)) options.push(new Option(active.name, active.id));
  for (const id of quickPicks) options.push(new Option(catalog.find((g) => g.id === id)!.name, id));
  options.push(new Option('More…', 'more'));
  menu.replaceChildren(...options);
  menu.value = active.id;
}
