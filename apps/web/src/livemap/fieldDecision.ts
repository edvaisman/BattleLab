import { fieldRequest } from '@battlelab/scenario-schema';
import { controlPoints, type BattleSimulation } from '@battlelab/simulation-core';
import type { Driver } from '../driver.js';
import { commandTime, describeReply } from '../command/fieldReply.js';
import { comparePosts } from './postControl.js';
import { isDirect, isHelp, decision, type DecisionId, type DirectId } from './fieldGames.js';
import { directStep, directStop, directResult } from './directStep.js';
import { fieldStep, orchardStatus } from './fieldStep.js';

const slots = ['order-a', 'order-b', 'order-c'];
const el = (id: string) => document.getElementById('decision-' + id)!;
const button = (id: string) => el(id) as HTMLButtonElement;
const set = (id: string, text: string) => {
  if (el(id).textContent !== text) el(id).textContent = text;
};
export const FIELD_RECEIPT = -2;

/** The same dated orders used in the Command panel. No policy overrides. */
export class FieldDecision {
  private battle?: BattleSimulation;
  private key?: DecisionId;
  private sending = false;
  private message = '';
  private runs = new Map<string, string>();
  private posts = new Map<string, Uint8Array>();
  constructor(
    private driver: Driver,
    private playing: () => boolean,
    private play: () => void,
    private lens: () => 0 | 1 | null,
    private start: (key: DecisionId) => void,
    private focus: (groupId: string) => void,
  ) {
    button('run').onclick = () => this.play();
    button('keep').onclick = () => {
      if (!this.sending && !this.driver.seeking && this.lens() !== 1) this.play();
    };
    slots.forEach((id, index) => {
      button(id).onclick = () => this.sendDirect(index);
    });
    button('issue').onclick = () => {
      if (
        !this.key ||
        isDirect(this.key) ||
        !this.battle ||
        this.sending ||
        this.playing() ||
        this.lens() === 1 ||
        this.driver.seeking
      )
        return;
      const step = fieldStep(this.battle, this.key);
      const { group, request } = step.plan;
      if (!step.canAsk || this.unavailable(this.battle, step.plan)) return;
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
  private unavailable(world: BattleSimulation, { group, request }: ReturnType<typeof fieldStep>['plan']) {
    return this.driver.continuity.reasonUnavailable(
      world,
      group,
      request,
      this.driver.history.last,
      this.lens(),
    );
  }
  private sendDirect(index: number) {
    if (
      !this.key ||
      !isDirect(this.key) ||
      !this.battle ||
      this.sending ||
      this.playing() ||
      this.lens() === 1 ||
      this.driver.seeking
    )
      return;
    const action = directStep(this.battle, this.key).actions[index];
    if (!action?.available) return;
    const { group, order } = action;
    if (
      this.driver.continuity.reasonUnavailable(
        this.battle,
        group,
        order,
        this.driver.history.last,
        this.lens(),
      )
    )
      return;
    this.sending = true;
    this.message = 'Sending…';
    this.update(this.battle);
    if (isHelp(this.key)) this.focus(group);
    this.driver.action({ type: 'orders', members: [{ groupId: group, receiptId: FIELD_RECEIPT }], order });
  }
  private showDirect(world: BattleSimulation, key: DirectId) {
    const step = directStep(world, key, this.driver.metrics?.callCounts);
    const choosing = step.choosing && !this.playing();
    set('title', decision(key).name + ' · ' + commandTime(step.time));
    set('question', step.question);
    set('run', 'Play to the decision');
    button('run').hidden = !step.early || this.playing();
    button('issue').hidden = true;
    button('keep').hidden = !choosing;
    button('keep').disabled = this.sending || this.driver.seeking;
    set('keep', step.proceed);
    let blocked = '';
    slots.forEach((id, index) => {
      const b = button(id),
        action = step.actions[index];
      b.hidden = !choosing || !action;
      if (!action || !choosing) return;
      const reason = action.available
        ? this.driver.continuity.reasonUnavailable(
            world,
            action.group,
            action.order,
            this.driver.history.last,
            this.lens(),
          )
        : null;
      if (reason) blocked = reason;
      b.disabled = this.sending || this.driver.seeking || !action.available || !!reason;
      b.setAttribute('aria-pressed', String(action.selected));
      b.title = reason || '';
      set(id, action.label + (action.selected ? ' ✓' : ''));
    });
    set('reply', this.message || blocked || step.advice);
  }
  activate(key: DecisionId, world: BattleSimulation) {
    if (this.key !== key) {
      this.runs.clear();
      this.posts.clear();
    }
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
    return isDirect(this.key) ? directStop(world, this.key) : fieldStep(world, this.key).stop;
  }
  acknowledge(error?: string) {
    if (!this.sending) return;
    this.sending = false;
    this.message = error ?? '';
  }
  update(world: BattleSimulation) {
    if (!this.key || this.battle !== world) return;
    const watchOpponent = this.lens() === 1;
    el('panel').hidden = watchOpponent;
    if (watchOpponent) {
      set('reply', '');
      set('question', '');
      return;
    }
    if (isDirect(this.key)) return this.showDirect(world, this.key);
    for (const id of slots) button(id).hidden = true;
    const { plan, canAsk, again, sent, repeated, first, second, early, next } = fieldStep(world, this.key);
    const { name, review, question, request } = plan;
    const follow = again || repeated;
    const reply = second ?? first;
    const due = follow ? next : review;
    const reason = canAsk ? this.unavailable(world, plan) : null;
    const choosing = canAsk && !this.playing();
    set('title', name + ' · ' + commandTime(due));
    set(
      'question',
      orchardStatus(world, this.key) ??
        (second?.status === 'accepted'
          ? 'Watch the archers and the center post.'
          : repeated
            ? 'The commander has a new request for cover.'
            : again
              ? 'Ask again for the next review or leave the choice to the commander?'
              : first?.status === 'refused'
                ? 'You left the next decision to the commander.'
                : question),
    );
    const resume = plan.id === 'neon_long_orchard_wooded' && sent && !first && !this.sending;
    button('run').hidden = (!early && !resume) || this.playing();
    button('issue').hidden = button('keep').hidden = !choosing;
    button('issue').disabled = this.sending || !!reason || this.driver.seeking;
    button('keep').disabled = this.sending || this.driver.seeking;
    set('run', resume ? 'Resume' : 'Play to the decision');
    set('issue', again ? 'Ask again' : 'revisit' in plan ? 'Ask for cover' : fieldRequest[request].label);
    set('keep', again ? 'Leave it to them' : 'Let them decide');
    let guide: string;
    const orchard = plan.id === 'neon_long_orchard_wooded';
    if (early)
      guide = orchard
        ? '40 against 40. Watch Visitor 3. You get one request at 0:21.'
        : 'The battle will pause just before the review.';
    else if (choosing && (this.message || reason)) guide = this.message || reason!;
    else if ((repeated && !second) || (sent && !first))
      guide = this.playing() ? 'Waiting for the commander.' : 'Request queued. Resume to see the reply.';
    else if (
      orchard &&
      reply?.status === 'accepted' &&
      (reply.normal === 'near' || reply.normal === 'spread')
    ) {
      const intended = reply.normal === 'near' ? 'hold the near edge' : 'widen the line';
      guide = 'Accepted for this review. The commander’s own choice was to ' + intended + '.';
    } else if (reply) guide = describeReply(world, 0, reply);
    else if (canAsk) guide = 'Give the commander one instruction or leave the choice to them.';
    else guide = 'You left the decision to the commander.';
    set('reply', guide);
  }
  finish(world: BattleSimulation) {
    if (!this.key || this.battle !== world) return;
    if (isDirect(this.key)) {
      const { title, remaining } = directResult(world, this.key, this.driver.metrics?.callCounts);
      this.finishRun(world, title, remaining);
      return;
    }
    const { first, second, unit: formation, plan } = fieldStep(world, this.key);
    const orders = world.mission!.spec.orders;
    let name = 'Other orders';
    if (!orders.length) name = 'Delegated';
    else if (orders.length === 1 && first?.status === 'accepted') name = fieldRequest[plan.request].label;
    else if (orders.length === 1 && first?.status === 'refused') name = 'Declined once';
    else if (orders.length === 2 && first?.status === 'refused' && second?.status === 'accepted')
      name = 'Asked again';
    if (plan.id === 'neon_long_orchard_wooded') {
      const army = world.formations.filter((f) => f.armyId === 0);
      const alive = army.reduce((n, f) => n + f.aliveCount, 0);
      const count = army.reduce((n, f) => n + f.initialCount, 0);
      const result = world.winnerArmyId === 0 ? 'Won' : world.winnerArmyId === 1 ? 'Lost' : 'Draw';
      const why =
        world.mission!.current.score.reason === 'alone'
          ? world.winnerArmyId === 0
            ? ' · Objective secured'
            : ' · Objective lost'
          : '';
      this.finishRun(world, name, result + ' · ' + alive + ' of ' + count + ' left' + why);
      return;
    }
    this.finishRun(
      world,
      name,
      formation.name + ' · ' + formation.aliveCount + ' of ' + formation.initialCount + ' left',
    );
  }
  private finishRun(world: BattleSimulation, name: string, remaining: string) {
    const score = controlPoints(world.mission!.current.score.controlTicks!).join('–');
    this.runs.set(name, score + '\n' + remaining);
    const lines = [...this.runs].map(([name, score]) => name + ' · ' + score);
    if (this.key && isHelp(this.key)) {
      const observed = this.driver.metrics?.postControl;
      if (observed?.length === world.tick) this.posts.set(name, observed);
      else this.posts.delete(name);
      const change = comparePosts(this.posts);
      if (change) lines.push(change);
    }
    set('results', lines.join('\n\n'));
    el('results').hidden = false;
    button('retry').hidden = false;
  }
}
