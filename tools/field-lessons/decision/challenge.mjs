import { keys, fields } from './fields.mjs';
import { chart } from './chart.mjs';
import { readData, decode, relief, camera, color, paint } from './field.mjs';

const el = (id) => document.getElementById(id);
const set = (id, value) => {
  el(id).textContent = value;
};
const make = (tag, content, cls) => {
  const n = document.createElement(tag);
  n.textContent = content;
  if (cls) n.className = cls;
  return n;
};
const number = (v) => v.toLocaleString('en-US');
const sec = (t) => String(Number((t / 20).toFixed(2)));
const clock = (t) => {
  const seconds = Math.floor(t / 20);
  return (
    Math.floor(seconds / 60) +
    ':' +
    String(seconds % 60).padStart(2, '0') +
    (t % 20
      ? '.' +
        String((t % 20) * 5)
          .padStart(2, '0')
          .replace(/0$/, '')
      : '')
  );
};
const methods = {
  brace: 'brace',
  push: 'advance',
  anchor: 'hold',
  sweep: 'sweep the wing',
  cover: 'give cover',
  screen: 'screen',
  rest: 'recover',
  paired: 'coordinate',
};
const select = el('case'),
  briefing = el('briefing'),
  reveal = el('reveal');
const buttons = [...document.querySelectorAll('.choice')];
const paths = [...el('paths').querySelectorAll('button')];
const picked = new Map();
let key, spec, intel, responses, order, branch, now, end, unit, view, marker;
let request = 0,
  retry,
  playing = false,
  speed = 8,
  last = 0,
  anim = 0,
  cursor = 0;
const status = (message) => {
  set('status', message);
  el('status').hidden = !message;
};
function failure(error, fn) {
  console.warn('Could not read this battle.', error);
  retry = fn;
  status('The battle recording did not load. Try again or choose another field.');
  buttons.forEach((b) => (b.disabled = false));
  el('retry').hidden = false;
}
el('retry').onclick = () => retry?.();
function stop() {
  playing = false;
  cancelAnimationFrame(anim);
  set('play', 'Play');
}
function clear() {
  stop();
  marker = undefined;
  intel = undefined;
  responses = undefined;
  branch = undefined;
  view = undefined;
  briefing.hidden = true;
  reveal.hidden = true;
  el('retry').hidden = true;
  el('recap').hidden = true;
  document.querySelectorAll('details').forEach((d) => (d.open = false));
  el('live').removeAttribute('href');
  for (const id of [
    'rows',
    'story',
    'trade',
    'original',
    'proof',
    'readout',
    'picks',
    'summary',
    'unit',
    'moments',
    'result',
    'movement',
    'scoreNow',
    'issued',
  ]) {
    el(id).replaceChildren();
  }
  el('issued').review = null;
  el('readout').hidden = true;
  el('battle').width = el('battle').width;
  el('live').hidden = true;
}
function focus(id) {
  const target = el(id);
  target.focus({ preventScroll: true });
  window.scrollTo(0, 0);
}
const hash = () => (keys.includes(location.hash.slice(1)) ? location.hash.slice(1) : keys[0]);
const navigate = (k) => {
  if (location.hash === '#' + k) open(k);
  else location.hash = k;
};
const title = (i) => {
  const spec = fields[keys[i]];
  return String(i + 1).padStart(2, '0') + ' · ' + (spec.short ?? spec.title);
};
const placeholder = new Option('Choose a battle', '');
placeholder.disabled = true;
select.add(placeholder);
keys.forEach((k, i) => select.add(new Option(title(i), k)));
select.onchange = () => navigate(select.value);
window.addEventListener('hashchange', () => open(hash()));
function progress() {
  set('progress', 'Decision ' + (keys.indexOf(key) + 1) + ' of ' + keys.length);
}
function draw() {
  if (!briefing.hidden && intel) marker = chart(el('intel'), intel, spec);
  if (!reveal.hidden && responses) paintFrame();
}
function receive() {
  const { brief: b } = intel;
  for (const [i, btn] of buttons.entries()) {
    const [, name, detail] = spec.options[i];
    btn.querySelector('strong').textContent = name;
    btn.querySelector('small').textContent = detail;
    btn.disabled = false;
    btn.onclick = () => choose(i);
  }
  document.documentElement.style.setProperty('--you', color(b.side));
  document.documentElement.style.setProperty('--them', color(1 - b.side));
  const place = ['Left', 'Center', 'Right'];
  set(
    'role',
    spec.local
      ? place[b.slot] + ' commander · Protect'
      : 'Army General · ' + (b.side ? 'Indigo' : 'Vermilion'),
  );
  set('prompt', spec.prompt);
  set('clock', clock(b.tick));
  const contact = b.report;
  const source = b.friendly.find((g) => g.index === contact?.source);
  set(
    'signal',
    contact
      ? source.name +
          ' reported ' +
          (contact.engaged ? 'contact' : 'a sighting') +
          ' at ' +
          clock(contact.observed) +
          '. The report reached you at ' +
          clock(contact.received) +
          '. The marker shows the reported position.'
      : 'No current sighting. The enemy can still be close.',
  );
  el('intelData').replaceChildren();
  for (const [label, value] of [
    ['Your troops', number(b.present)],
    ['Inside circle', number(b.inside)],
    ['Control · seconds', sec(b.own) + ' / ' + sec(b.other)],
  ]) {
    const group = document.createElement('div');
    group.append(make('strong', value, 'long'), make('span', label));
    el('intelData').append(group);
  }
  set(
    'hint',
    (spec.lab ? 'Experimental General. ' : '') +
      'Choose one order. Then compare both endings. Control time shows your army first.',
  );
  const desc = b.friendly
    .filter((g) => g.people > 0)
    .map((g) => g.name + ' ' + g.people)
    .join(', ');
  el('intel').setAttribute(
    'aria-label',
    'You control ' + number(b.present) + ' troops. ' + desc + '. ' + el('signal').textContent,
  );
  const roster = el('inspect');
  roster.replaceChildren(new Option('Pick a formation', ''));
  for (const g of b.friendly) {
    if (g.people) roster.add(new Option(g.name + ' · ' + g.kind, String(g.index)));
  }
  briefing.hidden = false;
  draw();
}
async function open(k, initial = false) {
  const id = ++request;
  clear();
  key = k;
  spec = fields[key];
  select.value = k;
  set('kicker', spec.place + ' · Against ' + spec.opposition);
  set('headline', spec.title);
  document.title = spec.title + ' · Command challenge · BattleLab';
  progress();
  if (!initial) focus('headline');
  status('Receiving field reports…');
  try {
    const data = await readData(k + '-intent');
    if (request !== id) return;
    const { brief: b, terrain } = data;
    if (!b || b.side !== spec.seat || b.tick !== spec.tick || !b.friendly.length || !terrain.heights.length)
      throw Error('Incompatible briefing');
    intel = { brief: b, terrain, ground: relief(terrain) };
    status('');
    receive();
  } catch (error) {
    if (id === request) failure(error, () => open(k));
  }
}
const tally = (row, side) => (row.winner === 2 ? 'Draw' : row.winner === side ? 'Win' : 'Loss');
function outcome(a, b, side) {
  if (a.winner === b.winner) {
    if (a.winner === side) return 'Both orders won. At what cost?';
    if (a.winner === 2) return 'Both armies drew.';
    return 'Neither order won this battle.';
  }
  if (a.winner === side) return 'Your order won the battle.';
  if (a.winner === 2) return 'Your army held on for a draw.';
  if (b.winner === side) return 'The other order won this battle.';
  return 'Your order lost. The other drew.';
}
async function choose(i) {
  const token = ++request;
  const current = key;
  order = i;
  stop();
  buttons.forEach((button) => (button.disabled = true));
  status('Opening the two recorded battles…');
  el('retry').hidden = true;
  try {
    const [{ text }, record, ...plays] = await Promise.all([
      import('./debrief.mjs'),
      readData(current),
      ...spec.options.map(([id]) => readData(current + '-' + id)),
    ]);
    if (token !== request) return;
    const { map } = record;
    const worlds = plays.map((raw, k) => {
      const [label, name] = spec.options[k];
      const final = spec.local ? record.branches.find((b) => b.label === label) : record.branches[label];
      const { frames, reviews } = decode(raw, map);
      if (frames.at(-1).tick !== final.ticks) throw Error('Incomplete game');
      const work = reviews.find((row) => row.tick === spec.tick).orders[spec.seat].work;
      return { name, label, final, frames, reviews, work };
    });
    if (!picked.has(key)) picked.set(key, { i, score: tally(worlds[i].final, spec.seat) });
    responses = { text, record, worlds, field: { map, terrain: intel.ground, small: false } };
    status('');
    briefing.hidden = true;
    reveal.hidden = false;
    show();
    focus('result');
  } catch (error) {
    if (token === request) {
      reveal.hidden = true;
      briefing.hidden = false;
      failure(error, () => choose(i));
    }
  }
}
function firstEvent(kind) {
  const [a, b] = responses.worlds;
  const team = kind === 'reply' ? 1 - spec.seat : spec.seat;
  const r = a.reviews.find(
    (moment, j) =>
      moment.tick > spec.tick &&
      moment.tick === b.reviews[j]?.tick &&
      JSON.stringify(moment.orders[team].work) !== JSON.stringify(b.reviews[j].orders[team].work),
  );
  return r?.tick;
}
function show() {
  const { worlds, record, text } = responses;
  const chosen = worlds[order],
    other = worlds[1 - order],
    seat = spec.seat;
  set('result', outcome(chosen.final, other.final, seat));
  el('rows').replaceChildren();
  for (const [i, run] of [chosen, other].entries()) {
    const f = run.final,
      r = document.createElement('tr'),
      c = document.createElement('td');
    c.textContent = run.name;
    c.className = f.winner === seat ? 'win' : '';
    c.append(make('small', (i ? 'Other' : 'Yours') + ' · ' + tally(f, seat)));
    const points = document.createElement('td');
    points.append(make('em', sec(f.points[seat])), document.createTextNode(' / ' + sec(f.points[1 - seat])));
    r.append(c, points, make('td', number(f.losses[seat])));
    el('rows').append(r);
    paths[i].querySelector('strong').textContent = run.name;
    paths[i].onclick = () => display(i ? 1 - order : order);
  }
  set('story', text[key].story);
  set('trade', text[key].trade);
  let original;
  if (spec.local) {
    const label = record.decision.labels[record.decision.selected];
    original =
      'The trained field commander chose “' +
      worlds.find((w) => w.label === label).name +
      '”. Only the local choice changed. Other commanders and the opponent made the same decisions on that review.';
  } else if (spec.lab) {
    original =
      'In this experiment a rule-based General pressed left. We switched one directive to the center. The commanders chose their own orders. The opponent used the trained pair. This experimental plan is available only in the recordings.';
  } else {
    original =
      'The trained General ranked protection first and the advance ' +
      record.rank +
      ' of ' +
      record.total +
      '. Only that General’s order changed. The commanders decided how to carry it out. The two armies then played freely.';
  }
  set('original', original);
  set(
    'proof',
    'These cases were picked for what they teach. They cannot tell you how often an order wins. The replay shows both armies, including positions hidden from the General. The briefing precedes the order. Replay scores include the next 0.05 second of play. Each troop position is sampled from the game and rounded to half a meter.',
  );
  if (record.live?.startsWith('./?')) {
    el('live').href = record.live;
    el('live').hidden = false;
  }
  const next = picked.size === keys.length ? 'See your results →' : 'Next decision →';
  set('next', next);
  set('lower', next);
  const menu = el('moments');
  menu.replaceChildren();
  const moments = [
    ['Order', spec.tick],
    ['Next move', firstEvent('own')],
    ['Enemy orders', firstEvent('reply')],
  ];
  const valid = moments.filter((p) => p[1]);
  valid.sort((a, b) => a[1] - b[1]);
  for (const [name, tick] of [...valid, ['Finish', -1]]) {
    const b = make('button', name);
    b.type = 'button';
    b.dataset.moment = String(tick);
    b.onclick = () => {
      stop();
      seek(tick < 0 ? end : tick);
      el('dispatch').open = tick > 0;
      if (tick > 0) {
        const side = name === 'Enemy orders' ? 1 - spec.seat : spec.seat;
        const work = responses.worlds[branch].reviews.find((m) => m.tick === tick).orders[side].work;
        if (work.length) track(work[0].j);
      }
    };
    menu.append(b);
  }
  now = spec.tick;
  speed = 8;
  set('speed', '8×');
  view = {};
  display(order);
}

function display(selected) {
  stop();
  const ranToEnd = branch !== undefined && now === end;
  branch = selected;
  paths.forEach((p, i) => p.setAttribute('aria-pressed', String((i ? 1 - order : order) === branch)));
  const current = responses.worlds[branch];
  const control = el('unit');
  control.replaceChildren();
  const groups = responses.field.map.groups;
  const preferred = current.work[0].j;
  const assigned = new Set(current.work.map((a) => a.j));
  const ids = groups
    .map((_, j) => j)
    .sort(
      (a, b) =>
        Number(assigned.has(b)) - Number(assigned.has(a)) ||
        Number(groups[b].side === spec.seat) - Number(groups[a].side === spec.seat) ||
        a - b,
    );
  for (const j of ids) {
    const g = groups[j];
    const label = (g.side === spec.seat ? 'Your ' : 'Enemy ') + g.name.replace(/^\S+ /, '');
    control.add(new Option(label, String(j)));
  }
  control.value = String(preferred);
  unit = preferred;
  end = current.final.ticks;
  el('scrub').min = current.frames[0].tick;
  el('scrub').max = end;
  seek(ranToEnd ? end : now);
}
function sample(frames, tick) {
  let i = 0,
    j = frames.length;
  while (j - i > 1) {
    const m = (i + j) >> 1;
    if (frames[m].tick > tick) j = m;
    else i = m;
  }
  return frames[i];
}
function seek(tick) {
  if (!responses) return;
  now = Math.max(Number(el('scrub').min), Math.min(end, Math.round(tick)));
  cursor = now;
  paintFrame();
}
function track(j) {
  el('unit').value = String(j);
  unit = j;
  paintFrame();
}
function describeReview(review) {
  if (!review) return;
  const body = el('issued');
  if (body.review !== review) {
    body.review = review;
    body.replaceChildren();
    set('reviewTime', 'Orders accepted at ' + clock(review.tick));
    const { groups } = responses.field.map;
    const name = (j) => groups[j].name.replace(/^\S+ /, '');
    for (const s of [spec.seat, 1 - spec.seat]) {
      const column = make('div', '', s === spec.seat ? 'own' : 'opponent');
      const header = make('strong', s === spec.seat ? 'Your army' : 'Opponent');
      header.style.color = color(s);
      column.append(header);
      const work = review.orders[s].work;
      if (!work.length) column.append(make('p', 'No new orders'));
      for (const item of work) {
        const button = make('button', name(item.j));
        button.dataset.index = String(item.j);
        const task = methods[item.method] ?? item.method ?? item.task;
        const verb = task[0].toUpperCase() + task.slice(1);
        button.append(make('small', verb + (item.partner >= 0 ? ' with ' + name(item.partner) : '')));
        button.type = 'button';
        button.onclick = () => track(item.j);
        column.append(button);
      }
      body.append(column);
    }
  }
  for (const button of body.querySelectorAll('button'))
    button.setAttribute('aria-pressed', String(Number(button.dataset.index) === unit));
}
function paintFrame() {
  const { worlds, field } = responses,
    c = el('battle'),
    row = worlds[branch];
  const frames = worlds.map((o) => sample(o.frames, now)),
    at = frames[branch];
  const aspect = c.clientWidth / Math.max(1, c.clientHeight);
  if (!c.clientWidth) return;
  const cam = camera(field.map, frames, unit, false, aspect, false, view);
  paint(c, field, at, cam, unit);
  const side = spec.seat;
  const finished = now >= end;
  set('elapsed', clock(at.tick));
  el('finished').hidden = !finished;
  if (finished)
    set(
      'finished',
      row.final.reason === 'control-time'
        ? 'Time expired'
        : row.final.reason === 'control-target'
          ? '120 seconds reached'
          : 'Battle ended',
    );
  el('scrub').value = now;
  el('scrub').setAttribute('aria-valuetext', clock(at.tick));
  const colors = [side, 1 - side].map((s, j) => {
    const node = make('span', (j ? 'Opponent' : 'You') + ' ' + sec(at.points[s]) + ' s');
    node.style.color = color(s);
    return node;
  });
  el('scoreNow').replaceChildren(...colors, make('span', number(at.losses[side]) + ' lost'));
  const g = at.groups[unit],
    model = field.map.groups[unit];
  const phase = g[2]
    ? number(g[2]) +
      ' on field · ' +
      number(g[3]) +
      ' inside' +
      (g[5] ? ' · Order to ' + (methods[g[5]] ?? g[5]) : '')
    : 'No longer on the field';
  set('movement', phase);
  describeReview(sample(row.reviews, at.tick));
  c.setAttribute(
    'aria-label',
    row.name +
      ' at ' +
      clock(at.tick) +
      '. Tracking ' +
      model.name +
      '. ' +
      phase +
      '. Your control ' +
      sec(at.points[side]) +
      ' seconds. Opponent ' +
      sec(at.points[1 - side]) +
      ' seconds.',
  );
  for (const button of el('moments').children) {
    const t = Number(button.dataset.moment);
    button.classList.toggle('active', t < 0 ? finished : t === at.tick);
  }
}
function advance(time) {
  if (!playing) return;
  cursor += Math.min(200, time - last) * 0.02 * speed;
  last = time;
  const tick = Math.min(end, Math.floor(cursor));
  if (tick !== now) {
    const frames = responses.worlds[branch].frames;
    const changed = sample(frames, now) !== sample(frames, tick);
    now = tick;
    if (changed) paintFrame();
  }
  if (now >= end) stop();
  else anim = requestAnimationFrame(advance);
}
el('play').onclick = () => {
  if (playing) {
    stop();
    return;
  }
  if (now >= end) seek(spec.tick);
  playing = true;
  set('play', 'Pause');
  cursor = now;
  last = performance.now();
  anim = requestAnimationFrame(advance);
};
el('scrub').oninput = (e) => {
  stop();
  seek(Number(e.target.value));
};
el('speed').onclick = () => {
  speed = { 1: 4, 4: 8, 8: 16, 16: 32, 32: 1 }[speed];
  set('speed', speed + '×');
};
el('unit').onchange = (e) => {
  track(Number(e.target.value));
};
el('again').onclick = () => open(key);
function recap() {
  ++request;
  clear();
  el('recap').hidden = false;
  set('headline', 'How your orders played out');
  set('kicker', 'Round complete');
  set('progress', 'Review any battle');
  select.value = '';
  document.title = 'Your orders · Command challenge · BattleLab';
  const wins = [...picked.values()].filter((x) => x.score === 'Win').length;
  set(
    'summary',
    'Your first orders won ' +
      wins +
      ' of ' +
      keys.length +
      ' recorded battles. Revisit any decision to see how the other order played out.',
  );
  el('picks').replaceChildren();
  for (const k of keys) {
    const { i, score } = picked.get(k);
    const button = make('button', fields[k].title);
    button.type = 'button';
    button.append(make('span', fields[k].options[i][1] + ' · ' + score));
    button.onclick = () => navigate(k);
    el('picks').append(button);
  }
  focus('headline');
}
function next() {
  if (picked.size === keys.length) {
    recap();
    return;
  }
  for (let j = 1; j <= keys.length; j++) {
    const k = keys[(keys.indexOf(key) + j) % keys.length];
    if (!picked.has(k)) {
      navigate(k);
      return;
    }
  }
}
el('next').onclick = el('lower').onclick = next;
el('restart').onclick = () => {
  picked.clear();
  navigate(keys[0]);
};
const friendly = el('intel');
function inspect(e) {
  if (!marker || !intel) return;
  const rect = friendly.getBoundingClientRect();
  const m = marker.find(
    ({ x, y, radius }) => Math.hypot(x + rect.left - e.clientX, y + rect.top - e.clientY) < radius + 4,
  );
  if (!m) return;
  el('inspect').value = String(m.g.index);
  describe();
}
friendly.onclick = inspect;
function describe() {
  if (!intel) return;
  const id = el('inspect').value;
  const g = intel.brief.friendly.find((f) => String(f.index) === id);
  intel.highlight = g?.index;
  el('readout').hidden = !g;
  if (g) {
    const job = g.held
      ? 'In reserve'
      : g.recovering
        ? 'Recovering'
        : g.sector < 0 || !g.available
          ? 'Unavailable'
          : ['Left', 'Center', 'Right'][g.sector] + ' command';
    set('readout', g.kind + ' · ' + number(g.people) + ' troops · ' + job);
  }
  draw();
}
el('inspect').onchange = describe;
window.addEventListener('resize', () => {
  view = {};
  draw();
});
window.addEventListener('pagehide', stop);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) stop();
});
open(hash(), true);
