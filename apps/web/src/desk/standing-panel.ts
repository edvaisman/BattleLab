import type { Replay } from './comparison.js';
import { code, tag, title, plur, number, event, order } from './presentation.js';
import { exact, front } from './rules.js';
import { differences } from './order-difference.js';
import { triggers, replies, sectors, windows, type Standing, type Instruction } from './standing.js';

export const suggestion: Instruction = { trigger: 'pressure', sector: -1, reply: 'reinforce', seconds: 60 };
const messages = {
  pressure: 'pressure',
  losses: 'losses',
  either: 'pressure or losses',
  sighting: 'an enemy sighting',
};
const areas = (n: number) => (n < 0 ? 'Any command' : front[n]);
export function sentence(r: Instruction) {
  const place = r.sector < 0 ? 'any command' : 'the ' + areas(r.sector).toLowerCase();
  const response = r.reply === 'press' ? 'press there' : r.reply + ' it';
  return (
    `If ${place} reports ${messages[r.trigger]}, ${response}.` +
    (r.fallback ? ' If no transfer is available, protect or press there instead.' : '')
  );
}
export function planner(r: Instruction, tick: number, choice: string) {
  const options = <T extends string | number>(keys: readonly T[], active: T, label: (t: T) => string) =>
    keys.map((t) => `<option value="${t}" ${active === t ? 'selected' : ''}>${label(t)}</option>`).join('');
  return `<form id="watch">
  <p>Both battles start with <b>${choice} at ${exact(tick)}</b>. Only one gets this instruction.</p>
  <div class="formrow"><label>Watch for<select id="watch-trigger" name="trigger">${options(triggers, r.trigger, (k) => ({ pressure: 'Pressure', losses: 'Losses', either: 'Pressure or losses', sighting: 'Enemy sighting' })[k])}</select></label>
  <label>Reported by<select id="watch-sector" name="sector">${options(sectors, r.sector, areas)}</select></label></div>
  <div class="formrow watch-response"><label>Then<select name="reply" id="watch-reply">${options(replies, r.reply, (k) => title(k, -1))}</select></label>
  <label>Wait up to<select id="watch-seconds" name="seconds">${options(windows, r.seconds, (k) => k + ' seconds')}</select></label></div>
  <label id="local-option" ${r.reply === 'reinforce' ? '' : 'hidden'}><input type="checkbox" id="watch-local" name="local" ${r.fallback ? 'checked' : ''}><span><b>Use local troops if help is unavailable</b><small>The General can choose Protect or Press there. This ends the wait and can change orders elsewhere.</small></span></label>
  <div id="standing-preview" aria-live="polite">${preview(r, tick)}</div>
  <p class="watch-help">The General acts once on a fresh report if the order is available. You can return to this turn.</p>
  <button type="submit" id="run-standing" class="gold">Compare both battles →</button></form>`;
}
export function preview(r: Instruction, start: number) {
  return `<b>${sentence(r)}</b><small>Expires at ${exact(start + r.seconds * 20)} · first available decision</small>`;
}
const formation = (m: Replay, i: number) => code(i) + ' · ' + m.groups[i].name;
export function receipt(l: Standing, m: Replay) {
  const a = l.order,
    signal = a?.signal ?? l.first?.signal;
  const reply = a?.local?.choice ?? l.rule.reply;
  const titleLine = !a
    ? l.first
      ? 'Order unavailable'
      : m.result.tick < l.expires
        ? 'Battle ended first'
        : 'Order expired'
    : a.changed
      ? title(reply, a.signal.sector) + ' at ' + exact(a.tick)
      : 'Already in the plan';
  const lines = [sentence(l.rule), 'Issued at ' + exact(l.start) + ' · expires at ' + exact(l.expires)];
  if (signal) {
    lines.push(
      formation(m, signal.source) +
        ' reported ' +
        messages[signal.cause] +
        ' for the ' +
        areas(signal.sector).toLowerCase() +
        '.',
      'Observed ' +
        exact(signal.observed) +
        ' → received ' +
        exact(signal.received) +
        ' → reviewed ' +
        exact(a?.tick ?? l.first!.tick) +
        '.',
    );
  } else
    lines.push(
      l.reviews
        ? 'No qualifying report was available when the General had a choice.'
        : 'The General had no new choice while the instruction was in effect.',
    );
  if (a) {
    if (a.local) {
      const options = a.local.options.map((id) => title(id, a.signal.sector));
      lines.push(
        'No transfer was available for the matching reports. ' +
          (options.length === 1
            ? 'The only local option was ' + options[0] + '.'
            : 'The trained General could choose ' + options.join(' or ') + '.'),
      );
    }
    lines.push(
      a.changed
        ? 'The General changed from ' +
            title(a.original.id, a.original.focus) +
            ' to ' +
            title(reply, a.signal.sector) +
            '.'
        : 'The General chose ' +
            title(reply, a.signal.sector) +
            ' independently. The instruction changed nothing.',
    );
    if (a.local) {
      const delta = differences(
        l.without.filter((x) => x.slot === a.signal.sector),
        l.assigned.filter((x) => x.slot === a.signal.sector),
      );
      const changed = delta.after.map((x) => formation(m, x.unit));
      const kept = delta.before
        .filter((x) => !delta.after.some((y) => y.unit === x.unit))
        .map((x) => formation(m, x.unit));
      if (changed.length) lines.push('New or changed local orders went to ' + changed.join(', ') + '.');
      if (kept.length)
        lines.push('These formations received no new local order this time · ' + kept.join(', ') + '.');
      if (!changed.length && !kept.length)
        lines.push('The reporting command received the same assignments in both battles.');
    }
    for (const t of a.transfers)
      lines.push(
        formation(m, t.unit) +
          ' · ' +
          (t.from === -1 ? 'Reserve' : t.from < 0 ? 'Returning' : areas(t.from)) +
          ' → ' +
          areas(t.to) +
          '.',
      );
    lines.push(
      'Accepted formation orders at ' +
        exact(a.tick) +
        ' · ' +
        l.assigned.length +
        ' with, ' +
        l.without.length +
        ' without.',
    );
  }
  if (l.blocked && l.first)
    lines.push(
      'No legal match at ' +
        exact(l.first.tick) +
        (l.blocked === 1 ? '.' : ' or at ' + plur(l.blocked - 1, 'later review') + '.'),
    );
  return { titleLine, lines };
}
export function pathNotes(l: Standing, withOrder: boolean) {
  return (withOrder ? l.execution : l.ordinary).map(
    (x) =>
      x.name +
      ' · ' +
      order(x.method) +
      ' · ' +
      event(x) +
      ' · distance to target ' +
      x.startDistance.toFixed(1) +
      ' m at issue, ' +
      x.closest.toFixed(1) +
      ' m closest.',
  );
}
export function runDown(l: Standing, testing = false) {
  if (!l.order || (!l.execution.length && !l.ordinary.length)) return '';
  const detail = (previous: boolean) => {
    const tracks = previous ? l.ordinary : l.execution;
    const choices = tracks
      .map((x) => {
        const when = x.arrived ?? x.lost ?? x.replaced ?? x.end;
        return `<button class="track-order" type="button" data-act="track" data-id="${x.unit}" data-earlier="${Number(previous)}"><span><b>${tag(x.name)} · ${order(x.method)}</b><small>${event(x)} · nearest ${x.closest.toFixed(1)} m</small></span><span>${exact(when)} →</span></button>`;
      })
      .join('');
    return `<h4>${testing ? (previous ? 'Original tactic' : 'Test tactic') : previous ? 'Without order' : 'With order'}</h4>${choices || '<p>No new assignment.</p>'}`;
  };
  return `<details class="standing-work"><summary>Did the formations get there?</summary><p>Follow an order on the replay. Arrival means passing within 12 m before a new order or retreat. Ground still has to be held.</p>${detail(false)}${detail(true)}</details>`;
}
export function standingReport(l: Standing, m: Replay, other: Replay) {
  const { titleLine, lines } = receipt(l, m);
  const losses = m.result.losses - other.result.losses;
  const difference = losses
    ? 'With this order you suffered ' +
      number(Math.abs(losses)) +
      (losses < 0 ? ' fewer' : ' more') +
      ' casualties.'
    : 'Both runs cost you the same number of casualties.';
  return `<div class="top"><span class="kicker">Standing order</span><span>${exact(l.start)} – ${exact(l.expires)}</span></div>
    <h2>${titleLine}</h2><p class="decision-line">${lines[0]}</p>
    <div class="mail-log">${lines
      .slice(2)
      .map((line) => `<p>${tag(line)}</p>`)
      .join('')}</div>
    <p class="muted">Both start with ${title(m.directive, m.focus)} at ${exact(l.start)}. ${l.order?.changed ? difference : 'The two final game states match exactly.'}</p>`;
}
