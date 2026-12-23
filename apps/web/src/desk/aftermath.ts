import { commandNotes, commandReport } from './receiver-panel.js';
import { impact, impactReport } from './standing-impact.js';
import { troopReport, troopNotes } from './activity-panel.js';
import { standingReport, receipt, runDown, pathNotes } from './standing-panel.js';
import { description, trialReport } from './reply-panel.js';
import type { State } from './engine.js';
import type { Replay, Comparison, Work } from './comparison.js';
import { exact, sides, time, front } from './rules.js';
import {
  title,
  status,
  role,
  number,
  signed,
  points,
  summary,
  tag,
  code,
  badge,
  work,
  tactic,
} from './presentation.js';

const causes: Record<string, string> = {
  'convoy-home': 'Escort evacuated',
  'convoy-lost': 'Convoy intercepted',
  'convoy-time': 'Road cut off',
  'control-target': 'Target reached',
  'control-time': 'Time expired',
  'level-time': 'Level at time',
  alone: 'One army left the field',
  disengaged: 'Both armies disengaged',
  empty: 'Unclaimed circle',
};
function orders(m: Replay, rows: Work[]) {
  if (!rows.length) return '<span class="muted">No different assignment</span>';
  return rows
    .map(
      (r) => `<div class="orderline">${badge(r.unit, m.groups[r.unit].side)} <span>${work(m, r)}
 <small>${front[r.slot]} command · target (${Math.round(r.x)}, ${Math.round(r.z)}) m</small></span></div>`,
    )
    .join('');
}
function evidence(m: Replay, tick: number, side: number) {
  const b = m.councils.find((q) => q.tick === tick && q.side === side);
  if (!b) return '<p class="muted">Only one option available.</p>';
  const events = b.messages.map((d) => ({
    source: d.source,
    text: tag(d.cause),
    observed: d.observed,
    received: d.received,
  }));
  if (b.sight) events.push({ ...b.sight, text: 'sighting' });
  return (
    '<p class="mail">' +
    (events.length
      ? events
          .map(
            (a) =>
              tag(m.groups[a.source].name) +
              ' · ' +
              a.text +
              ' ' +
              exact(a.observed) +
              ' → ' +
              exact(a.received),
          )
          .join('<br>')
      : 'No current dispatch or sighting.') +
    '</p>'
  );
}
function changes(m: Replay, c: Comparison, army: number, test: boolean | 'standing' = false) {
  const current = test === 'standing' ? 'With order' : test ? 'Test' : 'Latest attempt',
    earlier = test === 'standing' ? 'Without order' : test ? 'Original' : 'Previous attempt';
  const events = [
    [c.own?.tick, 'Your accepted orders'],
    [c.motion, 'Formation positions'],
    [c.casualties, 'Casualties'],
    [c.points, 'Control clock'],
    [c.rival?.tick, 'Enemy orders'],
    [c.counter?.tick, 'Your next order change'],
  ] as const;
  const times = events.filter((e) => e[0] !== undefined).sort((a, b) => a[0]! - b[0]!);
  return `<section class="split"><h3>Where the battles diverged</h3>
 ${times.length ? `<div id="moments">${times.map(([t, name]) => `<button data-act="jump" data-id="${t}"><b>${exact(t!)}</b><span>${name}</span><i>→</i></button>`).join('')}</div>` : '<p>No differences on the measures tracked.</p>'}
 <p class="muted">First difference in each measure through ${exact(c.until)}. Positions checked every ¼ second. Jump to the next recorded frame. Report times show observation → delivery. Changes can have more than one cause.</p>
 ${(
   [
     ['rival', 'Enemy orders'],
     ['counter', 'Your next order change'],
     ['own', 'Your orders'],
   ] as const
 )
   .map(([key, name]) => {
     const event = c[key];
     if (!event && key === 'counter') return '';
     const side = key === 'rival' ? 1 - army : army;
     if (!event) return '<p>' + name + ' stayed the same through the shared time.</p>';
     return `<details ${key === 'rival' ? 'open' : ''}><summary>${name} at ${time(event.tick)}</summary>
 <div class="pairOrders"><b>${current}</b>${evidence(m, event.tick, side)}${orders(m, event.now)}<b>${earlier}</b>${evidence(c.previous, event.tick, side)}${orders(c.previous, event.then)}</div></details>`;
   })
   .join('')}
 </section>`;
}
function line(m: Replay, side: number, previous: boolean, test: boolean | 'standing' = false) {
  const r = m.result;
  return `<button class="attempt" type="button" data-act="movie" id="attempt-${+previous}" aria-pressed="${!previous}" data-id="${+previous}">
 <span class="which">${test === 'standing' ? (previous ? 'Without order' : 'With order') : test ? (previous ? 'Original' : 'Test') : (previous ? 'Previous' : 'Latest') + ' · ' + (m.auto ? 'Trained plan' : 'Your plan')}</span>
 ${test ? '' : '<b>' + title(m.directive, m.focus) + '</b>'}<span>${status(r.winner, side)} · ${points(r.own)}–${points(r.other)}</span><small>${number(r.losses)} casualties<br>${number(r.withdrawn)} withdrew</small></button>`;
}
export function finalPanel(s: State) {
  const r = s.end!,
    side = s.setup.side,
    m = s.movie,
    c = s.comparison;
  if (!m)
    return '<div class="brief"><h2>Battle complete</h2><p>There were no more decisions for your command. Try an earlier start.</p><button data-act="new" class="gold">New battle</button></div>';
  if (s.standing && c && s.receiver?.selected !== undefined) {
    return `<div class="brief results testing receiving-result">
      ${commandReport(commandNotes(s.receiver, s.standing, m, c.previous, s.activity))}
      <div class="attempts">${line(m, side, false, true)}${line(c.previous, side, true, true)}</div>
      <div class="actions"><button type="button" class="gold" id="back-to-pair" data-act="pair">Back to standing order</button>
      <button type="button" data-act="return">Return to ${exact(s.standing.start)} →</button></div>
      ${runDown(s.standing, true)}
      ${troopReport(s.activity, m, s.standing, true)}
      ${changes(m, c, side, true)}
      <button data-act="share" class="text" id="share">Save commander notes ↓</button></div>`;
  }
  if (s.standing && c) {
    return `<div class="brief results testing">
      ${standingReport(s.standing, m, c.previous)}
      <div class="attempts">${line(m, side, false, 'standing')}${line(c.previous, side, true, 'standing')}</div>
      <div class="actions">${s.receiver ? '<button class="gold" id="commander-lab" data-act="commander-lab" aria-haspopup="dialog">Try a different tactic →</button>' : ''}<button class="${s.receiver ? '' : 'gold'}" id="restore-orders" data-act="return">Return to ${exact(s.standing.start)} →</button></div>
      ${impactReport(impact(s.standing, m, c.previous, s.activity))}
      ${runDown(s.standing)}
      ${troopReport(s.activity, m, s.standing)}
      ${changes(m, c, side, 'standing')}
      <button data-act="share" class="text" id="share">Save standing order notes ↓</button></div>`;
  }
  if (s.trial && c) {
    return `<div class="brief results testing">
     <div class="top"><span class="kicker">Changed decision</span><span>${exact(s.trial.moment.tick)}</span></div>
     <h2>${s.trial.recall ? 'Testing one choice from memory' : 'Testing one reply'}</h2>
     <p class="decision-line">${description(s.trial)}</p>
     <p class="muted">Both battles start with ${title(m.directive, m.focus)} at ${exact(m.frames[0].tick)}. Only the choice at ${exact(s.trial.moment.tick)} was overridden.</p>
     <div class="attempts">${line(m, side, false, true)}${line(c.previous, side, true, true)}</div>
     ${trialReport(s)}
     ${changes(m, c, side, true)}
     <button data-act="share" class="text" id="share">Save test notes ↓</button></div>`;
  }
  const changed = c ? r.losses - c.previous.result.losses : 0;
  const actions = `<div class="actions">${s.moments?.length ? '<button id="test-decision" type="button" class="gold" data-act="test-decision">Test a reply →</button>' : ''}
 ${s.recollections?.length ? '<button type="button" id="test-memory" data-act="test-memory">What did memory change?</button>' : ''}
 <button type="button" ${s.moments?.length ? '' : 'class="gold"'} data-act="undo" id="another">Try another order</button>
 ${!m.auto && !c?.previous.auto ? '<button type="button" data-act="baseline" id="base">Compare with trained plan</button>' : ''}
 </div>`;
  return `<div class="brief results"><div class="top"><span class="kicker">Decision · ${time(m.frames[0].tick)}</span><span>${exact(r.tick)} finish</span></div>
 ${
   c
     ? `<h2>Two attempts</h2><div class="attempts">${line(m, side, false)}${line(c.previous, side, true)}</div>
 <p>${changed ? 'Your latest plan resulted in ' + number(Math.abs(changed)) + (changed > 0 ? ' more' : ' fewer') + ' casualties.' : 'Both plans had the same casualty count.'} Select either attempt to see its replay. The map keeps the same time where possible.</p>
 ${s.moments?.length ? '<p class="muted">Revisit a later decision by either army. Test one different order and keep both original attempts.</p>' : ''}${actions}${changes(m, c, side)}`
     : `
 <h2>${title(m.directive, m.focus)}</h2>
 <p>${m.auto ? 'You delegated this decision to the trained team.' : 'You changed the plan for this decision.'} The trained team made all later decisions.</p>
 <div class="scores"><div><small>Your score</small><b>${points(r.own)}</b><small>${number(r.losses)} casualties<br>${number(r.withdrawn)} withdrew</small></div>
 <span>–</span><div><small>Rival score</small><b>${points(r.other)}</b><small>${number(r.otherLosses)} casualties<br>${number(r.otherWithdrawn)} withdrew</small></div></div>
 <p class="muted">${tag(causes[r.reason] ?? r.reason)} · exact control ${(r.own / 20).toFixed(2)} vs ${(r.other / 20).toFixed(2)} seconds.</p>
 ${actions}<p>Return to ${time(m.frames[0].tick)} and finish again to see the first movement, casualty and enemy order that changed.</p>`
 }
 <button data-act="share" class="text" id="share">Save battle notes ↓</button></div>`;
}
export function transport(m: Replay) {
  return `<button id="play" data-act="play">Play 8×</button>
 <label class="sr" for="scrub">Replay time</label><input type="range" value="0" min="0" max="${m.frames.length - 1}" step="1" id="scrub"/>
 <span id="clock"></span>`;
}
export function movieReport(s: State, m: Replay) {
  const a = m.result,
    own = s.setup.side;
  if (s.standing) {
    const current = m === s.movie;
    if (s.receiver?.selected !== undefined) {
      const menu = s.receiver;
      return `<p>${current ? 'Test' : 'Original'} · ${tactic(menu.options[current ? s.receiver.selected : menu.normal].id)} · ${status(a.winner, own)} at ${exact(a.tick)}</p>
       <button id="switch-attempt" class="text" data-act="toggle-attempt">${current ? 'Show original' : 'Show test'} →</button>`;
    }
    return `<p>${current ? 'With' : 'Without'} standing order · ${status(a.winner, own)} at ${exact(a.tick)}</p>
      <button id="switch-attempt" class="text" data-act="toggle-attempt">${current ? 'Show without' : 'Show with'} order →</button>`;
  }
  return `<p>${s.trial ? (m === s.movie ? 'Test' : 'Original') : m === s.movie ? 'Latest' : 'Previous'} · ${title(m.directive, m.focus)} · ${status(a.winner, own)} at ${exact(a.tick)}</p>${s.comparison ? '<button id="switch-attempt" class="text" data-act="toggle-attempt">' + (s.trial ? (m === s.movie ? 'Show original →' : 'Show test →') : 'Switch attempt →') + '</button>' : ''}
 <p>${front.map((slot, i) => slot + ' · ' + tactic(m.tactics[i])).join(' &nbsp; / &nbsp; ')}</p>`;
}
export function inspectMovie(m: Replay, i: number, selected: number) {
  const group = m.groups.find((f) => f.unit === selected);
  const r = m.frames[i];
  const roleText = group ? role(group.kind) : '';
  const issued = group
    ? m.orders[group.side].filter((t) => t.tick <= r.tick && t.units.some((x) => x.unit === selected)).at(-1)
    : undefined;
  const job = issued?.units.find((t) => t.unit === selected);
  return `<label class="selector"><span class="sr">Inspect replay formation</span>
 <select id="inspect"><option value="-1">Inspect both armies</option>${sides
   .map(
     (name, side) =>
       `<optgroup label="${name}">${m.groups
         .filter((u) => u.side === side)
         .map(
           (u) =>
             `<option value="${u.unit}" ${u.unit === selected ? 'selected' : ''}>${name} ${code(u.unit)} · ${tag(u.name)}</option>`,
         )
         .join('')}</optgroup>`,
   )
   .join('')}</select></label>
 ${group ? `<div id="metrics"><b>${roleText}</b> · ${r.bodies[selected * 3 + 2]}/${group.initial} on field<br>${job && issued ? 'Last order · ' + exact(issued.tick) + ' · ' + work(m, job) : 'No new assignment in this replay.'}</div>` : '<div class="muted">Select a counter to see its last order.</div>'}`;
}
export function below(s: State, r = s.last) {
  return (
    (r ? summary(r) : '') +
    (!s.end
      ? `<section class="explainer"><h3>Hold the golden circle</h3>
 <p>Bring at least ${number(s.live!.view.minimum)} troops inside and outnumber your rival there by more than 10%. Each second in control earns one point. You keep it if you lose the circle.</p></section>`
      : '')
  );
}

/** Portable human-readable receipts. This is not a loadable game save. */
export function notes(s: State) {
  const test = s.receiver?.selected !== undefined;
  const lines = [
    'BattleLab · Field command',
    JSON.stringify(s.setup),
    'Scores are whole seconds. One second is 20 simulation ticks.',
    ...(test && s.receiver && s.standing && s.movie && s.comparison
      ? [
          'One commander tactic',
          ...commandNotes(s.receiver, s.standing, s.movie, s.comparison.previous, s.activity),
        ]
      : s.standing && s.movie
        ? ['Standing order', ...receipt(s.standing, s.movie).lines]
        : []),
    ...(s.standing && s.movie && s.comparison
      ? impact(s.standing, s.movie, s.comparison.previous, s.activity)
      : []),
    ...(s.trial ? ['Replay of one decision', description(s.trial), 'All later decisions are free.'] : []),
  ];
  for (const [which, m] of [
    [test ? 'Test tactic' : s.standing ? 'With standing order' : s.trial ? 'Test' : 'Latest', s.movie],
    [
      test ? 'Original tactic' : s.standing ? 'Without standing order' : s.trial ? 'Original' : 'Previous',
      s.comparison?.previous,
    ],
  ] as const) {
    if (!m) continue;
    const r = m.result;
    lines.push(
      '',
      which + ' · ' + (m.auto ? 'Trained plan' : 'Player plan') + ' · ' + m.label,
      m.tactics.map((name, i) => front[i] + ' ' + name).join(', '),
      status(r.winner, s.setup.side) +
        ' · ' +
        points(r.own) +
        '–' +
        points(r.other) +
        ' at ' +
        exact(r.tick) +
        ' · ' +
        r.losses +
        ' own losses, ' +
        r.otherLosses +
        ' rival losses, ' +
        r.withdrawn +
        ' withdrew on our side, ' +
        r.otherWithdrawn +
        ' on the other side',
    );
    if (s.standing?.order)
      lines.push(
        'Execution at ' + exact(s.standing.order.tick),
        ...pathNotes(s.standing, m === s.movie),
        'All orders',
      );
    for (const t of m.orders[s.setup.side]) {
      for (const side of [s.setup.side, 1 - s.setup.side]) {
        for (const x of m.orders[side].find((r) => r.tick === t.tick)!.units)
          lines.push(
            exact(t.tick) +
              ' · ' +
              sides[side] +
              ' · ' +
              front[x.slot] +
              ' · ' +
              work(m, x) +
              ' · ' +
              x.x.toFixed(1) +
              ', ' +
              x.z.toFixed(1) +
              ' m',
          );
      }
    }
  }
  if (s.movie && s.standing) lines.push(...troopNotes(s.activity, s.movie, s.standing, test));
  if (s.comparison) {
    const c = s.comparison;
    lines.push(
      '',
      'First different accepted work on our side ' +
        (c.own ? exact(c.own.tick) : 'none') +
        ', opposing side ' +
        (c.rival ? exact(c.rival.tick) : 'none'),
      'Change in losses for our army ' + signed(s.end!.losses - c.previous.result.losses),
    );
  }
  return lines.join('\n') + '\n';
}
