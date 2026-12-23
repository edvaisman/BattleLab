import { taskNames, wardNames, type BattleSimulation, type MissionState } from '@battlelab/simulation-core';
import { SUPPLY_POSTS, generalLabels, isNeonTeam, neonTeamLabels, isProfile, DRILLS, type ArmyId } from '@battlelab/scenario-schema';
import {
  ArcherOrderTracker,
  formatArcherInspectorCommand,
  formatArcherMapOrder,
  isFootArcherGroup,
  readArcherOrderFacts,
  type ArcherOrderFacts,
  type ObservedMotion,
} from './archerOrderState.js';

export {
  ArcherOrderTracker,
  isFootArcherGroup,
  readArcherOrderFacts,
  type ArcherOrderFacts,
  type ObservedMotion,
};

type General = NonNullable<MissionState['generalDecision']>['sides'][number];
type Chain = NonNullable<General['chain']>;
const roleNames = {
  block: 'Spears',
  cohort: 'Swords',
  guard: 'Guard',
  relay: 'Ranged',
  warden: 'Riders',
  outrider: 'Mounted archers',
  team: 'Fireteam',
  support: 'Support',
};
export const methods = {
  anchor: 'Hold near edge',
  push: 'Press ahead',
  brace: 'Shield line',
  paired: 'Alternating pairs',
  screen: 'Screen',
  sweep: 'Sweep',
  cover: 'Cover',
  rest: 'Rebuild',
};
export const duties = {
  continue: 'Keep current task',
  deploy: 'Deploy reserves',
  press: 'Advance',
  protect: 'Protect the objective',
  reinforce: 'Reinforce',
  regroup: 'Regroup',
  search: 'Search',
};
export const tactics = {
  continue: 'Maintain orders',
  deploy: 'Position arrivals',
  near: 'Hold the near edge',
  drive: 'Drive through the center',
  spread: 'Use the full frontage',
  combine: 'Coordinate by equipment',
  rotate: 'Relieve a tired group',
  sweep: 'Move the wing',
  search: 'Sweep the next lane',
};
const numberOf = (n: number, noun: string) => n + ' ' + noun + (n === 1 ? '' : 's');
export function chainLabel(mode: string, fallback = false) {
  if (isProfile(mode)) return generalLabels[mode].name + ' · ' + generalLabels[mode].alias;
  if (isNeonTeam(mode)) return fallback ? 'Neon unavailable · Command rules' : neonTeamLabels[mode] + ' · General and commanders';
  if (mode === 'command-rules') return 'Commanders · Rules';
  if (mode === 'neural-v2')
    return fallback ? 'Neural v2 unavailable · Command rules' : 'Trained General · Trained commanders';
  return '';
}
export function sectorName(sim: BattleSimulation, side: ArmyId, slot: number) {
  const { spec, current } = sim.mission!;
  const n = current.generalDecision!.sides[side].chain!.commanders.length;
  if (spec.supply) return SUPPLY_POSTS[slot].name;
  if (current.score.zones.length > 1)
    return spec.kind === 'occupation'
      ? wardNames[slot] + ' ward'
      : 'Square ' + String.fromCharCode(65 + slot);
  return n === 1 ? 'Main body' : slot === 0 ? 'Left' : slot === n - 1 ? 'Right' : 'Center';
}
/** A watch replay may inspect either command. A player sees only their own orders.
 * Selection is local UI state and never changes who has authority. */
export function mapOrder(
  sim: BattleSimulation,
  i: number,
  side: ArmyId | null,
  tracker?: ArcherOrderTracker,
): string {
  const f = sim.formations[i],
    s = sim.mission?.current;
  if (!s || !f?.aliveCount || (side !== null && side !== f.armyId)) return '';
  const g = s.groups[i],
    o = g.field?.order;
  if (!s.generalDecision?.sides[f.armyId].chain || !o) return '';
  if (isFootArcherGroup(sim, i)) {
    const facts = readArcherOrderFacts(sim, i, side, sectorName, tracker);
    if (facts) return formatArcherMapOrder(facts, orderStatus(sim, i));
  }
  const status = 'Now ' + execution(sim, i);
  if (g.lock) return 'Player control · ' + status;
  if (f.isRouting || !g.released || !o.issuer) return status;
  const group = sectorName(sim, f.armyId, o.issuer.slot);
  const order = o.method ? methods[o.method] : taskNames[o.task];
  return [duties[o.issuer.duty], group + ' · ' + order, status, orderStatus(sim, i)]
    .filter(Boolean)
    .join(' · ');
}

export function unitCommand(
  sim: BattleSimulation,
  j: number,
  tracker?: ArcherOrderTracker,
  sideLimit: ArmyId | null = null,
) {
  const s = sim.mission!.current,
    group = s.groups[j],
    side = sim.formations[j].armyId;
  if (sideLimit !== null && sideLimit !== side) return '';
  const rec = s.generalDecision?.sides[side],
    chain = rec?.chain;
  if (!chain) return '';
  if (isFootArcherGroup(sim, j)) {
    const facts = readArcherOrderFacts(sim, j, sideLimit, sectorName, tracker);
    if (facts) return formatArcherInspectorCommand(facts, orderStatus(sim, j));
  }
  if (group.lock) return 'Player control · Commander orders suspended · Now ' + execution(sim, j);
  const current = chain.commanders.find((c) => c.members.includes(j));
  const role = current
    ? sectorName(sim, side, current.slot) + ' command'
    : !group.released
      ? 'Army reserve'
      : 'Outside the active roster';
  const order = group.field!.order,
    issuer = order.issuer;
  const detail = issuer
    ? [
        'Tick ' + order.tick,
        sectorName(sim, side, issuer.slot) +
          ' ordered ' +
          (order.method ? methods[order.method] : taskNames[order.task]),
        duties[issuer.duty] + ' → ' + tactics[issuer.tactic],
      ]
    : ['No active commander order'];
  const status = orderStatus(sim, j);
  return [role + ' at review ' + rec.lastReviewTick, ...detail, 'Now ' + execution(sim, j), status]
    .filter(Boolean)
    .join(' · ');
}
/** Read only the retained order trail and the current field. This works
 * after rewinding, on a Worker mirror, and on the first frame of a reload. */
export function orderStatus(sim: BattleSimulation, i: number): string {
  const state = sim.mission!.current,
    f = sim.formations[i],
    g = state.groups[i],
    field = g.field;
  const chain = state.generalDecision?.sides[f.armyId].chain;
  if (!chain || !field || g.lock || !f.aliveCount || f.isRouting || !g.released) return '';
  const o = field.order;
  const target = sim.formations[o.partner];
  const recipient = target && target.armyId === f.armyId ? target : null;
  if (o.task === 'rally') {
    if (field.handedOver) return 'Relief arrived at tick ' + field.reliefArrived;
    if (recipient) {
      const metres = Math.round(
        Math.hypot(recipient.centroidX - f.centroidX, recipient.centroidZ - f.centroidZ),
      );
      return 'Waiting for ' + recipient.name + ' · centers ' + metres + ' m apart';
    }
  }
  if (o.task === 'relieve' && recipient) {
    const front = state.groups[recipient.index].field;
    if (front?.handedOver && front.order.partner === i) return 'Took over at tick ' + front.reliefArrived;
    return 'Assigned to relieve ' + recipient.name;
  }
  const earlier = chain.lastOrders.filter((r) => r.groupIndex === i && r.tick < o.tick).at(-1);
  if (!o.issuer && earlier?.task === 'rally' && o.task === 'secure') return o.reason;
  if (f.movement.phase === 'blocked' || g.stuck)
    return (
      'Last progress check failed · ' +
      Math.round(Math.hypot(g.goalX - f.centroidX, g.goalZ - f.centroidZ)) +
      ' m to current target'
    );
  if (!o.issuer) return '';
  if (
    o.partner < 0 &&
    state.command?.history.some(
      (e) =>
        e.group === i &&
        e.kind === 'revision' &&
        e.tick >= o.tick &&
        e.counterpart !== undefined &&
        e.text === o.reason,
    )
  )
    return o.reason;
  if (earlier) return 'Superseded the order from tick ' + earlier.tick;
  if (recipient) return 'Linked to ' + recipient.name;
  return '';
}

/** Assignment is an intention. Report current motion separately so a
 * bottleneck or a locally chosen response is visible during play. */
export function execution(sim: BattleSimulation, j: number) {
  const f = sim.formations[j],
    g = sim.mission!.current.groups[j];
  if (!f.aliveCount) return 'out of play';
  if (f.isRouting) return 'routing';
  const phase = f.movement.phase;
  if (phase === 'withdrawn') return 'withdrawn';
  if (!g.released) return 'in reserve';
  if (phase === 'gate') return 'approaching the gate';
  if (phase === 'waiting') return 'waiting for space';
  if (phase === 'crossing') return 'crossing';
  if (phase === 'blocked' || g.stuck) return 'blocked';
  if (phase === 'fallback') return 'falling back';
  const inside = g.field?.inside ?? 0;
  if (inside) return inside + ' on the objective';
  if (phase === 'advance' || phase === 'wide') return 'advancing';
  if (phase === 'contact') return 'in contact';
  if (phase === 'regroup') return 'regrouping';
  if (phase === 'hold') return 'holding';
  if (phase === 'guard') return 'guarding';
  if (phase === 'skirmish') return 'skirmishing';
  return phase;
}

function element<K extends keyof HTMLElementTagNameMap>(name: K, content: string, cls?: string) {
  const e = document.createElement(name);
  if (cls) e.className = cls;
  e.textContent = content;
  return e;
}

function roster(sim: BattleSimulation, side: ArmyId, c: Chain, choose: (i: number) => void) {
  const s = sim.mission!.current,
    section = element('article', '', 'chain-army');
  const mode = sim.scenario.mission?.generals?.[side];
  const heading = element(
    'h4',
    sim.scenario.armies[side].name + ' · ' +
      (isNeonTeam(mode) ? neonTeamLabels[mode] : isProfile(mode) ? generalLabels[mode].name : mode === 'neural-v2' ?
        (s.generalDecision!.sides[side].neuralFallback ? 'Command rules' : 'Trained pair') : 'General'),
  );
  heading.style.setProperty('--team', sim.scenario.armies[side].primaryColor);
  section.append(heading);
  const general = s.generalDecision!.sides[side];
  section.append(element('strong', c.goal));
  const reason = c.report
    ? sim.formations[c.report.source].name +
      ' reported ' +
      c.report.cause +
      ' at tick ' +
      c.report.observed +
      ' · received ' +
      c.report.arrives +
      ' · '
    : '';
  section.append(
    element('p', reason + (c.choices > 1 ? 'Also considered ' + c.alternative : 'Only available plan')),
  );
  section.append(
    element(
      'p',
      [
        'Review at tick ' + general.lastReviewTick,
        numberOf(c.changes, 'order') + ' so far',
        numberOf(c.reformed, 'roster change'),
      ].join(' · '),
    ),
  );
  const recent = c.lastOrders.filter((o) => o.tick === general.lastChangeTick);
  if (recent.length) {
    const accepted = recent.map((r) => r.name);
    const count =
      general.lastChangeTick === general.lastReviewTick
        ? general.recipients.filter((r) => r.accepted).length
        : 0;
    const label = count > accepted.length ? 'Latest recipients' : 'Last orders';
    section.append(
      element(
        'p',
        label + ' at tick ' + general.lastChangeTick + ' · ' + accepted.join(', '),
        'chain-receipts',
      ),
    );
  }
  function addUnits(ids: number[], el: HTMLElement) {
    const list = element('div', '', 'chain-members');
    for (const j of ids) {
      const f = sim.formations[j],
        g = s.groups[j],
        o = g.field!.order;
      const btn = element('button', '');
      btn.type = 'button';
      btn.dataset.unit = String(j);
      const task = g.lock
        ? 'Player · ' + g.lock
        : !f.aliveCount
          ? 'Out'
          : f.isRouting
            ? 'Routing'
            : !g.released
              ? 'In reserve'
              : o.method
                ? methods[o.method]
                : taskNames[o.task];
      const role = (g.profile.rider && !g.riding ? 'Dismounted · ' : '') + roleNames[g.profile.role];
      btn.append(
        element('b', f.name + ' · ' + f.aliveCount),
        element('span', role + ' · ' + DRILLS[g.profile.drill]),
        element(
          'span',
          (o.issuer && !g.lock && g.released && f.aliveCount && !f.isRouting
            ? 'Tick ' + o.tick + ' · '
            : '') + task,
          'chain-order',
        ),
        element('span', 'Now · ' + execution(sim, j), 'chain-execution'),
      );
      if (isFootArcherGroup(sim, j) && f.aliveCount && !g.lock) {
        btn.append(
          element(
            'span',
            `Arrows: ${g.tokens} · Inside: ${g.field!.inside}/${f.aliveCount}`,
            'chain-execution',
          ),
        );
      }
      const status = orderStatus(sim, j);
      if (status) btn.append(element('span', status, 'chain-status'));
      btn.onclick = () => choose(j);
      list.append(btn);
    }
    el.append(list);
  }
  for (const k of c.commanders) {
    const block = element('div', '', 'chain-command');
    const name = sectorName(sim, side, k.slot);
    const at = k.members.reduce((n, i) => n + sim.formations[i].aliveCount, 0);
    const size = k.members.length;
    block.append(
      element('h5', name + ' commander'),
      element(
        'p',
        [
          numberOf(size, 'group'),
          at + (at === 1 ? ' person' : ' people'),
          numberOf(k.accepted, 'new order'),
        ].join(' · '),
        'chain-size',
      ),
    );
    const instruction =
      k.duty === 'continue'
        ? k.tactic === 'continue'
          ? k.goal
          : 'Local decision → ' + k.goal
        : duties[k.duty] + ' → ' + k.goal;
    block.append(element('strong', instruction));
    if (k.choices > 1) block.append(element('p', 'Alternative · ' + k.alternative));
    const moved = c.transfers
      .filter((t) => t.to === k.slot)
      .map((t) => {
        const unit = sim.formations[t.unit].name;
        if (t.from === -2) return unit + ' back under army control';
        if (t.from === -1)
          return (
            unit + ' from reserve' + (t.reserveSince ? ' (reformed at tick ' + t.reserveSince + ')' : '')
          );
        return unit + ' from ' + sectorName(sim, side, t.from);
      });
    if (moved.length) block.append(element('p', 'Joined · ' + moved.join(', '), 'chain-joined'));
    addUnits(k.members, block);
    section.append(block);
  }
  for (const [title, ids] of [
    ['Army reserve', c.reserves],
    ['Unavailable at review', c.unavailable],
  ] as const) {
    if (!ids.length) continue;
    section.append(element('h5', title + ' · ' + ids.length));
    addUnits(ids, section);
  }
  return section;
}

/** A rival's public identity stays visible. Only Watch both may read both plans. */
export function planSummary(sim: BattleSimulation, side: ArmyId | null, label: (i: number) => string) {
  const plans = sim.mission!.current.generalDecision?.sides;
  const ours = (i: number) => label(i) + (plans?.[i].reviewCount ? ' · ' + plans[i].goal : '');
  if (side === null) return 'A · ' + ours(0) + '\nB · ' + ours(1);
  return sim.scenario.armies[side].name + ' · ' + ours(side) + '\nOpponent · ' + label(1 - side);
}

export function renderTree(panel: HTMLDetailsElement, sim: BattleSimulation, choose: (i: number) => void, sideLimit: ArmyId | null = null) {
  const sides = sim.mission!.current.generalDecision?.sides;
  panel.hidden = !sides?.some((r,i) => r.chain && (sideLimit === null || i === sideLimit));
  const body = panel.querySelector<HTMLElement>('.chain-body')!;
  if (panel.hidden || !panel.open || !sides) {
    if (body?.childElementCount) body.replaceChildren();
    return;
  }
  const focused = body.contains(document.activeElement)
    ? (document.activeElement as HTMLElement).dataset.unit
    : undefined;
  body.replaceChildren(
    element(
      'p',
      'The General assigns groups. Each commander chooses how to carry out the assignment. Select a group to compare its orders with its current movement.',
    ),
  );
  for (const side of [0, 1] as const) {
    if (sideLimit !== null && side !== sideLimit) continue;
    const c = sides[side].chain;
    if (c) body.append(roster(sim, side, c, choose));
  }
  if (focused)
    body.querySelector<HTMLButtonElement>('[data-unit="' + focused + '"]')?.focus({ preventScroll: true });
}
