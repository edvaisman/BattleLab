import { taskNames, wardNames, type BattleSimulation, type MissionState } from '@battlelab/simulation-core';
import { DRILLS, type ArmyId } from '@battlelab/scenario-schema';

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
export function chainLabel(mode: string, fallback = false) {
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
  if (group.lock) return 'Player control · Commander orders suspended';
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
        issuer.duty + ' / ' + issuer.tactic,
      ]
    : ['No delegated order yet'];
  return [role + ' at review ' + rec.lastReviewTick, ...detail, 'Now ' + execution(sim, j)].join(' · ');
}
/** Assignment is an intention. Report current motion separately so a
 * bottleneck or a locally chosen response is visible during play. */
export function execution(sim: BattleSimulation, j: number) {
  const f = sim.formations[j],
    g = sim.mission!.current.groups[j];
  if (!f.aliveCount) return 'out of play';
  if (f.isRouting) return 'routing';
  if (g.lock) return 'under player control';
  const phase = f.movement.phase;
  if (phase === 'gate') return 'approaching the gate';
  if (phase === 'waiting') return 'waiting for space';
  if (phase === 'crossing') return 'crossing';
  if (phase === 'blocked' || g.stuck) return 'blocked';
  if (!g.released) return 'in reserve';
  const inside = g.field?.inside ?? 0;
  if (inside) return inside + ' on the objective';
  if (phase === 'advance' || phase === 'wide') return 'advancing';
  if (phase === 'contact') return 'in contact';
  if (phase === 'regroup') return 'regrouping';
  if (phase === 'hold') return 'holding';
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
  const heading = element('h4', sim.scenario.armies[side].name);
  heading.style.setProperty('--team', sim.scenario.armies[side].primaryColor);
  section.append(heading);
  const general = s.generalDecision!.sides[side];
  const focus = c.focus === -1 ? 'All commanders' : sectorName(sim, side, c.focus);
  section.append(element('strong', focus + ' · ' + c.goal));
  const reason = c.report ? 'Report of ' + c.report.cause + ' at tick ' + c.report.observed + ' · ' : '';
  section.append(
    element('p', reason + (c.choices > 1 ? 'Also considered ' + c.alternative : 'Only available plan')),
  );
  section.append(
    element(
      'p',
      ['Review ' + general.lastReviewTick, c.changes + ' orders so far', c.reformed + ' roster changes'].join(
        ' · ',
      ),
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
        element('span', task),
        element('span', 'Now ' + execution(sim, j)),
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
      element('h5', name + ' · ' + size + (size === 1 ? ' group' : ' groups') + ' · ' + at + ' people'),
    );
    block.append(element('p', k.duty + ' → ' + k.goal + ' · ' + k.accepted + ' new orders'));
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
      'Rosters reflect the last review. Select any group to inspect its current orders and movement.',
    ),
  );
  for (const side of [0, 1] as const) {
    const c = sides[side].chain;
    if (c) body.append(roster(sim, side, c, choose));
  }
  if (focused)
    body.querySelector<HTMLButtonElement>('[data-unit="' + focused + '"]')?.focus({ preventScroll: true });
}
