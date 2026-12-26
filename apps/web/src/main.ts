import { FieldDecision, FIELD_RECEIPT } from './livemap/fieldDecision.js';
import { decision, fieldScenario, readFieldGame, type DecisionId } from './livemap/fieldGames.js';
import { RIVER_RECEIPT, RiverOrders, convoyTally } from './livemap/convoy.js';
import { supplyReadout } from './livemap/supply.js';
import { sideReport } from './rallyReport.js';
import { SUPPLY_PHASES } from '@battlelab/scenario-schema';
import { FormationRoster } from './FormationRoster';
import { Sound } from './sound.js';
import { Library } from './library.js';
import './style.css';
import { Briefing } from './Briefing.js';
import { orderLabel } from './briefingData.js';
import { TakeCommandHud, type PlayControlMode } from './command/index.js';
import type { ContinuityUiState } from './continuity/index.js';
import { Driver } from './driver.js';
import { MissionPanel } from './MissionPanel.js';
import { readLaunch } from './missionLinks.js';
import { Spectator } from './Spectator.js';
import { gameMenu, Launcher } from './Launcher.js';
import { firstBoard, loadGame } from './battleSetup.js';
import {
  ARCHER_HOLD_RULES,
  ARCHER_ONCE_RULES,
  ARCHER_REPEAT_RULES,
  ASSUMPTION_METADATA,
  generalLabels,
  isNeonTeam,
  neonTeamLabels,
  isProfile,
  BATTLEFIELD_DIMENSIONS,
  DEFAULT_ASSUMPTIONS,
  FACTION_CATALOG,
  FORMATION_TEMPLATES,
  SCENARIO_PRESETS,
  TERRAIN_PRESET_LABELS,
  UNIT_CATALOG,
  UNIT_TYPE_IDS,
  countScenarioAgents,
  createMission,
  missionDefaults,
  missionVariant,
  getDefaultScenario,
  getPresetById,
  parseScenarioJson,
  validateScenario,
  MAX_JSON_BYTES,
  serializeScenario,
  type ArmyId,
  type BattlefieldSize,
  type FormationPlacement,
  type FormationShape,
  type ScenarioV1,
  type TacticalStance,
  type TerrainPreset,
  type UnitTypeId,
} from '@battlelab/scenario-schema';
import { BattleSimulation, controlPoints, FIXED_DT, LifecycleState, unpackFormationIdx, type SimSnapshot } from '@battlelab/simulation-core';
import { BattleAnalytics } from '@battlelab/analytics';
import { BattleRenderer, type CameraMode } from '@battlelab/renderer';
import { MinimapCanvas } from './MinimapCanvas.js';
import { TelemetryChart } from './TelemetryChart.js';

import { configureCast } from './CastPicker.js';

const STANCE_OPTIONS: Array<{ value: TacticalStance; label: string }> = [
  { value: 'advance', label: 'Advance' },
  { value: 'hold', label: 'Hold Ground' },
  { value: 'charge', label: 'All-Out Charge' },
  { value: 'flank_left', label: 'Flank Left' },
  { value: 'flank_right', label: 'Flank Right' },
  { value: 'skirmish', label: 'Skirmish' },
  { value: 'bombard', label: 'Bombard' },
];

const LIFECYCLE_LABELS: Record<LifecycleState, string> = {
  [LifecycleState.ALIVE]: 'ACTIVE',
  [LifecycleState.ROUTING]: 'ROUTING',
  [LifecycleState.DYING]: 'FALLING',
  [LifecycleState.DEAD]: 'DEFEATED',
  [LifecycleState.WITHDRAWN]: 'WITHDREW',
};

function el<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing required DOM element #${id}`);
  return node as T;
}

const primary = import.meta.env.MODE === 'candidate' || import.meta.env.VITE_V3_DEFAULT === '1';
class BattleLabApp {
  private setupOrigin: 'boot' | 'launcher' | 'external' = 'boot';
  private pendingFreshSetup = false;
  private readonly launcher = new Launcher((game, action, role, showMap) => {
    const origin = action === 'load' ? 'external' : 'launcher';
    this.loadScenario(game, true, undefined, undefined, role, origin);
    if (action === 'edit') {
      this.setEditMode(true);
      document.querySelector<HTMLButtonElement>('[data-tab="left-formations"]')!.click();
      if (el('left-drawer').classList.contains('collapsed')) el('toggle-left-btn').click();
      this.showToast('Edit formations here. Open Mission for rules or Generals for command styles.');
    } else if (action === 'go') {
      for (const side of ['left','right']) {
        el(side + '-drawer').classList.add('collapsed');
        el('toggle-' + side + '-btn').classList.remove('active');
      }
      this.setEditMode(false);
      this.setPlaying(true);
      if (role !== 'watch') this.command.open(true);
      else if (showMap) {
        const reserve = game.formations.find(
          (f) => f.duty === 'reserve' && (game.mission?.generals?.[f.armyId] === 'neural-v2' || isNeonTeam(game.mission?.generals?.[f.armyId])),
        );
        this.openLiveMap(game.mission?.convoyMission?.wagonGroupIds[2] ?? reserve?.id ?? game.formations.find((f) => f.duty === 'reserve')?.id ?? null);
      }
    }
  }, downloadTextFile);
  private showMapSides() {
    const pair = this.sim.scenario.mission?.generals;
    const rule = this.sim.scenario.mission?.commandRules;
    el('live-map-title').textContent =
      this.sim.convoy ? 'The Last Crossing' :
      this.sim.scenario.mission?.supply ? 'Supply Lines' :
      rule === ARCHER_ONCE_RULES ? 'One push' :
      rule === ARCHER_REPEAT_RULES ? 'Repeat push' :
      rule === ARCHER_HOLD_RULES ? 'Hold back' : 'Live map';
    const names = el('live-map-sides');
    names.hidden = !pair?.some((mode) => isProfile(mode) || isNeonTeam(mode) || mode === 'neural-v2');
    if (!names.hidden && pair) {
      names.textContent = pair.map((mode, side) =>
        (side === 0 ? '● ' : '◆ ') + (isProfile(mode) ? generalLabels[mode].name :
          isNeonTeam(mode) ? neonTeamLabels[mode] : mode === 'neural-v2' ? 'Trained pair' : this.sim.scenario.armies[side].name)
      ).join('   vs   ');
    }
  }

  private drawMap(mapOnly: boolean) {
    const cam = this.renderer.cameraController;
    this.minimap.render(
      this.sim, this.scenario, this.renderer.camera, this.selectedFormationIndex,
      cam.mode === 'follow' ? cam.followFormationIdx : null,
      this.command.controller.controlledSide,
    );
    if (mapOnly) {
      const points = this.sim.mission?.current.score.controlTicks;
      supplyReadout(this.sim, el('live-map-supply'));
      const supply = this.sim.mission?.current.score.supply;
      this.riverOrders.update();
      this.fieldDecision.update(this.sim);
      const tally = this.sim.convoy ? '' : supply && points
        ? ' · ' + SUPPLY_PHASES[supply.phase].name + ' ' + controlPoints(points).join('–') +
          ' · ' + supply.rate.map(r => r / 20).join(' / ') + ' pts/s'
        : points ? ' · Control ' + controlPoints(points).join('–') : '';
      el('live-map-readout').textContent = formatTime(this.sim.time) + tally + ' · ' +
        this.minimap.drawnPeople.toLocaleString() + (this.minimap.hq.side === null ? ' on map' : ' friendly on map');
      const orders = el('live-map-orders');
      const lens = this.minimap.hq.side;
      const status = lens === null ? this.panel.mapOrders(this.selectedFormationIndex) : '';
      orders.hidden = !status;
      if (orders.textContent !== status) orders.textContent = status;
    }
  }

  openFieldGame(key: DecisionId) {
    this.minimap.hq.guide(this.sim);
    this.fieldDecision.activate(key,this.sim);
    this.openLiveMap(decision(key).group,'0');
    // Clear the previous run's score and army view before enabling another choice.
    this.drawMap(true);
    el('live-map-dialog').scrollTop = 0;
    document.querySelector<HTMLButtonElement>('.speed-btn[data-speed="4"]')?.click();
  }

  openLiveMap(groupId: string | null, perspective?: string | null) {
    if (!this.sim.mission || this.minimap.liveMap.isExpanded) return;
    if (perspective === '0' || perspective === '1') this.minimap.hq.request(perspective === '0' ? 0 : 1);
    const scriptedGuard = this.sim.scenario.id === 'v4_convoy_live_1500' &&
      this.sim.mission.spec.orders.filter(o=>o.tick===41).length>=5;
    const chosen = groupId ?? (scriptedGuard
      ? this.sim.convoy?.config.rearGuardGroupIds[0]
      : this.sim.convoy?.config.wagonGroupIds[2]);
    const index = this.sim.formations.findIndex((f) => f.id === chosen);
    if (index !== -1) {
      this.selectedFormationIndex = index;
      this.panel.setSelection(index);
      this.syncFormationList();
      this.syncSelectedFormationInspector();
    }
    this.minimap.liveMap.toggleExpanded();
  }

  openSetup(archive = false) {
    if (this.isPlaying) this.setPlaying(false);
    const current = structuredClone(this.scenario);
    if (current.mission && this.sim.mission)
      current.mission.orders = structuredClone(this.sim.mission.spec.orders);
    const openMode = this.pendingFreshSetup
      ? 'fresh'
      : this.setupOrigin === 'launcher'
        ? 'customize'
        : 'preserve';
    if (openMode === 'fresh') this.pendingFreshSetup = false;
    this.launcher.open(archive, current, openMode);
  }
  private updateMenu() {
    const menu = el<HTMLSelectElement>('preset-select');
    if (primary || this.scenario.mission) return gameMenu(menu,this.scenario);
    // Preserve direct V2.1 preset access on the stable entry route.
    menu.replaceChildren(...SCENARIO_PRESETS.map(p=>new Option(
      p.name+' ('+countScenarioAgents(p).total.toLocaleString()+')',p.id)));
    if (!SCENARIO_PRESETS.some(p=>p.id===this.scenario.id)) menu.add(new Option(this.scenario.name,this.scenario.id));
    menu.add(new Option('New battle…','new'));
    menu.add(new Option('More…','more'));
    menu.value=this.scenario.id;
  }
  private readonly briefing = new Briefing((side, traits) => {
    if (this.isPlaying || this.driver.history.last) return;
    if (side === null) delete this.scenario.commanders;
    else {
      const commanders = (this.scenario.commanders ??= { version: 1, sides: [null, null] });
      commanders.sides[side] = traits;
    }
    this.rebuildSimulation(false);
  });
  private readonly library = new Library(
    () => [this.scenario, this.selectedFormationIndex],
    (scenario) => {
      this.scenario = scenario;
      this.rebuildSimulation(false);
    },
    downloadTextFile,
  );
  private scenario: ScenarioV1 = getDefaultScenario();
  private sim!: BattleSimulation;
  private accepted!: ScenarioV1;
  private readonly analytics = new BattleAnalytics(0.5);
  private readonly renderer: BattleRenderer;
  private readonly spectator: Spectator;
  private readonly command: TakeCommandHud;
  private readonly minimap: MinimapCanvas;
  private readonly chart: TelemetryChart;
  private readonly roster = new FormationRoster(el('live-formations-table'), (index) => {
    this.selectedFormationIndex = index;
    this.syncFormationList();
    this.syncSelectedFormationInspector();
    this.focusFormation(index);
    this.roster.render(this.sim, index);
  });

  private isPlaying = false;
  private speed = 1;
  private forceLocal = false;
  private readonly sound = new Sound();
  private readonly driver = new Driver(
    (frame, refresh) => {
      this.simMsSmoothed = frame.stepMs;
      if(frame.reachedDecision && this.isPlaying) this.setPlaying(false);
      this.analytics.truncateAfter(frame.stats.last * FIXED_DT);
      for (const sample of frame.samples) {
        if ((this.analytics.samples.at(-1)?.tick ?? -1) < sample.tick) this.analytics.samples.push(sample);
      }
      this.sound.update(this.sim, frame.events, this.renderer.cameraController);
      this.handleEvents(frame.events);
      this.briefing.history(this.sim);
      this.panel.tick(refresh);
      this.command.update(refresh);
      if (refresh) this.spectator.refresh();
      if (frame.orderAccepted !== undefined) this.panel.orderReceipt(frame.orderAccepted);
      if (frame.recording) {
        this.panel.offerRecording(frame.recording);
        delete frame.recording;
      }
      if (frame.saved) {
        void this.panel.storage.save(frame.saved).then(() => this.panel.acceptedSave());
        // The recovery store owns this data now. Release the frame reference.
        delete frame.saved;
      }
      if (refresh) {
        this.syncPlayback();
        this.updateLiveHud(true);
      }
    },
    () => {
      this.forceLocal = true;
      this.rebuildSimulation(false);
      this.showToast(
        this.sim.mission
          ? 'Worker unavailable. Restarted locally. Check Mission → Save for recovery.'
          : 'Worker unavailable. Restarted in local mode.',
      );
    },
    (notice) => {
      if (notice.type === 'receipt' && notice.id === FIELD_RECEIPT) {
        this.fieldDecision.acknowledge(notice.error);
        return;
      }
      if (notice.type === 'receipt' && notice.id === RIVER_RECEIPT) {
        this.riverOrders.acknowledge(!notice.error);
        return;
      }
      this.command.notify(notice);
      if (notice.type === 'branch') {
        this.panel.archive(notice.branch);
        this.showToast('Branched at tick ' + notice.branch.divergenceTick + '. Earlier run kept in Mission → Save.');
      }
    },
  );
  private readonly panel = new MissionPanel(this.driver, {
    select: (i) => {
      this.selectedFormationIndex = i;
      this.syncFormationList();
      this.syncSelectedFormationInspector();
    },
    focus: (i) => this.focusFormation(i),
    seek: (tick) => this.reviewTick(tick),
    samples: () => this.analytics.samples,
    load: (s, resume, ui) => this.loadScenario(s, true, resume, ui),
    controlledSide: () => this.command.controller.controlledSide,
    receipts: () => this.command.controller.receipts,
    continueFrom: (name, tick, restore) => this.launcher.continueFrom(name, tick, restore),
    setup: () => this.openSetup(),
    edit: (s) => {
      this.scenario = s;
      this.rebuildSimulation(false);
    },
    pause: () => this.setPlaying(false),
    play: () => this.togglePlay(),
    download: downloadTextFile,
    metrics: () => ({
      fps: this.fpsSmoothed,
      stepMs: this.simMsSmoothed,
      render: this.renderer.getRenderStats(),
    }),
  });
  private editMode = true;
  private graphicsLost = false;
  private selectedFormationIndex = 0;
  private readonly fieldDecision = new FieldDecision(
    this.driver, () => this.isPlaying, () => this.setPlaying(true),
    () => this.command.controller.controlledSide ?? this.minimap.hq.side,
    (key) => {
      this.loadScenario(fieldScenario(key),true);
      this.openFieldGame(key);
    },
    (id) => {
      const index = this.sim.formations.findIndex(f => f.id === id && f.armyId === 0);
      if (index >= 0) this.minimap.liveMap.selectAndFollow(this.sim, index);
    },
  );
  private readonly riverOrders = new RiverOrders(
    this.driver, () => this.sim, () => this.selectedFormationIndex, () => this.command.controller.controlledSide ?? this.minimap.hq.side,
  );
  private inspectedAgentId = -1;
  private victoryShown = false;

  // 3D drag editing state
  private dragAction: 'none' | 'move' | 'rotate' = 'none';
  private dragFormationIndex = -1;
  private dragOffsetX = 0;
  private dragOffsetZ = 0;

  // Measured performance tracking
  private readonly compact = matchMedia('(max-width: 950px), (max-height: 530px)');
  private lastMap = -Infinity;
  private lastTableTick = -1;
  private lastFrameTs = performance.now();
  private lastDrawTs = performance.now();
  private fpsSmoothed = 60;
  private frameMsSmoothed = 16.6;
  private simMsSmoothed = 0;
  private lowFpsTimer = 0;
  private autoShadowsTrimmed = false;
  private hudRefreshTimer = 0;
  private toastTimer = 0;

  constructor(start?: ScenarioV1, warning?: string) {
    const viewport = el<HTMLDivElement>('viewport');
    this.renderer = new BattleRenderer(viewport);
    this.command = new TakeCommandHud(this.driver, {
      pause: () => { if (this.isPlaying) this.setPlaying(false); },
      playing: () => this.isPlaying,
      focus: (index) => {
        this.selectedFormationIndex = index;
        this.syncFormationList();
        this.syncSelectedFormationInspector();
      },
      pick: (clientX,clientY) => {
        const hit = this.renderer.raycastTerrainOnly(clientX,clientY);
        if (!hit) return -1;
        this.sim.grid.rebuild(this.sim.kinematicsA, this.sim.identityPacked, this.sim.agentCount);
        const agent = this.sim.pickNearestAgent(hit.x,hit.z,6);
        return agent < 0 ? -1 : unpackFormationIdx(this.sim.identityPacked[agent]);
      },
      seek: (tick) => this.reviewTick(tick),
      rematch: (game, role) => {
        this.loadScenario(game, true, undefined, undefined, role, this.setupOrigin);
        this.setEditMode(false);
        this.command.open(true);
      },
      save: () => this.panel.open('replay'),
    }, this.renderer.renderer.domElement);
    this.spectator = new Spectator(this.renderer, this.driver, {
      choose: i=> this.panel.choose(i),
      camera: mode=>this.setCameraMode(mode),
      free: ()=>this.highlightCamera('free'),
    });
    const trails = el<HTMLSelectElement>('m-trails');
    trails.onchange = () => {
      const enabled = trails.value !== 'off';
      this.driver.setTrails(enabled);
      this.renderer.setFlightView(enabled, trails.value === 'selected' ? this.selectedFormationIndex : null);
    };
    const compact = this.compact;
    const hideDrawers = () => {
      if (!compact.matches) return;
      for (const side of ['left', 'right']) {
        el<HTMLElement>(side + '-drawer').classList.add('collapsed');
        el<HTMLElement>('toggle-' + side + '-btn').classList.remove('active');
      }
    };
    hideDrawers();
    compact.addEventListener('change', hideDrawers);
    for (const side of ['left', 'right']) {
      const other = side === 'left' ? 'right' : 'left';
      el<HTMLElement>('toggle-' + side + '-btn').addEventListener('click', () => {
        if (!compact.matches) return;
        el<HTMLElement>(other + '-drawer').classList.add('collapsed');
        el<HTMLElement>('toggle-' + other + '-btn').classList.remove('active');
      });
    }
    for (const id of ['hide-hud', 'restore-hud']) el(id).onclick = () => this.toggleHud();
    const suspend = () => {
      if (this.isPlaying || this.sim?.mission) this.setPlaying(false);
    };
    this.renderer.renderer.domElement.addEventListener('webglcontextlost', (event) => {
      event.preventDefault();
      this.graphicsLost = true;
      this.driver.continuity.suspendGraphics();
      suspend();
      this.command.update(true);
      this.panel.tick(true);
      this.showToast('Graphics interrupted. Playback paused.');
    });
    this.renderer.renderer.domElement.addEventListener('webglcontextrestored', () => {
      this.graphicsLost = false;
      this.driver.continuity.onGraphicsContextRestored();
      this.command.update(true);
      this.panel.tick(true);
      this.renderer.resize(innerWidth, innerHeight);
      this.showToast('Graphics restored. Resume when ready.');
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) suspend();
    });
    window.addEventListener('pagehide', suspend);
    const quality = el<HTMLSelectElement>('quality');
    quality.value = matchMedia('(max-width: 800px)').matches ? 'mobile' : 'balanced';
    const applyQuality = () => {
      this.lowFpsTimer = 0;
      this.autoShadowsTrimmed = false;
      this.renderer.setQuality(quality.value as 'mobile' | 'balanced' | 'cinematic');
      el<HTMLElement>('toggle-shadows-btn').classList.toggle('active', quality.value === 'cinematic');
    };
    quality.addEventListener('change', applyQuality);
    applyQuality();
    this.chart = new TelemetryChart(el<HTMLCanvasElement>('telemetry-chart'));
    const jump = (x: number, z: number) => {
      if (this.renderer.cameraController.locked) this.setCameraMode('free');
      this.renderer.cameraController.focusPoint(x, z, this.sim.terrain);
    };
    this.minimap = new MinimapCanvas(el<HTMLCanvasElement>('minimap-canvas'), {
      onSelectGroup: (index) => {
        this.selectedFormationIndex = index;
        this.panel.setSelection(index);
        this.syncFormationList();
        this.syncSelectedFormationInspector();
      },
      onJumpCamera: jump,
      onRecenter: () => jump(0, 0),
      onFollowGroup: (index) => {
        if (index === null || !this.sim.formations[index]?.aliveCount) return;
        this.selectedFormationIndex = index;
        this.setCameraMode('follow');
      },
      onInspect: (index) => {
        if (!this.sim.mission) return;
        this.panel.setSelection(index);
        this.panel.open('groups');
      },
      onToggleExpanded: (open) => {
        this.lastMap = -Infinity;
        if (open) this.showMapSides();
      },
    });

    this.populateStaticControls();
    this.bindUiEvents();
    this.bindViewportPointerEvents();
    this.bindKeyboardShortcuts();

    window.addEventListener('resize', () => {
      this.renderer.resize(window.innerWidth, window.innerHeight);
    });

    this.loadScenario(start ?? this.scenario, true, undefined, undefined, 'watch', 'boot');
    if (warning) this.showToast(warning);
    requestAnimationFrame((ts) => this.loop(ts));
  }

  private populateStaticControls(): void {
    // Faction selectors
    for (const selId of ['army0-faction-select', 'army1-faction-select']) {
      const sel = el<HTMLSelectElement>(selId);
      sel.innerHTML = '';
      for (const f of Object.values(FACTION_CATALOG)) {
        const opt = document.createElement('option');
        opt.value = f.id;
        opt.textContent = f.name;
        sel.appendChild(opt);
      }
    }

    // Unit archetypes
    const unitSel = el<HTMLSelectElement>('edit-form-unit');
    unitSel.innerHTML = '';
    const groups = new Map<string, HTMLOptGroupElement>();
    for (const ut of UNIT_TYPE_IDS) {
      const def = UNIT_CATALOG[ut];
      const opt = document.createElement('option');
      opt.value = def.id;
      opt.textContent = `${def.name} (${def.role})`;
      const era = def.visual.kit ? def.era : 'Classic units';
      let group = groups.get(era);
      if (!group) {
        group = document.createElement('optgroup');
        group.label = era;
        groups.set(era, group);
        unitSel.appendChild(group);
      }
      group.appendChild(opt);
    }

    // Formation shapes
    const shapeSel = el<HTMLSelectElement>('edit-form-shape');
    shapeSel.innerHTML = '';
    for (const tpl of Object.values(FORMATION_TEMPLATES)) {
      const opt = document.createElement('option');
      opt.value = tpl.id;
      opt.textContent = tpl.name;
      shapeSel.appendChild(opt);
    }

    // Tactical stances
    const stanceSel = el<HTMLSelectElement>('edit-form-stance');
    stanceSel.innerHTML = '';
    for (const st of STANCE_OPTIONS) {
      const opt = document.createElement('option');
      opt.value = st.value;
      opt.textContent = st.label;
      stanceSel.appendChild(opt);
    }

    // Terrain presets
    const terrSel = el<HTMLSelectElement>('terrain-preset-select');
    terrSel.innerHTML = '';
    for (const [key, info] of Object.entries(TERRAIN_PRESET_LABELS)) {
      const opt = document.createElement('option');
      opt.value = key;
      opt.textContent = info.name;
      terrSel.appendChild(opt);
    }

    // Scientific Assumptions controls
    const assumpList = el<HTMLDivElement>('assumptions-list');
    assumpList.innerHTML = '';
    for (const meta of ASSUMPTION_METADATA) {
      const card = document.createElement('div');
      card.className = 'assumption-card';
      const badgeLabel =
        meta.category === 'empirical'
          ? 'MODEL ASSUMPTION'
          : meta.category === 'historical_interpretation'
            ? 'HISTORICAL'
            : 'ABSTRACTION';
      card.innerHTML = `
        <div class="row-between">
          <span style="font-size:12px;font-weight:500">${meta.label}</span>
          <span class="epistemic-badge ${meta.category}">${badgeLabel}</span>
        </div>
        <div class="row-between mt-4">
          <input type="range" id="assump-${meta.key}" min="${meta.min}" max="${meta.max}" step="${meta.step}" value="${meta.defaultValue}" />
          <strong id="assump-val-${meta.key}" class="mono-num" style="min-width:42px;text-align:right">${meta.defaultValue.toFixed(1)}${meta.unit}</strong>
        </div>
        <p class="helper-tip mt-4">${meta.explanation}</p>
      `;
      assumpList.appendChild(card);

      const input = card.querySelector<HTMLInputElement>(`#assump-${meta.key}`)!;
      const valEl = card.querySelector<HTMLElement>(`#assump-val-${meta.key}`)!;
      input.addEventListener('input', () => {
        const v = Number(input.value);
        valEl.textContent = `${v.toFixed(1)}${meta.unit}`;
        this.scenario.assumptions[meta.key] = v;
      });
      input.addEventListener('change', () => {
        this.rebuildSimulation(false);
      });
    }
  }

  private bindUiEvents(): void {
    // Drawer tabs
    document.querySelectorAll<HTMLButtonElement>('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const drawer = btn.closest('.drawer');
        if (!drawer) return;
        const targetId = btn.dataset.tab!;
        drawer.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('active', b === btn));
        drawer.querySelectorAll('.tab-pane').forEach((p) => p.classList.toggle('active', p.id === targetId));
      });
    });

    // Preset switch
    el<HTMLSelectElement>('preset-select').addEventListener('change', (e) => {
      const id = (e.target as HTMLSelectElement).value;
      if (id === 'new' || id === 'more') {
        this.updateMenu();
        this.openSetup(id === 'more');
        return;
      }
      const preset = loadGame(id);
      if (preset) this.loadScenario(preset, true);
    });

    // Edit vs Observe workspace mode
    el<HTMLButtonElement>('mode-edit-btn').addEventListener('click', () => this.setEditMode(true));
    el<HTMLButtonElement>('mode-observe-btn').addEventListener('click', () => this.setEditMode(false));

    // Collapsible drawers & shadows & help
    el<HTMLButtonElement>('toggle-left-btn').addEventListener('click', (e) => {
      const drawer = el<HTMLElement>('left-drawer');
      const collapsed = drawer.classList.toggle('collapsed');
      (e.currentTarget as HTMLButtonElement).classList.toggle('active', !collapsed);
    });
    el<HTMLButtonElement>('toggle-right-btn').addEventListener('click', (e) => {
      const drawer = el<HTMLElement>('right-drawer');
      const collapsed = drawer.classList.toggle('collapsed');
      (e.currentTarget as HTMLButtonElement).classList.toggle('active', !collapsed);
    });
    el<HTMLButtonElement>('toggle-shadows-btn').addEventListener('click', (e) => {
      const btn = e.currentTarget as HTMLButtonElement;
      const next = !btn.classList.contains('active');
      btn.classList.toggle('active', next);
      this.renderer.setShadowsEnabled(next);
    });
    el<HTMLButtonElement>('help-btn').addEventListener('click', () => {
      el<HTMLElement>('help-modal').classList.remove('hidden');
    });
    el<HTMLButtonElement>('help-close-btn').addEventListener('click', () => {
      el<HTMLElement>('help-modal').classList.add('hidden');
    });
    el<HTMLElement>('help-modal').addEventListener('click', (e) => {
      if (e.target === e.currentTarget) el<HTMLElement>('help-modal').classList.add('hidden');
    });

    // Seed reroll
    el<HTMLButtonElement>('reroll-seed-btn').addEventListener('click', () => {
      this.scenario.seed = Math.floor(Math.random() * 9_000_000) + 100_000;
      this.rebuildSimulation(false);
      this.showToast(`Deterministic seed set to ${this.scenario.seed}`);
    });

    el<HTMLInputElement>('filter-units').oninput = () => this.syncFormationList();

    // Army editing controls
    for (const armyId of [0, 1] as ArmyId[]) {
      el<HTMLInputElement>(`army${armyId}-name-input`).addEventListener('change', (e) => {
        this.scenario.armies[armyId].name =
          (e.target as HTMLInputElement).value.trim() || `Army ${armyId + 1}`;
        this.rebuildSimulation(false);
      });
      el<HTMLInputElement>(`army${armyId}-color-input`).addEventListener('change', (e) => {
        this.scenario.armies[armyId].primaryColor = (e.target as HTMLInputElement).value;
        this.rebuildSimulation(false);
      });
      el<HTMLSelectElement>(`army${armyId}-faction-select`).addEventListener('change', (e) => {
        const fid = (e.target as HTMLSelectElement).value;
        const fac = FACTION_CATALOG[fid];
        if (!fac) return;
        this.scenario.armies[armyId].factionId = fid;
        this.scenario.armies[armyId].primaryColor = fac.primaryColor;
        this.scenario.armies[armyId].secondaryColor = fac.secondaryColor;
        this.rebuildSimulation(false);
      });
      el<HTMLButtonElement>(`add-form-${armyId}-btn`).addEventListener('click', () => {
        this.addFormation(armyId);
      });
    }

    // Pinned groups stay in the author's layout and retain their own orders.
    el<HTMLInputElement>('pin-formation').onchange = () => {
      const f = this.scenario.formations[this.selectedFormationIndex];
      if (el<HTMLInputElement>('pin-formation').checked) f.pinned = true;
      else delete f.pinned;
      this.rebuildSimulation(false);
    };
    // Selected Formation Inspector edits
    el<HTMLInputElement>('edit-form-name').addEventListener('change', (e) => {
      const f = this.scenario.formations[this.selectedFormationIndex];
      if (!f) return;
      f.name = (e.target as HTMLInputElement).value.trim() || f.name;
      this.rebuildSimulation(false);
    });
    el<HTMLSelectElement>('edit-form-unit').addEventListener('change', (e) => {
      const f = this.scenario.formations[this.selectedFormationIndex];
      if (!f) return;
      const ut = (e.target as HTMLSelectElement).value as UnitTypeId;
      f.unitType = ut;
      if (ut !== 'cavalry') delete f.rider;
      if (ut === 'cavalry' || ut === 'siege_onager') delete f.platforms;
      delete f.model;
      const def = UNIT_CATALOG[ut];
      f.shape = def.defaultShape;
      f.stance = def.defaultStance;
      if (ut === 'siege_onager') f.count = Math.min(40, f.count);
      this.rebuildSimulation(false);
    });
    for (const axis of ['x', 'z'] as const) {
      el<HTMLInputElement>('position-' + axis).onchange = (event) => {
        this.scenario.formations[this.selectedFormationIndex].pinned = true;
        this.scenario.formations[this.selectedFormationIndex][axis] = (
          event.target as HTMLInputElement
        ).valueAsNumber;
        this.rebuildSimulation(false);
      };
    }
    el<HTMLInputElement>('edit-form-count').addEventListener('input', (e) => {
      const v = Number((e.target as HTMLInputElement).value);
      el<HTMLElement>('edit-form-count-val').textContent = String(v);
    });
    el<HTMLInputElement>('edit-form-count').addEventListener('change', (e) => {
      const f = this.scenario.formations[this.selectedFormationIndex];
      if (!f) return;
      f.count = Number((e.target as HTMLInputElement).value);
      if (f.platforms && f.count < 4) delete f.platforms;
      if (f.platforms) f.platforms = Math.min(f.platforms, Math.floor(f.count / 4));
      this.rebuildSimulation(false);
    });
    el<HTMLSelectElement>('edit-form-shape').addEventListener('change', (e) => {
      const f = this.scenario.formations[this.selectedFormationIndex];
      if (!f) return;
      f.shape = (e.target as HTMLSelectElement).value as FormationShape;
      f.pinned = true;
      this.rebuildSimulation(false);
    });
    el<HTMLSelectElement>('edit-form-stance').addEventListener('change', (e) => {
      const f = this.scenario.formations[this.selectedFormationIndex];
      if (!f) return;
      f.stance = (e.target as HTMLSelectElement).value as TacticalStance;
      f.pinned = true;
      this.rebuildSimulation(false);
    });
    el<HTMLInputElement>('edit-form-facing').addEventListener('input', (e) => {
      const deg = Number((e.target as HTMLInputElement).value);
      el<HTMLElement>('edit-form-facing-val').textContent = `${deg}°`;
      const f = this.scenario.formations[this.selectedFormationIndex];
      if (!f) return;
      f.facing = (deg * Math.PI) / 180;
      f.pinned = true;
      const gizmo = this.renderer.effects.gizmos[this.selectedFormationIndex];
      if (gizmo) gizmo.group.rotation.y = f.facing;
    });
    el<HTMLInputElement>('edit-form-facing').addEventListener('change', () => {
      this.rebuildSimulation(false);
    });

    el<HTMLButtonElement>('dup-form-btn').addEventListener('click', () => this.duplicateSelectedFormation());
    el<HTMLButtonElement>('del-form-btn').addEventListener('click', () => this.removeSelectedFormation());

    // Terrain configuration controls
    const syncSliderText = (sliderId: string, outId: string): void => {
      el<HTMLInputElement>(sliderId).addEventListener('input', (e) => {
        el<HTMLElement>(outId).textContent = Number((e.target as HTMLInputElement).value).toFixed(2);
      });
    };
    syncSliderText('terrain-hill-slider', 'hill-val');
    syncSliderText('terrain-forest-slider', 'forest-val');
    syncSliderText('terrain-river-slider', 'river-val');
    syncSliderText('terrain-fort-slider', 'fort-val');

    el<HTMLSelectElement>('terrain-preset-select').addEventListener('change', (e) => {
      const preset = (e.target as HTMLSelectElement).value as TerrainPreset;
      this.fortressRoster(preset, true);
      // Set sensible preset defaults on sliders for quick exploration
      const defaults: Record<TerrainPreset, [number, number, number, number]> = {
        open_plains: [0.25, 0.12, 0.0, 0.0],
        rolling_hills: [0.65, 0.22, 0.0, 0.0],
        river_crossing: [0.4, 0.35, 0.65, 0.0],
        forested_valley: [0.55, 0.85, 0.0, 0.0],
        hilltop_fortress: [0.72, 0.18, 0.0, 1.0],
      };
      const [hill, forest, river, fort] = defaults[preset];
      el<HTMLInputElement>('terrain-hill-slider').value = String(hill);
      el<HTMLElement>('hill-val').textContent = hill.toFixed(2);
      el<HTMLInputElement>('terrain-forest-slider').value = String(forest);
      el<HTMLElement>('forest-val').textContent = forest.toFixed(2);
      el<HTMLInputElement>('terrain-river-slider').value = String(river);
      el<HTMLElement>('river-val').textContent = river.toFixed(2);
      el<HTMLInputElement>('terrain-fort-slider').value = String(fort);
      el<HTMLElement>('fort-val').textContent = fort.toFixed(2);
    });

    el<HTMLButtonElement>('random-terrain-seed-btn').addEventListener('click', () => {
      el<HTMLInputElement>('terrain-seed-input').value = String(Math.floor(Math.random() * 900_000) + 100);
    });

    el<HTMLSelectElement>('fortress-roster').onchange = () => this.fortressRoster('hilltop_fortress', false);
    el<HTMLSelectElement>('terrain-size-select').onchange = () => {
      const roster = el<HTMLSelectElement>('fortress-roster');
      if (roster.value === 'siege_10k' && el<HTMLSelectElement>('terrain-size-select').value !== 'large') {
        roster.value = 'hilltop_siege';
        this.fortressRoster('hilltop_fortress', false);
      }
    };
    el<HTMLButtonElement>('apply-terrain-btn').addEventListener('click', () => {
      const size = el<HTMLSelectElement>('terrain-size-select').value as BattlefieldSize;
      const dims = BATTLEFIELD_DIMENSIONS[size];
      const maxX = dims.width * 0.44;
      const maxZ = dims.depth * 0.44;
      const terrain = {
        preset: el<HTMLSelectElement>('terrain-preset-select').value as TerrainPreset,
        size,
        seed: Math.max(1, Number(el<HTMLInputElement>('terrain-seed-input').value) || 1),
        hillHeight: Number(el<HTMLInputElement>('terrain-hill-slider').value),
        forestDensity: Number(el<HTMLInputElement>('terrain-forest-slider').value),
        riverWidth: Number(el<HTMLInputElement>('terrain-river-slider').value),
        fortificationStrength: Number(el<HTMLInputElement>('terrain-fort-slider').value),
      };
      const roster = el<HTMLSelectElement>('fortress-roster').value;
      if (terrain.preset === 'hilltop_fortress' && roster !== 'keep') {
        const siege = getPresetById(roster)!;
        siege.terrain = terrain;
        siege.seed = this.scenario.seed;
        siege.assumptions = this.scenario.assumptions;
        if (this.scenario.commanders) siege.commanders = this.scenario.commanders;
        const next = this.scenario.mission ? missionVariant(siege) : siege;
        if (next.mission && this.scenario.mission?.engine) next.mission.engine = this.scenario.mission.engine;
        this.loadScenario(next, true);
        this.showToast('Siege force and garrison deployed');
        return;
      }
      const recenter =
        terrain.size !== this.scenario.terrain.size || terrain.preset !== this.scenario.terrain.preset;
      this.scenario.terrain = terrain;
      if (this.scenario.mission && recenter) {
        const { stock, orders } = this.scenario.mission;
        this.scenario.mission = { ...missionDefaults(this.scenario), stock, orders };
        this.scenario.mission.seconds = Math.max(
          this.scenario.mission.seconds,
          Math.ceil((orders.at(-1)?.tick ?? 0) / 20),
        );
      }
      // Clamp existing formations safely inside new battlefield bounds
      for (const f of this.scenario.formations) {
        f.x = Math.max(-maxX, Math.min(maxX, f.x));
        f.z = Math.max(-maxZ, Math.min(maxZ, f.z));
      }
      this.rebuildSimulation(true);
      this.showToast('Generated new procedural battlefield');
    });

    // Save / Load Scenario JSON
    el<HTMLInputElement>('scenario-name-input').addEventListener('change', (e) => {
      this.scenario.name = (e.target as HTMLInputElement).value.trim() || 'Custom Battle';
      this.rebuildSimulation(false);
    });
    el<HTMLButtonElement>('export-scenario-btn').addEventListener('click', () => {
      const json = serializeScenario(this.sim.mission ? this.sim.scenario : this.scenario);
      const slug =
        this.scenario.name
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '') || 'scenario';
      if (this.sim.mission) this.panel.offerSetup(`${slug}.battlelab.json`, json);
      else downloadTextFile(`${slug}.battlelab.json`, json, 'application/json');
      el<HTMLElement>('io-status').textContent = `Prepared ${slug}.battlelab.json`;
    });
    el<HTMLButtonElement>('import-scenario-btn').addEventListener('click', () => {
      el<HTMLInputElement>('import-file-input').click();
    });
    el<HTMLInputElement>('import-file-input').addEventListener('change', async (e) => {
      const input = e.target as HTMLInputElement;
      const file = input.files?.[0];
      if (!file) return;
      input.value = '';
      const status = el<HTMLElement>('io-status');
      if (file.size > MAX_JSON_BYTES) {
        this.showToast('Use a BattleLab file of at most 256 KiB.');
        status.textContent = 'Error: file exceeds 256 KiB';
        return;
      }
      let text: string;
      try {
        text = await file.text();
      } catch {
        this.showToast('Could not read that file.');
        status.textContent = 'Error: could not read file';
        return;
      }
      const res = parseScenarioJson(text);
      if (!res.ok || !res.value) {
        this.showToast(res.errors[0] ?? 'Invalid scenario');
        el<HTMLElement>('io-status').textContent = `Error: ${res.errors[0] ?? 'Invalid scenario'}`;
      } else {
        this.loadScenario(res.value, true);
        el<HTMLElement>('io-status').textContent = `Loaded "${res.value.name}" successfully`;
      }
      input.value = '';
    });

    // Assumptions reset & friendly fire
    el<HTMLButtonElement>('reset-assumptions-btn').addEventListener('click', () => {
      this.scenario.assumptions = { ...DEFAULT_ASSUMPTIONS };
      this.rebuildSimulation(false);
      this.syncAssumptionsUi();
      this.showToast('Reset simulation assumptions to defaults');
    });
    el<HTMLInputElement>('friendly-fire-check').addEventListener('change', (e) => {
      const checked = (e.target as HTMLInputElement).checked;
      this.scenario.assumptions.friendlyFire = checked;
      this.rebuildSimulation(false);
    });

    // Analytics export
    el<HTMLButtonElement>('export-csv-btn').addEventListener('click', () => {
      downloadTextFile(`${this.scenario.id}-telemetry.csv`, this.analytics.toCSV(), 'text/csv');
    });
    el<HTMLButtonElement>('export-json-btn').addEventListener('click', () => {
      downloadTextFile(
        `${this.scenario.id}-results.json`,
        this.analytics.toJSON(this.scenario, this.sim),
        'application/json',
      );
    });

    // Playback controls
    el<HTMLButtonElement>('live-map-play').addEventListener('click', () => this.togglePlay());
    el<HTMLButtonElement>('play-pause-btn').addEventListener('click', () => this.togglePlay());
    el<HTMLButtonElement>('step-btn').addEventListener('click', () => this.stepOnce());
    el<HTMLButtonElement>('reset-btn').addEventListener('click', () => this.rebuildSimulation(false));

    const mapSpeed = el<HTMLSelectElement>('live-map-speed');
    const rates = Array.from(document.querySelectorAll<HTMLButtonElement>('.speed-btn'));
    mapSpeed.onchange = () => rates.find((b) => b.dataset.speed === mapSpeed.value)?.click();
    rates.forEach((btn) => {
      mapSpeed.add(new Option(btn.textContent!, btn.dataset.speed, false, Number(btn.dataset.speed) === this.speed));
      btn.addEventListener('click', () => {
        mapSpeed.value = btn.dataset.speed!;
        this.speed = Number(btn.dataset.speed) || 1;
        if (this.isPlaying) this.driver.action({ type: 'play', speed: this.speed, stopBefore: this.fieldDecision.stop(this.sim) });
        document.querySelectorAll('.speed-btn').forEach((b) => b.classList.toggle('active', b === btn));
      });
    });

    // Rewind timeline scrubber
    el<HTMLInputElement>('rewind-slider').addEventListener('input', (e) => {
      this.reviewTick(Number((e.target as HTMLInputElement).value));
    });

    // Camera mode switches
    document.querySelectorAll<HTMLButtonElement>('.cam-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.cam as CameraMode;
        this.setCameraMode(mode);
      });
    });

    // Inspector & Victory modal
    el<HTMLButtonElement>('insp-close-btn').addEventListener('click', () => {
      this.inspectedAgentId = -1;
      el<HTMLElement>('agent-inspector').classList.add('hidden');
    });
    el<HTMLButtonElement>('victory-replay-btn').addEventListener('click', () => {
      el<HTMLElement>('victory-banner').classList.add('hidden');
      this.togglePlay();
    });
    el<HTMLButtonElement>('victory-dismiss-btn').addEventListener('click', () => {
      el<HTMLElement>('victory-banner').classList.add('hidden');
    });
    el<HTMLButtonElement>('victory-review-btn').onclick = () => {
      if (!this.sim.mission) return;
      el('victory-banner').classList.add('hidden');
      this.panel.reviewTimeline();
    };
  }

  private bindViewportPointerEvents(): void {
    const dom = this.renderer.renderer.domElement;

    dom.addEventListener('mousedown', (e) => {
      if (e.button !== 0 || this.command.active) return;
      const pick = this.renderer.pickScene(
        e.clientX,
        e.clientY,
        this.editMode && !this.isPlaying && !this.driver.history.last,
      );

      if (pick.kind === 'gizmo_rotate' && pick.formationIndex >= 0) {
        this.selectedFormationIndex = pick.formationIndex;
        this.dragAction = 'rotate';
        this.dragFormationIndex = pick.formationIndex;
        this.syncSelectedFormationInspector();
        this.renderer.effects.setGizmosVisible(true, this.selectedFormationIndex);
        return;
      }

      if (pick.kind === 'gizmo_move' && pick.formationIndex >= 0) {
        this.selectedFormationIndex = pick.formationIndex;
        this.dragAction = 'move';
        this.dragFormationIndex = pick.formationIndex;
        const form = this.sim.deployment.formations[pick.formationIndex];
        this.dragOffsetX = form.x - pick.worldX;
        this.dragOffsetZ = form.z - pick.worldZ;
        this.syncSelectedFormationInspector();
        this.syncFormationList();
        this.renderer.effects.setGizmosVisible(true, this.selectedFormationIndex);
        return;
      }

      if (pick.kind === 'terrain' && (!this.editMode || this.isPlaying || this.driver.history.last > 0)) {
        // Click individual soldier on battlefield to inspect
        this.sim.grid.rebuild(this.sim.kinematicsA, this.sim.identityPacked, this.sim.agentCount);
        const hitAgent = this.sim.pickNearestAgent(pick.worldX, pick.worldZ, 5.5);
        this.inspectedAgentId = hitAgent;
        if (hitAgent >= 0) {
          this.updateAgentInspector();
          el<HTMLElement>('agent-inspector').classList.remove('hidden');
        } else {
          el<HTMLElement>('agent-inspector').classList.add('hidden');
        }
      }
    });

    window.addEventListener('mousemove', (e) => {
      if (this.dragAction === 'none' || this.dragFormationIndex < 0) return;
      const hit = this.renderer.raycastTerrainOnly(e.clientX, e.clientY);
      if (!hit) return;
      const form = this.scenario.formations[this.dragFormationIndex];
      const runtimeForm = this.sim.formations[this.dragFormationIndex];
      const gizmo = this.renderer.effects.gizmos[this.dragFormationIndex];
      if (!form || !runtimeForm || !gizmo) return;

      if (!form.pinned) {
        const actual = this.sim.deployment.formations[this.dragFormationIndex];
        form.x = actual.x;
        form.z = actual.z;
        form.pinned = true;
      }
      if (this.dragAction === 'move') {
        const maxX = this.sim.terrain.halfW - 14;
        const maxZ = this.sim.terrain.halfD - 14;
        form.x = Math.max(-maxX, Math.min(maxX, hit.x + this.dragOffsetX));
        form.z = Math.max(-maxZ, Math.min(maxZ, hit.z + this.dragOffsetZ));
        runtimeForm.anchorX = form.x;
        runtimeForm.anchorZ = form.z;
        gizmo.group.position.set(form.x, this.sim.terrain.getHeight(form.x, form.z) + 0.35, form.z);
      } else if (this.dragAction === 'rotate') {
        const dx = hit.x - form.x;
        const dz = hit.z - form.z;
        if (dx * dx + dz * dz > 1) {
          form.facing = Math.atan2(dx, dz);
          runtimeForm.facing = form.facing;
          gizmo.group.rotation.y = form.facing;
          const deg = Math.round(((((form.facing * 180) / Math.PI) % 360) + 360) % 360);
          el<HTMLInputElement>('edit-form-facing').value = String(deg);
          el<HTMLElement>('edit-form-facing-val').textContent = `${deg}°`;
        }
      }
    });

    window.addEventListener('mouseup', () => {
      if (this.dragAction !== 'none') {
        this.dragAction = 'none';
        this.dragFormationIndex = -1;
        this.rebuildSimulation(false);
      }
    });
  }

  private toggleHud(): void {
    const clean = document.body.classList.toggle('clean');
    this.renderer.effects.setGizmosVisible(
      !clean && this.editMode && !this.isPlaying,
      this.selectedFormationIndex,
    );
    this.renderer.setBannersVisible(!clean);
  }

  private bindKeyboardShortcuts(): void {
    window.addEventListener('keydown', (e) => {
      if (this.panel.openNow || this.launcher.openNow || this.minimap.liveMap.isExpanded) return;
      if ((e.target as HTMLElement)?.closest?.('#take-command-hud')) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')
      ) {
        return;
      }
      if (e.code === 'Space' && target?.tagName === 'BUTTON') return;
      if (e.code === 'Space') {
        e.preventDefault();
        this.togglePlay();
      } else if (e.code === 'KeyR') {
        this.rebuildSimulation(false);
      } else if (e.code === 'Period') {
        this.stepOnce();
      } else if (e.code === 'Digit1') {
        this.setCameraMode('free');
      } else if (e.code === 'Digit2') {
        this.setCameraMode('ground');
      } else if (e.code === 'Digit3') {
        this.setCameraMode('topdown');
      } else if (e.code === 'KeyH' || (e.code === 'Escape' && document.body.classList.contains('clean'))) {
        this.toggleHud();
      } else if (e.code === 'Digit5') {
        this.setCameraMode('orbit');
      } else if (e.code === 'Digit4') {
        this.setCameraMode('follow');
      }
    });
  }

  private loadScenario(
    scenario: ScenarioV1,
    resetCamera: boolean,
    resume?: SimSnapshot,
    ui?: ContinuityUiState,
    role: PlayControlMode = 'watch',
    origin: 'boot' | 'launcher' | 'external' = 'external',
  ): void {
    this.setupOrigin = origin;
    if (origin === 'external') this.pendingFreshSetup = true;
    else if (origin === 'launcher') this.pendingFreshSetup = false;
    this.briefing.reset();
    this.scenario = structuredClone(scenario);
    el<HTMLInputElement>('filter-units').value = '';
    this.selectedFormationIndex = Math.max(0, scenario.formations.findIndex((f) => f.id === ui?.selectedGroupId));
    this.inspectedAgentId = -1;
    el<HTMLElement>('agent-inspector').classList.add('hidden');
    this.rebuildSimulation(resetCamera, resume, ui, role);
    this.syncTerrainControls();
    this.syncAssumptionsUi();
    this.renderHistoricalDossier();
  }

  private rebuildSimulation(resetCamera: boolean, resume?: SimSnapshot, ui?: ContinuityUiState, role = this.command.controller.playMode): void {
    const result = validateScenario(this.scenario);
    if (!result.ok || !result.value) {
      this.scenario = structuredClone(this.accepted);
      this.briefing.update(this.scenario, this.sim);
      this.selectedFormationIndex = Math.min(
        this.scenario.formations.length - 1,
        this.selectedFormationIndex,
      );
      this.syncHeaderAndScenarioForms();
      this.syncFormationList();
      this.syncSelectedFormationInspector();
      this.syncTerrainControls();
      this.syncAssumptionsUi();
      this.showToast(result.errors[0]);
      return;
    }
    this.scenario = result.value;
    this.accepted = structuredClone(this.scenario);
    this.updateMenu();
    this.dragAction = 'none';
    this.isPlaying = false;
    this.inspectedAgentId = -1;
    el('agent-inspector').classList.add('hidden');
    this.sound.play(false);
    this.victoryShown = false;
    el<HTMLElement>('victory-banner').classList.add('hidden');

    if (this.selectedFormationIndex >= this.scenario.formations.length) {
      this.selectedFormationIndex = Math.max(0, this.scenario.formations.length - 1);
    }

    this.fieldDecision.reset();
    this.sim = new BattleSimulation(this.scenario, false);
    if (resume) this.sim.resumeMission(resume);
    this.panel.reset(this.scenario, this.sim, this.selectedFormationIndex);
    this.briefing.update(this.scenario, this.sim);
    this.analytics.reset();
    this.analytics.record(this.sim, true);

    configureCast(this.sim, this.renderer);
    el<HTMLSelectElement>('m-trails').value = 'off';
    this.renderer.setFlightView(false);
    this.spectator.reset(this.sim,this.selectedFormationIndex);
    this.renderer.loadSimulation(this.sim, this.scenario, resetCamera);
    if (resetCamera) this.setCameraMode('free');
    this.renderer.effects.setGizmosVisible(
      this.editMode && !document.body.classList.contains('clean'),
      this.selectedFormationIndex,
    );
    this.lastMap = -Infinity;
    this.minimap.bakeTerrain(this.sim);
    this.driver.reset(this.sim, this.forceLocal, resume);
    this.command.reset(this.sim, this.selectedFormationIndex, role, ui);
    if (resume) this.setEditMode(false);
    else if (matchMedia('(max-width: 950px)').matches) this.setEditMode(true);
    this.syncPlayback();

    this.syncHeaderAndScenarioForms();
    this.syncFormationList();
    this.syncSelectedFormationInspector();
    this.updateLiveHud(true);
  }

  private setEditMode(enabled: boolean): void {
    if (enabled && (this.isPlaying || this.driver.history.last)) {
      this.showToast('Reset the battle to edit the starting conditions');
      return;
    }
    this.editMode = enabled;
    el<HTMLButtonElement>('mode-edit-btn').classList.toggle('active', enabled);
    el<HTMLButtonElement>('mode-observe-btn').classList.toggle('active', !enabled);
    this.renderer.effects.setGizmosVisible(enabled && !this.isPlaying, this.selectedFormationIndex);
  }

  private lockSetup(locked: boolean): void {
    this.briefing.lock(locked);
    this.panel.lock(locked);
    document
      .querySelectorAll<HTMLInputElement>(
        '#reroll-seed-btn, #mode-edit-btn, #scenario-name-input, :is(#left-formations, #left-terrain, #right-assumptions) :is(input, select, button)',
      )
      .forEach((node) => (node.disabled = locked));
    if (locked && this.editMode) this.setEditMode(false);
    el<HTMLElement>('setup-lock').classList.toggle('hidden', !locked);
  }

  private setPlaying(playing: boolean): void {
    if (playing && this.graphicsLost) {
      this.showToast('Waiting for graphics to recover.');
      return;
    }
    if (playing) this.briefing.flush();
    this.isPlaying = playing;
    this.sound.play(playing);
    this.driver.action(playing ? { type: 'play', speed: this.speed, stopBefore: this.fieldDecision.stop(this.sim) } : { type: 'pause' });
    this.syncPlayback();
  }

  private syncPlayback(): void {
    const playing = this.isPlaying;
    this.lockSetup(playing || !!this.driver.history.last || !!this.sim.tick);
    const btn = el<HTMLButtonElement>('play-pause-btn');
    const step = el<HTMLButtonElement>('step-btn');
    step.disabled = this.sim?.winnerArmyId >= 0;
    step.textContent = this.sim && this.sim.tick < this.driver.history.last ? 'Branch + step' : 'Step';
    el('live-map-play').textContent = playing ? 'Pause' : this.sim.winnerArmyId >= 0
      ? 'Replay' : this.sim.tick < this.driver.history.last ? 'Branch here' : this.sim.tick ? 'Resume' : 'Start';
    if (playing) {
      btn.textContent = '⏸ Pause';
      this.renderer.effects.setGizmosVisible(false, this.selectedFormationIndex);
    } else {
      btn.textContent =
        this.sim?.winnerArmyId >= 0
          ? '▶ Replay battle'
          : this.sim && this.sim.tick < this.driver.history.last
            ? '▶ Branch here'
            : this.sim && this.sim.tick > 0
              ? '▶ Resume'
              : '▶ Start Battle';
      this.renderer.effects.setGizmosVisible(
        this.editMode && this.sim?.tick === 0 && !document.body.classList.contains('clean'),
        this.selectedFormationIndex,
      );
    }
  }

  private togglePlay(): void {
    if (this.sim.winnerArmyId >= 0) {
      if (this.sim.mission) this.scenario = structuredClone(this.sim.scenario);
      this.rebuildSimulation(false);
      this.setPlaying(true);
      return;
    }
    this.setPlaying(!this.isPlaying);
  }

  private reviewTick(tick:number){
    this.isPlaying = false;
    this.victoryShown = false;
    el<HTMLElement>('victory-banner').classList.add('hidden');
    this.sound.play(false);
    this.renderer.effects.clearParticles();
    this.panel.clearObservedMotion();
    this.driver.action({ type: 'seek', tick });
  }

  private stepOnce(): void {
    if (this.graphicsLost) return;
    if (this.sim.winnerArmyId >= 0) return;
    this.briefing.flush();
    this.isPlaying = false;
    this.sound.play(false);
    this.lockSetup(true);
    this.driver.action({ type: 'step' });
  }

  private focusFormation(index: number) {
    const center = this.driver.motion.centers[index];
    this.renderer.cameraController.followFormationIdx = index;
    this.renderer.cameraController.focusPoint(center.x, center.z, this.sim.terrain);
  }

  private setCameraMode(mode: CameraMode): void {
    if (mode === 'follow' || mode === 'orbit') {
      this.renderer.cameraController.followFormationIdx = this.selectedFormationIndex;
    }
    this.renderer.setCameraMode(mode, this.sim);
    this.spectator.onMode(mode);
    this.highlightCamera(mode);
  }

  private highlightCamera(mode: CameraMode) {
    document.querySelectorAll<HTMLButtonElement>('.cam-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.cam === mode);
    });
  }

  private addFormation(armyId: ArmyId): void {
    const unitType: UnitTypeId =
      FACTION_CATALOG[this.scenario.armies[armyId].factionId].defaultUnit ??
      (armyId === 0 ? 'sword_cohort' : 'spear_phalanx');
    const def = UNIT_CATALOG[unitType];
    const zSign = armyId === 0 ? 1 : -1;
    const newForm: FormationPlacement = {
      id: `f_${Date.now().toString(36)}_${Math.floor(Math.random() * 999)}`,
      name: `${this.scenario.armies[armyId].name.split(' ')[0]} ${def.shortName} ${this.scenario.formations.length + 1}`,
      armyId,
      unitType,
      count: 160,
      x: ((this.scenario.formations.length % 5) - 2) * 34,
      z: zSign * 72,
      facing: armyId === 0 ? Math.PI : 0,
      shape: def.defaultShape,
      stance: def.defaultStance,
    };
    this.scenario.formations.push(newForm);
    this.selectedFormationIndex = this.scenario.formations.length - 1;
    this.rebuildSimulation(false);
  }

  private duplicateSelectedFormation(): void {
    const cur = this.scenario.formations[this.selectedFormationIndex];
    if (!cur) return;
    const copy: FormationPlacement = {
      ...cur,
      id: `f_${Date.now().toString(36)}_${Math.floor(Math.random() * 999)}`,
      name: `${cur.name} (Copy)`,
      x: Math.min(this.sim.terrain.halfW - 18, cur.x + 26),
    };
    this.scenario.formations.push(copy);
    this.selectedFormationIndex = this.scenario.formations.length - 1;
    this.rebuildSimulation(false);
  }

  private removeSelectedFormation(): void {
    if (this.scenario.formations.length <= 2) {
      this.showToast('At least two formations are required for a battle');
      return;
    }
    const [removed] = this.scenario.formations.splice(this.selectedFormationIndex, 1);
    if (this.scenario.mission)
      this.scenario.mission.orders = this.scenario.mission.orders.filter((o) => o.group !== removed.id);
    this.selectedFormationIndex = Math.max(0, this.selectedFormationIndex - 1);
    this.rebuildSimulation(false);
  }

  private syncHeaderAndScenarioForms(): void {
    el<HTMLElement>('army0-name').textContent = this.scenario.armies[0].name;
    el<HTMLElement>('army1-name').textContent = this.scenario.armies[1].name;
    el<HTMLElement>('army0-dot').style.background = this.scenario.armies[0].primaryColor;
    el<HTMLElement>('army1-dot').style.background = this.scenario.armies[1].primaryColor;
    el<HTMLElement>('balance-bar-0').style.background = this.scenario.armies[0].primaryColor;
    el<HTMLElement>('balance-bar-1').style.background = this.scenario.armies[1].primaryColor;
    el<HTMLElement>('seed-display').textContent = String(this.scenario.seed);
    el<HTMLInputElement>('scenario-name-input').value = this.scenario.name;

    for (const armyId of [0, 1] as ArmyId[]) {
      el<HTMLInputElement>(`army${armyId}-name-input`).value = this.scenario.armies[armyId].name;
      el<HTMLInputElement>(`army${armyId}-color-input`).value = this.scenario.armies[armyId].primaryColor;
      el<HTMLSelectElement>(`army${armyId}-faction-select`).value = this.scenario.armies[armyId].factionId;
    }

    const counts = countScenarioAgents(this.scenario);
    el<HTMLElement>('total-agents-badge').textContent = `${counts.total.toLocaleString()} agents`;
  }

  private syncFormationList(): void {
    const list = el<HTMLDivElement>('formation-list');
    list.innerHTML = '';
    const query = el<HTMLInputElement>('filter-units').value.trim().toLowerCase();
    this.sim.deployment.formations.forEach((f, idx) => {
      const army = this.scenario.armies[f.armyId];
      if (
        query &&
        ![
          f.name,
          army.name,
          FACTION_CATALOG[army.factionId].name,
          FACTION_CATALOG[army.factionId].era,
          UNIT_CATALOG[f.unitType].name,
          UNIT_CATALOG[f.unitType].era,
        ]
          .join(' ')
          .toLowerCase()
          .includes(query)
      )
        return;
      const row = document.createElement('div');
      row.className = `formation-row ${idx === this.selectedFormationIndex ? 'selected' : ''}`;
      const col = this.scenario.armies[f.armyId].primaryColor;
      const def = UNIT_CATALOG[f.unitType];
      row.innerHTML = `
        <div class="form-row-left">
          <span class="color-dot" style="background:${col}"></span>
          <div style="min-width:0">
            <div class="form-row-title">${escapeHtml(f.name)}</div>
            <div class="form-row-meta">${def.shortName} · ${f.shape} · ${f.stance}</div>
          </div>
        </div>
        <span class="mono-num" style="font-size:11.5px">${f.count}</span>
      `;
      row.addEventListener('click', () => {
        this.selectedFormationIndex = idx;
        this.syncFormationList();
        this.syncSelectedFormationInspector();
        this.renderer.effects.setGizmosVisible(
          this.editMode && !this.isPlaying && !this.driver.history.last,
          idx,
        );
        this.focusFormation(idx);
      });
      list.appendChild(row);
    });
  }

  private syncSelectedFormationInspector(): void {
    this.panel.setSelection(this.selectedFormationIndex);
    this.spectator.select(this.selectedFormationIndex);
    this.command.focus(this.selectedFormationIndex);
    if (el<HTMLSelectElement>('m-trails').value === 'selected') this.renderer.setFlightView(true,this.selectedFormationIndex);
    const f = this.scenario.formations[this.selectedFormationIndex];
    const box = el<HTMLElement>('formation-inspector');
    if (!f) {
      box.classList.add('hidden');
      return;
    }
    box.classList.remove('hidden');
    this.library.sync();
    el<HTMLInputElement>('pin-formation').checked = !!f.pinned;
    const note = el('plan-override'),
      actual = this.sim.deployment.formations[this.selectedFormationIndex];
    note.hidden = !!f.pinned || !this.scenario.commanders?.sides[f.armyId];
    note.textContent =
      'General’s opening · ' +
      FORMATION_TEMPLATES[actual.shape].name +
      ' · ' +
      orderLabel[actual.stance] +
      ' · ' +
      (actual.tempo ?? 1).toFixed(2) +
      '× pace. The fields below keep your original setup.';
    el<HTMLInputElement>('edit-form-name').value = f.name;
    el<HTMLSelectElement>('edit-form-unit').value = f.unitType;
    const unit = UNIT_CATALOG[f.unitType];
    el<HTMLElement>('unit-description').textContent = unit.era + ' · ' + unit.description;
    for (const axis of ['x', 'z'] as const) {
      const input = el<HTMLInputElement>('position-' + axis);
      const edge = (axis === 'x' ? this.sim.terrain.width : this.sim.terrain.depth) * 0.48;
      input.min = String(-edge);
      input.max = String(edge);
      input.value = String(+f[axis].toFixed(2));
    }
    const countInput = el<HTMLInputElement>('edit-form-count');
    if (f.unitType === 'siege_onager') {
      countInput.min = '1';
      countInput.max = '40';
      countInput.step = '1';
    } else {
      countInput.min = '1';
      countInput.max = '4000';
      countInput.step = '1';
    }
    countInput.value = String(f.count);
    el<HTMLElement>('edit-form-count-val').textContent = String(f.count);
    el<HTMLSelectElement>('edit-form-shape').value = f.shape;
    el<HTMLSelectElement>('edit-form-stance').value = f.stance;
    const deg = Math.round(((((f.facing * 180) / Math.PI) % 360) + 360) % 360);
    el<HTMLInputElement>('edit-form-facing').value = String(deg);
    el<HTMLElement>('edit-form-facing-val').textContent = `${deg}°`;
  }

  // Only an explicit terrain selection offers a new roster by default.
  // Loading JSON, adjusting a slider or resetting never replaces an army.
  private fortressRoster(preset: TerrainPreset, selecting: boolean) {
    const field = el<HTMLSelectElement>('fortress-roster');
    el('fortress-setup').classList.toggle('hidden', preset !== 'hilltop_fortress');
    if (preset !== 'hilltop_fortress') return;
    if (selecting)
      field.value = countScenarioAgents(this.scenario).total === 10000 ? 'siege_10k' : 'hilltop_siege';
    if (field.value === 'siege_10k') el<HTMLSelectElement>('terrain-size-select').value = 'large';
    el('fortress-hint').textContent =
      field.value === 'keep'
        ? 'Keeps both armies. Without siege units, advancing groups can claim the gate.'
        : 'Generate Battlefield replaces both armies with the siege force and garrison. General settings carry over.';
  }

  private syncTerrainControls(): void {
    const t = this.scenario.terrain;
    el<HTMLSelectElement>('terrain-preset-select').value = t.preset;
    el<HTMLSelectElement>('fortress-roster').value = 'keep';
    this.fortressRoster(t.preset, false);
    el<HTMLSelectElement>('terrain-size-select').value = t.size;
    el<HTMLInputElement>('terrain-seed-input').value = String(t.seed);
    el<HTMLInputElement>('terrain-hill-slider').value = String(t.hillHeight);
    el<HTMLElement>('hill-val').textContent = t.hillHeight.toFixed(2);
    el<HTMLInputElement>('terrain-forest-slider').value = String(t.forestDensity);
    el<HTMLElement>('forest-val').textContent = t.forestDensity.toFixed(2);
    el<HTMLInputElement>('terrain-river-slider').value = String(t.riverWidth);
    el<HTMLElement>('river-val').textContent = t.riverWidth.toFixed(2);
    el<HTMLInputElement>('terrain-fort-slider').value = String(t.fortificationStrength);
    el<HTMLElement>('fort-val').textContent = t.fortificationStrength.toFixed(2);
  }

  private syncAssumptionsUi(): void {
    for (const meta of ASSUMPTION_METADATA) {
      const val = this.scenario.assumptions[meta.key];
      const input = document.getElementById(`assump-${meta.key}`) as HTMLInputElement | null;
      const valEl = document.getElementById(`assump-val-${meta.key}`);
      if (input) input.value = String(val);
      if (valEl) valEl.textContent = `${val.toFixed(1)}${meta.unit}`;
    }
    el<HTMLInputElement>('friendly-fire-check').checked = this.scenario.assumptions.friendlyFire;
  }

  private renderHistoricalDossier(): void {
    const box = el<HTMLDivElement>('historical-dossier');
    const hn = this.scenario.historicalNote;
    if (!hn) {
      box.innerHTML = `<h4>Scenario Context</h4><p class="muted">${escapeHtml(this.scenario.description)}</p>`;
      return;
    }
    const section = (title: string, items: string[]): string =>
      items.length
        ? `<div><h4>${title}</h4><ul>${items.map((x) => `<li>${escapeHtml(x)}</li>`).join('')}</ul></div>`
        : '';
    box.innerHTML =
      section('Documented Historical Facts', hn.facts) +
      section('Disputed Claims & Uncertainty', hn.disputed) +
      section('Reconstruction Choices', hn.reconstruction) +
      section('Pure Game Abstractions', hn.abstractions);
  }

  private handleEvents(events: ReturnType<BattleSimulation['consumeEvents']>): void {
    if (events.length === 0) return;
    this.renderer.effects.handleBattleEvents(events);
    for (const ev of events) {
      if (
        ev.type === 'command' ||
        ev.type === 'rout' ||
        ev.type === 'rally' ||
        ev.type === 'withdrawal' ||
        ev.type === 'breach'
      ) {
        this.showToast(ev.message);
      } else if (ev.type === 'victory' && !this.victoryShown) {
        this.minimap.liveMap.collapseToPlay();
        this.victoryShown = true;
        this.setPlaying(false);
        const [a0, a1] = this.sim.getArmySummaries();
        const winner = this.sim.winnerArmyId;
        el<HTMLElement>('victory-title').textContent = this.sim.mission
          ? winner === 2
            ? 'Draw'
            : this.scenario.armies[winner === 0 ? 0 : 1].name + ' won'
          : ev.message;
        const control = this.sim.mission?.current.score.controlTicks;
        el<HTMLElement>('victory-summary').textContent =
          (this.sim.convoy ? convoyTally(this.sim) + '\n' : control ? 'Control points ' + controlPoints(control).join('–') + '\n' : '') +
          (this.sim.mission ? ev.message + '\n' : '') +
          [a0, a1]
            .map((army) => this.scenario.armies[army.armyId].name + ' · ' + sideReport(this.sim,army))
            .join('\n') +
          '\nElapsed ' +
          formatTime(this.sim.time);
        this.fieldDecision.finish(this.sim);
        el('victory-review-btn').hidden = !this.sim.mission;
        el<HTMLElement>('victory-banner').classList.remove('hidden');
      }
    }
  }

  private showToast(msg: string): void {
    const toast = el<HTMLElement>('event-toast');
    toast.textContent = msg;
    toast.classList.remove('hidden');
    this.toastTimer = 3.2;
  }

  private updateAgentInspector(): void {
    if (this.inspectedAgentId < 0) return;
    const info = this.sim.inspectAgent(this.inspectedAgentId);
    if (!info) return;
    el<HTMLElement>('insp-title').textContent = `${info.unitName} #${info.id}`;
    const group = this.sim.mission?.current.groups[info.formationIndex];
    const supply = group?.field?.gear.stock ? ' · ' + info.ammo + ' shots left' : '';
    el<HTMLElement>('insp-subtitle').textContent =
      `${info.formationName} · ${this.scenario.armies[info.armyId].name}${supply}`;
    const hpPct = Math.max(0, Math.min(100, (info.hp / Math.max(1, info.maxHp)) * 100));
    el<HTMLElement>('insp-hp-bar').style.width = `${hpPct.toFixed(0)}%`;
    el<HTMLElement>('insp-hp-val').textContent = `${Math.ceil(info.hp)}/${Math.ceil(info.maxHp)}`;
    const stamPct = Math.max(0, Math.min(100, info.stamina * 100));
    el<HTMLElement>('insp-stam-bar').style.width = `${stamPct.toFixed(0)}%`;
    el<HTMLElement>('insp-stam-val').textContent = `${Math.round(stamPct)}%`;
    el<HTMLElement>('insp-state').textContent = LIFECYCLE_LABELS[info.lifecycle];
    el<HTMLElement>('insp-morale').textContent = `Morale ${info.morale.toFixed(1)}`;
    el<HTMLElement>('insp-kills').textContent = `Kills ${info.kills}`;
  }

  private updateLiveHud(_forceTable = false): void {
    const [a0, a1] = this.sim.getArmySummaries();
    const onField = Math.max(1, a0.alive + a1.alive - a0.withdrawn - a1.withdrawn);
    for (const army of [a0, a1]) {
      const here = army.alive - army.withdrawn;
      const readout = el<HTMLElement>('army' + army.armyId + '-count');
      readout.textContent = here.toLocaleString();
      readout.title = sideReport(this.sim,army);
      el<HTMLElement>('balance-bar-' + army.armyId).style.width = (here / onField) * 100 + '%';
    }
    el<HTMLElement>('sim-clock').textContent = formatTime(this.sim.time);

    const fort = this.sim.terrain;
    el('gate-status').classList.toggle('hidden', !fort.enclosure);
    if (fort.enclosure) {
      const gate = fort.fortifications[4];
      const gaps = fort.fortifications.filter((w) => w.breached).length;
      el('gate-progress').textContent =
        (gate.breached ? 'Open' : Math.ceil((100 * gate.hp) / gate.maxHp) + '% intact') +
        (gaps ? ' · ' + gaps + (gaps === 1 ? ' breach' : ' breaches') : '');
    }

    // Rewind slider bounds
    const slider = el<HTMLInputElement>('rewind-slider');
    const history = this.driver.history;
    slider.min = String(history.first);
    slider.max = String(history.last);
    if (!this.driver.seeking) slider.value = String(this.sim.tick);
    slider.title = `Review ${formatTime(history.first * FIXED_DT)} – ${formatTime(history.last * FIXED_DT)}. Play or step here to branch.`;
    el<HTMLElement>('perf-history').textContent =
      `${history.seconds.toFixed(1)} s · ${(history.bytes / 1048576).toFixed(1)} MiB`;

    const statsVisible =
      !document.body.classList.contains('clean') &&
      !el('right-drawer').classList.contains('collapsed') &&
      el('right-stats').classList.contains('active');
    if (!statsVisible) this.lastTableTick = -1;
    else if (_forceTable || this.lastTableTick !== this.sim.tick) {
      this.lastTableTick = this.sim.tick;
      // Live population & cohesion chart
      this.chart.render(
        this.analytics.samples,
        this.scenario.armies[0].primaryColor,
        this.scenario.armies[1].primaryColor,
        Math.max(a0.initial, a1.initial),
      );

      this.roster.render(this.sim, this.selectedFormationIndex);
    }
    // Engine & Transparent Accounting Telemetry
    const pop = this.sim.getPopulationCounts();
    const rStats = this.renderer.getRenderStats();
    el<HTMLElement>('perf-art').textContent = String(rStats.imported);
    el<HTMLElement>('perf-art').dataset.mounted = String(rStats.animatedRiders ?? 0);
    el<HTMLElement>('perf-art').dataset.fortress = String(rStats.fortressModules ?? false);
    el<HTMLElement>('perf-lod').textContent = rStats.lod.join(' / ');
    el<HTMLElement>('perf-culled').textContent =
      `${Math.max(0, pop.totalRepresented - pop.withdrawn - rStats.renderedAgents - rStats.hidden)} / ${rStats.hidden}`;
    el<HTMLElement>('perf-geometry').textContent =
      `${rStats.triangles.toLocaleString()} / ${Math.ceil(rStats.upload / 1024)} KiB`;
    el<HTMLElement>('perf-memory').textContent = `${rStats.memory.geometries} / ${rStats.memory.textures}`;
    const metrics = this.driver.metrics;
    el<HTMLElement>('perf-backend').textContent = this.driver.mode;
    el<HTMLElement>('perf-factor').textContent = `${(metrics?.factor ?? 0).toFixed(2)}× / ${this.speed}×`;
    el<HTMLElement>('perf-backlog').textContent =
      `${Math.round((metrics?.backlog ?? 0) * 1000)} ms / ${(metrics?.dropped ?? 0).toFixed(2)} s`;
    el<HTMLElement>('perf-transfer').textContent =
      `${Math.ceil((metrics?.bytes ?? 0) / 1024)} KiB · ${this.driver.lag.toFixed(1)} ms`;
    el<HTMLElement>('perf-fps').textContent = `${Math.round(this.fpsSmoothed)}`;
    el<HTMLElement>('perf-sim-ms').textContent = `${this.simMsSmoothed.toFixed(1)} ms`;
    el<HTMLElement>('perf-frame-ms').textContent = `${this.frameMsSmoothed.toFixed(1)} ms`;
    el<HTMLElement>('perf-draws').textContent = `${rStats.drawCalls}`;

    el<HTMLElement>('acc-total').textContent = pop.totalRepresented.toLocaleString();
    el<HTMLElement>('acc-indiv').textContent = pop.individuallySimulated.toLocaleString();
    el<HTMLElement>('acc-agg').textContent = pop.aggregateSimulated.toLocaleString();
    el<HTMLElement>('acc-rendered').textContent =
      (this.minimap.liveMap.isExpanded ? 0 : rStats.renderedAgents).toLocaleString();
    el<HTMLElement>('acc-alive').textContent =
      `${pop.alive.toLocaleString()} / ${pop.routing.toLocaleString()}`;
    el<HTMLElement>('acc-withdrawn').textContent = pop.withdrawn.toLocaleString();
    el<HTMLElement>('acc-proj').textContent = pop.activeProjectiles.toLocaleString();
    el<HTMLElement>('acc-hash').textContent = this.sim.getStateHash();

    if (this.inspectedAgentId >= 0) {
      this.updateAgentInspector();
    }
  }

  private loop(now: number): void {
    const rawDt = Math.max(0.001, (now - this.lastFrameTs) / 1000);
    this.lastFrameTs = now;
    if (this.graphicsLost || this.launcher.openNow) {
      requestAnimationFrame((ts) => this.loop(ts));
      return;
    }

    if (
      this.isPlaying &&
      !this.minimap.liveMap.isExpanded &&
      !this.autoShadowsTrimmed &&
      el('toggle-shadows-btn').classList.contains('active') &&
      this.fpsSmoothed < 22
    ) {
      this.lowFpsTimer += rawDt;
      if (this.lowFpsTimer >= 3.0) {
        this.autoShadowsTrimmed = true;
        this.renderer.setShadowsEnabled(false);
        el<HTMLButtonElement>('toggle-shadows-btn').classList.remove('active');
        this.showToast('Adaptive quality: disabled shadow maps to keep frame rate smooth');
      }
    } else if (this.fpsSmoothed >= 26) {
      this.lowFpsTimer = 0;
    }

    const alpha = this.driver.sample();
    const mapOnly = this.minimap.liveMap.isExpanded;
    const drew = this.renderer.renderFrame(
      Math.min(rawDt, 0.1),
      now * 0.001,
      this.sim,
      alpha,
      this.selectedFormationIndex,
      this.inspectedAgentId,
      this.driver.motion,
      this.isPlaying,
      mapOnly,
    );

    if (mapOnly) this.lastDrawTs = now;
    if (drew) {
      this.frameMsSmoothed = this.frameMsSmoothed * 0.9 + (now - this.lastDrawTs) * 0.1;
      this.fpsSmoothed = 1000 / this.frameMsSmoothed;
      this.lastDrawTs = now;
    }
    if (now - this.lastMap >= 100 &&
        (mapOnly || (!this.compact.matches && !document.body.classList.contains('clean')))) {
      this.drawMap(mapOnly);
      this.lastMap = now;
    }

    this.hudRefreshTimer += rawDt;
    if (this.hudRefreshTimer >= 0.22) {
      this.hudRefreshTimer = 0;
      this.updateLiveHud(false);
    }

    if (this.toastTimer > 0) {
      this.toastTimer -= rawDt;
      if (this.toastTimer <= 0) {
        el<HTMLElement>('event-toast').classList.add('hidden');
      }
    }

    requestAnimationFrame((ts) => this.loop(ts));
  }
}

function formatTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec - m * 60;
  return `${String(m).padStart(2, '0')}:${s < 10 ? '0' : ''}${s.toFixed(1)}`;
}

function escapeHtml(str: string): string {
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function downloadTextFile(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function launch() {
  const url = new URL(location.href);
  const showSetup = (primary || url.searchParams.has('setup')) &&
    !url.searchParams.has('mission') && !/^#(battle|styles|setup)=/.test(url.hash);
  let start: ScenarioV1 | undefined,
    call: DecisionId | undefined,
    warning = '';
  try {
    call = readFieldGame(url.searchParams.get('fieldcall'));
    start = call ? fieldScenario(call) : showSetup ? loadGame(firstBoard) : await readLaunch(url, primary);
  } catch {
    start = primary ? createMission('court') : undefined;
    warning = 'The shared setup is invalid. Load a saved JSON file to recover it.';
  }
  try {
    if (!document.createElement('canvas').getContext('webgl2')) throw new Error('Graphics unavailable');
    const app = new BattleLabApp(start, warning);
    if (!warning && call) app.openFieldGame(call);
    else if (showSetup) app.openSetup();
    else if (!warning && url.searchParams.get('view') === 'map')
      app.openLiveMap(url.searchParams.get('group'), url.searchParams.get('hq'));
  } catch (error) {
    console.error('BattleLab initialization failed', error);
    const message = document.createElement('section');
    message.className = 'graphics-help';
    const copy = document.createElement('input');
    copy.setAttribute('aria-label', 'Game link');
    copy.readOnly = true;
    copy.value = location.href;
    copy.onclick = () => copy.select();
    message.textContent =
      'BattleLab could not start. WebGL 2 and enough graphics memory are required. Copy this link into Safari or Chrome, or enable hardware acceleration. Local checkpoints and templates stay in this browser.';
    const light = document.createElement('a');
    const url = new URL(location.href);
    url.hash = '';
    url.search = '?mission=court';
    light.href = url.href;
    light.textContent = 'Try the 48-person courtyard';
    message.append(document.createElement('br'), copy, document.createElement('br'), light);
    document.getElementById('app')!.replaceChildren(message);
  }
}
void launch();
