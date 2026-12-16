import { controlRule, type ScenarioV1 } from '@battlelab/scenario-schema';
import {
  boards,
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
import { DeploymentEditorController, DeploymentEditorView, createSetupMapProjection } from './deployment/index.js';
import { SetupShelfStore, SetupShelfView } from './shelf/index.js';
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
  private deployController: DeploymentEditorController | null = null;
  private deployView: DeploymentEditorView | null = null;
  private readonly shelfStore: SetupShelfStore;
  private readonly shelfView: SetupShelfView;
  constructor(
    private launch: (game: ScenarioV1, action: 'go' | 'edit' | 'load', role: PlayControlMode) => void,
  ) {
    this.dialog.id = 'battle-launcher';
    this.dialog.innerHTML = markup;
    document.body.append(this.dialog);
    this.map = new SetupMap(node<HTMLCanvasElement>('map-view'));
    this.more = node('more').innerHTML;
    choices('map', new Map(boards.map((b) => [b.id, b.name])));
    select('map').onchange = () => this.reset();
    for (const id of ['side0', 'side1']) select(id).onchange = () => this.rules();
    select('mode').onchange = () => this.preview();
    node('reset').onclick = () => this.reset(select('mode').value);
    node('more').onclick = () => this.view(node('archive').hidden);
    node('close').onclick = () => this.dialog.close();
    node('go').onclick = () => this.choose(this.game, 'go');
    node('custom').onclick = () => this.choose(this.game, 'edit');
    node('deploy').onclick = () => this.toggleDeploy();
    const mapCanvas = node<HTMLCanvasElement>('map-view');
    mapCanvas.addEventListener('pointerdown', (ev) => {
      if (!this.deployController) return;
      const rect = mapCanvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const terrain = this.deployController.getTerrain();
      const proj = createSetupMapProjection(rect.width, rect.height, terrain.width, terrain.depth);
      const { wx, wz } = proj.canvasToWorld(ev.clientX - rect.left, ev.clientY - rect.top);
      this.deployController.moveGroup(this.deployController.selected, wx, wz);
      this.deployView?.render();
    });
    node('search').oninput = () => this.browse();
    this.shelfStore = new SetupShelfStore();
    this.shelfView = new SetupShelfView(node('shelf'), this.shelfStore, {
      onSelectSetup: (scenario) => this.choose(scenario, 'load'),
    });
    node('shelf-save').onclick = () => {
      if (!this.game) return;
      this.shelfStore.saveRecipe(this.game.name, this.game, 'rename');
      this.shelfView.render();
    };
    select('section').onchange = () => this.browse();
    this.dialog.oncancel = (event) => {
      if (!node('archive').hidden) {
        event.preventDefault();
        this.view(false);
      }
    };
    new ResizeObserver(() => {
      if (this.dialog.open && this.game && !node('config').hidden) this.map.draw(this.game);
    }).observe(node('map-view'));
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
  open(archive = false) {
    node<HTMLInputElement>('search').value = '';
    select('section').value = '';
    this.dialog.showModal();
    if (!this.game) this.reset();
    this.view(archive);
  }
  private view(archive: boolean) {
    node('config').hidden = node('actions').hidden = archive;
    node('archive').hidden = !archive;
    this.dialog.setAttribute('aria-labelledby', archive ? 'launch-archive-title' : 'launch-title');
    this.dialog.scrollTop = 0;
    if (archive) {
      node('more').textContent = '‹ New battle';
      this.shelfView.render();
      this.browse();
      node('more').focus({ preventScroll: true });
    } else {
      node('more').innerHTML = this.more;
      this.preview();
      select('map').focus({ preventScroll: true });
    }
  }
  private get board() {
    return boards.find((b) => b.id === select('map').value)!;
  }
  private get sides(): Sides {
    return [select('side0').value, select('side1').value];
  }
  private reset(mode = 'deathmatch') {
    const base = boardTemplate(this.board);
    for (const side of [0, 1] as const) choices('side' + side, sideOptions(base, side));
    node('name').textContent = this.board.name;
    node('terrain').textContent = this.board.detail;
    this.rules(mode);
  }
  private rules(mode = select('mode').value) {
    const options = modeOptions(this.board, setupSides(this.board, this.sides));
    choices('mode', options);
    select('mode').value = options.has(mode as GameMode) ? mode : 'deathmatch';
    this.preview();
  }
  private preview() {
    this.game = newGame(this.board, this.sides, select('mode').value as GameMode);
    node('reset').hidden = this.sides.every((key) => key === 'default');
    for (const [i, army] of this.game.armies.entries())
      select('side' + i).parentElement!.style.setProperty('--team', army.primaryColor);
    for (const side of [0, 1] as const) {
      const army = this.game.armies[side];
      select('role').options[side + 1].textContent = 'Lead ' + army.name;
    }
    node('rule').textContent = explain(this.game);
    node('count').textContent =
      count(sideCount(this.game, 0)) +
      ' vs ' +
      count(sideCount(this.game, 1)) +
      '  ·  ' +
      this.game.formations.length +
      ' groups';
    this.closeDeploy(false);
    this.map.draw(this.game);
  }
  private toggleDeploy() {
    if (this.deployController) {
      if (this.deployController.isDirty && !window.confirm('Discard unsaved formation changes?')) return;
      this.closeDeploy(true);
      return;
    }
    const panel = node('deploy-panel');
    this.deployController = new DeploymentEditorController(this.game, {
      onChange: (draft) => this.map.draw(draft),
      onCommit: (committed) => {
        this.game = committed;
        this.closeDeploy(false);
        this.map.draw(this.game);
      },
      onCancel: () => this.closeDeploy(true),
    });
    this.deployView = new DeploymentEditorView(panel, this.deployController, () =>
      window.confirm('Discard unsaved formation changes?'),
    );
    panel.hidden = false;
    node('deploy').textContent = 'Close Deploy';
  }
  private closeDeploy(redrawOriginal: boolean) {
    this.deployController = null;
    this.deployView = null;
    const panel = node('deploy-panel');
    panel.hidden = true;
    panel.replaceChildren();
    node('deploy').textContent = 'Deploy';
    if (redrawOriginal && this.game) this.map.draw(this.game);
  }
  private choose(game: ScenarioV1, action: 'go' | 'edit' | 'load') {
    this.dialog.close();
    this.launch(game, action, action === 'load' ? 'watch' : (select('role').value as PlayControlMode));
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
