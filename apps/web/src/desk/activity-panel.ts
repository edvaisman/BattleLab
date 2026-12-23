import type { Activity, Matched, Line } from './activity.js';
import type { Replay } from './comparison.js';
import type { Standing } from './standing.js';
import { code, tag, role, order, number } from './presentation.js';
import { exact, front } from './rules.js';

const labels: Record<Line['intent'], string> = {
  guard: 'Guard',
  recover: 'Recover',
  contest: 'Contest',
  join: 'Advance',
  hold: 'Hold',
  circle: 'Reposition',
  rotate: 'Rotate pairs',
  reform: 'Reform',
  return: 'Return',
  leave: 'Withdraw',
  prepare: 'Gather pace',
  commit: 'Commit',
  relay: 'Pass markers',
  wait: 'Wait',
};
const sec = (ticks: number) => Number((ticks / 20).toFixed(2)) + ' s';
const total = (x: Activity, k: Line['intent']) =>
  x.sequence.reduce((sum, q) => sum + (q.intent === k ? q.duration : 0), 0);
const timeRows = (a: Matched) => [...new Set([...a.now.sequence, ...a.then.sequence].map((q) => q.intent))];
function values(a: Matched, s: Standing) {
  const { unit, now, then } = a;
  const method = (x: Standing['assigned']) => {
    const plan = x.find((t) => t.unit === unit);
    return plan ? order(plan.method ?? plan.task) : 'No change';
  };
  const sector = (x: Standing['assigned']) => {
    const plan = x.find((t) => t.unit === unit);
    return plan ? front[plan.slot] : '—';
  };
  const nearest = (n?: number) => (n === undefined ? '—' : n.toFixed(1) + ' m');
  const rows: [string, string, string][] = [
    ['Command', sector(s.assigned), sector(s.without)],
    ['Order', method(s.assigned), method(s.without)],
    ['On field at end', number(now.present), number(then.present)],
    ['Avg. in circle', now.meanInside.toFixed(1), then.meanInside.toFixed(1)],
    ['Nearest to post', nearest(now.nearest), nearest(then.nearest)],
    ['Distance moved', now.travel.toFixed(1) + ' m', then.travel.toFixed(1) + ' m'],
  ];
  if (now.fired || then.fired)
    rows.push(
      ['Shots fired', number(now.fired), number(then.fired)],
      ['Support shots', number(now.support), number(then.support)],
    );
  if (now.blocked || then.blocked) rows.push(['Hits blunted', number(now.blocked), number(then.blocked)]);
  for (const k of timeRows(a)) rows.push([labels[k], sec(total(now, k)), sec(total(then, k))]);
  return rows;
}
function ending(a: Matched, testing: boolean) {
  const i = a.stop[0] === 'paired' ? 1 : 0;
  const why = a.stop[i];
  const which =
    a.stop[0] === a.stop[1]
      ? 'both runs'
      : testing
        ? i
          ? 'the original'
          : 'the test'
        : i
          ? 'the run without the order'
          : 'the run with the order';
  if (why === 'limit') return 'The full 20 seconds elapsed.';
  if (why === 'ending') return 'The battle ended in ' + which + '.';
  return (
    (why === 'unavailable' ? 'The formation became unavailable in ' : 'A new order arrived in ') + which + '.'
  );
}
function unitReport(a: Matched, m: Replay, s: Standing, testing: boolean) {
  const labels = testing ? ['Test', 'Original'] : ['With', 'Without'];
  const g = m.groups[a.unit];
  const header = `<h4>${code(a.unit)} · ${tag(g.name)}</h4><span class="formation-role">${role(g.kind)} · ${number(a.now.from)} on field at ${exact(a.start)}</span>`;
  if (!a.ticks) return `<section>${header}<p>No shared time on the task. ${ending(a, testing)}</p></section>`;
  const help =
    a.now.fired || a.then.fired
      ? '<p>Support shots target an area near a linked formation under pressure. They can miss.</p>'
      : '';
  const name = tag(g.name);
  return `<section data-troops="${a.unit}">
    ${header}
    <table><caption>Same ${sec(a.ticks)} in each battle</caption><thead><tr><th scope="col">${exact(a.start)} onward</th><th scope="col">${labels[0]}</th><th scope="col">${labels[1]}</th></tr></thead>
    <tbody>${values(a, s)
      .map(([k, x, y]) => `<tr><th scope="row">${k}</th><td>${x}</td><td>${y}</td></tr>`)
      .join('')}</tbody></table>
    <div class="activity-actions">${labels.map((t, i) => `<button type="button" data-act="activity" data-earlier="${i}" data-id="${a.unit}" aria-label="Watch ${name} ${testing ? 'in the ' + t.toLowerCase() : t.toLowerCase() + ' standing order'} from ${exact(a.start)}">${t} ${testing ? 'tactic' : 'order'} →</button>`).join('')}</div>
    <p>${ending(a, testing)}</p>${help}</section>`;
}
export function troopReport(activity: Matched[] | undefined, m: Replay, s: Standing, testing = false) {
  if (!activity?.length) return '';
  return `<details class="troop-report"><summary>What did the troops do?</summary><p>Follow the same formation in both battles. Compare up to 20 seconds, stopping when either assignment ends. A formation can fight or hold ground on the way.</p>
 ${activity.map((a) => unitReport(a, m, s, testing)).join('')}
 <p>Distance follows the formation center. A dash means no new order. The last rows show time spent on each action. Average presence in the circle alone does not earn points.</p></details>`;
}
export function troopNotes(activity: Matched[] | undefined, m: Replay, s: Standing, testing = false) {
  if (!activity?.length) return [];
  const lines = [
    '',
    testing ? 'Formation activity · test / original' : 'Formation activity · with order / without order',
  ];
  for (const a of activity) {
    lines.push(
      '',
      m.groups[a.unit].name +
        ' · ' +
        a.now.from +
        ' on field at ' +
        exact(a.start) +
        ' · ' +
        sec(a.ticks) +
        ' compared',
      ending(a, testing),
    );
    if (a.ticks) for (const [label, x, y] of values(a, s)) lines.push(label + ' · ' + x + ' / ' + y);
  }
  if (activity.some((a) => a.now.fired || a.then.fired))
    lines.push('Support shots are aimed near a partner under pressure. They can miss.');
  return lines;
}
