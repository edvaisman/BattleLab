/** Public evidence from a completed standing order. No council or model imports. */
import type { Matched } from './activity.js';
import type { Replay } from './comparison.js';
import { differences } from './order-difference.js';
import { code, number, order, plur, tactic, tag, work } from './presentation.js';
import type { ReceivingMenu } from './receiver.js';
import { exact, front } from './rules.js';
import type { Standing } from './standing.js';

export function commanderLab(menu: ReceivingMenu, m: Replay, s: Standing) {
  const base = menu.options[menu.normal];
  const original = s
    .order!.transfers.map(({ unit }) => {
      const row = s.execution.find((j) => j.unit === unit)!;
      return (
        '<p><b>' +
        tag(row.name) +
        '</b> · ' +
        order(row.method) +
        ' · ' +
        row.startDistance.toFixed(1) +
        ' m to the original post</p>'
      );
    })
    .join('');
  const frame = m.frames.find((r) => r.tick === menu.tick)!;
  const options = menu.options
    .map((opt, index) => {
      if (index === menu.normal) return '';
      const changes = differences(base.orders, opt.orders);
      const assignments = changes.after.map((x) => {
        const i = 3 * x.unit;
        const target = Math.hypot(frame.bodies[i] - x.x, frame.bodies[i + 1] - x.z);
        return '<small>' + work(m, x) + ' · ' + target.toFixed(1) + ' m to post</small>';
      });
      for (const x of changes.before)
        if (!changes.after.some((t) => t.unit === x.unit))
          assignments.push('<small>' + tag(m.groups[x.unit].name) + ' · no new order</small>');
      return (
        '<button class="tactic-pick" type="button" data-act="tactic" data-id="' +
        index +
        '" id="try-' +
        tag(opt.id) +
        '"><span><b>' +
        tactic(opt.id) +
        '</b>' +
        (assignments.join('') || '<small>Same formation orders</small>') +
        '</span><span aria-hidden="true">→</span></button>'
      );
    })
    .join('');
  return (
    '<section class="commander-lab"><p>The General sends the same reinforcements at <b>' +
    exact(menu.tick) +
    '</b>. The ' +
    front[menu.slot].toLowerCase() +
    ' commander chose <b>' +
    tactic(base.id) +
    '</b>.</p>' +
    original +
    '<p>Choose one tactic. Each option shows the orders it would change. Both armies decide freely afterward.</p>' +
    options +
    '<small>Distances are from the formation marker at this review. A nearby post may be easier to reach.</small></section>'
  );
}

export function commandNotes(
  menu: ReceivingMenu,
  s: Standing,
  m: Replay,
  previous: Replay,
  activity: Matched[] = [],
) {
  const old = menu.options[menu.normal],
    next = menu.options[menu.selected!];
  const diff = differences(old.orders, next.orders);
  const units = new Set([...diff.before, ...diff.after].map((r) => r.unit));
  const effect = m.result.losses - previous.result.losses;
  const changes = units.size
    ? plur(units.size, 'formation') +
      (units.size === 1 ? ' got a different assignment.' : ' got different assignments.')
    : 'All accepted assignments matched at this review.';
  const cost = effect
    ? 'Your army suffered ' +
      number(Math.abs(effect)) +
      (effect > 0 ? ' more' : ' fewer') +
      (Math.abs(effect) === 1 ? ' casualty' : ' casualties') +
      ' in the test.'
    : 'Both battles had the same casualty count.';
  const lines = [
    front[menu.slot] + ' commander at ' + exact(menu.tick),
    'Test · ' + tactic(next.id) + ' / Original · ' + tactic(old.id),
    'The General sent the same reinforcements. Only this commander chose differently at that review. ' +
      changes +
      ' ' +
      cost,
  ];
  for (const transfer of s.order!.transfers) {
    const now = s.execution.find((u) => u.unit === transfer.unit)!;
    const then = s.ordinary.find((u) => u.unit === transfer.unit)!;
    const change = Math.hypot(now.destX - then.destX, now.destZ - then.destZ);
    lines.push(
      code(now.unit) +
        ' · ' +
        now.name +
        ' · ' +
        order(now.method) +
        ' in the test, ' +
        order(then.method) +
        ' in the original.',
    );
    lines.push(
      'Initial distance to post · ' +
        now.startDistance.toFixed(1) +
        ' m in the test, ' +
        then.startDistance.toFixed(1) +
        ' m in the original.',
    );
    if (now.startDistance <= 12)
      lines.push('In the test the formation was already within 12 m of its post when the order was issued.');
    else if (now.arrived !== undefined)
      lines.push(
        'In the test the formation first came within 12 m of its post at ' + exact(now.arrived) + '.',
      );
    const matched = activity.find((a) => a.unit === now.unit);
    if (matched?.now.originalPost !== undefined && matched.then.nearest !== undefined) {
      lines.push(
        (change > 0.001 ? 'The post moved ' + change.toFixed(1) + ' m. ' : 'The post stayed the same. ') +
          'Over the same ' +
          Number((matched.ticks / 20).toFixed(2)) +
          ' seconds, the closest approach to the original post was ' +
          matched.now.originalPost.toFixed(1) +
          ' m in the test and ' +
          matched.then.nearest.toFixed(1) +
          ' m in the original.',
      );
    }
  }
  return lines;
}
export function commandReport(lines: string[]) {
  return (
    '<div class="top"><span class="kicker">One tactic changed</span></div><h2>' +
    tag(lines[0]) +
    '</h2><p class="decision-line">' +
    tag(lines[1]) +
    '</p><p>' +
    tag(lines[2]) +
    '</p><div class="mail-log">' +
    lines
      .slice(3)
      .map((line) => '<p>' + tag(line) + '</p>')
      .join('') +
    '</div>'
  );
}
