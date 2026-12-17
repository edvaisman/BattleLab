// Self-contained reader of the actual decision ledger.
const el = (id) => document.getElementById(id);
const data = JSON.parse(el('report').textContent);
const games = data.games,
  scores = data.aggregate,
  { field, control } = data;
const boards = {
  v3_contested_ridge: 'The Contested Ridge',
  v3_mixed_crossing: 'The Mixed Crossing',
  v3_banner_250: 'Forty at the banner · 250',
  v3_banner_1000: 'Forty at the banner · 1,000',
};
const alias = {
  balanced: 'Staff Officer',
  daring: 'Alexander',
  disciplined: 'Wellington',
  maneuvering: 'Hannibal',
  economical: 'Fabius',
};
const armies = ['Vermilion', 'Indigo'],
  colors = ['#ff967b', '#94b4ff'],
  classes = ['verm', 'indigo'];
const cap = (s) => s[0].toUpperCase() + s.slice(1);
const clock = (t) =>
  Math.floor(t / 1200) +
  '∶' +
  String(Math.floor(t / 20) % 60).padStart(2, '0') +
  (t % 20 ? ((t % 20) / 20).toFixed(2).slice(1).replace(/0$/, '') : '');
const num = (n) => n.toLocaleString('en-US');
const esc = (s) =>
  String(s)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
const option = (v, s) => new Option(s, v);
function node(tag, label, cl) {
  const n = document.createElement(tag);
  if (label != null) n.textContent = label;
  if (cl) n.className = cl;
  return n;
}
const win = (g) => (g.victor === 2 ? 'Draw' : cap(g.modes[g.victor]) + ' wins');
const score = (g) => (g.points ? g.points.join('–') : g.outcome === 'capture' ? '30 s hold' : g.outcome);
const isExample = (g) =>
  g.board === 'v3_contested_ridge' &&
  [18100000, 18100002].includes(g.seed) &&
  g.modes.join() === 'disciplined,daring';
const example = games.find(isExample);
let game,
  comparison,
  setup,
  review,
  mark,
  iUnit = -1,
  file;
const byKey = (k) => games.find((g) => g.key === k);
function resetUnits() {
  el('unit').replaceChildren(option('-1', 'All formations'));
  setup.formations.forEach((u, i) =>
    el('unit').add(option(i, armies[u.armyId] + ' ' + code(i) + ' · ' + unitName(i))),
  );
}
function code(n) {
  const side = setup.formations[n].armyId;
  return (side ? 'B' : 'A') + setup.formations.slice(0, n + 1).filter((f) => f.armyId === side).length;
}
const unitName = (i) => setup.formations[i].name.replace(/^(Vermilion|Indigo) /, '');
const title = (i) => code(i) + ' ' + unitName(i);
const sectors = ['Left', 'Center', 'Right'];
const callSign = (n) => (n < 0 ? (n === -1 ? 'Reserve' : 'Returning') : (sectors[n] ?? 'Command ' + (n + 1)));
const archiveMessage = 'Use the text box below if downloads are unavailable.';
const responseFor = (g) => data.reaction?.find((r) => r.ordinary === g.digest && r.downstream);
function responseNote(r) {
  const a = r.downstream,
    z = a.last,
    game = games.find((g) => g.digest === r.ordinary);
  const unit = JSON.parse(game.setup).formations[a.missing.i].name;
  const fired = z.delivered.shots - z.heldBack.shots;
  const kills = z.delivered.kills - z.heldBack.kills;
  const delta = (x) => Math.abs(x) + (x < 0 ? ' fewer' : ' more');
  return (
    'At ' +
    clock(a.missing.tick) +
    ', ' +
    unit +
    ' received a new order. With only that order withheld in a separate replay, the formation ended up ' +
    z.metres.toFixed(1) +
    ' m away from its recorded position. By tick ' +
    z.tick +
    ' the real order had produced ' +
    (fired ? delta(fired) + ' shots' : 'the same number of shots') +
    ' and ' +
    (kills ? delta(kills) + ' kills' : 'the same number of kills') +
    '.'
  );
}
function laterResponse() {
  if (!data.reaction?.length) return;
  el('reaction').hidden = false;
  for (const r of data.reaction.slice().reverse()) {
    const g = games.find((g) => g.digest === r.ordinary),
      a = r.downstream;
    const first = r.firstPlan;
    const panel = node('article', null, 'card');
    const causal =
      first &&
      r.publicInputs &&
      first.delivered.plan === 'press' &&
      first.heldBack.plan === 'continue' &&
      first.delivered.observed.public.leader === 'neither' &&
      first.heldBack.observed.public.leader === 'own' &&
      ['delivered', 'heldBack'].every((key) => {
        const u = r.publicInputs[key],
          other = r.publicInputs[key === 'delivered' ? 'heldBack' : 'delivered'];
        return (
          JSON.stringify(u.possession) === JSON.stringify(other.original) &&
          JSON.stringify(u.points) === JSON.stringify(u.original)
        );
      });
    const caption = first
      ? 'At ' +
        clock(first.delivered.tick) +
        ' Daring chose “' +
        first.delivered.goal +
        '”. In the copy, Daring chose “' +
        first.heldBack.goal +
        '”.'
      : 'Daring kept the same army plan in both copies through ' + clock(r.limit) + '.';
    panel.append(
      node('h3', causal ? 'Who holds the ridge?' : 'A different response'),
      node('p', 'Ridge · ' + r.seed, 'hint'),
      node(
        'p',
        causal
          ? 'At ' +
              clock(first.delivered.tick) +
              ' neither side held the ridge, so Daring pressed the centre. In the copy, Indigo held it and kept its assignments. Swapping only the public information about who held the ground reversed both decisions. Swapping only the points did not.'
          : caption,
      ),
    );
    if (a) {
      const btn = node('button', 'Inspect ' + clock(a.missing.tick));
      btn.onclick = () => openGame(g, a.missing.tick);
      panel.append(node('p', responseNote(r)), btn);
    }
    el('responses').append(panel);
  }
}
function choose(g, tick) {
  comparison = undefined;
  game = g;
  setup = JSON.parse(g.setup);
  el('field').value = g.board;
  el('game').replaceChildren(
    ...games
      .filter((other) => other.board === g.board)
      .map((x) => option(x.key, x.modes.map(cap).join(' vs ') + ' · ' + x.seed)),
  );
  el('game').value = g.key;
  el('play').href = g.link;
  el('end').textContent = win(g) + ' · ' + score(g) + ' · ' + clock(g.tick);
  el('losses').textContent =
    'Losses · ' +
    g.teams.map(([n, l], i) => armies[i] + ' ' + num(l)).join(' · ') +
    ' · ' +
    num(g.teams[0][0]) +
    ' vs ' +
    num(g.teams[1][0]);
  el('copydata').value = g.setup;
  el('copied').textContent = '';
  if (file) URL.revokeObjectURL(file);
  file = URL.createObjectURL(new Blob([g.setup], { type: 'application/json' }));
  el('download').href = file;
  el('download').download = g.key + '.battlelab.json';
  el('digest').textContent = 'Final state ' + g.digest + ' at tick ' + g.tick + '. ' + archiveMessage;
  el('time').max = g.reviews.length - 1;
  resetUnits();
  const jumps = el('jumps');
  jumps.replaceChildren();
  function jump(label, n) {
    const btn = node('button', label);
    btn.dataset.at = n;
    btn.onclick = () => show(n, true);
    jumps.append(btn);
  }
  if (isExample(g)) {
    for (const [label, t] of [
      ['Attack', 20],
      ['Response', 720],
      ['Counter', 820],
      ['Follow-up', 1120],
    ]) {
      jump(
        label,
        g.reviews.findIndex((r) => r.tick === t),
      );
    }
    const later = responseFor(g);
    if (later)
      jump(
        'Later orders',
        g.reviews.findIndex((r) => r.tick === later.downstream.missing.tick),
      );
  } else {
    jump('Opening', 0);
    const sight = g.reviews.findIndex((r) => r.sides.some((x) => x.contact));
    if (sight > 0) jump('First report', sight);
    const shift = g.reviews.findIndex((r) => r.sides.some((s) => s.transfers.length));
    if (shift > 0 && shift !== sight) jump('First transfer', shift);
    jump('Last review', g.reviews.length - 1);
  }
  const idx = g.reviews.findIndex((r) => r.tick === (tick ?? (isExample(g) ? 720 : 20)));
  show(Math.max(0, idx), true);
}
function show(k, preset = false) {
  mark = Math.min(game.reviews.length - 1, Math.max(0, k));
  review = game.reviews[mark];
  el('time').value = mark;
  el('prev').disabled = !mark;
  el('next').disabled = mark === game.reviews.length - 1;
  el('when').textContent = clock(review.tick) + ' · Tick ' + review.tick;
  el('public').textContent = review.control
    ? 'Control ' + review.control.map((x) => Math.floor(x / 20)).join('–')
    : review.held != null
      ? 'Hold ' + (review.held / 20).toFixed(1) + ' s'
      : '';
  for (const button of el('jumps').children)
    button.setAttribute('aria-pressed', String(+button.dataset.at === mark));
  const { tick } = review;
  const archer = game.reviews.find((r) => r.tick === 820)?.sides[1]?.orders.find((o) => o.i === 13);
  const moments = {
    20: [
      15,
      'Indigo releases its heavy cavalry reserve in the center. On the left the mounted archers screen while heavy cavalry sweep. By the sighting at tick 676, the screen has fired and changed position.',
    ],
    720: [
      5,
      'Vermilion’s mounted archers saw the opposing screen at tick 676. The report reached headquarters at 700. The left commander orders spears to brace, archers to cover and cavalry to hold the flank.',
    ],
    820: [
      13,
      'Indigo sees the answering screen at 796. The report arrives at 820. The heavy cavalry switch from sweep to anchor. The left foot archers move a metre by tick ' +
        archer?.moved +
        ' and first enter at tick ' +
        archer?.entry +
        '.',
    ],
    1120: [
      13,
      'Indigo’s left archers entered at ' +
        archer?.entry +
        ', met the sustained arrival test at ' +
        archer?.arrived +
        ' and first engaged at ' +
        archer?.engaged +
        '.',
    ],
  };
  const later = responseFor(game);
  if (later && later.downstream.missing.tick === tick)
    moments[tick] = [later.downstream.missing.i, responseNote(later)];
  const event = isExample(game) && moments[tick];
  if (preset) el('unit').value = event ? event[0] : -1;
  el('event').textContent = event ? event[1] : '';
  el('event').hidden = !event;
  el('orders').replaceChildren(...review.sides.map(army));
  draw();
}
function army(r, side) {
  const card = node('article', null, 'dispatch ' + classes[side]);
  card.append(node('h3', armies[side] + ' · ' + cap(game.modes[side]) + ' / ' + alias[game.modes[side]]));
  card.append(node('p', r.goal));
  if (r.contact) {
    const [who, seen, at] = r.contact;
    card.append(node('p', title(who) + ' saw contact at ' + seen + ' · Report delivered at ' + at, 'hint'));
  }
  if (r.alerts.length) {
    const notes = node('details');
    notes.append(
      node('summary', r.alerts.length + ' delivered field message' + (r.alerts.length === 1 ? '' : 's')),
    );
    for (const [who, why, seen, at] of r.alerts)
      notes.append(node('p', title(who) + ' · ' + why + ' · ' + seen + ' → ' + at, 'hint'));
    card.append(notes);
  }
  for (const [u, from, to] of r.transfers)
    card.append(node('p', title(u) + ' · ' + callSign(from) + ' → ' + callSign(to), 'hint'));
  if (!r.orders.length)
    card.append(
      node(
        'p',
        'No new order accepted at this review. Existing assignments stay in force where eligible.',
        'hint',
      ),
    );
  else {
    const list = node('ol');
    for (const o of r.orders) {
      const li = node('li'),
        summary = node('details');
      const mate = o.mate >= 0 ? ' with ' + code(o.mate) : '';
      li.append(node('strong', callSign(o.slot) + ' · ' + title(o.i) + ' · ' + o.method + mate));
      const state = o.inside
        ? num(o.inside) + ' already inside'
        : o.arrived
          ? 'Entry ' + o.entry + ' · Sustained ' + o.arrived
          : o.entry
            ? 'Entry ' + o.entry + ' · Below duration or strength'
            : 'No entry on this order';
      li.append(
        node(
          'small',
          state +
            (o.engaged ? ' · Engaged ' + o.engaged : '') +
            (o.spent ? ' · ' + num(o.spent) + ' shots' : ''),
        ),
      );
      summary.style.margin = '0';
      summary.append(node('summary', 'Order and outcome'));
      summary.append(node('p', o.action + ' · Target (' + o.target.join(', ') + ') m'));
      summary.append(
        node(
          'small',
          'Peak displacement ' +
            o.delta +
            ' m' +
            (o.moved ? ' · First metre at ' + o.moved : '') +
            ' · ' +
            num(o.kills) +
            ' kills · ' +
            o.stop +
            ' at ' +
            o.end,
        ),
      );
      const button = node('button', 'Follow ' + code(o.i));
      button.onclick = () => {
        el('unit').value = o.i;
        draw();
        el('map').scrollIntoView({ block: 'center' });
      };
      summary.append(button);
      li.append(summary);
      list.append(li);
    }
    card.append(list);
  }
  return card;
}
function draw() {
  iUnit = +el('unit').value;
  const live = new URL(game.link);
  live.searchParams.set('view', 'map');
  if (iUnit >= 0) live.searchParams.set('group', setup.formations[iUnit].id);
  el('live').href = live.href;
  const { mission: m, formations } = setup,
    next = game.reviews[mark + 1],
    later = next?.positions ?? game.end;
  const people = review.positions,
    focus = iUnit >= 0;
  const size = Math.ceil(
    Math.max(
      m.radius + 40,
      ...people.map(([x, z]) => Math.hypot(x - m.x, z - m.z) * 0.85),
      ...people.map(([x, z]) => Math.max(Math.abs(x - m.x), Math.abs(z - m.z))),
      ...later.map(([x, z]) => Math.max(Math.abs(x - m.x), Math.abs(z - m.z))),
    ) *
      1.13 +
      8,
  );
  const scale = 201 / size;
  const project = ([x, z]) => [250 + (x - m.x) * scale, 221 + (z - m.z) * scale];
  let svg =
    '<defs><pattern id="grid" patternUnits="userSpaceOnUse" x="250" y="221" width="' +
    50 * scale +
    '" height="' +
    50 * scale +
    '"><path d="M0 0 H220 M0 0 V220" stroke="#45555a" stroke-width="1.1"/></pattern></defs>';
  svg +=
    '<rect x="3" y="4" width="494" height="432" fill="url(#grid)"/><circle cx="250" cy="221" r="' +
    m.radius * scale +
    '" fill="#c7ab6720" stroke="#d8b87a" stroke-width="1.4" stroke-dasharray="5 4"/>';
  const commander = focus ? review.sides[formations[iUnit].armyId] : null;
  const assigned = commander?.orders.find((o) => o.i === iUnit);
  let detail = '';
  if (assigned) {
    const [tx, tz] = project(assigned.target);
    if (tx > 10 && tx < 490 && tz > 15 && tz < 426) {
      svg +=
        '<path d="M' +
        tx +
        ' ' +
        tz +
        'v-24l14 5 -14 5" fill="#fbdaa1" stroke="#fbdaa1" stroke-width="2.5"/>';
      detail += ' Flag · Ordered position.';
    }
  }
  const indexes = people
    .map((a, i) => i)
    .filter((i) => people[i][2] > 0)
    .sort((a, b) => +(a === iUnit) - +(b === iUnit));
  for (const i of indexes) {
    const [x, y] = project(people[i]),
      [u, v] = project(later[i]),
      side = formations[i].armyId,
      color = colors[side];
    const active = i === iUnit,
      high = active || !focus;
    const delta = Math.hypot(u - x, v - y);
    const size = active ? 10 : 6.4,
      flag = people[i][3];
    svg +=
      '<g opacity="' +
      (high ? 1 : 0.45) +
      '"><title>' +
      esc(title(i)) +
      ' · ' +
      people[i][2] +
      ' alive</title>';
    if (people[i][2] && later[i][2] && delta > 2) {
      svg +=
        '<path d="M' +
        x +
        ' ' +
        y +
        ' L' +
        u +
        ' ' +
        v +
        '" stroke="' +
        color +
        '" stroke-width="' +
        (active ? 3.2 : 1.6) +
        '" opacity=".83"/><circle cx="' +
        u +
        '" cy="' +
        v +
        '" r="2.4" fill="' +
        color +
        '"/>';
    }
    if (active) {
      svg += '<circle cx="' + x + '" cy="' + y + '" r="15" fill="none" stroke="#ffefb3" stroke-width="2"/>';
    }
    const body = side
      ? '<rect x="' +
        (x - size * 0.75) +
        '" y="' +
        (y - size * 0.75) +
        '" width="' +
        size * 1.5 +
        '" height="' +
        size * 1.5 +
        '" transform="rotate(45 ' +
        x +
        ' ' +
        y +
        ')"'
      : '<circle cx="' + x + '" cy="' + y + '" r="' + size + '"';
    svg +=
      flag === 2
        ? '<path stroke-width="2.5" stroke="' +
          color +
          '" d="M' +
          (x - 5) +
          ' ' +
          (y - 5) +
          'l10 10m-10 0l10 -10"/>'
        : body +
          ' fill="' +
          (flag ? '#10191f' : color) +
          '" stroke="' +
          (flag ? color : '#12191e') +
          '" stroke-width="2.3"/>';
    if (active)
      svg +=
        '<text x="' +
        (x + (x > 420 ? -20 : 20)) +
        '" y="' +
        (y < 32 ? y + 22 : y - 10) +
        '" font-size="18" font-weight="700" text-anchor="' +
        (x > 420 ? 'end' : 'start') +
        '" fill="#ffefb3">' +
        code(i) +
        '</text>';
    svg += '</g>';
  }
  if (commander?.contact) {
    const [source, observed, , cx, cz] = commander.contact;
    const [x, y] = project([cx, cz]);
    if (x > 20 && x < 480 && y > 20 && y < 420) {
      const lx = Math.max(9, Math.min(x < 250 ? x - 32 : x + 32, 491));
      const ly = y < 135 ? y + 64 : y - 56;
      svg +=
        '<g fill="none" stroke="#f9efc4" stroke-width="1.7"><circle cx="' +
        x +
        '" cy="' +
        y +
        '" r="10" stroke-dasharray="4 3"/><path d="M' +
        x +
        ' ' +
        y +
        'L' +
        lx +
        ' ' +
        ly +
        '" stroke-dasharray="3 5"/></g>';
      svg +=
        '<text x="' +
        lx +
        '" y="' +
        ly +
        '" fill="#fff2ca" font-size="16" font-weight="600" text-anchor="' +
        (lx < 112 ? 'start' : lx > 388 ? 'end' : 'middle') +
        '">Seen ' +
        observed +
        '</text>';
      detail += ' Dashed ring · ' + code(source) + ' reported contact here.';
    }
  }
  el('compare-panel').hidden = !comparison || iUnit !== comparison.test.unit;
  if (!el('compare-panel').hidden) {
    const { test, arm, other, describe, select } = comparison;
    const here = review.tick;
    const name = cap(other.mode);
    const isFollowUp = here === test.at;
    const more = isFollowUp ? test.tick : test.at;
    const note = [node('strong', title(iUnit) + ' at ' + clock(test.tick))];
    for (const branch of [arm, other]) {
      const row = node('div');
      const order = describe(branch, false);
      row.append(node('b', cap(branch.mode)), ' · ' + order);
      note.push(row);
    }
    if (isFollowUp) {
      const [a, b] = project([other.actual.x, other.actual.z]);
      const [x, y] = project(people[iUnit]);
      svg +=
        '<g id="other-position"><title>' +
        esc(name) +
        ' at ' +
        clock(here) +
        '</title>' +
        '<path d="M' +
        x +
        ' ' +
        y +
        ' L' +
        a +
        ' ' +
        b +
        '" stroke="#fff7d6" stroke-width="2"/>' +
        '<circle cx="' +
        a +
        '" cy="' +
        b +
        '" r="14" fill="none" stroke="#fff7d6" stroke-dasharray="2 3" stroke-width="2"/></g>';
      detail += ' Dotted white ring · ' + name + ' at this review.';
      note.push(
        node(
          'strong',
          'At ' + clock(here) + ' the formation centers are ' + test.metres.toFixed(2) + ' m apart.',
        ),
      );
    } else if (here !== test.tick) {
      note.push(node('span', 'Use the time button to return to the measured positions.'));
    }
    el('compare-note').replaceChildren(...note);
    el('compare-swap').textContent = 'See ' + name;
    el('compare-time').textContent = (isFollowUp ? 'Orders ' : 'Positions ') + clock(more);
    el('compare-swap').onclick = () => select(other, isFollowUp ? test.at : test.tick);
    el('compare-time').onclick = () => select(arm, more);
    el('compare-end').onclick = () => {
      comparison = undefined;
      draw();
    };
  }
  el('map').setAttribute('viewBox', '0 0 500 440');
  el('map').innerHTML = svg;
  const at = next?.tick ?? game.tick;
  el('caption').textContent =
    'Centers at ' + review.tick + ' · Lines end at ' + at + ' · 50 m grid · Gold ring · Objective.' + detail;
  const details = el('unit-info');
  if (!focus) {
    details.textContent = 'Choose a formation to see its change in position and objective presence.';
    return;
  }
  const [x, z, n, flag, p] = people[iUnit],
    [u, v, l, , q] = later[iUnit];
  details.textContent =
    (flag === 1 ? 'Held back · ' : flag === 2 ? 'Routing · ' : '') +
    num(n) +
    ' alive · ' +
    p +
    ' inside at ' +
    review.tick +
    (l
      ? ' · ' + Math.hypot(x - u, z - v).toFixed(1) + ' m between centers · ' + q + ' inside at ' + at
      : ' · No survivors at ' + at);
}

function table(host, head, rows) {
  const t = node('table'),
    top = t.createTHead().insertRow(),
    child = t.createTBody();
  for (const name of head) {
    const h = node('th', name);
    h.scope = 'col';
    top.append(h);
  }
  for (const cells of rows) {
    const r = child.insertRow();
    for (const c of cells) {
      const col = r.insertCell();
      if (c instanceof Element) col.append(c);
      else col.textContent = c;
    }
  }
  el(host).replaceChildren(t);
}
function openGame(g, tick) {
  choose(g, tick);
  el('field').scrollIntoView({ block: 'start' });
}
function executionCases() {
  const ridge = data.relief.filter((h) => byKey(h.game)?.board === 'v3_contested_ridge');
  const done = ridge.filter((h) => h.completed);
  const traveled = done.filter((h) => h.completed > h.tick && h.start >= 12);
  const announced = data.verified;
  el('relief-summary').textContent =
    'On the Ridge, ' +
    done.length +
    ' of ' +
    ridge.length +
    ' relief orders ended in a handover. ' +
    traveled.length +
    ' began at least 12 metres apart and took time to complete. All ' +
    announced.replays +
    ' saved battles matched after a restart.';
  const example = traveled.filter((h) => h.atHandover && h.after200).sort((a, b) => b.start - a.start)[0];
  const unit = (g, i) => JSON.parse(g.setup).formations[i].name;
  function highlight(g, i, tick, message) {
    const closest = g.reviews.find((r) => r.tick >= tick) ?? g.reviews.at(-1);
    openGame(g, closest.tick);
    el('unit').value = String(i);
    el('event').hidden = false;
    el('event').textContent = message;
    draw();
  }
  function add(title, g, i, message, jumps) {
    const panel = node('article', null, 'card'),
      buttons = node('div', null, 'row');
    buttons.style.marginTop = '14px';
    panel.append(
      node('h3', title),
      node('p', unit(g, i) + ' · ' + g.seed, 'hint'),
      node('p', message),
      buttons,
    );
    for (const [title, at] of jumps) {
      const button = node('button', title);
      button.onclick = () => highlight(g, i, at, message);
      buttons.append(button);
    }
    el('cases').append(panel);
  }
  if (example) {
    const h = example,
      g = byKey(h.game);
    const same = h.after200.assignment === h.tick;
    const note =
      unit(g, h.partner) +
      ' closed from ' +
      h.start.toFixed(1) +
      ' m to ' +
      h.formationDistance.toFixed(1) +
      ' m. At ' +
      clock(h.completed) +
      ', ' +
      h.replacementInside +
      ' members of the relief force were on the objective. ' +
      (h.feetAbsent === 0 && h.from > 0 ? 'The line kept people on the objective throughout. ' : '') +
      'The outgoing unit’s stamina went from ' +
      Math.round(h.atHandover.stamina * 100) +
      '% to ' +
      Math.round(h.after200.stamina * 100) +
      '% over the next ten seconds.' +
      (same ? '' : ' Its orders also changed.');
    add('A replacement arrives', g, h.i, note, [
      ['See the order', h.tick],
      ['After handover', h.completed],
    ]);
  }
  const probe = data.probes.find((p) => byKey(p.game).board === 'v3_contested_ridge');
  const costly = probe.spans
    .filter((s) => s.received > 0 && s.dealt === 0)
    .sort((a, b) => b.ticks - a.ticks)[0];
  if (costly) {
    const h = costly,
      g = byKey(probe.game);
    const note =
      'From ' +
      clock(h.from) +
      ' to ' +
      clock(h.end) +
      ', this formation tried to recover. It came under pressure for ' +
      (h.underPressure / 20).toFixed(1) +
      ' seconds and lost ' +
      (h.initial - h.living) +
      ' of ' +
      h.initial +
      ' people without dealing damage. Its center moved ' +
      h.metres.toFixed(1) +
      ' metres.';
    add('Recovery under attack', g, h.i, note, [
      ['See the start', h.from],
      ['See the result', h.end],
    ]);
  }
  if (data.checks) {
    const q = data.checks.league;
    const total = (metric) => Object.values(q.groups).reduce((n, r) => n + (r[metric] ?? 0), 0);
    const transfer = q.moves.active;
    el('ownership').hidden = false;
    el('ownership').textContent =
      'Across consecutive reviews, there were ' +
      q.membership.reassigned +
      ' changes of commander. In ' +
      q.viaReserve.length +
      ' of those cases the formation had returned to reserve in between. Of ' +
      q.membership.active +
      ' direct transfers, ' +
      transfer['already present'] +
      ' already had people at the objective. Of the others, ' +
      (transfer.arrived ?? 0) +
      ' arrived in force for at least one second. ' +
      (transfer.partial ?? 0) +
      ' entered without meeting that test. ' +
      transfer.engagedDuringMiss +
      ' fought outside the objective without entering before their orders changed.';
    el('wing-audit').hidden = false;
    el('wing-audit').textContent =
      'On the Ridge, ' +
      num(total('formations') - total('noAction')) +
      ' of ' +
      num(total('formations')) +
      ' formations fired, made contact or scored a kill. Of ' +
      num(total('wing')) +
      ' wing orders, ' +
      total('wingNoContact') +
      ' began outside the objective and ended without entry or engagement. Across the five profiles, ' +
      total('longWithdrawal') +
      ' formations spent at least 40 seconds in a single withdrawal or recovery. ' +
      'For ' +
      total('withdrawalAtEnd') +
      ' of them, their longest withdrawal lasted until the final whistle.';
    const long = Object.values(q.longest).sort((a, b) => b.ticks - a.ticks)[0];
    const u = (g, id) => JSON.parse(g.setup).formations.findIndex((v) => v.id === id);
    if (long?.samples.length > 1) {
      const g = byKey(long.game),
        a = long.samples[0],
        b = long.samples.at(-1);
      const note =
        'The longest withdrawal lasted ' +
        (long.ticks / 20).toFixed(1) +
        ' seconds. At ' +
        clock(a.tick) +
        ' this formation had ' +
        a.people +
        ' people left. At ' +
        clock(b.tick) +
        ' it had ' +
        b.people +
        '. It scored ' +
        (b.kills - a.kills) +
        ' kills between those reviews. The General could see ' +
        long.messages.length +
        ' distinct reports from this formation during the withdrawal.';
      add('How long did withdrawal take?', g, u(g, long.formation), note, [
        ['First sample', a.tick],
        ['Last sample', b.tick],
      ]);
    }
    const lost = q.belowOneMetre.find((v) => v.public.contest && v.stop === 'finish');
    if (lost) {
      const g = byKey(lost.game);
      const note =
        'At ' +
        clock(lost.tick) +
        ' the public control clock left ' +
        (lost.public.contest.arrivalWindow / 20).toFixed(1) +
        ' seconds if the lead held. The order was “' +
        lost.order +
        '”. Before the battle ended, the formation moved at most ' +
        lost.metres.toFixed(2) +
        ' m from its starting point and recorded no engagement. This was a new assignment within one command.';
      add('An order with too little time', g, u(g, lost.unit), note, [['Inspect last order', lost.tick]]);
    }
  }
  const pauses = data.probes
    .flatMap((p) => p.waits.map((w) => ({ ...w, game: p.game })))
    .filter((w) => byKey(w.game).board === 'v3_mixed_crossing');
  if (pauses.length) {
    const h = pauses.sort((a, b) => b.to - b.from - (a.to - a.from))[0];
    el('bridge').textContent =
      'At the Crossing, ' +
      unit(byKey(h.game), h.i) +
      ' spent ' +
      (h.queued / 20).toFixed(2) +
      ' seconds queuing during a ' +
      (h.to - h.from + 1) / 20 +
      '-second pause. ' +
      (h.nextMotion ? 'It moved a metre by ' + clock(h.nextMotion) + '. ' : '') +
      (h.firstAction ? 'It first fought at ' + clock(h.firstAction) + '.' : '');
  }
}
function recoveryComparison() {
  if (!data.withdrawal.length) return;
  el('withdrawal').hidden = false;
  const scope = el('scope'),
    horizon = el('horizon'),
    range = el('range');
  for (const x of data.withdrawal)
    scope.add(option(x.scope, x.scope === 'single' ? 'One formation only' : 'Both armies'));
  function update() {
    const comp = data.withdrawal.find((x) => x.scope === scope.value);
    const h = Number(horizon.value);
    const d = range.value === 'all' ? comp.at[h] : comp.by_distance[h][range.value];
    const equal = d.matched - d.fewer_lost - d.more_lost;
    el('window-summary').textContent =
      'Of ' +
      d.attempts +
      ' starts, ' +
      d.matched +
      ' ran the full ' +
      h / 20 +
      ' seconds in both copies. The shield line lost fewer people in ' +
      d.fewer_lost +
      ', more in ' +
      d.more_lost +
      ' and the same number in ' +
      equal +
      '. ' +
      (scope.value === 'single'
        ? 'Only the line under observation could use the new defense. Other troops could still react to it.'
        : 'Another formation also used the new defense in ' +
          d.also_active +
          ' of the completed comparisons.');
    table(
      'window-stats',
      ['Per formation', 'Earlier rules', 'With defense'],
      [
        ['People lost', 'losses'],
        ['Opponents killed', 'kills'],
        ['Distance from start', 'metres', 1, ' m'],
        ['Time under pressure', 'pressure', 20, ' s'],
        ['Changes of action', 'changes'],
      ].map(([label, key, scale = 1, suffix = '']) => [
        label,
        ...['before', 'after'].map((a) => (d[a + '_' + key] / scale).toFixed(1) + suffix),
      ]),
    );
    const cards = comp.cases
      .filter(
        (x) => x.horizon === h && (range.value === 'all' || x.distance < 12 === (range.value === 'near')),
      )
      .map((row) => {
        const game = byKey(row.game),
          setup = JSON.parse(game.setup);
        const formation = setup.formations.find((f) => f.id === row.unit);
        const card = node('article', null, 'card');
        card.append(
          node('h3', formation.name + ' · ' + clock(row.tick)),
          node(
            'p',
            'The Contested Ridge · ' +
              game.seed +
              ' · ' +
              row.living +
              ' at the start · Contact at ' +
              row.distance.toFixed(1) +
              ' m',
            'hint',
          ),
        );
        for (const a of ['before', 'after']) {
          const text =
            (a === 'before' ? 'Earlier rules' : 'With defense') +
            ' · ' +
            row[a + '_losses'] +
            ' lost, ' +
            row[a + '_kills'] +
            ' opponents killed, ' +
            row[a + '_metres'].toFixed(1) +
            ' m from the start.';
          card.append(node('p', text));
        }
        return card;
      });
    el('window-cases').replaceChildren(...cards);
  }
  scope.onchange = horizon.onchange = range.onchange = update;
  update();
}
function render() {
  if (field.field === 'profiles-v5') {
    el('notice').textContent =
      'Field trial. Shield troops can now fight back when they cannot pull clear. A line that stops to defend itself can take more losses.';
    el('notice').hidden = false;
  }
  if (field.field === 'profiles-v4') {
    el('notice').textContent =
      'Replacements can move up and take over. A shield line can still get stuck trying to recover under attack.';
    el('notice').hidden = false;
  }
  el('archive').hidden = data.phase === 'league';
  if (field.field === 'profiles-v2') {
    el('notice').textContent =
      'Early field trial. Shield troops can switch too quickly between guarding and recovery. Some replacements fail to reach their partners. Treat the scores as a record of this build.';
    el('notice').hidden = false;
  }
  el('field').replaceChildren(...Object.entries(boards).map(([k, v]) => option(k, v)));
  el('field').onchange = () => choose(games.find((g) => g.board === el('field').value));
  el('game').onchange = () => choose(byKey(el('game').value));
  el('unit').onchange = draw;
  el('time').oninput = () => show(+el('time').value);
  el('prev').onclick = () => show(mark - 1);
  el('next').onclick = () => show(mark + 1);
  el('copy').onclick = async () => {
    const txt = el('copydata');
    txt.focus();
    txt.select();
    txt.setSelectionRange(0, txt.value.length);
    try {
      await navigator.clipboard.writeText(txt.value);
      el('copied').textContent = 'Copied';
    } catch {
      el('copied').textContent = 'Text selected. Use your device’s Copy command.';
    }
  };
  const p = control.peak;
  el('stimulus').textContent =
    'From tick ' +
    control.start +
    ' of ' +
    control.seed +
    ', Vermilion briefly releases its reserve cavalry in one replay and holds it in the other. Public control first differs at ' +
    control.scoreEvent +
    ', before the cavalry enter. Daring presses instead of protecting at ' +
    control.response +
    '. Substituting just the public score in each view switches both choices.';
  el('proof').textContent =
    'Suppress only the answering cover order. At tick ' +
    p.t +
    ', the archers’ positions in the two replays differ by ' +
    p.metres.toFixed(2) +
    ' m. With the cover order they fired ' +
    p.spent[0] +
    ' shots for ' +
    p.kills[0] +
    ' kills. Without the order they fired ' +
    p.spent[1] +
    '. Repeating all orders reproduced the original continuation through ' +
    control.stop +
    '.';
  executionCases();
  recoveryComparison();
  const league = data.phase === 'league';
  el('league-title').textContent = league ? 'Ten pairings, four seeds, both sides' : 'First six matches';
  el('league-text').textContent =
    'Vermilion won ' +
    (scores.sides.A || 0) +
    ' of ' +
    scores.count +
    ' games. Indigo won ' +
    (scores.sides.B || 0) +
    '. ' +
    (scores.sides.draw === 1 ? 'One game ended in a draw. ' : (scores.sides.draw || 0) + ' draws. ') +
    (league ? 'Each pairing played eight times. The first six games are included once. ' : '') +
    'Treat these as tests of behavior on one field. Reserve time is the median first release. Arrivals exclude formations already on the objective. A missed move never entered before its order ended.';
  const revisions = scores.revisions;
  if (revisions?.missed) {
    el('revisions').hidden = false;
    el('revisions').textContent =
      'Of ' +
      revisions.missed +
      ' missed moves, ' +
      revisions.changed +
      ' were replaced by new orders. Under the very next order, ' +
      revisions.next_entry +
      ' formations entered the same objective with the same commander. ' +
      revisions.next_sustained +
      ' held enough people there for a full second within the original time limit. ' +
      'These later arrivals stay separate from the original orders.';
  }
  const entries = Object.entries(scores.styles);
  table(
    'scorecard',
    [
      'Profile',
      'W–D–L',
      'Avg. losses',
      'Reserve',
      'Orders',
      'Moves',
      'Present',
      'Arrived',
      'Partial',
      'Missed',
      'Late',
    ],
    entries.map(([n, v]) => [
      cap(n),
      [v.wins, v.n - v.losses - v.wins, v.losses].join('–'),
      (v.casualties / v.n).toFixed(1),
      v.first_reserve != null ? (v.first_reserve / 20).toFixed(1) + ' s' : '—',
      num(v.orders),
      v.releases_and_shifts,
      v.present,
      v.arrivals,
      v.partial,
      v.missed,
      v.late,
    ]),
  );
  if (league) {
    table(
      'matches',
      ['First profile', 'Opponent', 'First W–D–L', 'Mean point lead'],
      scores.matrix.map((v) => [
        cap(v.profile),
        cap(v.opponent),
        [v.w, v.d, v.l].join('–'),
        (v.margin > 0 ? '+' : '') + v.margin.toFixed(1),
      ]),
    );
    el('jump-compare').hidden = false;
    el('contrast-guide').hidden = false;
    for (const c of Object.values(data.contrasts)) {
      const card = node('article', null, 'card');
      const [a, b] = c.branches;
      const find = (x) =>
        games.find((z) => z.seed === c.seed && z.modes[c.seat] === x.mode && z.modes[1 - c.seat] === c.enemy);
      const formation = JSON.parse(find(b).setup).formations[c.unit].name;
      const describe = (x, showName = true) => {
        const order = x.orders.find((u) => u.i === c.unit);
        return (
          (showName ? cap(x.mode) + ' · ' : '') + x.goal + ' · ' + (order ? order.reason : 'no new order')
        );
      };
      card.append(
        node('h3', cap(b.mode) + ' vs ' + cap(a.mode) + ' on the same side'),
        node(
          'p',
          formation +
            ' faced ' +
            cap(c.enemy) +
            ' on seed ' +
            c.seed +
            '. At tick ' +
            c.tick +
            ' both Generals had the same view.',
        ),
        node('p', describe(a), 'hint'),
        node('p', describe(b), 'hint'),
        node('p', 'The formation centers differed by ' + c.metres.toFixed(2) + ' m at tick ' + c.at + '.'),
      );
      function select(arm, tick) {
        const other = arm === a ? b : a;
        choose(find(arm), tick);
        comparison = { test: c, arm, other, describe, select };
        el('unit').value = String(c.unit);
        draw();
      }
      const row = node('div', null, 'row');
      row.style.marginTop = '10px';
      for (const arm of [a, b]) {
        const button = node('button', 'See ' + cap(arm.mode));
        button.onclick = () => {
          select(arm, c.tick);
          el('field').scrollIntoView({ block: 'start' });
        };
        row.append(button);
      }
      card.append(row);
      el('contrasts').append(card);
    }
  }
  table(
    'results',
    ['Battle', 'Seed', 'Vermilion', 'Indigo', 'Winner', 'Final', 'Time', 'Losses A / B', 'Review'],
    games.map((g) => {
      const button = node('button', 'Review');
      button.onclick = () => openGame(g);
      button.setAttribute('aria-label', 'Review ' + g.modes.join(' vs ') + ' ' + g.seed);
      return [
        boards[g.board],
        g.seed,
        cap(g.modes[0]),
        cap(g.modes[1]),
        g.victor === 2 ? 'Draw' : armies[g.victor],
        score(g),
        clock(g.tick),
        g.teams.map((a) => num(a[1])).join(' / '),
        button,
      ];
    }),
  );
  el('stamp').textContent =
    'BattleLab V3 · Field ' +
    field.field +
    ' · Rules ' +
    field.rules +
    ' · ' +
    field.source +
    ' · 20 ticks per second. Totals preserve superseded, interrupted and unfinished orders.';
  laterResponse();
  const linked = data.reaction?.find((r) => r.seed === 18100002 && r.downstream);
  if (linked && location.hash === '#counterplay')
    choose(
      games.find((g) => g.digest === linked.ordinary),
      linked.downstream.missing.tick,
    );
  else choose(example);
}
render();
