import { CROSSINGS, isCrossingOrder, type Directive } from '@battlelab/scenario-schema';
import type { BattleSimulation } from '@battlelab/simulation-core';
import type { Driver } from '../driver.js';

// The command panel allocates positive receipt identifiers. The map
// allows a single in-flight order and receives it even across a pause.
export const RIVER_RECEIPT = -1;

export function convoyTally(sim: BattleSimulation) {
  const convoy = sim.convoy!;
  return (
    convoy.current.clearedGroupIds.length + '/' + convoy.config.requiredClearedGroups + ' columns across'
  );
}

function readout(sim: BattleSimulation, panel: HTMLElement) {
  panel.hidden = !sim.convoy;
  if (!sim.convoy) return;
  const grand = sim.scenario.id === 'v4_convoy_live_1500';
  panel.querySelector<HTMLElement>('[data-fork="quick"]')!.hidden = grand;
  panel.querySelector<HTMLElement>('[data-fork="grand"]')!.hidden = !grand;
  const { current: c, config: k } = sim.convoy;
  const report = (field: string, value: string) => {
    const el = panel.querySelector<HTMLElement>('[data-field="' + field + '"]')!;
    if (el.textContent !== value) el.textContent = value;
  };
  const finished = c.phase === 'COMPLETE',
    moving = c.phase === 'KEEP_ROAD_OPEN',
    covering = c.phase === 'REAR_GUARD_HOLD';
  const won = sim.winnerArmyId === k.escortArmyId;
  report(
    'stage',
    finished
      ? won
        ? 'Escort wins'
        : 'Raiders win'
      : moving
        ? 'Move the supplies'
        : covering
          ? 'Hold the near bank'
          : 'Break contact',
  );
  report('remaining', finished ? 'Final' : Math.ceil((k.maxTicks - sim.tick) / 20) + 's left');
  report('count', c.clearedGroupIds.length + ' / ' + k.requiredClearedGroups);
  report('cover', (c.rearGuardHoldTicks / 20).toFixed(1) + ' / ' + k.rearGuardHoldMinTicks / 20 + 's');
  const survivors = c.groups.filter((g) => g.armyId === k.escortArmyId && g.aliveCount > 0).length;
  report('exit', moving || covering ? '—' : c.evacuatedGroupIds.length + ' / ' + survivors);
  const stage = finished
    ? won
      ? 3
      : c.rearGuardHoldTicks >= k.rearGuardHoldMinTicks
        ? 2
        : c.clearedGroupIds.length >= k.requiredClearedGroups
          ? 1
          : 0
    : moving
      ? 0
      : covering
        ? 1
        : 2;
  panel.querySelectorAll('li').forEach((item, i) => {
    const state = i < stage ? 'done' : i === stage ? (finished ? 'failed' : 'current') : 'pending';
    if (item.dataset.state !== state) item.dataset.state = state;
  });
  // Reveal progress toward the objective, never an enemy group's private orders or strength.
  report(
    'task',
    finished
      ? c.outcomeReason
      : moving
        ? 'Get most of each column past the gold line. Keep the rear guard in the shaded area.'
        : covering
          ? 'Keep the rear guard in the shaded area for ' +
            k.rearGuardHoldMinTicks / 20 +
            ' uninterrupted seconds.'
          : 'Get most of each surviving group past the green exit line at the same time.',
  );
}

const title = (o: Directive) =>
  isCrossingOrder(o) ? CROSSINGS[o].label : o === 'release' ? 'Hand back' : o === 'hold' ? 'Hold' : o;
/** The authoritative Worker rechecks every single-group command. */
export class RiverOrders {
  private readonly panel = document.getElementById('live-map-convoy')!;
  private readonly controls = document.getElementById('live-map-river')!;
  private readonly status = document.getElementById('live-map-dispatch')!;
  private readonly buttons = Array.from(
    this.controls.querySelectorAll<HTMLButtonElement>('button[data-directive]'),
  );
  private pending = false;
  private last?: BattleSimulation;
  private message = '';
  private slot = -1;
  constructor(
    private driver: Driver,
    private sim: () => BattleSimulation,
    private selected: () => number,
    private side: () => 0 | 1 | null,
  ) {
    for (const b of this.buttons)
      b.onclick = () => {
        const w = this.sim(),
          index = this.selected(),
          order = b.dataset.directive as Directive;
        if (this.reason(w, index, order)) return;
        this.pending = true;
        this.slot = index;
        this.message = 'Sending ' + title(order) + '…';
        this.update();
        this.driver.action({
          type: 'orders',
          members: [{ groupId: w.formations[index].id, receiptId: RIVER_RECEIPT }],
          order,
          keepPlaying: true,
        });
      };
  }
  acknowledge(accepted: boolean) {
    if (!this.pending) return;
    this.pending = false;
    this.message = accepted ? 'Queued for the next tick.' : 'Order declined. Check the formation.';
    this.update();
  }
  private reason(w: BattleSimulation, index: number, order: Directive) {
    if (!w.mission?.spec.traffic || !w.formations[index]) return 'Select a group';
    if (this.pending || this.driver.seeking) return 'Waiting for the field';
    if (w.tick < this.driver.history.last) return 'Use Inspect to branch from an earlier time.';
    return this.driver.continuity.reasonUnavailable(
      w,
      w.formations[index].id,
      order,
      this.driver.history.last,
      this.side(),
    );
  }
  update() {
    const w = this.sim(),
      index = this.selected(),
      f = w.formations[index];
    if (w !== this.last) {
      this.last = w;
      this.message = '';
      this.pending = false;
      this.slot = -1;
    }
    readout(w, this.panel);
    const side = this.side();
    this.controls.hidden =
      !w.mission?.spec.traffic || w.winnerArmyId !== -1 || !f || (side !== null && side !== f.armyId);
    if (this.controls.hidden) return;
    for (const b of this.buttons) {
      const reason = this.reason(w, index, b.dataset.directive as Directive);
      if (b.disabled !== !!reason) b.disabled = !!reason;
      const hint = reason || 'Order ' + f.name + ' on the next tick';
      if (b.title !== hint) b.title = hint;
    }
    const g = w.mission!.current.groups[index];
    const next = w.mission!.spec.orders.slice(w.mission!.current.delivered).find((o) => o.group === f.id);
    const text =
      this.pending && this.slot === index
        ? this.message
        : next
          ? title(next.order) + ' · due at ' + (next.tick / 20).toFixed(2) + 's'
          : this.reason(w, index, 'hold') ||
            (g.lock
              ? 'Under orders · ' + title(g.lock)
              : this.slot === index && this.message.startsWith('Order declined')
                ? this.message
                : 'Under local control');
    if (this.status.textContent !== text) this.status.textContent = text;
  }
}
