import {
  commandPostView,
  type BattleSimulation,
  type CommandPostView,
  type HQContact,
} from '@battlelab/simulation-core';
import type { ArmyId } from '@battlelab/scenario-schema';
import { duties, tactics, sectorName } from '../command/commandTree.js';

const byId = (id: string) => document.getElementById('live-map-' + id)!;
const caption = (el: HTMLElement, text: string) => {
  if (el.textContent !== text) el.textContent = text;
};
const seconds = (ticks: number) => (ticks / 20).toFixed(2) + 's';

export function headquartersText(sim: BattleSimulation, post: CommandPostView, index: number) {
  const r = post.report;
  const intel = r
    ? r.sourceName +
      (r.frontEngaged ? ' saw fighting ' : ' spotted the enemy ') +
      seconds(r.ageTicks) +
      ' ago (' +
      seconds(r.observedTick) +
      '). Report delivered at ' +
      seconds(r.receivedTick) +
      '.'
    : 'No current sighting at headquarters.';
  const army =
    post.lastReviewTick === null
      ? 'Awaiting the first review.'
      : [
          post.directive ? duties[post.directive] : 'Army review',
          post.focus !== undefined && post.focus >= 0 ? sectorName(sim, post.side, post.focus) : '',
          post.issued ? post.accepted + '/' + post.issued + ' orders accepted' : 'No new orders',
          post.reserve + ' in reserve',
        ]
          .filter(Boolean)
          .join(' · ');
  const slot = post.slots.find((s) => s.members.includes(index));
  const command = slot
    ? sectorName(sim, post.side, slot.slot) +
      ' · ' +
      tactics[slot.tactic] +
      ' · ' +
      slot.members.length +
      ' ' +
      (slot.members.length === 1 ? 'group' : 'groups')
    : '';
  return { intel, army, command };
}

/** This is a training lens for the expanded map. Outside the dialog the
 * full replay and observer camera are still available. An army selection
 * limits map orders, but never takes authority away from a human player. */
export class Headquarters {
  private picker = byId('lens') as HTMLSelectElement;
  private intel = byId('intel');
  private army = byId('hq-orders');
  private lastSim?: BattleSimulation;
  private lastSide: ArmyId | null = null;
  private focused?: ArmyId;
  private preferred: ArmyId | null = null;
  private guided = false;
  get isGuided() {
    return this.guided;
  }
  get side() {
    return this.lastSide;
  }
  constructor() {
    this.picker.onchange = () => {
      this.preferred = this.picker.value === '0' ? 0 : this.picker.value === '1' ? 1 : null;
    };
  }
  reset(sim: BattleSimulation) {
    if (this.lastSim === sim) return;
    this.lastSim = sim;
    this.guided = false;
    this.preferred = null;
    this.lastSide = null;
    this.focused = undefined;
    caption(byId('status'), '');
    for (const i of [0, 1] as const) {
      const name = sim.scenario.armies[i].name;
      const shape = i ? '◆ ' : '● ';
      const option = this.picker.options[i + 1];
      option.textContent = shape + (name.length <= 7 ? name + ' ' : '') + 'HQ';
      option.title = option.ariaLabel = name + ' headquarters';
    }
  }
  guide(sim: BattleSimulation) {
    this.reset(sim);
    this.guided = true;
  }
  request(side: ArmyId) {
    this.preferred = side;
  }
  update(sim: BattleSimulation, expanded: boolean, controlled: ArmyId | null) {
    this.reset(sim);
    const show =
      expanded &&
      (this.guided || sim.scenario.id.startsWith('v4_')) &&
      sim.mission?.spec.engine === 'command-v1' &&
      !!sim.mission.current.command;
    this.picker.hidden = !show;
    const side = show ? (controlled ?? this.preferred) : null;
    this.picker.disabled = controlled !== null;
    this.picker.title = side === null ? 'All units' : sim.scenario.armies[side].name + ' headquarters';
    const value = side === null ? 'all' : String(side);
    if (this.picker.value !== value) this.picker.value = value;
    if (this.lastSide !== side) {
      this.lastSide = side;
      this.focused = undefined;
      caption(
        byId('status'),
        side === null
          ? 'All units and current positions.'
          : 'Only friendly units and delivered sightings. Close the map for the full field.',
      );
    }
    this.intel.hidden = this.army.hidden = side === null;
    if (side === null) {
      caption(this.intel, '');
      caption(this.army, '');
    }
    return side;
  }
  select(sim: BattleSimulation, index: number) {
    if (this.lastSide === null) return index;
    const side = this.lastSide;
    if (this.focused === side && index < 0) return index;
    this.focused = side;
    const f = sim.formations[index];
    if (f?.armyId === side && f.aliveCount) return index;
    return sim.formations.find((f) => f.armyId === side && f.aliveCount)?.index ?? -1;
  }
  read(sim: BattleSimulation, index: number) {
    if (this.lastSide === null) return null;
    const post = commandPostView(sim, this.lastSide);
    const info = headquartersText(sim, post, index);
    this.intel.dataset.present = String(!!post.report);
    caption(this.intel, info.intel);
    caption(this.army, [info.army, info.command].filter(Boolean).join('\n'));
    return post.report;
  }
}

export function drawReport(c: CanvasRenderingContext2D, r: HQContact, x: number, y: number, scale: number) {
  c.save();
  c.translate(x, y);
  const size = r.uncertaintyRadiusM * scale;
  c.fillStyle = '#ffcd5d26';
  c.strokeStyle = '#ffdb92';
  c.lineWidth = 1.75;
  c.setLineDash([4, 3]);
  c.beginPath();
  c.arc(0, 0, size, 0, Math.PI * 2);
  c.fill();
  c.stroke();
  c.setLineDash([]);
  c.beginPath();
  c.arc(0, 0, 7, 0, Math.PI * 2);
  c.fillStyle = '#241c12';
  c.fill();
  c.stroke();
  c.fillStyle = '#ffcf74';
  c.font = 'bold 12px system-ui';
  c.textBaseline = 'middle';
  c.textAlign = 'center';
  c.fillText('?', 0, 0.5);
  c.restore();
}
