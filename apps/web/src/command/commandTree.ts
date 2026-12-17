import { taskNames, wardNames, type BattleSimulation, type MissionState } from '@battlelab/simulation-core';
import { generalLabels, isProfile, DRILLS, type ArmyId } from '@battlelab/scenario-schema';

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
const methods = {
  anchor: 'Hold near edge',
  push: 'Press ahead',
  brace: 'Shield line',
  paired: 'Alternating pairs',
  screen: 'Screen',
  sweep: 'Sweep',
  cover: 'Cover',
  rest: 'Rebuild',
};
const duties = {
  continue: 'Keep current task',
  deploy: 'Deploy reserves',
  press: 'Advance',
  protect: 'Protect the objective',
  reinforce: 'Reinforce',
  regroup: 'Regroup',
  search: 'Search',
};
const tactics = {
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
  if (mode === 'command-rules') return 'Commanders · Rules';
  if (mode === 'neural-v2')
    return fallback ? 'Neural v2 unavailable · Command rules' : 'Neural v2 · Commanders';
  return '';
}
export function sectorName(sim: BattleSimulation, side: ArmyId, slot: number) {
  const { spec, current } = sim.mission!;
  const n = current.generalDecision!.sides[side].chain!.commanders.length;
  if (current.score.zones.length > 1)
    return spec.kind === 'occupation'
      ? wardNames[slot] + ' ward'
      : 'Square ' + String.fromCharCode(65 + slot);
  return n === 1 ? 'Main body' : slot === 0 ? 'Left' : slot === n - 1 ? 'Right' : 'Center';
}
export function unitCommand(sim: BattleSimulation, j: number) {
  const s = sim.mission!.current,
    group = s.groups[j],
    side = sim.formations[j].armyId;
  const rec = s.generalDecision?.sides[side],
    chain = rec?.chain;
  if (!chain) return '';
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
  return [role + ' at review ' + rec.lastReviewTick, ...detail, 'Now ' + execution(sim, j)].join(' · ');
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
  const heading = element('h4', sim.scenario.armies[side].name + ' · General');
  heading.style.setProperty('--team', sim.scenario.armies[side].primaryColor);
  section.append(heading);
  const general = s.generalDecision!.sides[side];
  section.append(element('strong', c.goal));
  const reason = c.report ? 'Report of ' + c.report.cause + ' at tick ' + c.report.observed + ' · ' : '';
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
          (o.issuer && !g.lock && g.released && f.aliveCount && !f.isRouting ? 'Order · ' : '') + task,
          'chain-order',
        ),
        element('span', 'Now · ' + execution(sim, j), 'chain-execution'),
      );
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

export function renderTree(panel: HTMLDetailsElement, sim: BattleSimulation, choose: (i: number) => void) {
  const sides = sim.mission!.current.generalDecision?.sides;
  panel.hidden = !sides?.some((r) => r.chain);
  if (panel.hidden || !panel.open || !sides) return;
  const body = panel.querySelector<HTMLElement>('.chain-body')!;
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
    const c = sides[side].chain;
    if (c) body.append(roster(sim, side, c, choose));
  }
  if (focused)
    body.querySelector<HTMLButtonElement>('[data-unit="' + focused + '"]')?.focus({ preventScroll: true });
}
