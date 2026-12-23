/** Public, end-only instructions for one legal counterfactual. No worker
 * inputs, hidden enemy locations or raw neural states leave the worker. */
import type { State } from './engine.js';
import type { Replay, Work } from './comparison.js';
import type { Moment, Alternative, Option, Trial } from './reconsider.js';
import { exact, front, rivals, sides } from './rules.js';
import { title, tactic, tag, badge, order, number } from './presentation.js';

function actor(slot: number) {
  return slot < 0 ? 'General' : front[slot] + ' commander';
}
const name = (slot: number, p: Option) => (slot === -1 ? title(p.id, p.focus) : tactic(p.id));
const label = (a: Alternative) => actor(a.slot) + ' · ' + name(a.slot, a.proposed);
function source(s: State, m: Moment) {
  return m.previous ? s.comparison!.previous : s.movie!;
}

function target(r: Replay, a: Work | undefined) {
  if (!a) return 'No new order';
  const next = order(a.method ?? a.task);
  const withUnit = a.partner < 0 ? '' : ' with ' + tag(r.groups[a.partner].name);
  return next + withUnit + ' · (' + a.x.toFixed(1) + ', ' + a.z.toFixed(1) + ')&nbsp;m';
}
function effect(r: Replay, { before, after }: Alternative['changes']) {
  const touched = new Set([...before, ...after].map((x) => x.unit));
  if (!touched.size) return '<span class="quiet">The assignments stay the same at this review.</span>';
  return Array.from(touched)
    .map((i) => {
      const a = before.find((x) => x.unit === i),
        b = after.find((x) => x.unit === i),
        g = r.groups[i];
      const head = a && b && a.slot !== b.slot ? ' · ' + front[a.slot] + ' → ' + front[b.slot] : '';
      return `<div class="change-order">${badge(i, g.side)}<div><b>${tag(g.name)}${head}</b>
 <small>${target(r, a)}</small><span>→ ${target(r, b)}</span></div></div>`;
    })
    .join('');
}
function historyPanel(slot: number, detail: Trial['recall']) {
  if (!detail) return '';
  const { previous, choices, stable } = detail;
  const count = previous.length;
  const when = exact(previous[count - stable]);
  const point =
    stable === 1
      ? `The last decision at ${when} was enough to recover the original choice.`
      : `The original choice held steady once we included the last ${stable} decisions, starting at ${when}.`;
  return `<section class="remember">
    <strong>How much history mattered?</strong>
    <p>${point}</p>
    <table class="recent"><thead><tr><th scope="col">Earlier decisions</th><th scope="col">Choice now</th></tr></thead><tbody>
    ${choices
      .map((x) => {
        const span = x.from === x.to ? String(x.from) : x.from + '–' + x.to;
        return `<tr><th scope="row">${x.to === 0 ? 'None' : x.from === 0 ? '0 to ' + x.to : 'Last ' + span}</th><td>${name(slot, x.choice)}</td></tr>`;
      })
      .join('')}
    </tbody></table>
    <details><summary>How we checked</summary>
    <p>We kept the current report and choices fixed. Each test gave a fresh copy of the network more of the earlier observations in their original order. Only reviews with a choice update memory.</p>
    <table><thead><tr><th scope="col">Time</th><th scope="col">Earlier choice</th></tr></thead>
      <tbody>${previous.map((t, i) => `<tr><th scope="row">${exact(t)}</th><td>${name(slot, detail.actions[i])}</td></tr>`).join('')}</tbody></table>
    <p>This measures one choice. It cannot tell us which detail the network remembered.</p></details>
    </section>`;
}
export function memoryPanel(s: State, index: number) {
  const r = s.recollections![index],
    a = r.alternative;
  return `<p class="swap"><small>${actor(a.slot)} at ${exact(r.tick)}</small>${name(a.slot, a.original)} → <b>${name(a.slot, a.proposed)}</b></p>
  ${effect(s.movie!, a.changes)}
  ${historyPanel(a.slot, r.recall)}
  <button type="button" class="gold" data-act="run-memory" id="run-memory">Try ${name(a.slot, a.proposed)} →</button>
  <p class="quiet">Only this choice is overridden. Both armies keep their reports and memory.</p>`;
}

export function memoryLab(s: State) {
  const rows = s.recollections!;
  return `<div class="reply-lab">
    <p>In your latest battle, these orders changed when we gave a copy of each leader the same report with no earlier memories.</p>
    <label>Decision to revisit<select id="which-memory">${rows
      .map(({ tick, alternative: a }, i) => `<option value="${i}">${exact(tick)} · ${actor(a.slot)}</option>`)
      .join('')}</select></label>
    <div id="memory-lab" aria-live="polite">${memoryPanel(s, 0)}</div>
    </div>`;
}
function information(s: State, m: Moment) {
  const r = source(s, m);
  const brief = r.councils.find((u) => u.tick === m.tick && u.side === m.side)!;
  function message(k: number) {
    const d = brief.messages[k];
    return 'the message from ' + tag(r.groups[d.source].name) + ' at ' + exact(d.received);
  }
  function cause(k: Moment['tests'][number]['signal']) {
    if (typeof k === 'number') return message(k);
    if (typeof k === 'object') return 'the ' + front[k.slot].toLowerCase() + ' commander’s memory';
    if (k === 'general') return 'the General’s memory';
    if (k === 'commanders') return 'the commanders’ memories';
    if (k === 'reports') return 'the sighting and all messages';
    if (k === 'dispatches')
      return brief.messages.length === 1 ? message(0) : 'all ' + brief.messages.length + ' messages';
    return 'the sighting at ' + exact(brief.sight!.received);
  }
  if (!m.tests.length) return '<p>No incoming reports or prior neural memory to test here.</p>';
  return `<details class="information"><summary>What influenced these orders?</summary>
 <p>Each check removes one source of information for this decision only. When you play to the end, both armies get their usual reports.</p>
 ${m.tests
   .map((t) => {
     const different = t.changes.before.length + t.changes.after.length;
     const line = `<span>Without ${cause(t.signal)}</span><em>${different ? 'Orders change' : 'Same orders'}</em>`;
     const select =
       t.match === undefined
         ? ''
         : `<p>One choice here gives those orders with all reports and memory intact.</p><button type="button" data-act="match" data-id="${t.match}">Select ${label(m.alternatives[t.match])} →</button>`;
     return different
       ? `<details ${typeof t.signal === 'object' ? `data-memory="${t.signal.slot}"` : ''}><summary class="probe">${line}</summary>${effect(r, t.changes)}${historyPanel(typeof t.signal === 'object' ? t.signal.slot : -1, t.recall)}${select}</details>`
       : `<div class="probe">${line}</div>${t.choice ? '<p class="quiet">The plan changes but produces the same orders.</p>' : ''}`;
   })
   .join('')}
 <p>Memory is what the trained leaders carry forward from earlier decisions. Open any changed order to see the difference. If one available choice matches it, you can select it to try in battle.</p></details>`;
}
export function lab(s: State, active: number) {
  return `<div class="reply-lab"><label>Decision to revisit
 <select id="which-turn">${s
   .moments!.map((m, i) => {
     const who = m.side === s.setup.side ? 'You' : 'Rival';
     return `<option value="${i}" ${i === active ? 'selected' : ''}>${exact(m.tick)} · ${who} · ${m.previous ? 'Previous' : 'Latest'}</option>`;
   })
   .join('')}</select></label>
 <div id="turn-lab">${turn(s, active)}</div></div>`;
}
export function turn(s: State, idx: number) {
  const m = s.moments![idx],
    r = source(s, m);
  return `<p class="quiet">${m.previous ? 'Previous' : 'Latest'} attempt · ${title(r.directive, r.focus)} at ${exact(r.frames[0].tick)}. ${m.side === s.setup.side ? 'Your trained team' : rivals[s.setup.rival]} commands ${sides[m.side]} at ${exact(m.tick)}.</p>
 ${information(s, m)}
 <label>Try this instead<select id="which-option">${m.alternatives.map((a, i) => `<option value="${i}">${a.slot === -1 ? 'General' : front[a.slot]} · ${name(a.slot, a.proposed)}</option>`).join('')}</select></label>
 <div id="replacement" aria-live="polite">${preview(s, idx, 0)}</div>
 <button id="run-test" class="gold" type="button" data-act="run-test">Play to the end →</button>
 <p class="quiet">You change one choice. Both armies make their own decisions from then on.</p>`;
}
export function preview(s: State, idx: number, i: number) {
  const m = s.moments![idx],
    r = source(s, m),
    a = m.alternatives[i];
  return `<p class="swap"><small>${actor(a.slot)}</small>${name(a.slot, a.original)} → <b>${name(a.slot, a.proposed)}</b></p>${effect(r, a.changes)}`;
}
export function description(t: Trial) {
  const { moment: m, alternative: a } = t;
  return (
    sides[m.side] +
    ' · ' +
    actor(a.slot) +
    ' at ' +
    exact(m.tick) +
    ' · ' +
    name(a.slot, a.original) +
    ' → ' +
    name(a.slot, a.proposed)
  );
}
export function trialReport(s: State) {
  const t = s.trial!,
    c = s.comparison!,
    x = s.end!,
    y = c.previous.result;
  const them = t.moment.side !== s.setup.side;
  const later = them ? c.own : c.rival;
  const n = x.losses - y.losses,
    w = x.withdrawn - y.withdrawn;
  const outcome = (w: number) => (w === 2 ? 'a draw' : w === s.setup.side ? 'a victory' : 'a defeat');
  const result =
    x.winner === y.winner
      ? x.winner === 2
        ? 'Both battles ended in a draw.'
        : x.winner === s.setup.side
          ? 'You won both battles.'
          : 'You lost both battles.'
      : 'The change turned ' + outcome(y.winner) + ' into ' + outcome(x.winner) + '.';
  const difference = (v: number, unit: string) =>
    !v
      ? 'the same number of ' + unit
      : number(Math.abs(v)) +
        (v > 0 ? ' more ' : ' fewer ') +
        (Math.abs(v) === 1 ? (unit === 'casualties' ? 'casualty' : 'withdrawal') : unit);
  return `<p>${result} Your army had ${difference(n, 'casualties')} and ${difference(w, 'withdrawals')}.</p>
 ${
   later
     ? `<button type="button" class="follow" data-act="jump" data-id="${later.tick}"><b>${exact(later.tick)}</b> ${them ? 'Your' : 'Enemy'} orders first changed →</button>`
     : `<p>${them ? 'Your' : 'Enemy'} orders stayed the same through ${exact(c.until)}.</p>`
 }
 ${t.recall && !c.motion && !c.lives && !c.casualties && !c.points ? '<p>The order changed. We found no difference in sampled positions, formation counts, casualties or control through ' + exact(c.until) + '.</p>' : ''}
 <div class="actions"><button type="button" class="gold" data-act="return" id="restore-pair">${t.recall ? 'Back to original replay' : 'Back to your two attempts'}</button></div>`;
}
