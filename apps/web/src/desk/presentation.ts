import type { State } from './engine.js';
import type { Draft, Directive } from './plans.js';
import type { Picture, Debrief, Movement } from './report.js';
import type { Replay, Work } from './comparison.js';
import { fields, rivals, teams, sides, front, exact, time, type Duration, type Setup } from './rules.js';

export const number = (n: number) => n.toLocaleString('en-US');
export const points = (t: number) => Math.floor(t / 20);
export const tag = (p: string) =>
  p
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
export const plur = (n: number, s: string) => n + ' ' + s + (n === 1 ? '' : 's');
export const code = (id: number) => String((id % 10) + 1).padStart(2, '0');
export const short = (name: string) => tag(name.split(' · ').at(-1)!);
export const signed = (v: number) => (v > 0 ? '+' : '') + number(v);
export const status = (winner: number, side: number) =>
  winner === 2 ? 'Draw' : winner === side ? 'Victory' : 'Defeat';
const posture: Record<string, string> = {
  continue: 'Keep orders',
  deploy: 'Commit reserves',
  press: 'Press',
  protect: 'Protect',
  reinforce: 'Reinforce',
  regroup: 'Regroup',
  search: 'Scout',
};
const tactics: Record<string, string> = {
  continue: 'Carry on',
  deploy: 'Place arrivals',
  near: 'Hold near edge',
  drive: 'Drive forward',
  spread: 'Spread out',
  combine: 'Combine arms',
  rotate: 'Give relief',
  sweep: 'Turn flank',
  search: 'Scout',
};
const words: Record<string, string> = {
  anchor: 'Hold',
  push: 'Advance',
  brace: 'Brace',
  paired: 'Pair up',
  screen: 'Screen',
  sweep: 'Sweep',
  cover: 'Cover',
  rest: 'Recover',
  secure: 'Secure',
  wing: 'Flank',
  relieve: 'Relieve',
  rally: 'Rally',
  support: 'Support',
  reserve: 'Reserve',
  search: 'Scout',
  prepare: 'Prepare',
  move: 'Move',
};
const kit: Record<string, string> = {
  warden: 'Heavy cavalry',
  outrider: 'Mounted archers',
  block: 'Spear infantry',
  spear_phalanx: 'Spear infantry',
  relay: 'Foot archers',
  archer: 'Foot archers',
  archers: 'Foot archers',
};
const message: Record<string, string> = {
  pressure: 'under pressure',
  losses: 'taking losses',
  blocked: 'approach blocked',
  empty: 'out of ammunition',
  withdrawal: 'pulling back',
  partner: 'lost contact with a partner',
  deadline: 'running out of time',
};
export const title = (id: string, focus: number) =>
  tag(posture[id] ?? id) + (focus >= 0 ? ' ' + front[focus].toLowerCase() : '');
export const tactic = (id: string) => tag(tactics[id] ?? id);
export const order = (id: string) => tag(words[id] ?? id);
export const unit = (view: Picture, id: number) => tag(view.units.find((f) => f.unit === id)!.name);
export const role = (id: string) => tag(kit[id] ?? id);
export const work = (movie: Replay, x: Work) =>
  tag(movie.groups[x.unit].name) +
  ' · ' +
  order(x.method ?? x.task).toLowerCase() +
  (x.partner >= 0 ? ' with ' + tag(movie.groups[x.partner].name) : '');
export const badge = (id: number, side: number) =>
  '<span class="sig side' + side + '">' + code(id) + '</span>';
export const star = '<span class="star" aria-label="Trained choice">★</span>';
export function heading(s: State) {
  const a = s.setup,
    side = a.side;
  const main =
    s.live || s.comparison ? fields[a.field] : status(s.end!.winner, side) + ' at ' + fields[a.field];
  return `<div class="page-head"><div><div class="kicker">${s.standing ? 'Standing order' : s.trial ? 'Test one reply' : s.comparison ? 'Compare two endings' : s.end ? 'After the battle' : 'Field command'} <span class="orn">✦</span> ${s.live ? '3,000 troops' : 'Both armies revealed'}</div>
 <h1 tabindex="-1" id="mission">${main}</h1></div>
 <div class="versus${a.team ? ' with-team' : ''}"><span><i class="swatch side${side}"></i>${sides[side]} <small>You${a.team ? ' · ' + teams[a.team] : ''}</small></span><em>vs</em>
 <span><i class="swatch side${1 - side}"></i>${sides[1 - side]} <small>${rivals[a.rival]}</small></span></div></div>`;
}
function bar(value: number, target: number, side: number, who: string) {
  return `<div class="side${side} meter"><span>${who} <strong>${points(value)}</strong></span>
 <span class="track"><i style="width:${Math.min(100, (100 * value) / target)}%"></i></span></div>`;
}
export function score(setup: Setup, own: number, other: number, target: number) {
  return (
    bar(own, target, setup.side, 'You') +
    `<div class="target">First to ${points(target)}</div>` +
    bar(other, target, 1 - setup.side, rivals[setup.rival])
  );
}
export function signal(v: Picture) {
  const c = v.contact;
  const d = v.messages.at(-1);
  const lead =
    v.zone.leader === 'own'
      ? 'You control the circle'
      : v.zone.leader === 'other'
        ? 'Rival controls the circle'
        : 'Control undecided';
  const detail = c
    ? unit(v, c.source) +
      ' saw enemy troops at ' +
      exact(c.observed) +
      '. Report arrived at ' +
      exact(c.received) +
      '.'
    : 'No current enemy sighting. A quiet sector may still be occupied.';
  return `<div class="dispatch"><div class="bulletin">
 <span class="kicker">${d || c ? 'Field report' : 'Orders due'} · ${time(v.tick)}</span>
 <button type="button" class="text" data-act="reports">All reports →</button></div>
 <h2>${d ? unit(v, d.source) + ' · ' + tag(message[d.cause] ?? d.cause) : c ? unit(v, c.source) + ' spotted movement' : lead}</h2>
 <p>${detail}</p></div>`;
}
export function reports(v: Picture) {
  return `<p>Your General sees your formations, the public score and messages that have reached headquarters. Enemy sightings expire six seconds after observation.</p>
 <div class="fact"><b>Inside the circle</b><span>${number(v.inside)} of ${number(v.present)} present</span></div>
 <div class="fact"><b>Current minimum</b><span>${number(v.minimum)} troops</span></div>
 <div class="fact"><b>Time left</b><span>${exact(v.remaining)}</span></div>
 <h3>Latest sighting</h3>${v.contact ? `<p>${unit(v, v.contact.source)} saw ${v.contact.engaged ? 'an engagement' : 'enemy troops'} at ${exact(v.contact.observed)}. Headquarters received it at ${exact(v.contact.received)}. The diamond marks that old position.</p>` : '<p>No current sighting.</p>'}
 <h3>Friendly messages</h3>${v.messages.map((d) => `<p><b>${unit(v, d.source)}</b> · ${tag(message[d.cause] ?? d.cause)}<br>Observed ${exact(d.observed)} · delivered ${exact(d.received)}</p>`).join('') || '<p>No current dispatches.</p>'}`;
}
const source = (s: number) => (s === -1 ? 'reserve' : s === -2 ? 'returning' : front[s].toLowerCase());
function brief(a: Directive, v: Picture) {
  const movement = a.moves.map(
    (t) => `${unit(v, t.unit)} · ${source(t.from)} → ${front[t.to].toLowerCase()}`,
  );
  if (movement.length) return movement.join('<br>');
  const parts = a.goal.split(' · ');
  return tag(parts.length > 1 && parts[0] === front[a.focus] ? parts[1] : parts[0]);
}
function commander(c: Draft['commanders'][number], v: Picture) {
  const t = c.options[c.index];
  const pick =
    c.options.length > 1
      ? `<label class="tactic">Tactic <select id="tactic" data-slot="${c.slot}" aria-label="${front[c.slot]} commander tactic">${c.options.map((o, i) => `<option value="${i}" ${i === c.index ? 'selected' : ''}>${tactic(o.id)}${i === c.normal ? ' ★' : ''}</option>`).join('')}</select></label>`
      : '<span class="muted">Only available tactic</span>';
  return `<div class="commander"><div class="tacticrow">${pick}<span>${plur(t.orders.length, 'new order')}</span></div>
 ${
   t.orders.length
     ? `<ul class="work">${t.orders
         .map(
           (
             o,
           ) => `<li><button type="button" data-act="unit" data-id="${o.unit}">${badge(o.unit, v.side)} <span><strong>${unit(v, o.unit)}</strong>
 <small>${short(o.reason)}${o.partner >= 0 ? ' · with ' + unit(v, o.partner) : ''}</small></span></button></li>`,
         )
         .join('')}</ul>`
     : `<p>${c.members.length ? 'Continue existing assignments.' : 'No formations assigned.'}</p>`
 }
 ${c.members.length ? `<details><summary>All ${c.members.length} under ${front[c.slot].toLowerCase()} command</summary><div class="roster">${c.members.map((i) => `<button data-act="unit" data-id="${i}">${badge(i, v.side)} ${unit(v, i)}</button>`).join('')}</div></details>` : ''}</div>`;
}
export function panel(s: State, slot: number, duration: Duration) {
  const { view: v, plan: p } = s.live!,
    army = p.army,
    a = army.options[army.index];
  const changed = army.index !== army.normal || p.commanders.some((c) => c.index !== c.normal);
  const count = p.commanders.reduce((n, c) => n + c.options[c.index].orders.length, 0);
  return (
    signal(v) +
    `<div class="brief">
 <div class="top"><h2>Your order</h2><button class="text" data-act="reset" id="reset" ${changed ? '' : 'disabled'}>${star} ${changed ? 'Use trained plan' : 'Trained plan'}</button></div>
 <div id="options-army" class="orders" role="group" aria-label="General’s orders">${army.options.map((o, i) => `<button type="button" data-act="plan" data-choice="${i}" aria-pressed="${i === army.index}" id="army-${i}">${title(o.id, o.focus)}${i === army.normal ? star : ''}</button>`).join('')}</div>
 <div id="purpose">${brief(a, v)}</div>
 <button type="button" id="standing-plan" data-act="standing-plan" aria-haspopup="dialog"><span>Set a standing order</span><span aria-hidden="true">→</span></button>
 <div class="top sub"><h3>Commanders</h3><span>${plur(count, 'new order')}</span></div>
 <div class="tabs" role="group" aria-label="Inspect a commander">${p.commanders.map((c) => `<button type="button" data-act="slot" data-id="${c.slot}" aria-pressed="${c.slot === slot}" id="slot-${c.slot}"><strong>${front[c.slot]}<span>${c.options[c.index].orders.length || '–'}</span></strong><small>${tactic(c.options[c.index].id)}${c.normal !== c.index ? ' *' : ''}</small></button>`).join('')}</div>
 ${commander(p.commanders[slot], v)}
 ${s.retry ? '<p class="comparehint">Finish from here to compare with your previous attempt.</p>' : ''}
 </div><div class="submit"><label for="advance">Next pause
 <select id="advance">${([100, 300, 600, 'end'] as const).map((i) => `<option value="${i}" ${duration === i ? 'selected' : ''}>${i === 'end' ? 'Finish battle' : 'In ' + i / 20 + ' seconds'}</option>`).join('')}</select></label>
 <button type="button" class="gold" id="send" data-act="issue">${count ? 'Send orders' : 'Continue'} <span aria-hidden="true">→</span></button></div>`
  );
}
export function inspection(v: Picture, d: Draft, id: number) {
  const q = v.units.find((u) => u.unit === id);
  const c = d.commanders.find((c) => c.members.includes(id));
  const a = c?.options[c.index].orders.find((o) => o.unit === id);
  const status = q
    ? !q.people
      ? 'Gone'
      : q.locked
        ? 'Player hold'
        : q.recovering
          ? 'Regrouping'
          : q.held
            ? 'In reserve'
            : !q.ready
              ? 'Unavailable'
              : order(q.method ?? q.task)
    : '';
  return `<label class="selector"><span class="sr">Inspect formation</span>
 <select id="inspect"><option value="-1">Inspect a formation</option>${v.units.map((u) => `<option value="${u.unit}" ${u.unit === id ? 'selected' : ''}>${code(u.unit)} · ${tag(u.name)}</option>`).join('')}</select></label>${
   q
     ? `<div id="metrics"><b>${role(q.role)}</b> · ${number(q.people)}/${q.initial} · ${status}
 <br>${Math.round(q.stamina * 100)}% stamina · ${Math.round(q.stress * 100)}% stress${q.role === 'relay' || q.role === 'outrider' ? ' · ' + number(q.stock) + ' ammo' : ''}
 <br>${a ? 'Proposed · ' + short(a.reason) + ' · ' + Math.round(Math.hypot(q.x - a.x, q.z - a.z)) + ' m to target' : c ? 'Keep orders under ' + front[c.slot] : 'No new order'}</div>`
     : `<div class="figures"><span><strong>${number(v.present)}</strong> present</span><span><strong>${number(v.inside)}</strong> in circle</span><span><strong>${v.units.filter((x) => x.held && x.ready).length}</strong> in reserve</span></div>`
 }`;
}
export function event(m: Movement) {
  if (m.startDistance <= 12) return 'Started in reach';
  if (m.arrived) return 'Arrived ' + exact(m.arrived);
  if (m.lost) return (m.people ? 'Fell back ' : 'Lost ') + exact(m.lost);
  if (m.replaced) return 'Reassigned ' + exact(m.replaced);
  return 'Away from target';
}
export function summary(r: Debrief) {
  const more = r.reviews.length - 1;
  return `<div class="history panel"><div class="top"><span class="kicker">Sent at ${time(r.tick)}</span>
 <button class="text" data-act="review">Order details →</button></div>
 <h3>${title(r.choice, r.focus)} · ${plur(r.moves.length, 'order')} accepted</h3>
 <p>${r.moves.filter((m) => m.arrived).length} within 12 m of target at least once${more ? ' · ' + plur(more, 'later review') : ''}.</p></div>`;
}
export function reviewDetails(r: Debrief) {
  return `<p><b>${title(r.choice, r.focus)}</b> at ${exact(r.tick)} · ${r.automatic ? 'Trained plan' : 'Your plan'} · ${plur(r.commanderChanges, 'tactic change')}</p>
 <p>Control gained through ${exact(r.end)} · you ${((r.after[0] - r.before[0]) / 20).toFixed(2)} s, rival ${((r.after[1] - r.before[1]) / 20).toFixed(2)} s.</p>
 <h3>Accepted orders</h3>${
   r.moves
     .map(
       (m) => `<article><div class="top"><b>${tag(m.name)}</b><span class="accent">${event(m)}</span></div>
 <p>${front[m.slot]} · ${short(m.reason)}<br>Distance to target · ${m.startDistance.toFixed(1)} m at issue, ${m.closest.toFixed(1)} m closest.</p></article>`,
     )
     .join('') || '<p>No new assignments. Existing orders stood.</p>'
 }
 <p class="muted">Arrival means the formation’s center came within 12 m while this order was active. An arrival alone doesn’t establish control.</p>
 ${
   r.reviews.length > 1
     ? `<details><summary>Later decisions · ${r.reviews.length - 1}</summary>
 ${r.reviews
   .slice(1)
   .map(
     (x) =>
       `<div class="fact"><b>${time(x.tick)}</b><span>${title(x.id, x.focus)} · ${plur(x.work.length, 'order')}</span></div>`,
   )
   .join('')}</details>`
     : ''
 }`;
}
