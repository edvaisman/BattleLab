import type { BattleRenderer, CameraMode, CoverObservationStatus } from '@battlelab/renderer';
import type { BattleSimulation } from '@battlelab/simulation-core';
import type { Driver } from './driver.js';
import './spectator.css';

const status: Record<CoverObservationStatus, string> = {
  blocked_opportunity: 'Action blocked before launch',
  marker_stopped: 'Marker stopped by a barrier',
  blocked_path: 'Route stalled',
  crowded_path: 'Return blocked by a crowd',
  clear_or_active: 'Marker launched',
  missing_observation: 'No recorded action',
};
const node = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const text = (id: string, t: string) => {
  const n = node(id);
  if (n.textContent !== t) n.textContent = t;
};
type Hooks = {
  choose(index: number): void;
  camera(mode: CameraMode): void;
  free(): void;
};

/** Presentation controller only. The ordinary group picker, map, roster
 * and quick chips all feed the same selected index. */
export class Spectator {
  private readonly dock = document.createElement('aside');
  private readonly cover = node<HTMLInputElement>('m-cover');
  private readonly chips = node('m-chips');
  private sim!: BattleSimulation;
  private index = 0;
  private tracking = false;
  private following = false;
  constructor(
    private renderer: BattleRenderer,
    private driver: Driver,
    private hooks: Hooks,
  ) {
    this.dock.hidden = true;
    this.dock.id = 'squad-dock';
    this.dock.setAttribute('aria-label', 'Tracked group');
    this.dock.innerHTML =
      '<div><strong id="squad-name"></strong><span id="squad-state"></span></div><button id="squad-follow" type="button">Follow</button><button id="squad-close" type="button" aria-label="Stop tracking">×</button>';
    node('app').append(this.dock);
    const position = () =>
      (this.dock.style.top = Math.ceil(node('top-bar').getBoundingClientRect().bottom + 7) + 'px');
    new ResizeObserver(position).observe(node('top-bar'));
    window.addEventListener('resize', position);
    this.cover.onchange = () => {
      this.driver.setCover(this.cover.checked);
      this.renderer.setCoverTruthView(this.cover.checked, this.sim);
      this.refresh();
    };
    node('m-track-group').onclick = () => this.track(!this.tracking, false);
    node('m-follow-group').onclick = () => this.track(true, !this.following);
    node('squad-follow').onclick = () => this.track(true, !this.following);
    node('squad-close').onclick = () => this.track(false, false);
  }
  reset(sim: BattleSimulation, index: number) {
    this.sim = sim;
    this.index = index;
    this.tracking = false;
    this.following = false;
    this.cover.checked = false;
    this.renderer.setCoverTruthView(false);
    this.renderer.selectSquadInspector(null);
    this.detach();
    this.dock.hidden = true;
    this.chips.replaceChildren();
    if (!sim.mission) return;
    // Surface the small paired squads first. Every other group stays
    // selectable by its real team and name in the main group picker.
    const entries = this.renderer.getSquadChips(sim);
    const team = entries.find((c) => c.isPairedDrill && c.initialCount <= 12)?.armyId ?? entries[0].armyId;
    for (const group of entries.filter((c) => c.armyId === team).slice(0, 4)) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.dataset.group = String(group.groupIndex);
      chip.textContent = group.name.replace(/ squad$/i, '');
      chip.title = sim.scenario.armies[group.armyId].name + ' · ' + group.name;
      chip.onclick = () => this.hooks.choose(group.groupIndex);
      this.chips.append(chip);
    }
    this.select(index);
  }
  select(index: number) {
    this.index = index;
    if (!this.sim?.mission) return;
    for (const chip of this.chips.querySelectorAll('button'))
      chip.setAttribute('aria-pressed', String(Number(chip.dataset.group) === index));
    if (this.tracking) {
      this.renderer.selectSquadInspector(index, this.following);
      if (this.following) this.renderer.cameraController.followFormationIdx = index;
    }
    this.refresh();
  }
  onMode(mode: CameraMode) {
    if (!this.tracking) return;
    this.following = mode === 'follow';
    this.renderer.selectSquadInspector(this.index, this.following);
    this.detach();
    if (this.following) {
      const camera = this.renderer.cameraController;
      camera.squadTarget = () => this.renderer.squadFollowView.getFollowTarget();
      camera.onManualPan = () => {
        this.detach();
        this.following = false;
        this.renderer.exitSquadFollowOnManualPan();
        this.hooks.free();
        this.refresh();
      };
    }
    this.refresh();
  }
  private detach() {
    const camera = this.renderer.cameraController;
    camera.squadTarget = undefined;
    camera.onManualPan = undefined;
  }
  private track(enabled: boolean, follow: boolean) {
    if (this.following && !follow) this.hooks.camera('free');
    this.tracking = enabled;
    this.following = follow;
    this.dock.hidden = !enabled;
    this.renderer.selectSquadInspector(enabled ? this.index : null, follow);
    if (follow) this.hooks.camera('follow');
    if (enabled) node<HTMLDialogElement>('mission-panel').close();
    this.refresh();
  }
  refresh() {
    const sim = this.sim;
    if (!sim?.mission) return;
    const f = sim.formations[this.index],
      g = sim.mission.current.groups[this.index];
    if (!f || !g) return;
    const available = f.aliveCount > 0 && !f.isRouting;
    const followText = this.following ? 'Free view' : 'Follow';
    node<HTMLButtonElement>('m-follow-group').disabled = !available && !this.following;
    node<HTMLButtonElement>('squad-follow').disabled = !available && !this.following;
    text('m-track-group', this.tracking ? 'Stop tracking' : 'Track group');
    text('m-follow-group', this.following ? 'Free view' : 'Follow group');
    text('squad-follow', followText);
    if (this.tracking) {
      const stats = this.renderer.getSquadFollowStats();
      text('squad-name', f.name);
      const order = g.field?.order;
      const counts =
        stats.lastTick < 0
          ? ''
          : stats.livingMembers +
            ' active' +
            (stats.carriedMembers ? ' · ' + stats.carriedMembers + ' riding' : '') +
            (stats.withdrawnMembers ? ' · ' + stats.withdrawnMembers + ' out' : '');
      const assignment = order ? order.reason : g.reason;
      text(
        'squad-state',
        counts + ' · ' + (available ? assignment : f.isRouting ? 'Withdrawing' : 'Off field'),
      );
      this.dock.title = assignment;
    }
    node('m-cover-key').hidden = node('m-cover-result').hidden = !this.cover.checked;
    if (!this.cover.checked) return;
    const stats = this.renderer.getCoverTruthStats();
    text(
      'm-cover-key',
      stats.blockFootprints +
        ' solid blocks in blue · ' +
        stats.forestCoverCells +
        ' woodland samples in gold. Decorative scenery has no effect.',
    );
    const obs = this.renderer.inspectGroupCover(sim, this.index);
    const summary =
      f.name +
      ' · ' +
      status[obs.status] +
      (obs.lastRecordedTick >= 0 ? ' at tick ' + obs.lastRecordedTick : '') +
      ' · Forest cover at group center ' +
      Math.round(obs.terrainCoverAtCenter * 100) +
      '%';
    text('m-cover-result', summary);
  }
}
