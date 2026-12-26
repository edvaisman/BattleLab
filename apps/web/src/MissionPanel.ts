import { addProfiles, setGenerals } from './profileSetup.js';
import {
  ArcherOrderTracker,
  chainLabel,
  mapOrder,
  readArcherOrderFacts,
  renderTree,
  sectorName,
  unitCommand,
} from './command/commandTree.js';
import type { CommandReceipt } from './command/TakeCommandController.js';
import { describeCall } from './command/reinforcement.js';
import { rallyReport, standingSummary } from './rallyReport.js';
import { createOpenControlPair } from '@battlelab/renderer';
import { changeSetupGoal, currentRulesCopy, prepareContest } from './battleSetup.js';
import {
  DRILLS,
  supportsReinforcement,
  isReinforcement,
  SUPPLY_PHASES,
  SUPPLY_POSTS,
  RULES_REVISION,
  canAccumulate,
  controlRule,
  controlTarget,
  MISSION_NAMES,
  createMission,
  comparisons,
  comparisonId,
  createComparison,
  hasComparison,
  ladderSizes,
  townSizes,
  missionCards,
  validateScenario,
  serializeScenario,
  parseScenarioJson,
  type Directive,
  type GeneralMode,
  type Drill,
  type Duty,
  type Mission,
  type MissionId,
  type Rider,
  type ScenarioV1,
  type Opponent,
} from '@battlelab/scenario-schema';
import {
  labels,
  intentLabel,
  taskNames,
  inZone,
  LifecycleState,
  unpackLifecycle,
  quorum,
  zoneQuorum,
  controlPoints,
  WARD_ENTRY_TICKS,
  wardNames,
  townQuorum,
  squareAmount,
  resultText,
  type BattleSimulation,
  type SimSnapshot,
} from '@battlelab/simulation-core';
import { Transfer } from './transfer.js';
import { Recovery, validCheckpoint } from './recovery.js';
import { missionCard, type TelemetrySample } from '@battlelab/analytics';
import { missionLink, opponents, pairedLink, presetId, presetOptions } from './missionLinks.js';
import { reviewHTML, type Recording } from '@battlelab/analytics';
import reviewTemplate from './review.html?raw';
import { FormationChart } from './FormationChart.js';
import { MissionMap } from './missionMap.js';
import { BattleTimelineView, buildBattleTimeline } from './timeline/index.js';
import { MAX_RETAINED_BRANCHES, REENTRY_DESCRIPTORS, type ArchivedBranch, type ContinuityUiState } from './continuity/index.js';
import type { Driver } from './driver.js';
import markup from './mission.html?raw';
import './mission.css';

const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const node = <T extends HTMLElement = HTMLElement>(name: string) => el<T>('m-' + name);
const say = (key: string, text: string) => {
  node(key).textContent = text;
};
const input = (key: string) => node<HTMLInputElement>(key);
const pick = (key: string) => node<HTMLSelectElement>(key);
function options(key: string, values: Record<string, string>) {
  const select = pick(key);
  select.replaceChildren(...Object.entries(values).map(([id, label]) => new Option(label, id)));
}
function visible(key: string, show: boolean) {
  node(key).parentElement!.hidden = !show;
}
const rulesLabel = (mission: Mission) => mission.revision ? '3.' + mission.revision : 'unversioned';
const count = (n: number) => n.toLocaleString('en-US');
const percent = (n: number) => Math.round(100 * n) + '%';
const seconds = (ticks: number) => (ticks / 20).toFixed(1) + 's';
const clock = (ticks: number) =>
  Math.floor(ticks / 1200) + ':' + String(Math.floor(ticks / 20) % 60).padStart(2, '0');
const entrances: Record<Mission['opening'], string> = {
  contest: 'Closed at first',
  single: 'One open',
  open: 'One, then two',
  double: 'Two open',
  sealed: 'Sealed',
  switch: 'Timed switch',
};
const drills: Record<Drill, string> = {
  close: 'Regroup as soon as spacing breaks.',
  follow: 'Keep ranks but follow a nearby banner moving away. Return on loss of contact.',
  flexible: 'Allow small course changes near contact.',
  patient: 'Favor holding the objective when approached.',
  bold: 'Accept broken spacing and keep moving.',
  pairs: 'Rotate a team’s active pairs when in range.',
  variable:
    'Move between line and square as a mobile banner appears or leaves view. Requires a line or square with 16 or more foot members and no platforms.',
};
const fieldDrills: Record<Drill, string> = {
  close: 'Favor a steady protected line. Give ground only under sustained pressure.',
  follow: 'Move forward early and take an exposed edge when space opens.',
  flexible: 'Balance forward movement with protection and spacing.',
  patient: 'Protect early, keep more distance and recover sooner.',
  bold: 'Press forward longer and delay protection.',
  pairs: 'Team members take turns moving while a nearby partner covers.',
  variable: 'Change between line and square when a mounted group enters view.',
};
const activity: Partial<Record<keyof typeof labels, string>> = {
  relay: 'Ranged support',
  circle: 'Mounted harassment',
  guard: 'Protected advance',
  prepare: 'Forming up',
  commit: 'Committed run',
  recover: 'Recovering',
  contest: 'Engaging',
  rotate: 'Alternating pairs',
};
const assignments: Record<Duty, string> = {
  line: 'Main group',
  wing: 'Wing',
  reserve: 'Reserve',
  relief: 'Relief',
};
const roles: Record<Rider, string> = { outrider: 'Outrider', warden: 'Warden' };
const sizes: Partial<Record<MissionId, string>> = {
  ridge: '10,000',
  crossroads: '8,000',
  gate: '9,000',
  district: '4,000 + 120 vehicles',
};
type Tab = 'overview' | 'groups' | 'settings' | 'replay';
type Hooks = {
  setup: () => void;
  select: (i: number) => void;
  seek: (tick: number) => void;
  samples: () => readonly TelemetrySample[];
  focus: (i: number) => void;
  load: (s: ScenarioV1, resume?: SimSnapshot, ui?: ContinuityUiState) => void;
  controlledSide: () => 0 | 1 | null;
  receipts?: () => readonly CommandReceipt[];
  continueFrom: (name: string, tick: number, restore: () => void) => void;
  edit: (s: ScenarioV1) => void;
  pause: () => void;
  play: () => void;
  download: (filename: string, data: string, type: string) => void;
  metrics: () => Record<string, unknown>;
};

function explain(m: Mission, side: string[]) {
  if (m.convoyMission) return controlRule(m);
  if (m.scoring === 'cumulative') return controlRule(m) +
    ' A lead needs over 10% more people. Neither side scores on tied ground. Equal scores at time mean a draw.' +
    ' If the other team has no one left who can return, secure an objective to win immediately.';
  if (m.kind === 'deathmatch')
    return 'The last side with active members wins. There is no time limit. Withdrawing groups are out. If both sides leave on the same tick, the match is a draw.';
  const margin = 'A lead requires over 10% more people inside. A tie resets the timer.';
  if (m.kind === 'occupation')
    return (
      side[0] +
      ' must hold the same three wards for ' +
      m.sustain +
      ' seconds. A defending squad contests its ward even when outnumbered. ' +
      side[1] +
      ' wins by keeping a presence in town until time runs out.'
    );
  if (m.kind === 'plazas')
    return 'Lead in three of four squares at once for ' + m.sustain + ' seconds. ' + margin;
  if (m.kind === 'escort')
    return (
      side[0] +
      ' must keep its first staffed cart and at least five visitors in the circle together for ' +
      m.sustain +
      ' seconds.'
    );
  if (m.kind === 'reinforce')
    return (
      'Bring half the first visiting reserve and a member of another visiting group together in the circle for ' +
      m.sustain +
      ' seconds.'
    );
  if (m.kind === 'withdraw')
    return (
      'Return 60% of the original ' +
      side[0] +
      ' roster to the exit. Local groups start leaving after a third of the clock. Only completed exits count.'
    );
  if (m.kind === 'passage')
    return (
      side[0] +
      ' must bring half its starting roster into the circle before time runs out. Each arrival counts once.'
    );
  if (m.kind === 'control')
    return (
      'Either side can win by leading in the gold circle for ' + m.sustain + ' continuous seconds. ' + margin
    );
  return (
    side[0] +
    ' needs ' +
    m.sustain +
    ' continuous seconds in the lead. ' +
    side[1] +
    ' must lead at the deadline. ' +
    margin
  );
}

export class MissionPanel {
  private readonly dialog = document.createElement('dialog');
  readonly storage = new Recovery();
  private get continuity() { return this.driver.continuity; }
  private readonly branches: ArchivedBranch[] = [];
  private sim!: BattleSimulation;
  private selected = 0;
  private setup!: ScenarioV1;
  private readonly map: MissionMap;
  private readonly chart: FormationChart;
  private readonly launch = el<HTMLButtonElement>('mission-open');
  private readonly tabs: NodeListOf<HTMLButtonElement>;
  private section: Tab = 'overview';
  private locked = false;
  private confirmed = false;
  private readonly transfer: Transfer;
  private readonly timeline: BattleTimelineView;
  private readonly archerTracker = new ArcherOrderTracker();
  private timelineWindow = '';
  private timelineFinal = false;
  private resultTick?: number;
  private pendingFocus?: { tick: number; index: number };
  private prepared?: Promise<string>;

  constructor(
    private readonly driver: Driver,
    private hooks: Hooks,
  ) {
    this.dialog.id = 'mission-panel';
    this.dialog.setAttribute('aria-labelledby', 'mission-title');
    this.dialog.innerHTML = markup;
    document.body.appendChild(this.dialog);
    this.transfer = new Transfer(hooks.download, (s) => {
      this.hooks.load(s);
      this.show('overview');
      say('feedback', 'Setup and orders loaded.');
    });
    this.tabs = this.dialog.querySelectorAll<HTMLButtonElement>('[data-page]');
    for (const tab of this.tabs) tab.onclick = () => this.show(tab.dataset.page as Tab);
    this.chart = new FormationChart(() => this.tick(true), hooks.seek);
    this.map = new MissionMap(node<HTMLCanvasElement>('map'), (i) => this.choose(i));
    this.timeline = new BattleTimelineView(node('timeline'), {
      seek: (tick) => {
        if (this.pendingFocus?.tick !== tick) this.pendingFocus = undefined;
        this.archerTracker.clear();
        this.hooks.seek(tick);
      },
      onObserve: ({ groupIndex, tick, seekable }) => {
        this.pendingFocus = seekable && groupIndex >= 0 ? { tick, index: groupIndex } : undefined;
      },
      currentTick: () => this.sim?.tick ?? 0,
      selectedGroupIndex: () => this.selected,
      selectGroup: (index) => {
        if (this.sim && index >= 0 && index < this.sim.formations.length) {
          this.setSelection(index);
          this.hooks.select(index);
          this.hooks.focus(index);
        }
      },
      groupExists: (index) => !!this.sim && index >= 0 && index < this.sim.formations.length,
    });
    const timelineWrap = node<HTMLDetailsElement>('timeline-wrap');
    timelineWrap.ontoggle = () => this.refreshTimeline();
    this.launch.onclick = () => this.open();
    el('mission-close').onclick = () => this.dialog.close();
    this.dialog.onclose = () => {
      if (!this.dialog.open) this.transfer.clear();
      this.confirmed = false;
    };
    node('play').onclick = () => {
      this.dialog.close();
      this.hooks.play();
    };
    el('mission-clone').onclick = () => {
      const s = currentRulesCopy(this.setup);
      this.hooks.load(s);
      this.open('settings');
    };
    el('restore-mission').onclick = () => this.restore();
    pick('group').onchange = () => this.choose(Number(pick('group').value));
    node('focus').onclick = () => {
      this.hooks.focus(this.selected);
      this.dialog.close();
    };
    const commands = node<HTMLDetailsElement>('chain');
    commands.ontoggle = () => {
      if (commands.open && this.sim?.mission) renderTree(commands, this.sim, (i) => this.choose(i));
    };
    node('inspect').onclick = () => this.choose(this.selected);
    for (const b of this.dialog.querySelectorAll<HTMLButtonElement>('[data-order]'))
      b.onclick = () => this.order(b.dataset.order as Directive);
    options('goal', MISSION_NAMES);
    options('opening', entrances);
    options('drill', DRILLS);
    options('duty', assignments);
    options('rider', roles);
    for (const id of ['gen-0','gen-1']) addProfiles(pick(id));
    options('preset', Object.fromEntries(missionCards.map((c) => [c.id, c.name])));
    options('opponent', opponents);
    pick('preset').onchange = () => this.loadOptions(false);
    pick('opponent').onchange = () => this.scenarioInfo();
    pick('count').onchange = () => this.scenarioInfo();
    pick('size').onchange = () => this.scenarioInfo();
    pick('goal').onchange = () => this.resetScoring(true);
    pick('scoring').onchange = () => this.resetScoring(false);
    input('sustain').oninput = () => this.setupDescription();
    pick('drill').onchange = () => this.drillInfo();
    pick('engine').onchange = () => {
      if (canAccumulate(pick('goal').value as Mission['kind'])) this.resetScoring(true);
      this.scenarioInfo();
    };
    node('apply-group').onclick = () => this.edit(true);
    node('apply').onclick = () => this.edit(false);
    node('current-copy').onclick = () => {
      if (this.locked || !this.sim.mission) return;
      // Orders can be queued on tick zero before the first step. Keep the
      // actual tape, even if the editor still shows an earlier setup.
      const portableJson = this.continuity.exportPortableReplayJson(this.sim);
      const source = parseScenarioJson(portableJson);
      if (!source.ok || !source.value?.mission) return say('feedback', 'Unable to copy this setup.');
      let copy: ScenarioV1;
      try {
        copy = currentRulesCopy(source.value);
      } catch (e) {
        return say('feedback', e instanceof Error ? e.message : 'Could not prepare a copy.');
      }
      this.archive({
        id: 'rules-' + this.setup.id, label: 'Original setup', divergenceTick: 0,
        createdAtTick: 0, orders: source.value.mission.orders, portableJson,
      });
      this.hooks.load(copy);
      this.show('settings');
      say('feedback', 'Copy ready. The original is in Save for this tab.');
    };
    node('new').onclick = () => {
      this.dialog.close();
      this.hooks.setup();
    };
    node('load').onclick = () => {
      const s = this.fresh();
      this.hooks.load(s);
      this.show('overview');
      say('feedback', 'Loaded a fresh roster.');
    };
    node('save').onclick = () => {
      this.hooks.pause();
      say('feedback', 'Saving this tick…');
    };
    node('resume').onclick = () => this.restore();
    node('export').onclick = () => el('export-scenario-btn').click();
    node('old-setup').onclick = () => {
      const previous = this.storage.earlier;
      if (previous)
        this.transfer.offer(
          'battlelab-previous-setup.battlelab.json',
          'Earlier setup',
          serializeScenario(previous),
        );
    };
    node('import').onclick = () => {
      this.dialog.close();
      el('import-scenario-btn').click();
    };
    node('report').onclick = () => this.report();
    say('reentry-replay', REENTRY_DESCRIPTORS.replay.detail);
    say('reentry-recording', REENTRY_DESCRIPTORS.recording.detail);
    node('branch-json').onclick = () => {
      const previous = this.branches[pick('branch').selectedIndex];
      if (previous) this.transfer.offer('battlelab-tick-' + previous.divergenceTick + '.battlelab.json',
        'Earlier timeline',previous.portableJson);
    };
    node('branch-load').onclick = () => {
      const previous = this.branches[pick('branch').selectedIndex];
      if (!previous) return;
      const parsed = parseScenarioJson(previous.portableJson);
      if (!parsed.ok || !parsed.value?.mission) return say('feedback','Could not open that timeline.');
      const portableJson = this.continuity.exportPortableReplayJson(this.sim);
      if (portableJson !== previous.portableJson) this.archive({
        id: 'swap-' + this.sim.tick, divergenceTick: previous.divergenceTick,
        label: 'Alternate run', createdAtTick: this.driver.history.last,
        orders: structuredClone(this.sim.mission!.spec.orders), portableJson,
      });
      this.hooks.load(parsed.value);
      this.dialog.close();
      this.hooks.play();
    };
    node('recording').onclick = () => {
      say('feedback', 'Preparing the movement recording…');
      this.driver.action({ type: 'recording' });
    };
    node('copy').onclick = () => void this.copy();
    input('url').onclick = () => input('url').select();
    void this.storage.inspect().then(() => this.recoveryStatus());
  }
  get openNow() {
    return this.dialog.open;
  }
  archive(branch: ArchivedBranch) {
    this.branches.unshift(branch);
    if (this.branches.length > MAX_RETAINED_BRANCHES) this.branches.pop();
    node('branches').hidden = false;
    pick('branch').replaceChildren(...this.branches.map((b,i) => new Option(
      b.label + ' · tick ' + b.divergenceTick + ' · ' + b.orders.length + ' orders',String(i))));
  }
  open(page: Tab = 'overview') {
    this.hooks.pause();
    if (!this.dialog.open) this.dialog.showModal();
    this.show(page);
  }
  reviewTimeline() {
    const wrap = node<HTMLDetailsElement>('timeline-wrap');
    wrap.open = true;
    this.open('overview');
    const summary = wrap.querySelector('summary')!;
    summary.focus({ preventScroll: true });
    summary.scrollIntoView({ block: 'start' });
  }
  private show(page: Tab) {
    this.section = page;
    this.confirmed = false;
    for (const b of this.tabs) {
      const active = b.dataset.page === page;
      el('mission-' + b.dataset.page).hidden = !active;
      b.setAttribute('aria-pressed', String(active));
    }
    this.dialog.querySelector<HTMLElement>('.m-scroll')!.scrollTop = 0;
    say('feedback', this.sim.winnerArmyId >= 0 ? 'Result recorded' : 'Paused at ' + clock(this.sim.tick));
    if (page === 'settings') this.configure();
    if (page === 'replay') this.prepareLink();
    if (page === 'groups') this.fillGroup();
    this.tick(true);
  }
  reset(s: ScenarioV1, sim: BattleSimulation, index: number) {
    this.transfer.clear();
    this.chart.reset();
    this.timeline.reset();
    this.archerTracker.clear();
    this.timelineWindow = '';
    this.timelineFinal = false;
    this.resultTick = undefined;
    this.pendingFocus = undefined;
    node<HTMLDetailsElement>('timeline-wrap').open = false;
    this.sim = sim;
    this.selected = index;
    this.setup = s;
    this.prepared = undefined;
    const enabled = !!sim.mission;
    el('briefing').classList.toggle('has-mission', enabled);
    el('mission-clone').hidden = enabled;
    this.launch.hidden = !enabled;
    document.body.classList.toggle('v3', enabled);
    document.querySelector('.version-tag')!.textContent = enabled ? 'V3' : 'V2.1';
    if (!enabled) {
      this.dialog.close();
      return;
    }
    el('mission-title').textContent = s.name;
    const pair = pairedLink(location.href, s);
    const comparison = node<HTMLAnchorElement>('pair');
    comparison.hidden = !pair;
    comparison.removeAttribute('href');
    if (pair) {
      comparison.href = pair.href;
      comparison.textContent = 'Compare with ' + pair.label + ' ↗';
    }
    const open = node<HTMLAnchorElement>('open-field');
    open.hidden = true;
    open.removeAttribute('href');
    if (s.mission?.district && !['plazas','occupation'].includes(s.mission.kind) && comparison.hidden) {
      const twin = createOpenControlPair(s).openControlScenario;
      twin.name = twin.name.slice(0,75) + ' · Open field';
      const check = validateScenario(twin);
      if (check.ok && check.value) void missionLink(location.href, check.value).then(url => {
        if (this.setup !== s) return;
        open.href = url;
        open.textContent = 'Compare on open ground · seed ' + s.seed + ' ↗';
        open.hidden = false;
      }).catch(() => { /* Large setups still support ordinary JSON export. */ });
    }
    const m = s.mission!;
    const trial = !!m.engine;
    say(
      'build',
      trial
        ? 'Command trial · ' + rulesLabel(m) + ' · ' + (import.meta.env.VITE_BUILD_REVISION || 'local')
        : 'Marker rules · ' + rulesLabel(m),
    );
    node('copy-options').hidden = trial && m.revision === RULES_REVISION && !!m.generals;
    if (!node('copy-options').hidden) {
      const description = m.revision !== RULES_REVISION
        ? (m.revision ? 'Setup from 3.' + m.revision : 'Earlier setup') + ' · Rallying is off.'
        : !trial ? 'This setup uses the marker rules.' : 'This setup uses local commanders.';
      say('compatibility', description +
        ' Try the command rules with rallying and ' + (m.generals ? 'your chosen' : 'reports-only') +
        ' generals. The copy keeps the seed, sides, objective and dated orders. Find the original in Save for this tab.');
    }
    node('command').hidden = !trial;
    node('general-decisions').hidden = true;
    node<HTMLDetailsElement>('chain').open = false;
    node('chain').hidden = true;
    pick('engine').value = s.mission?.engine ?? 'fixture';
    pick('gen-0').value = s.mission?.generals?.[0] ?? 'legacy';
    pick('gen-1').value = s.mission?.generals?.[1] ?? 'legacy';
    const card = missionCard(sim);
    say(
      'card-info',
      'Rules 3.' +
        card.rules +
        ' · Policy ' +
        card.policy +
        ' · Seed ' +
        card.seed +
        '. ' +
        card.teams
          .map(
            (a) =>
              a.name +
              ' has ' +
              a.groups +
              ' groups and ' +
              count(a.tokens) +
              (trial ? ' starting shots' : ' starting markers'),
          )
          .join('. ') +
        '.',
    );
    const limits = node('card-limits');
    limits.replaceChildren(
      ...[...card.limits, card.timing.initial, card.timing.priority, card.scope].map((text) => {
        const li = document.createElement('li');
        li.textContent = text;
        return li;
      }),
    );
    options(
      'group',
      Object.fromEntries(sim.formations.map((f, i) => [i, s.armies[f.armyId].name + ' · ' + f.name])),
    );
    this.configure();
    this.fillGroup();
    this.tick(true);
  }
  lock(on: boolean) {
    this.locked = on;
    node<HTMLFieldSetElement>('environment').disabled = on;
    node('readonly').hidden = !on;
    node('group-setup').hidden = on;
    el<HTMLButtonElement>('mission-clone').disabled = on;
  }
  mapOrders(index: number) {
    if (!this.sim) return '';
    return mapOrder(this.sim, index, this.hooks.controlledSide(), this.archerTracker);
  }
  clearObservedMotion() {
    this.archerTracker.clear();
  }
  setSelection(index: number) {
    if (index === this.selected) return;
    this.clearObservedMotion();
    this.selected = index;
    this.confirmed = false;
    if (this.sim?.mission) this.fillGroup();
  }
  choose(i: number) {
    this.setSelection(i);
    this.hooks.select(i);
    this.show('groups');
  }
  private order(order: Directive) {
    if (order === 'leave' && !this.confirmed) {
      say('feedback', 'Tap Withdraw again to leave permanently.');
      this.confirmed = true;
      return;
    }
    this.confirmed = false;
    this.prepared = undefined;
    say('feedback', 'Sending order…');
    this.driver.action({ type: 'order', order, index: this.selected });
  }
  orderReceipt(ok: boolean) {
    if (this.dialog.open)
      say(
        'feedback',
        ok ? 'Order queued for the next tick.' : 'Order declined. Check the group and the replay limit.',
      );
  }
  private refreshTimeline() {
    const sim = this.sim;
    if (!sim?.mission || !this.dialog.open || this.section !== 'overview') return;
    if (sim.winnerArmyId >= 0 && this.resultTick === undefined) {
      this.resultTick = Math.max(sim.tick, this.driver.history.last);
    }
    const wrap = node<HTMLDetailsElement>('timeline-wrap');
    if (sim.winnerArmyId >= 0 && !this.timelineFinal) {
      wrap.open = true;
      this.timelineFinal = true;
    }
    if (!wrap.open) return;
    const history = this.driver.history;
    const visibleSide = this.hooks.controlledSide() ?? 'all';
    const receipts = this.hooks.receipts?.() ?? [];
    const branches = this.branches.length ? this.branches : this.driver.archivedBranches;
    // Keep the final log and its filters while inspecting earlier events.
    // Resuming a fork or changing side visibility invalidates the cached view.
    const key = [
      history.first,
      history.last,
      history.checkpoints,
      sim.mission.spec.orders.length,
      branches.length,
      receipts.length,
      visibleSide,
      this.resultTick ?? -1,
    ].join('/');
    if (key === this.timelineWindow) return;
    this.timelineWindow = key;
    this.timeline.update(
      buildBattleTimeline({
        sim,
        history,
        samples: this.hooks.samples(),
        visibleSide,
        receipts,
        branches,
        observer: this.driver.orderObserver,
        resultTick: this.resultTick,
      }),
    );
  }
  tick(refresh = false) {
    const w = this.sim;
    if (!w?.mission) return;
    const observedSide = this.hooks.controlledSide();
    if (observedSide === null || observedSide === w.formations[this.selected]?.armyId)
      this.archerTracker.observe(w, this.selected);
    else this.clearObservedMotion();
    if (this.pendingFocus?.tick === w.tick) {
      const { index } = this.pendingFocus;
      this.pendingFocus = undefined;
      this.setSelection(index);
      this.hooks.select(index);
      this.hooks.focus(index);
    }
    const m = w.mission.spec,
      state = w.mission.current,
      s = state.score;
    const armies = w.scenario.armies.map((a) => a.name);
    const lead = s.leader === -1 ? 'Contested' : armies[s.leader];
    const town = m.kind === 'occupation',
      plazas = m.kind === 'plazas',
      exiting = m.kind === 'withdraw';
    const standing = m.kind === 'deathmatch';
    const convoy = w.convoy?.current;
    const points = !convoy && s.controlTicks ? controlPoints(s.controlTicks) : undefined;
    const metric = convoy ? s.present : points ?? (standing ? s.present : town || plazas ? s.claims : exiting ? s.withdrawn : m.kind === 'passage' ? s.arrived : s.inside);
    const contested = town ? s.zones.filter((z) => z.ward!.groups.every(Boolean)).length : 0;
    const summary = convoy ? convoy.clearedGroupIds.length + '/' + m.convoyMission!.requiredClearedGroups + ' across' : points ? points.join('–') + ' pts' : standing ? standingSummary(state) : town
      ? s.claims[0] + '/4 wards' + (s.held ? ' · ' + clock(s.held) : '')
      : m.kind === 'passage'
        ? count(s.arrived[0]) + ' / ' + count(Math.ceil(state.initial[0] / 2)) + ' reached'
        : exiting
          ? count(s.withdrawn[0]) + ' / ' + count(Math.ceil(state.initial[0] * 0.6)) + ' out'
          : plazas
            ? s.claims.join(' · ') + ' squares'
            : s.inside.map(count).join(' · ') + ' inside';
    const remaining = Math.max(0, m.seconds * 20 - w.tick);
    const compact = s.reason
      ? s.winner === 2
        ? 'Draw'
        : armies[s.winner === 0 ? 0 : 1] + ' won'
      : w.tick === 0
        ? convoy ? 'The Last Crossing' : m.supply ? 'Supply Lines' : MISSION_NAMES[m.kind]
        : standing ? summary : summary + '   ' + clock(remaining);
    const label = this.launch.querySelector('span')!;
    if (label.textContent !== compact) label.textContent = compact;
    if (!refresh || !this.dialog.open) return;
    say(
      'play',
      w.winnerArmyId >= 0
        ? 'Replay'
        : w.tick < this.driver.history.last
          ? 'Branch here'
          : w.tick
            ? 'Resume'
            : 'Start',
    );
    if (this.section === 'groups') this.inspectGroup();
    if (this.section === 'replay') this.recoveryStatus();
    if (this.section !== 'overview') return;
    this.map.paint(w, this.selected, observedSide);
    say('time', standing ? clock(w.tick) + ' elapsed' : clock(remaining) + ' left');
    say('kind', convoy ? 'River convoy' : m.supply ? 'Supply Lines' : MISSION_NAMES[m.kind]);
    const key =
      s.requiredGroup < 0 ? '' : ' Required group · ' + this.setup.formations[s.requiredGroup].name + '.';
    const minimum = convoy ? '' : m.supply ? ' Each site needs at least ' + count(zoneQuorum(s)) + ' active members.' : points && plazas
      ? ' Each square needs at least ' + count(zoneQuorum(s)) + ' active members for control.'
      : m.kind === 'control' || m.kind === 'hold'
        ? ' Control requires at least ' +
          count(quorum(s)) +
          ' inside, one fifth of the smaller remaining side.'
        : '';
    say('rule', s.reason ? compact + '. ' + resultText[s.reason] : explain(m, armies) + key + minimum);
    const rallies = rallyReport(state, armies);
    node('rallies').hidden = !rallies;
    say('rallies', rallies);
    if (state.command) {
      const h = state.command;
      const gd = state.generalDecision;
      const gdEl = node('general-decisions');
      renderTree(node<HTMLDetailsElement>('chain'), w, (i) => this.choose(i), observedSide);
      if (gd && (gd.sides[0].mode !== 'legacy' || gd.sides[1].mode !== 'legacy')) {
        const lines = gd.sides
          .map((side, i) => {
            if (side.mode === 'legacy' || (observedSide !== null && i !== observedSide)) return '';
            const hierarchy = chainLabel(side.mode, side.neuralFallback);
            if (hierarchy) {
              const detail = side.chain
                ? [side.chain.goal, side.chain.commanders.length + ' commanders', side.changedSummary]
                : ['First review at 1 second'];
              return [armies[i], hierarchy, ...detail].join(' · ');
            }
            if (side.mode === 'neural-v1') {
              const label = side.neuralFallback ? 'Neural v1 unavailable · Fair fallback' : 'Neural v1 · Reports only';
              const choice = side.neuralProposal;
              const summary = choice
                ? `Considered ${choice.count} plans · Preferred ${choice.goal} · Alternative ${side.runnerUp}`
                : side.goal;
              return [armies[i], label, summary, side.changedSummary].filter(Boolean).join(' · ');
            }
            const label = side.vision === 'full-board'
                ? 'AI general · Full board (HQ)'
                : 'AI general · Fair (reports only)';
            return [armies[i], label, side.goal, side.changedSummary].filter(Boolean).join(' · ');
          })
          .filter(Boolean);
        gdEl.textContent = lines.join('\n');
        gdEl.hidden = false;
      } else {
        gdEl.textContent = '';
        gdEl.hidden = true;
      }
      const revision = h.history
        .slice()
        .reverse()
        .find((x) => x.kind === 'revision' && (observedSide === null || w.formations[x.group]?.armyId === observedSide));
      const reserves = state.groups.filter((g,i) => !g.released && g.active > 0 && (observedSide === null || w.formations[i].armyId === observedSide)).length;
      say(
        'command',
        reserves +
          ' in reserve · ' +
          (observedSide === null ? h.changes[0] + h.changes[1] : h.changes[observedSide]) +
          ' command changes. ' +
          (revision
            ? clock(revision.tick) + ' · ' + w.formations[revision.group].name + ' · ' + revision.text
            : town
              ? 'Groups watch their streets. Command assigns reserves as control changes.'
              : 'Each group acts on local sightings. Command waits for delayed reports.'),
      );
    }
    say('measure', points ? 'Goal ' + m.sustain + ' pts' : standing ? 'Active' : town ? 'Wards' : plazas ? 'Squares' : exiting ? 'Exited' : m.kind === 'passage' ? 'Arrived' : 'Inside');
    say(
      'map-key',
      standing ? 'Lines show the selected group’s route.' : exiting ? 'Gold boxes show home exits. Select a visiting group to highlight its exit.' : town ? 'Gold marks a contested ward. Gray marks an unclaimed ward.' : 'Rings mark the objectives.',
    );
    const wards = node('wards');
    wards.hidden = !town;
    if (town)
      for (const [i, z] of s.zones.entries()) {
        const block = wards.children[i] as HTMLElement;
        const competing = z.ward!.groups.every(Boolean);
        const color =
          z.leader === -1 ? (competing ? '#f6c573' : '#879293') : this.setup.armies[z.leader].primaryColor;
        block.style.setProperty('--ward-color', color);
        block.querySelector('span')!.textContent =
          z.leader === 0
            ? 'Taken · ' + clock(z.ward!.held)
            : z.leader === 1
              ? 'Defended'
              : competing
                ? 'Contested'
                : z.inside[0] + z.inside[1]
                  ? 'Entering'
                  : 'Vacant';
      }
    const bars = node('score').querySelectorAll<HTMLElement>('i');
    for (const a of [0, 1] as const) {
      say('side' + a, armies[a]);
      say('count' + a, count(metric[a]));
      bars[a].style.background = this.setup.armies[a].primaryColor;
      bars[a].style.width = percent(metric[a] / Math.max(1, metric[0] + metric[1]));
    }
    const progress = s.leader === -1 ? lead : lead + ' leads · ' + seconds(s.held);
    say(
      'lead',
      convoy ? 'Active members · ' + summary : s.supply ? SUPPLY_PHASES[s.supply.phase].name + ' · ' +
        (s.reason ? 'Final score' : s.supply.rate.map(r => r / 20).join(' / ') + ' pts/s') :
      points ? (s.reason ? 'Final score' :
        (plazas ? s.claims.join('–') + ' squares' : s.inside.map(count).join('–') + ' inside') +
        ' · +' + s.claims[0] + ' / +' + s.claims[1] + ' per second') :
      standing ? 'Active members' : town
        ? s.claims[0] >= 3
          ? 'Occupation · ' + clock(s.held) + ' of ' + clock(m.sustain * 20)
          : summary + ' taken · ' + contested + ' contested'
        : exiting || m.kind === 'passage'
          ? summary
          : m.kind === 'escort'
            ? (s.cartInside ? 'Staffed cart inside' : 'Waiting for cart') + ' · ' + seconds(s.held)
            : m.kind === 'reinforce'
              ? s.requiredInside + ' / ' + s.requiredCount + ' reserves · ' + seconds(s.held)
              : !metric[0] && !metric[1]
                ? plazas
                  ? 'No squares held'
                  : 'Empty circle'
                : minimum && Math.max(...metric) < quorum(s)
                  ? 'Need ' + count(quorum(s)) + ' inside'
                  : progress,
    );
    say(
      'reached',
      convoy ? 'Cover ' + seconds(convoy.rearGuardHoldTicks) + ' · ' +
        convoy.evacuatedGroupIds.length + ' groups at the exit' :
      s.supply ? 'Depot link · ' + [0, 1].map(side => armies[side] +
        (s.zones[3 + side].leader === side && s.zones.slice(0, 3).some(z => z.leader === side) ? ' +50%' : ' off')).join(' · ') :
      standing ? 'Started with ' + state.initial.map(count).join(' / ') : town
        ? 'To establish control, keep 40% of a group (at least three) in one ward for ' +
            WARD_ENTRY_TICKS / 20 +
            's. A group counts in one ward at a time.'
        : plazas
          ? s.zones.map((p, i) => 'ABCD'[i] + ' ' + p.inside.join('/')).join(' · ')
          : exiting
            ? 'Still present ' + s.present.map(count).join(' / ')
            : 'Ever inside ' + s.arrived.map(count).join(' / '),
    );
    const walls = w.terrain.fortifications,
      n = walls.filter((b) => b.breached).length;
    say(
      'entrance',
      !walls.length
        ? ''
        : m.opening === 'sealed'
          ? 'Sealed fortress'
          : (n ? n + ' open' + (n === 1 ? 'ing' : 'ings') : 'Gate closed') +
            (state.stripNeeded
              ? ' · ' + state.gateCount + ' / ' + state.stripNeeded + ' needed on the entry strip'
              : ''),
    );
    say('inspect', 'Inspect ' + w.formations[this.selected].name + '  ›');
    const list = node('events');
    list.replaceChildren();
    const entries = state.command?.history ?? state.entries;
    const recent = observedSide === null ? entries : entries.filter(e => e.group < 0 || w.formations[e.group]?.armyId === observedSide);
    for (const e of recent.slice(-10).reverse()) {
      const row = document.createElement('li'),
        time = document.createElement('time'),
        note = document.createElement('span');
      time.textContent = seconds(e.tick);
      note.textContent = (e.group >= 0 ? w.formations[e.group].name + ' · ' : '') + e.text;
      row.append(time, note);
      list.appendChild(row);
    }
    if (!list.childElementCount) list.textContent = 'Start the game to see decisions here.';
    this.refreshTimeline();
  }
  private inspectGroup() {
    const w = this.sim,
      f = w.formations[this.selected],
      m = w.mission!;
    const state = m.current,
      g = state.groups[this.selected],
      c = g.contact;
    const lead = this.hooks.controlledSide();
    const other = lead !== null && f.armyId !== lead;
    node('group-orders').hidden = other;
    node('opponent').hidden = !other;
    if (other) return;
    this.chart.refresh(w, this.selected, this.driver.history);
    const pending = m.spec.orders.slice(state.delivered).filter((o) => o.group === f.id);
    const sideLimit = this.hooks.controlledSide();
    const issuer = unitCommand(w, this.selected, this.archerTracker, sideLimit);
    say('issuer', issuer);
    node('issuer').hidden = !issuer;
    const archerFacts = readArcherOrderFacts(w, this.selected, sideLimit, sectorName, this.archerTracker);
    const archerEl = node('archer-status');
    archerEl.hidden = !archerFacts;
    if (archerFacts) {
      const rows: Array<[string, string]> = [
        ['Ordered', archerFacts.orderedSummary + (archerFacts.orderedDetail ? ' · ' + archerFacts.orderedDetail : '')],
        ['Commander', archerFacts.commanderLabel],
        ['Arrows', archerFacts.arrowsLabel],
        ['Inside objective', archerFacts.insideLabel],
        ['Doing now', archerFacts.phaseLabel + (archerFacts.reviewLabel ? ' · ' + archerFacts.reviewLabel : '')],
      ];
      if (archerFacts.observedMotion) {
        rows.push(['Observed motion', archerFacts.observedMotion.label]);
      }
      archerEl.replaceChildren(
        ...rows.map(([label, value]) => {
          const item = document.createElement('div');
          const dt = document.createElement('dt');
          const dd = document.createElement('dd');
          dt.textContent = label;
          dd.textContent = value;
          item.append(dt, dd);
          return item;
        }),
      );
    } else {
      archerEl.replaceChildren();
    }
    say('role', w.scenario.armies[f.armyId].name + ' / ' + g.profile.role + ' / ' + DRILLS[g.profile.drill]);
    say(
      'order',
      !f.aliveCount
        ? f.movement.withdrawn
          ? 'Withdrew'
          : 'Out of play'
        : g.field
          ? (activity[g.intent] ?? intentLabel(g.intent, m.spec.kind === 'occupation', m.spec.kind === 'deathmatch'))
          : labels[g.intent],
    );
    say(
      'why',
      state.stripGroup === this.selected
        ? 'Opening the second entrance · ' +
            state.gateCount +
            ' / ' +
            state.stripNeeded +
            ' on the strip · ' +
            seconds(state.gateTicks) +
            ' of progress'
        : g.reason + ' · ' + seconds(w.tick - g.since) + ' in this state',
    );
    let inside = 0;
    const assigned = m.spec.kind === 'withdraw' ? undefined : state.score.zones[g.post];
    if (assigned) for (let i = f.startAgentIdx; i < f.startAgentIdx + f.initialCount; i++) {
      if (
        unpackLifecycle(w.identityPacked[i]) === LifecycleState.ALIVE &&
        (!assigned.ward || (!m.carried[i] && !f.isRouting)) &&
        inZone(assigned, w.kinematicsA[i * 4], w.kinematicsA[i * 4 + 1])
      )
        inside++;
    }
    const stats: Record<string, string> = {
      ...(assigned ? { 'On objective': count(inside) + ' / ' + count(f.aliveCount) } : {}),
      Present: count(f.aliveCount) + ' / ' + count(f.initialCount),
      Cohesion: percent(f.cohesion),
      Energy: percent(f.avgStamina),
      Morale: f.moraleBand,
      Pressure: percent(g.strain),
      'Slot error': f.movement.mismatch.toFixed(1),
      [g.field ? 'Shots left' : 'Markers']: count(g.tokens),
      [g.field ? 'Expended' : 'Played']: count(g.stats.spent),
      'Close actions': count(g.stats.close),
      'Review count': count(g.stats.decisions),
      Blocks: count(g.stats.blocks),
      'Reforms completed': count(g.stats.rejoined) + ' / ' + count(g.stats.reforms),
      Delays: count(g.waits),
    };
    if (g.courtyard && !f.isRouting && f.aliveCount) {
      const route = f.movement;
      stats['Assigned post'] = Math.round(g.goalX) + ', ' + Math.round(g.goalZ);
      if (!f.alternate) {
        stats['Formation width'] = percent(route.scale * route.breadth) + ' of normal';
        if (Math.abs(route.breadth - route.desiredBreadth) > 0.01)
          stats['Changing width'] = route.desiredBreadth < route.breadth ? 'Narrowing' : 'Spreading out';
      }
      if (g.preceding >= 0) stats['Queue point'] = Math.round(route.goalX) + ', ' + Math.round(route.goalZ);
      if (route.gateHalf && (route.gateSide || route.phase === 'gate'))
        stats['Entrance lane'] = Math.round(route.gateX) + ', ' + Math.round(route.gateZ);
      if (g.retry?.via && g.intent === 'join' && !g.lock)
        stats['Alternate waypoint'] = Math.round(g.retry.via.x) + ', ' + Math.round(g.retry.via.z);
      if (g.covering >= 0) stats['Taking over for'] = w.formations[g.covering].name;
    }
    if (g.stats.reforms) {
      stats['Regroup timeouts'] = count(g.stats.reformTimeouts);
      stats['Regroups interrupted'] = count(g.stats.reformInterrupted);
      const open = g.stats.reforms - g.stats.rejoined - g.stats.reformTimeouts - g.stats.reformInterrupted;
      if (open)
        stats['Current regroup'] =
          !f.aliveCount || w.winnerArmyId >= 0 ? 'Unfinished' : 'Settling into place';
    }
    if (f.alternate) {
      stats['Square touches'] = count(g.stats.squareTouches);
      stats['Facing away'] = count(g.stats.turnedAway);
      stats['Square slots'] = percent(squareAmount(f));
      stats['Shape changes'] = g.stats.shapesFinished + ' / ' + g.stats.reshapes;
    }
    if (g.field) {
      const v = g.field,
        t = v.stats;
      stats['Assignment'] = taskNames[v.order.task];
      if (v.movementReview && f.aliveCount) {
        const { status, actions } = v.movementReview;
        stats['Last movement check'] = {
          waiting: g.preceding >= 0 ? 'Queued' : 'Waiting under orders',
          'in-position': 'At local destination',
          moving: 'Tracking movement',
          engaged: 'In action · ' + count(actions) + ' attacks or blocks',
          recovering: 'Regaining readiness',
          blocked: 'Passage blocked',
        }[status];
      }
      if (v.order.issuer) {
        stats['Ordered destination'] = v.order.x.toFixed(1) + ', ' + v.order.z.toFixed(1);
        stats['Current leg'] = v.leg
          ? v.leg.x.toFixed(1) + ', ' + v.leg.z.toFixed(1)
          : 'Waiting for review';
      }
      const partner = v.maneuver?.partner ?? v.order.partner;
      if (partner >= 0) stats['Partner'] = w.formations[partner].name;
      if (!g.lock && !f.isRouting && f.aliveCount) {
        const p = v.passage;
        if (v.maneuver) stats['Maneuver'] = v.maneuver.stage === 'outside' ? 'Move to the side' : 'Turn in';
        if (p && (p.job === 'seal' || p.job === 'shoulder')) {
          stats['Entrance'] = p.job === 'seal' ? 'Hold the opening' : 'Cover the side';
          stats['In assigned half'] = count(p.holding);
          if (p.relief) stats['Relief coming'] = w.formations[p.relief.group].name;
        } else if (p && p.job === 'cover') {
          stats['Support position'] =
            p.phase === 'moving'
              ? 'Moving through'
              : p.phase === 'inside'
                ? 'Inside the wall'
                : f.armyId
                  ? 'Behind the watch'
                  : 'Outside the wall';
        } else if (p) {
          stats['Through the entrance'] = count(p.through) + ' / ' + count(f.aliveCount);
          stats['Route'] =
            p.phase === 'spread'
              ? 'Clear space to the side'
              : p.phase === 'stand'
                ? 'On station'
                : p.phase === 'advance'
                  ? 'Take ground'
                  : p.phase === 'cross'
                    ? 'Passing through'
                    : 'Approach';
        }
      }
      if (t.maneuvers) stats['Reached the side'] = count(t.reachedSide) + ' / ' + count(t.maneuvers);
      if (t.stations) stats['Support moves'] = count(t.stations);
      stats['Protection'] = v.gear.protection;
      if (v.stats.supported) stats['Supporting shots'] = count(v.stats.supported);
      if (v.reliefArrived >= 0) stats['Handed over'] = clock(v.reliefArrived);
      stats['Stress'] = percent(v.stress);
      stats['Damage received'] = count(Math.round(t.taken));
      if (g.profile.panel) stats['Guard saved'] = count(Math.round(t.deflected)) + ' HP';
      if (g.profile.role === 'warden') {
        stats['Runs / recoveries'] = t.charges + ' / ' + t.recoveries;
        stats['Momentum hits'] = count(t.shocks);
      }
      if (g.profile.role === 'outrider') stats['Moving shots'] = count(t.harrying);
      if (g.profile.role === 'team') stats['Paired shots'] = count(t.paired);
    }
    if (g.profile.role === 'block') {
      stats['Linked tags'] = count(g.stats.linked);
      stats['Broken links'] = count(g.stats.brokenLinks);
    }
    if (g.profile.panel) {
      stats['Guard periods'] = count(g.stats.guarded);
      stats['Outside cover'] = count(g.stats.exposed);
    }
    if (g.profile.drill === 'follow') stats['Followed banner'] = count(g.stats.followed);
    if (f.isRouting || f.movement.withdrawn) stats['Reached exit'] = count(f.movement.withdrawn);
    if (g.rally && (g.rally.phase !== 'none' || g.rally.breaks > 0)) {
      stats['Rally state'] =
        g.rally.phase === 'retreating'
          ? 'Falling back to rally'
          : g.rally.phase === 'recovering'
            ? 'Recovering'
            : g.rally.phase === 'reforming'
              ? 'Re-forming'
              : g.rally.phase === 'withdrawn'
                ? 'Permanently withdrew'
                : 'Rejoined (' + g.rally.rejoins + ')';
      if (g.rally.reason) stats[g.rally.phase === 'withdrawn' ? 'Withdrawal' : 'Last break'] = g.rally.reason;
      if (g.rally.rejoinedAt > 0) stats['Last return'] = clock(g.rally.rejoinedAt);
    }
    if (g.preceding >= 0) stats['In queue behind'] = w.formations[g.preceding].name;
    const list = node('stats');
    list.replaceChildren();
    for (const [label, value] of Object.entries(stats)) {
      const entry = document.createElement('div'),
        title = document.createElement('dt'),
        v = document.createElement('dd');
      title.textContent = label;
      v.textContent = value;
      entry.append(title, v);
      list.appendChild(entry);
    }
    say(
      'contact',
      c
        ? (c.seen ? 'Observed' : 'Last known') +
            ' · ' +
            w.formations[c.group].name +
            ' at ' +
            Math.round(c.x) +
            ', ' +
            Math.round(c.z) +
            ' · ' +
            seconds(w.tick - c.tick) +
            ' ago'
        : 'No current contact recorded.',
    );
    const dispatch = g.release;
    const detail = [
      g.field ? g.field.order.reason + '.' : '',
      dispatch
        ? 'Released at ' +
          seconds(dispatch.tick) +
          ' · ' +
          (dispatch.cause === 'scheduled'
            ? 'scheduled relief.'
            : dispatch.cause === 'report'
              ? 'report from ' +
                w.formations[dispatch.source].name +
                ', seen at ' +
                seconds(dispatch.observed) +
                ', received at ' +
                seconds(dispatch.received) +
                '.'
              : 'relief for ' + w.formations[dispatch.source].name + '.')
        : '',
      g.preceding >= 0 ? 'Waiting for ' + w.formations[g.preceding].name + ' to clear the passage.' : '',
      assigned?.ward
        ? (g.released ? 'Assigned to ' + wardNames[g.post] : 'In reserve') +
          ' · needs ' +
          townQuorum(f.initialCount) +
          ' together for ' +
          WARD_ENTRY_TICKS / 20 +
          's.' +
          (g.presence
            ? ' ' +
              wardNames[g.presence.ward] +
              ' · ' +
              (w.tick - g.presence.since >= WARD_ENTRY_TICKS
                ? 'established.'
                : seconds(w.tick - g.presence.since) + ' in place.')
            : '')
        : '',
      m.spec.supply ? SUPPLY_POSTS[g.post].name + ' · ' + g.reassignments + ' changes.' :
      m.spec.kind === 'plazas' ? 'Square ' + 'ABCD'[g.post] + ' · ' + g.reassignments + ' changes.' : '',
      state.paths.pending[f.index] >= 0
        ? 'Route queued for ' + seconds(w.tick - state.paths.pending[f.index]) + '.'
        : '',
      g.crowded && f.aliveCount
        ? 'At the last check, ' +
          count(g.crowded) +
          ' had opposing players on all sides. Only members reaching the exit count as withdrawn.'
        : g.stuck && f.aliveCount
          ? 'Rechecking a blocked path.'
          : '',
      g.profile.rider ? (g.riding ? 'Mounted.' : 'Continuing on foot.') : '',
      g.crews.length
        ? g.crews.filter((a) => a.active >= 2).length +
          ' / ' +
          g.crews.length +
          ' platforms staffed. ' +
          g.crews.filter((a) => a.ready >= 20 && a.availableAt <= w.tick).length +
          ' ready. ' +
          g.crews.filter((c) => c.passenger >= 0).length +
          ' aboard. ' +
          g.crews.filter((c) => c.stopped).length +
          ' parked.'
        : '',
      g.stats.donated || g.stats.received
        ? 'Tokens sent ' + g.stats.donated + ' · received ' + g.stats.received + '.'
        : '',
      g.released ? '' : 'Waiting for the general.',
    ].filter(Boolean);
    say('extra', detail.join(' '));
    node('extra').hidden = !detail.length;
    say(
      'lock',
      pending.length
        ? 'Next order · ' + pending[0].order + ' at tick ' + pending[0].tick
        : g.lock
          ? 'Manual control in effect.'
          : 'Under local control.',
    );
    const review = w.tick < this.driver.history.last;
    const canPlan = supportsReinforcement(m.spec);
    node('help').hidden = !canPlan;
    if (canPlan) {
      const lastPlan = state.reinforcements?.slice().reverse().find(r => r.unit === f.index);
      const report = lastPlan ? describeCall(w, f.armyId, lastPlan) + ' ' : '';
      say('help', report + 'On losses sends this group when a defender at the chosen post loses 20%. Hand back to cancel.');
    }
    this.dialog.querySelectorAll<HTMLButtonElement>('[data-order]').forEach((b) => {
      if (isReinforcement(b.dataset.order)) b.hidden = !canPlan;
      if (b.dataset.order!.startsWith('cross-')) b.hidden = !m.spec.traffic;
      if (b.dataset.order!.startsWith('supply-')) b.hidden = !m.spec.supply;
      if (b.dataset.order!.startsWith('plaza-')) {
        const ward = m.spec.kind === 'occupation',
          code = b.dataset.order!.at(-1)!;
        b.hidden = !ward && m.spec.kind !== 'plazas';
        b.textContent = ward ? wardNames['abcd'.indexOf(code)] : 'Square ' + code.toUpperCase();
      }
      const reason = this.continuity.reasonUnavailable(w, f.id, b.dataset.order as Directive, this.driver.history.last, lead);
      b.disabled = Boolean(reason);
      b.title = reason ?? (review ? 'Branch here and save the previous timeline' : '');
    });
  }
  private fillGroup() {
    const f = this.setup.formations[this.selected];
    const g = this.sim.mission!.current.groups[this.selected];
    pick('group').value = String(this.selected);
    pick('drill').value = g.profile.drill;
    visible('armor', !!g.field);
    pick('armor').value = f.protection ?? 'standard';
    pick('duty').value = f.duty ?? 'line';
    pick('rider').value = f.rider ?? 'warden';
    visible('rider', f.unitType === 'cavalry');
    input('crews').value = String(f.platforms ?? 0);
    input('crews').max = String(Math.min(16, Math.floor(f.count / 4)));
    visible('crews', !['cavalry', 'siege_onager'].includes(f.unitType) && f.count >= 4);
    this.drillInfo();
  }
  private drillInfo() {
    say(
      'drill-note',
      (this.setup.mission?.engine ? fieldDrills : drills)[pick('drill').value as Drill] +
        ' Reserve and relief groups wait for release. Platforms use four members each.',
    );
  }
  private configure() {
    const m = this.setup.mission!;
    pick('goal').value = m.kind;
    pick('scoring').value = m.scoring ?? 'continuous';
    pick('engine').value = m.engine ?? 'fixture';
    pick('gen-0').value = m.generals?.[0] ?? 'legacy';
    pick('gen-1').value = m.generals?.[1] ?? 'legacy';
    input('seed').value = String(this.setup.seed);
    input('limit').value = String(m.seconds);
    for (const key of ['sustain', 'stock', 'x', 'z', 'radius'] as const) input(key).value = String(m[key]);
    visible('opening', !!this.sim.terrain.enclosure);
    pick('opening').value = m.opening;
    const current = presetId(this.setup);
    node<HTMLDetailsElement>('variants').open = !!current && (current === 'bellstone' || current === 'relay');
    pick('preset').value = current ?? 'bellstone';
    this.setupDescription();
    this.loadOptions(true);
  }
  private resetScoring(changedGoal: boolean) {
    const kind = pick('goal').value as Mission['kind'];
    if (this.setup.mission?.kind === 'deathmatch' && kind !== 'deathmatch' &&
        input('limit').value === '1800' && input('sustain').value === '1') input('limit').value = '360';
    if (changedGoal)
      pick('scoring').value = canAccumulate(kind) && pick('engine').value === 'command-v1' ? 'cumulative' : 'continuous';
    const limit = input('limit').valueAsNumber || 360;
    input('sustain').value = String(pick('scoring').value === 'cumulative'
      ? this.setup.mission?.supply && kind === 'control' ? Math.min(460, 4 * limit) : controlTarget(kind, limit)
      : Math.min(limit, kind === 'occupation' ? 60 : 20));
    this.setupDescription();
  }
  private setupDescription() {
    const kind = pick('goal').value as Mission['kind'];
    const standing = kind === 'deathmatch';
    visible('limit', !standing);
    const convoy = kind === 'control' && !!this.setup.mission?.convoyMission;
    visible('sustain', !convoy && !standing && kind !== 'passage' && kind !== 'withdraw');
    const town = kind === 'occupation',
      multi = kind === 'plazas';
    const supply = kind === 'control' && this.setup.mission?.supply;
    if (supply || convoy) {
      pick('scoring').value = 'cumulative';
      pick('engine').value = 'command-v1';
    }
    const exit = kind === 'withdraw';
    visible('x', !convoy && !supply && !standing && !multi && !town && !exit);
    visible('z', !convoy && !supply && !standing && !multi && !town && !exit);
    visible('radius', !convoy && !supply && !standing && !town && !exit);
    const supportsPoints = canAccumulate(kind) && pick('engine').value === 'command-v1';
    const scoring = supportsPoints && pick('scoring').value === 'cumulative' ? 'cumulative' : undefined;
    visible('scoring', supportsPoints && !supply && !convoy);
    input('sustain').max = scoring && (multi || supply) ? '7200' : '1800';
    say('hold-label', scoring ? 'Points to win' : town ? 'Hold three wards · s' : 'Continuous lead · s');
    if (town || standing) pick('engine').value = 'command-v1';
    pick('engine').disabled = convoy || !!supply || town || standing;
    this.generalControls();
    input('radius').max = multi ? '24' : '110';
    if (multi && input('radius').valueAsNumber > 24) input('radius').value = '20';
    for (const o of pick('goal').options)
      if (o.value === 'plazas' || o.value === 'occupation') o.disabled = !this.setup.mission!.district;
    say(
      'setup-rule',
      explain(
        { ...this.setup.mission!, kind, scoring, supply: supply || undefined, sustain: input('sustain').valueAsNumber || 1 },
        this.setup.armies.map((a) => a.name),
      ),
    );
  }
  private loadOptions(read: boolean) {
    const card = pick('preset').value as MissionId;
    const extra = sizes[card];
    const opt = read ? presetOptions(this.setup) : {};
    const variants = comparisons.filter(([c]) => c === card);
    options(
      'size',
      card === 'district'
        ? {
            standard: '2,000 + 60 vehicles',
            village: 'Village · 112 + 3',
            large: '4,000 · same area',
            expanded: '4,000 · twice the blocks',
          }
        : card === 'gate'
          ? {
              standard: 'Fortress · 4,500',
              large: 'Fortress · 9,000',
              bridge: 'River · 4,500',
              'bridge-large': 'River · 9,000',
            }
          : card === 'ridge'
            ? {
                standard: 'Ridge · 5,000',
                large: 'Ridge · 10,000',
                outriders: 'Outriders · 5,000',
                'outriders-large': 'Outriders · 10,000',
              }
            : extra
              ? { standard: 'Standard', large: extra }
              : { standard: 'Standard' },
    );
    for (const [, key, label] of variants) {
      const option = document.createElement('option');
      option.value = key;
      option.textContent = label;
      pick('size').appendChild(option);
    }
    const overlay = opt.bridge ? 'bridge' : opt.outriders ? 'outriders' : '';
    pick('size').value =
      (read ? comparisonId(this.setup) : undefined) ??
      opt.district ??
      (overlay ? overlay + (opt.large ? '-large' : '') : extra && opt.large ? 'large' : 'standard');
    pick('opponent').value = opt.opponent ?? 'mounted';
    const town = card === 'bellstone';
    options(
      'count',
      Object.fromEntries(
        (town ? townSizes : ladderSizes).map((n) => [n, count(n) + (town ? ' riders' : '')]),
      ),
    );
    pick('count').value = String(town ? (opt.townRiders ?? 1000) : (opt.opponents ?? 250));
    if (!pick('count').value) pick('count').value = town ? '1000' : '250';
    visible('size', !!extra || variants.length > 0);
    visible('opponent', card === 'relay');
    this.scenarioInfo();
  }
  private fresh() {
    const card = pick('preset').value as MissionId,
      key = pick('size').value;
    const scenario = hasComparison(card, key)
      ? createComparison(card, key)
      : createMission(card, {
          matched: pick('engine').value === 'command-v1',
          large: pick('size').value.endsWith('large'),
          bridge: pick('size').value.startsWith('bridge'),
          outriders: pick('size').value.startsWith('outriders'),
          district:
            pick('size').value === 'village'
              ? 'village'
              : pick('size').value === 'expanded'
                ? 'expanded'
                : undefined,
          opponent: pick('opponent').value as Opponent,
          opponents: Number(pick('count').value),
          townRiders: Number(pick('count').value),
        });
    if (pick('engine').value === 'command-v1') {
      scenario.mission!.engine = 'command-v1';
      prepareContest(scenario.mission!);
    }
    const g0 = pick('gen-0').value as GeneralMode;
    const g1 = pick('gen-1').value as GeneralMode;
    setGenerals(scenario.mission!,g0,g1);
    return scenario;
  }
  private generalControls() {
    for (const id of ['gen-0', 'gen-1']) visible(id, pick('engine').value === 'command-v1');
  }
  private scenarioInfo() {
    this.generalControls();
    const id = pick('preset').value;
    visible('count', id === 'bellstone' || (id === 'relay' && pick('opponent').value !== 'peer'));
    const s = this.fresh();
    say(
      'overview-text',
      count(s.formations.reduce((n, f) => n + f.count, 0)) +
        ' people in ' +
        s.formations.length +
        ' groups. ' +
        (s.mission?.engine
          ? 'Command trial. ' +
            (id === 'bellstone'
              ? s.description
              : id === 'relay'
                ? 'Each modern member starts with 24 shots at full supply. No external support.'
                : 'Groups coordinate using local sightings and delayed reports.')
          : s.description),
    );
  }
  private edit(group: boolean) {
    if (this.locked) return;
    const s = structuredClone(this.setup),
      m = s.mission!;
    if (group) {
      const f = s.formations[this.selected];
      if (m.engine) {
        const value = pick('armor').value;
        if (value === 'light' || value === 'reinforced') f.protection = value;
        else delete f.protection;
      }
      f.drill = pick('drill').value as Drill;
      f.duty = pick('duty').value as Duty;
      if (f.unitType === 'cavalry') f.rider = pick('rider').value as Rider;
      const crews = input('crews').valueAsNumber;
      if (crews) f.platforms = crews;
      else delete f.platforms;
    } else {
      if (pick('engine').value === 'command-v1') m.engine = 'command-v1';
      else {
        delete m.engine;
        for (const f of s.formations) delete f.protection;
      }
      const g0 = pick('gen-0').value as GeneralMode;
      const g1 = pick('gen-1').value as GeneralMode;
      setGenerals(m,g0,g1);
      changeSetupGoal(s, pick('goal').value as Mission['kind']);
      if (m.engine && canAccumulate(m.kind) && pick('scoring').value === 'cumulative') m.scoring = 'cumulative';
      else if (m.engine && canAccumulate(m.kind) && m.scoring) m.scoring = 'continuous';
      else delete m.scoring;
      m.opening = pick('opening').value as Mission['opening'];
      m.seconds = input('limit').valueAsNumber;
      for (const key of ['sustain', 'stock', 'x', 'z', 'radius'] as const) m[key] = input(key).valueAsNumber;
      if (m.kind === 'passage' || m.kind === 'withdraw') m.sustain = Math.min(m.seconds, m.sustain);
      if (m.kind === 'deathmatch') {
        Object.assign(m, { engine: 'command-v1', x: 0, z: 0, radius: 36, seconds: 1800, sustain: 1 });
        if (m.requires) m.requires = m.requires.filter(k => k !== 'plazas');
      }
      if (m.convoyMission) {
        m.convoyMission.maxTicks = m.seconds * 20;
        m.sustain = Math.min(m.sustain, m.seconds);
        m.opening = 'contest';
        m.scoring = 'cumulative';
      }
      if (m.supply) Object.assign(m, { x: 0, z: 0, radius: 42 });
      if (m.kind === 'plazas') m.x = m.z = 0;
      if (m.kind === 'occupation') Object.assign(m, { engine: 'command-v1', x: 0, z: 0, radius: 60 });
      s.seed = input('seed').valueAsNumber;
    }
    const result = validateScenario(s);
    if (!result.ok || !result.value) {
      say('feedback', result.errors[0]);
      return;
    }
    this.hooks.edit(result.value);
    this.show(group ? 'groups' : 'overview');
    say('feedback', group ? 'Group updated.' : 'Setup updated.');
  }

  offerSetup(filename: string, text: string) {
    if (!this.dialog.open || this.section !== 'replay') this.open('replay');
    this.transfer.offer(filename, 'Setup and orders', text);
  }
  offerRecording(data: Recording) {
    if (!this.dialog.open || this.section !== 'replay') return;
    try {
      this.transfer.offer(
        'battlelab-movement-' + data.seed + '-' + data.end + '.html',
        'Movement recording',
        reviewHTML(reviewTemplate, data),
        'text/html;charset=utf-8',
      );
      say('feedback', 'Recording prepared. Open the HTML file offline.');
    } catch {
      say('feedback', 'Could not prepare the recording. Save JSON to keep the setup and orders.');
    }
  }
  acceptedSave() {
    this.recoveryStatus();
    if (this.dialog.open && this.section === 'replay')
      say('feedback', this.storage.error || 'Checkpoint saved.');
  }
  private recoveryStatus() {
    const last = this.storage.available;
    el('restore-mission').hidden = !last;
    if (last) this.hooks.continueFrom(last.scenario.name, last.snapshot.tick, () => this.restore());
    node('older').hidden = !this.storage.earlier;
    say('old-name', this.storage.earlier?.name ?? '');
    if (!this.dialog.open || this.section !== 'replay') return;
    const w = this.sim,
      s = w.mission!.current;
    say(
      'recovery',
      [
        this.storage.error,
        last
          ? last.scenario.name +
            ' · ' +
            seconds(last.snapshot.tick) +
            ' · ' +
            new Date(last.written).toLocaleString()
          : 'No stored game yet.',
      ]
        .join(' ')
        .trim(),
    );
    node<HTMLButtonElement>('resume').disabled = !last;
    node<HTMLButtonElement>('save').disabled =
      !this.continuity.describeCapabilities(w, this.driver.history.last).canCheckpoint.available;
    say(
      'tape',
      'Seed ' +
        w.scenario.seed +
        ' · ' +
        w.mission!.spec.orders.length +
        ' player orders · rules ' +
        rulesLabel(w.mission!.spec) +
        ' · policy ' +
        w.mission!.spec.policy,
    );
    const frame = this.driver.metrics;
    say(
      'device',
      this.driver.mode +
        ' · WebGL 2 · ' +
        count(w.agentCount) +
        ' people · ' +
        w.formations.length +
        ' groups · ' +
        count(s.groups.reduce((n, g) => n + g.crews.length, 0)) +
        ' platforms.',
    );
    say(
      'telemetry',
      'Latest step ' +
        (frame?.stepMs ?? 0).toFixed(1) +
        ' ms · worst group review delay ' +
        s.queue.peakDelay +
        ' · max route wait ' +
        s.paths.peakDelay +
        ' ticks · ' +
        (this.driver.history.bytes / 1048576).toFixed(1) +
        ' MiB rewind data.',
    );
  }
  private restore() {
    const saved = this.storage.available;
    if (!saved || !validCheckpoint(saved)) {
      say('feedback', 'Could not validate the local checkpoint.');
      return;
    }
    this.hooks.load(saved.scenario, saved.snapshot, saved.ui);
    this.dialog.close();
  }
  private prepareLink() {
    node('share-text').hidden = true;
    // Prepare asynchronously before the tap to keep WebKit clipboard access
    // within the user gesture. The full URL is always selectable as a fallback.
    const source = structuredClone(this.sim.scenario);
    this.prepared = missionLink(location.href, source).catch(() => '');
  }
  private async copy() {
    if (!this.prepared) this.prepareLink();
    const href = await this.prepared!;
    if (!href) {
      this.offerSetup('battlelab-replay.battlelab.json', serializeScenario(this.sim.scenario));
      say('feedback', 'Long setup. Use Copy text to take it with you.');
      return;
    }
    node('share-text').hidden = false;
    input('url').value = href;
    try {
      await navigator.clipboard.writeText(href);
      say('feedback', 'Link copied.');
    } catch {
      input('url').focus();
      input('url').select();
      say('feedback', 'Copy the selected link.');
    }
  }
  private report() {
    const w = this.sim;
    const data = {
      title: 'BattleLab V3 playtest',
      card: missionCard(w),
      setup: w.scenario,
      tick: w.tick,
      score: w.mission!.current.score,
      spectator: true,
      device: {
        width: innerWidth,
        height: innerHeight,
        pixels: devicePixelRatio,
        worker: this.driver.mode,
        isolation: crossOriginIsolated,
        quality: el<HTMLSelectElement>('quality').value,
        ...this.hooks.metrics(),
      },
      history: this.driver.history,
      summary: w.getArmySummaries(),
      groups: w.captureFormations(),
      decisions: w.mission!.current,
    };
    this.transfer.offer('battlelab-tick-' + w.tick + '.json', 'Report', JSON.stringify(data, null, 2));
    say('feedback', 'Report prepared.');
  }
}
