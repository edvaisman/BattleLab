import { readData, decode, relief, camera, color, paint } from './field.mjs';
import { battles, names, verbs, time, sec, seat, short, pts, moments } from './notes.mjs';

const $ = (id) => document.getElementById(id);
const boards = [$('one'), $('two')];
const text = (id, value) => {
  $(id).textContent = value;
};
const options = (id, items, value) => {
  $(id).replaceChildren(...items.map(([v, label]) => new Option(label, String(v))));
  $(id).value = String(value);
};
const make = (tag, copy, cls) => {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (copy !== undefined) el.textContent = copy;
  return el;
};
const title = (s) => s[0].toUpperCase() + s.slice(1);
const stamp = (t) => time(t) + (t % 20 ? '.' + String(5 * (t % 20)).padStart(2, '0') : '');
const score = (t) => t.toString();
const count = (n) => n.toLocaleString('en-US');
const format = (a, b) => Math.hypot(a.x - b.x, a.z - b.z).toFixed(2);
const findAt = (items, tick) => items.findLast((f) => f.tick <= tick) ?? items[0];
let active,
  version = 0,
  following = false,
  playing = false,
  then,
  elapsed = 0,
  raf,
  full = {};
const current = () => active.ticks[Number($('clock').value)];

function stop() {
  cancelAnimationFrame(raf);
  playing = false;
  text('play', active && current() === active.ticks.at(-1) ? 'Replay' : 'Watch');
  $('play').setAttribute('aria-pressed', 'false');
}

function draw() {
  if (!active || $('review').hidden) return;
  const { field, frames } = active;
  const sel = Number($('group').value);
  const c = boards[0].querySelector('canvas'),
    aspect = c.clientWidth / c.clientHeight;
  if (!aspect) return;
  // Both maps use the same crop. The whole-field camera is fitted to
  // the opening sample, when the approaching armies are furthest apart.
  const cam = camera(field.map, following ? frames : active.start, sel, following, aspect, field.small, full);
  boards.forEach((card, i) => paint(card.querySelector('canvas'), field, frames[i], cam, sel));
}

function metrics(card, frame, s) {
  const numbers = [
    ['Points', frame.points.map(pts)],
    ['Inside', frame.inside],
    ['Lost', frame.losses],
  ];
  const pair = ([label, values]) => {
    const metric = make('span', label, 'metric'),
      value = make('b');
    for (const side of [s, 1 - s]) {
      if (side !== s) value.append(make('span', '·', 'sep'));
      const v = make('span', score(values[side]), side ? 'b' : 'g');
      v.setAttribute('aria-label', seat(side) + ' ' + values[side]);
      value.append(v);
    }
    metric.append(value);
    return metric;
  };
  card.querySelector('.figures').replaceChildren(...numbers.map(pair));
}

function explainGroup() {
  const { row, branches, frames } = active,
    sel = Number($('group').value);
  const name = short(row.map.groups[sel].name);
  const [a, b] = branches.map((arm) => arm.orders.find((o) => o.j === sel));
  const changed = a && b && format(a, b) !== '0.00';
  const intro = 'At ' + sec(row.decision.tick) + ' ';
  let message;
  if (a && b) {
    message = changed
      ? 'the two destinations for ' + name + ' were ' + format(a, b) + ' metres apart.'
      : 'both orders sent ' + name + ' to the same destination.';
    if (a.method !== b.method)
      message +=
        ' The job changed from ' +
        verbs[a.method].toLowerCase() +
        ' to ' +
        verbs[b.method].toLowerCase() +
        '.';
    if (a.partner !== b.partner) message += ' The partner assignment changed too.';
    if (!changed && a.method === b.method && a.partner === b.partner)
      message += ' Watch how another formation’s order affects this group.';
  } else if (a || b) {
    message =
      name +
      ' received a new order only in ' +
      names[branches[b ? 1 : 0].label] +
      '. In the other battle it kept its earlier instructions.';
  } else message = name + ' received no new order.';
  text(
    'orderDiff',
    intro + message + ' White dots mark this formation. The line runs to its current destination.',
  );
  frames.forEach((frame, i) => {
    const [x, z, n, inside, intent, method, gx, gz, stock, at] = frame.groups[sel];
    const list = [make('h3', names[branches[i].label])];
    if (n === 0) list.push(make('p', 'Off the field'));
    else {
      list.push(
        make('p', (verbs[method] || title(method)) + ' · ' + sec(at)),
        make('p', n + ' present · ' + inside + ' inside'),
        make('p', Math.hypot(x - gx, z - gz).toFixed(1) + ' m to order'),
        make('p', 'Now · ' + title(intent)),
      );
      if (row.map.groups[sel].unit.includes('archer') || active.field.small)
        list.push(make('p', stock + ' shots left'));
    }
    $(i ? 'alternative' : 'original').replaceChildren(...list);
    boards[i].querySelector('.work').textContent = name + ' · ' + (n ? title(intent) : 'Off field');
  });
}

function render() {
  const tick = current(),
    { row, branches, series, events } = active;
  const s = row.seat;
  active.frames = series.map((d) => findAt(d.frames, tick));
  active.frames.forEach((frame, i) => {
    const card = boards[i],
      branch = branches[i],
      end = card.querySelector('.end');
    card.querySelector('.time').textContent = stamp(frame.tick);
    end.hidden = frame.tick < branch.ticks;
    if (!end.hidden) end.textContent = branch.winner === 2 ? 'Draw' : seat(branch.winner) + ' wins';
    metrics(card, frame, s);
  });
  const entry = events.findLast((m) => m.tick <= tick);
  $('moments')
    .querySelectorAll('button')
    .forEach((b, i) => b.setAttribute('aria-current', String(events[i] === entry)));
  text('note-label', entry ? entry.tab + ' · ' + sec(entry.tick) : 'Before the order');
  text('heading', entry?.title ?? 'One shared starting position');
  text(
    'lesson',
    entry?.copy ??
      'The armies are identical across the two recordings. At ' +
        sec(row.decision.tick) +
        ' one commander will choose between legal orders. Each army is then free to respond.',
  );
  $('clock').setAttribute('aria-valuetext', sec(tick));
  $('back').disabled = tick === active.ticks[0];
  $('forward').disabled = tick === active.ticks.at(-1);
  if (!playing) stop();
  explainGroup();
  draw();
}
function seek(tick) {
  stop();
  const i = active.ticks.findIndex((t) => t >= tick);
  $('clock').value = i >= 0 ? i : active.ticks.length - 1;
  render();
}
function animate(now) {
  if (!playing) return;
  elapsed += (Math.min(200, now - then) * Number($('speed').value)) / 50;
  then = now;
  const end = active.ticks.at(-1);
  const i = active.ticks.findLastIndex((t) => t <= elapsed);
  if (i >= 0 && String(i) !== $('clock').value) {
    $('clock').value = String(i);
    render();
  }
  if (elapsed >= end) stop();
  else raf = requestAnimationFrame(animate);
}
function choose() {
  const [key, alt] = location.hash.slice(1).split('/');
  return { key: Object.hasOwn(battles, key) ? key : 'ridge', alt };
}

async function show() {
  const { key, alt } = choose(),
    info = battles[key],
    id = ++version;
  stop();
  $('battle').value = key;
  const keys = Object.keys(battles);
  $('next').href = '#' + keys[(keys.indexOf(key) + 1) % keys.length];
  $('status').hidden = false;
  $('status').classList.remove('error');
  $('live').hidden = true;
  const reuse = active?.key === key;
  $('review').hidden = !reuse;
  $('review').setAttribute('aria-busy', 'true');
  text('status', 'Reading the recorded orders…');
  try {
    const row = reuse ? active.row : await readData(key);
    if (id !== version) return;
    const base = row.branches[row.decision.selected],
      choices = row.branches.filter((b) => b.label !== base.label);
    const selected = choices.find((b) => b.label === alt) ?? choices.find((b) => b.label === info.alt);
    const series = await Promise.all(
      [base, selected].map(async (b, i) =>
        reuse && i === 0 ? active.series[0] : decode(await readData(key + '-' + b.label), row.map),
      ),
    );
    if (id !== version) return;
    const [left, right] = series;
    const ticks = [...new Set(series.flatMap((d) => d.frames.map((f) => f.tick)))].sort((a, b) => a - b);
    const groups = [...new Set([base, selected].flatMap((b) => b.orders.map((o) => o.j)))].sort(
      (a, b) => a - b,
    );
    const selection =
      reuse && groups.includes(Number($('group').value)) ? Number($('group').value) : info.who;
    const s = row.seat,
      events = moments(key, row, left, right, selected),
      map = row.map;
    const people = map.groups.reduce((sum, g) => sum + g.n, 0);
    const field = reuse ? active.field : { map, terrain: relief(map), small: people < 200 };
    const start = series.map((d) => d.frames[0]);
    active = { row, series, ticks, events, key, branches: [base, selected], field, start };
    full = {};
    if (!reuse) following = false;
    $('zoom').setAttribute('aria-pressed', String(following));
    text('zoom', following ? 'Reset zoom' : 'Zoom in');
    text('field', info.label + ' · ' + count(people) + ' people');
    text('prompt', info.prompt);
    text('picked', names[base.label]);
    options(
      'alternate',
      choices.map((b) => [b.label, names[b.label]]),
      selected.label,
    );
    $('alternate').disabled = choices.length === 1;
    options(
      'group',
      groups.map((g) => [g, map.groups[g].name]),
      selection,
    );
    text('us', 'Neural ' + seat(s));
    text('them', key === 'market' ? info.foe : info.foe + ' ' + seat(1 - s));
    $('us').style.setProperty('--swatch', color(s));
    $('them').style.setProperty('--swatch', color(1 - s));
    $('clock').max = String(ticks.length - 1);
    $('moments').replaceChildren(
      ...events.map(({ tick, tab }) => {
        const b = make('button', tab);
        b.prepend(make('span', stamp(tick)));
        b.onclick = () => seek(tick);
        return b;
      }),
    );
    const which = row.decision.slot === 0 ? 'left' : row.decision.slot === 1 ? 'centre' : 'right';
    const seen = left.contact;
    let observation =
      key === 'market'
        ? 'The commander received a losses report at 75s, based on events observed at 74s.'
        : 'The General assigned the ' + which + ' commander to protect the line.';
    if (seen)
      observation +=
        ' ' +
        short(map.groups[seen.source].name) +
        ' saw contact at ' +
        sec(seen.observed) +
        '. The report arrived at ' +
        sec(seen.received) +
        '.';
    text(
      'observed',
      observation +
        ' You can see both armies. The commander only gets its own formations, public scores and delayed reports.',
    );
    text(
      'method',
      'These four first-round training examples were chosen because outcomes changed. They cannot tell us how often a tactic wins. Play the original opens the same battle and seed in the regular game, where you can take command.',
    );
    text(
      'seed',
      'Seed ' +
        row.seed +
        ' · ' +
        row.field +
        ' · Neural v2 · ' +
        row.decision.labels.length +
        ' legal choices',
    );
    const u = new URL(row.live, location.href);
    if (u.origin !== location.origin) throw Error('Invalid link');
    $('live').href = u.href;
    $('live').hidden = false;
    $('status').hidden = true;
    $('review').hidden = false;
    $('review').removeAttribute('aria-busy');
    seek(row.decision.tick);
    if (!reuse) window.scrollTo(0, 0);
  } catch (e) {
    if (id !== version) return;
    console.error(e);
    $('review').hidden = true;
    $('status').classList.add('error');
    text(
      'status',
      'The recording could not load. Try another battle or reload the page in a current browser.',
    );
  }
}
$('play').onclick = () => {
  if (playing) return stop();
  if (current() === active.ticks.at(-1)) seek(active.row.decision.tick);
  text('play', 'Pause');
  $('play').setAttribute('aria-pressed', 'true');
  then = performance.now();
  elapsed = current();
  playing = true;
  raf = requestAnimationFrame(animate);
};
$('clock').oninput = () => {
  stop();
  render();
};
$('back').onclick = () => {
  stop();
  $('clock').stepDown();
  render();
};
$('forward').onclick = () => {
  stop();
  $('clock').stepUp();
  render();
};
$('group').onchange = () => {
  explainGroup();
  draw();
};
$('battle').onchange = () => {
  location.hash = $('battle').value;
};
$('alternate').onchange = () => {
  location.hash = active.key + '/' + $('alternate').value;
};
$('zoom').onclick = () => {
  following = !following;
  text('zoom', following ? 'Reset zoom' : 'Zoom in');
  $('zoom').setAttribute('aria-pressed', String(following));
  draw();
};
window.addEventListener('hashchange', show);
window.addEventListener('resize', () => {
  full = {};
  draw();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) stop();
});
show();
