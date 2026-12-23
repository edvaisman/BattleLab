import { fieldRequest } from '@battlelab/scenario-schema';
import { fieldMessage, controlPoints, type BattleSimulation } from '@battlelab/simulation-core';
import type { Driver } from '../driver.js';
import { fieldGames, type FieldGameId } from './fieldGames.js';

const el = (id: string) => document.getElementById('decision-' + id)!;
const button = (id: string) => el(id) as HTMLButtonElement;
const set = (id: string, text: string) => {
  if (el(id).textContent !== text) el(id).textContent = text;
};
const seconds = (t: number) => Math.floor(t / 1200) + ':' + String(Math.floor(t / 20) % 60).padStart(2, '0');
export const FIELD_RECEIPT = -2;

/** Only the prompt and an exact pause live here. The field command button
 * submits the same dated order as the regular Command panel. */
export class FieldDecision {
  private battle?: BattleSimulation;
  private key?: FieldGameId;
  private sending = false;
  private message = '';
  private runs = new Map<string, string>();
  constructor(
    private driver: Driver,
    private playing: () => boolean,
    private play: () => void,
    private lens: () => 0 | 1 | null,
    private start: (key: FieldGameId) => void,
  ) {
    button('run').onclick = () => this.play();
    button('keep').onclick = () => this.play();
    button('issue').onclick = () => {
      if (!this.key || !this.battle || this.sending || this.playing() || this.lens() === 1) return;
      const { review, group, request } = fieldGames[this.key];
      if (this.battle.tick !== review - 1 || this.driver.seeking) return;
      this.sending = true;
      this.message = 'Sending…';
      this.update(this.battle);
      this.driver.action({
        type: 'orders',
        members: [{ groupId: group, receiptId: FIELD_RECEIPT }],
        order: request,
      });
    };
    button('retry').onclick = () => {
      if (this.key) this.start(this.key);
    };
  }
  activate(key: FieldGameId, world: BattleSimulation) {
    if (this.key !== key) this.runs.clear();
    this.battle = world;
    this.key = key;
    this.message = '';
    this.sending = false;
    this.update(world);
  }
  reset() {
    this.battle = undefined;
    this.sending = false;
    el('panel').hidden = true;
    el('results').hidden = true;
    button('retry').hidden = true;
  }
  stop(world: BattleSimulation) {
    if (!this.key || this.battle !== world) return;
    const tick = fieldGames[this.key].review - 1;
    return world.tick < tick ? tick : undefined;
  }
  acknowledge(error?: string) {
    if (!this.sending) return;
    this.sending = false;
    this.message = error ?? 'Sent. Resume to see the reply.';
  }
  update(world: BattleSimulation) {
    if (!this.key || this.battle !== world) return;
    const spec = fieldGames[this.key],
      { name, question, review, request, group } = spec;
    const m = world.mission!,
      t = world.tick,
      at = t === review - 1,
      early = t < review - 1;
    const unit = world.formations.find((f) => f.id === group)!;
    const intent = fieldRequest[request];
    const sent = m.spec.orders.some((o) => o.tick === review && o.order === request && o.group === group);
    const received = m.current.fieldOrders?.find(
      (r) => r.tick === review && r.unit === unit.index && r.request === request,
    );
    const watchOpponent = this.lens() === 1;
    el('panel').hidden = watchOpponent;
    if (watchOpponent) return;
    set('title', name + ' · ' + seconds(review));
    set('question', question);
    button('run').hidden = !early || this.playing();
    button('issue').hidden = button('keep').hidden = !at || sent;
    const reason =
      at && !sent
        ? this.driver.continuity.reasonUnavailable(
            world,
            group,
            request,
            this.driver.history.last,
            this.lens(),
          )
        : null;
    button('issue').disabled = this.sending || this.playing() || !!reason || this.driver.seeking;
    button('keep').disabled = this.sending || this.playing() || this.driver.seeking;
    set('run', 'Play to the decision');
    set('issue', intent.label);
    const guide = early
      ? 'The battle will pause just before the review.'
      : at
        ? sent
          ? 'Request queued. Resume to see the reply.'
          : this.message || reason || 'Give the commander one instruction or leave the choice to them.'
        : received
          ? fieldMessage(received)
          : sent
            ? 'Waiting for the commander.'
            : 'You left the decision to the commander.';
    set('reply', guide);
  }
  finish(world: BattleSimulation) {
    if (!this.key || this.battle !== world) return;
    const m = world.mission!,
      data = fieldGames[this.key];
    const receipt = m.current.fieldOrders?.find(
      (r) =>
        r.tick === data.review && r.request === data.request && world.formations[r.unit]?.id === data.group,
    );
    const name =
      m.spec.orders.length === 0
        ? 'Delegated'
        : m.spec.orders.length === 1 && receipt?.status === 'accepted'
          ? fieldRequest[data.request].label
          : 'Other orders';
    const formation = world.formations.find((f) => f.id === data.group)!;
    const score = controlPoints(m.current.score.controlTicks!).join('–');
    this.runs.set(
      name,
      score +
        '\n' +
        formation.name +
        ' · ' +
        formation.aliveCount +
        ' of ' +
        formation.initialCount +
        ' left',
    );
    set('results', [...this.runs].map(([name, score]) => name + ' · ' + score).join('\n\n'));
    el('results').hidden = false;
    button('retry').hidden = false;
  }
}
