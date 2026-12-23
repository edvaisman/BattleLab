import { archerTrial, fieldRelease, matchupTrial } from './storageKey.js';
import { addProfiles, aliasLabel, preferenceHint, setGenerals } from './profileSetup.js';
import { controlRule, type ArmyId, type GeneralMode, type ScenarioV1 } from '@battlelab/scenario-schema';
import {
  boards,
  firstBoard,
  supplyPreview,
  boardTemplate,
  catalog,
  loadGame,
  modeOptions,
  newGame,
  quickPicks,
  setupSides,
  sideCount,
  sideOptions,
  type GameMode,
  type Sides,
} from './battleSetup.js';
import { SetupMap } from './setupMap.js';
import { DeploymentEditorController, DeploymentEditorView, validateFormationPlacement } from './deployment/index.js';
import {
  SavedSidePicker,
  SetupShelfStore,
  SetupShelfView,
  transferSavedSide,
} from './shelf/index.js';
import type { PlayControlMode } from './command/TakeCommandController.js';
import markup from './launcher.html?raw';
import './launcher.css';
import ferry from '../../../content/scenarios/neon-last-ferry/emblem.svg?url';
import closing from '../../../content/scenarios/neon-closing-time/emblem.svg?url';
import train from '../../../content/scenarios/neon-lantern-train/emblem.svg?url';
import banner from '../../../content/scenarios/neon-missing-banner/emblem.svg?url';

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
  private game!: ScenarioV1;
  private readonly more: string;
  private deployView: DeploymentEditorView | null = null;
  private selection?: { map: string; sides: Sides; mode: string };
  private manual = new Set<number>();
  private shelfStore?: SetupShelfStore;
  private shelfView?: SetupShelfView;
  private savedSidePicker?: SavedSidePicker;
  private previewGame?: ScenarioV1;
  private appliedSavedSides = new Map<
    ArmyId,
    {
      source: ScenarioV1;
      sourceSide: ArmyId;
      recipeId: string;
      recipeName: string;
    }
  >();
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
      node('rule').after(riders, call, orchard, supply, link);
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
    for (const side of [0,1] as const) {
      const key='general'+side;
      const picker=select(key);
      addProfiles(picker,true);
      const controls=document.createElement('optgroup');
      controls.label='Existing controls';
      for (const [value,title] of [['fair','Fair'],['command-rules','Commanders'],['neural-v1','Neural v1'],['legacy','Local orders'],['full-board','Full board · diagnostic']])
        controls.append(new Option(title,value));
      picker.append(controls);
      picker.onchange=()=>this.preview();
    }
    node('swap').onclick=()=>{
      const a=select('general0'), b=select('general1');
      [a.value,b.value]=[b.value,a.value];
      this.preview();
    };
    select('map').onchange = () => {
      if (this.replaceDeployment()) this.reset();
    };
    for (const id of ['side0', 'side1']) select(id).onchange = () => {
      if (this.replaceDeployment()) this.rules();
    };
    select('mode').onchange = () => this.preview();
    node('reset').onclick = () => {
      if (this.replaceDeployment()) this.reset(select('mode').value);
    };
    node('more').onclick = () => this.view(node('archive').hidden);
    node('close').onclick = () => this.deployView ? this.deployView.cancel() : this.dialog.close();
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
      this.savedSidePicker ??= new SavedSidePicker(node('saved-side'), this.getShelfStore(), {
        getTargetScenario: () => this.game,
        onPreview: (result) => {
          this.previewGame = result?.scenario;
          this.renderPreviewState(this.previewGame ?? this.game, Boolean(this.previewGame));
        },
        onApply: (result, meta) => {
          if (!result.scenario) return;
          const prevManualIds = new Set(
            [...this.manual]
              .map((i) => this.game.formations[i])
              .filter((f) => f && f.armyId !== meta.targetSide)
              .map((f) => f.id),
          );
          this.previewGame = undefined;
          this.appliedSavedSides.set(meta.targetSide, {
            source: meta.source,
            sourceSide: meta.sourceSide,
            recipeId: meta.recipeId,
            recipeName: meta.recipeName,
          });
          this.game = result.scenario;
          const side = meta.targetSide;
          select('general' + side).value = this.game.mission!.generals?.[side] ?? 'legacy';
          this.manual.clear();
          this.game.formations.forEach((f, i) => {
            if (prevManualIds.has(f.id)) this.manual.add(i);
          });
          this.renderPreviewState(this.game);
        },
      });
      this.savedSidePicker.refresh();
    };
    select('section').onchange = () => this.browse();
    this.dialog.oncancel = (event) => {
      if (this.deployView) {
        event.preventDefault();
        this.deployView.cancel();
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
      else if (this.dialog.open && this.game && !node('config').hidden) {
        this.map.draw(this.previewGame ?? this.game);
      }
    }).observe(node('map-view'));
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
      this.dialog.close();
      restore();
    };
  }
  get openNow() {
    return this.dialog.open;
  }
  open(archive = false, current?: ScenarioV1) {
    this.current = current;
    node<HTMLInputElement>('search').value = '';
    select('section').value = '';
    this.dialog.showModal();
    if (!this.game) this.reset();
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
  private get board() {
    return boards.find((b) => b.id === select('map').value)!;
  }
  private get sides(): Sides {
    return [select('side0').value, select('side1').value];
  }
  private replaceDeployment() {
    if ((this.manual.size || this.appliedSavedSides.size) && this.selection && !window.confirm('Replace your applied setup with the starting positions?')) {
      const { map, sides, mode } = this.selection;
      select('map').value = map;
      select('mode').value = mode;
      select('side0').value = sides[0];
      select('side1').value = sides[1];
      return false;
    }
    this.savedSidePicker?.clearPreview();
    this.previewGame = undefined;
    this.manual.clear();
    this.appliedSavedSides.clear();
    return true;
  }
  private reset(mode?: string) {
    const base = boardTemplate(this.board);
    for (const side of [0, 1] as const) choices('side' + side, sideOptions(base, side));
    node('name').textContent = this.board.name;
    node('terrain').textContent = this.board.detail;
    if(mode===undefined) {
      for (const side of [0,1] as const)
        select('general'+side).value=base.mission?.generals?.[side]??'fair';
    }
    if (matchupTrial && mode === undefined && this.board.id === 'v3_contested_ridge') {
      select('general0').value = 'neural-v2';
      select('general1').value = 'balanced-v1';
    }
    this.rules(mode??(base.mission?.commandRules?'authored':'deathmatch'));
  }
  private rules(mode = select('mode').value) {
    const options = modeOptions(this.board, setupSides(this.board, this.sides));
    choices('mode', options);
    select('mode').value = options.has(mode as GameMode) ? mode : 'deathmatch';
    this.preview();
  }
  private preview() {
    this.savedSidePicker?.clearPreview();
    this.previewGame = undefined;
    const mode = select('mode').value as GameMode;
    const base = newGame(this.board, this.sides, mode);
    if (matchupTrial && this.board.id === 'v3_contested_ridge') base.seed = 8_952_000;
    const a = select('general0').value as GeneralMode;
    const b = select('general1').value as GeneralMode;
    setGenerals(base.mission!, a, b);
    let game = base;
    for (const [side, saved] of this.appliedSavedSides) {
      const next = transferSavedSide(game, side, saved.source, saved.sourceSide, saved);
      if (!next.ok || !next.scenario) {
        if (!this.replaceDeployment()) return;
        game = base;
        break;
      }
      game = next.scenario;
    }
    if (this.manual.size) {
      // A new scoring mode can change the spawn sequence. Keep valid edits,
      // and ask before replacing a deployment which no longer fits.
      const prevById = new Map(this.game.formations.map((f) => [f.id, f]));
      const prevIds = new Set([...this.manual].map((i) => this.game.formations[i]?.id).filter(Boolean) as string[]);
      const next = structuredClone(game);
      const nextManual = new Set<number>();
      next.formations.forEach((f, idx) => {
        if (prevIds.has(f.id) && prevById.has(f.id)) {
          next.formations[idx] = prevById.get(f.id)!;
          nextManual.add(idx);
        }
      });
      const editor = new DeploymentEditorController(next);
      if ([...nextManual].every((i) =>
        validateFormationPlacement(next, editor.getTerrain(), i, next.formations[i]).valid,
      )) {
        game.formations = next.formations;
        this.manual = nextManual;
      } else {
        if (!this.replaceDeployment()) return;
        game = base;
      }
    }
    // A saved army brings its General once, when applied. Subsequent edits
    // and swaps are explicit choices and take precedence over that default.
    if (game !== base) {
      if (base.mission!.commandRules) game.mission!.commandRules = base.mission!.commandRules;
      else delete game.mission!.commandRules;
      setGenerals(game.mission!, a, b);
    }
    this.selection = { map: this.board.id, sides: this.sides, mode };
    this.game = game;
    this.renderPreviewState(this.game);
    if (node<HTMLDetailsElement>('saved-side-wrap').open) this.savedSidePicker?.refresh();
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
      for (const item of Array.from(menu.options))
        if (item.dataset.original !== undefined) item.textContent = item.dataset.original;
      const saved = this.appliedSavedSides.has(side) || (isPreview && name !== this.game.armies[side].name);
      if (menu.selectedIndex >= 0) {
        const item = menu.options[menu.selectedIndex];
        item.dataset.original ??= item.textContent ?? '';
        item.textContent = saved ? 'Saved · ' + name : item.dataset.original;
      }
    }
    node('reset').hidden = this.sides.every((key) => key === 'default') && !this.appliedSavedSides.size;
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
  private toggleDeploy() {
    if (this.deployView) return this.deployView.cancel();
    this.savedSidePicker?.clearPreview();
    this.previewGame = undefined;
    const panel = node('deploy-panel');
    const canvas = node<HTMLCanvasElement>('map-view');
    const ctrl = new DeploymentEditorController(this.game, {
      onCommit: (committed) => {
        committed.formations.forEach((f, i) => {
          if (JSON.stringify(f) !== JSON.stringify(this.game.formations[i])) this.manual.add(i);
        });
        this.game = committed;
        this.closeDeploy();
      },
      onCancel: () => this.closeDeploy(),
    });
    panel.hidden = false;
    this.dialog.classList.add('deploying');
    this.dialog.setAttribute('aria-labelledby', 'deploy-title');
    node('deploy').setAttribute('aria-expanded', 'true');
    this.deployView = new DeploymentEditorView(
      panel, ctrl, canvas,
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
