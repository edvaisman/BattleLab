(() => {
  const map = $('map'),
    ctx = map.getContext('2d'),
    colors = ['#70ddcf', '#ff977a'],
    gold = '#ffce83',
    tau = 2 * Math.PI;
  const names = {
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
    paired: 'Alternate in pairs',
    screen: 'Screen',
    sweep: 'Sweep',
    cover: 'Cover',
    rest: 'Rebuild',
  };
  const mmss = (t) => Math.floor(t / 1200) + ':' + String(Math.floor(t / 20) % 60).padStart(2, '0');
  const near = (u, v) => Math.hypot(u[0] - v[0], u[1] - v[1]);
  let d,
    selected = 0,
    frame = 0,
    summary,
    events = [],
    playing = false,
    timeout,
    focus = false,
    points = [],
    bounds,
    request = 0;
  function position(i) {
    const f = d.frames[i],
      u = f.units[selected],
      unit = d.units[selected],
      rev = d.reviews[f.review];
    const a = rev?.sides[unit.side],
      k = a?.commanders.find((p) => p.members.includes(selected));
    return { f, u, unit, rev, a, k };
  }
  function findBounds() {
    const { width, depth } = d.board;
    let left = Infinity,
      top = Infinity,
      right = -Infinity,
      bottom = -Infinity;
    function add(x, z, pad = 0) {
      left = Math.min(left, x - pad);
      right = Math.max(right, x + pad);
      top = Math.min(top, z - pad);
      bottom = Math.max(bottom, z + pad);
    }
    d.zones.forEach((z) => add(z.x, z.z, z.radius + 10));
    d.board.streets.forEach((b) => add(b.x, b.z, Math.max(b.halfX, b.halfZ)));
    const outer = [left, right, top, bottom];
    for (const f of d.frames) {
      [left, right, top, bottom] = outer;
      const bytes = atob(f.people);
      const b = new DataView(Uint8Array.from(bytes, (c) => c.charCodeAt(0)).buffer);
      const dots = new Float32Array(b.byteLength / 2);
      for (let i = 0; i < b.byteLength; i += 4) {
        const x = b.getInt16(i, true) / 10,
          z = b.getInt16(i + 2, true) / 10;
        dots[i / 2] = x;
        dots[i / 2 + 1] = z;
        add(x, z);
      }
      f.dots = dots;
      const span = Math.max(right - left, bottom - top),
        pad = Math.max(10, span * 0.066);
      f.extent = [
        (left + right) / 2,
        (top + bottom) / 2,
        Math.min(width, right - left + 2 * pad),
        Math.min(depth, bottom - top + 2 * pad),
      ];
    }
    return d.frames[0].extent;
  }
  function draw() {
    if (!d) return;
    const { f, u, k, unit } = position(frame);
    const w = map.clientWidth,
      h = map.clientHeight;
    if (!w || !h) return;
    const dpi = Math.min(2.5, window.devicePixelRatio || 1);
    map.width = Math.round(w * dpi);
    map.height = Math.round(h * dpi);
    ctx.setTransform(dpi, 0, 0, dpi, 0, 0);
    let [cx, cz, sx, sz] = [...(f.extent ?? bounds)];
    if (u.shown && u.released) {
      const left = Math.min(cx - sx / 2, u.target[0] - 6),
        right = Math.max(cx + sx / 2, u.target[0] + 6);
      const top = Math.min(cz - sz / 2, u.target[1] - 6),
        bottom = Math.max(cz + sz / 2, u.target[1] + 6);
      cx = (left + right) / 2;
      cz = (top + bottom) / 2;
      sx = right - left;
      sz = bottom - top;
    }
    if (focus && u.shown) {
      sx = Math.min(sx, Math.max(64, Math.abs(u.x - u.target[0]) * 1.45 + 45));
      sz = Math.min(sz, Math.max(64, Math.abs(u.z - u.target[1]) * 1.45 + 45));
      cx = (u.x + u.target[0]) / 2;
      cz = (u.z + u.target[1]) / 2;
    }
    const ratio = Math.min(w / sx, h / sz),
      X = (x) => (x - cx) * ratio + w / 2,
      Y = (z) => (z - cz) * ratio + h / 2;
    const R = (x, y, r, fill, stroke, weight = 1) => {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, tau);
      if (fill) {
        ctx.fillStyle = fill;
        ctx.fill();
      }
      if (stroke) {
        ctx.lineWidth = weight;
        ctx.strokeStyle = stroke;
        ctx.stroke();
      }
    };
    const poly = (a, color, line, dash = []) => {
      ctx.beginPath();
      ctx.setLineDash(dash);
      a.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.strokeStyle = color;
      ctx.lineWidth = line;
      ctx.stroke();
      ctx.setLineDash([]);
    };
    const bg = ctx.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0, '#204044');
    bg.addColorStop(1, '#193739');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    const grid = ratio > 3 ? 10 : 25,
      spanX = w / ratio,
      spanZ = h / ratio;
    for (let i = Math.floor((cx - spanX / 2) / grid); i * grid < cx + spanX / 2; i++)
      poly(
        [
          [X(i * grid), 0],
          [X(i * grid), h],
        ],
        '#90bcb51a',
        1,
      );
    for (let i = Math.floor((cz - spanZ / 2) / grid); i * grid < cz + spanZ / 2; i++)
      poly(
        [
          [0, Y(i * grid)],
          [w, Y(i * grid)],
        ],
        '#90bcb51a',
        1,
      );
    for (const b of d.board.streets) {
      const x = X(b.x - b.halfX),
        y = Y(b.z - b.halfZ),
        a = b.halfX * 2 * ratio,
        l = b.halfZ * 2 * ratio;
      ctx.fillStyle = '#12292c';
      ctx.fillRect(x, y + 2, a, l);
      ctx.fillStyle = '#354e4d';
      ctx.fillRect(x, y, a, l);
      ctx.strokeStyle = '#4f6260';
      ctx.lineWidth = 0.8;
      ctx.strokeRect(x, y, a, l);
    }
    d.zones.forEach((z, j) => {
      const x = X(z.x),
        y = Y(z.z),
        r = z.radius * ratio;
      const side = f.leaders[j],
        color = colors[side] || '#d2e5df';
      R(x, y, r, color + '13', color + 'b0', 1.5);
      if (r > 6) {
        ctx.setLineDash([2, 3]);
        R(x, y, r - 4, null, color + '74');
        ctx.setLineDash([]);
      }
      ctx.fillStyle = '#162e30';
    });
    const trail = d.frames
      .slice(Math.max(0, frame - 25), frame + 1)
      .map((q) => q.units[selected])
      .filter((v) => v.shown)
      .map((v) => [X(v.x), Y(v.z)]);
    if (trail.length > 1) {
      poly(trail, '#0e1e1eaa', 4);
      poly(trail, gold, 2);
    }
    const x = X(u.x),
      y = Y(u.z),
      tx = X(u.target[0]),
      ty = Y(u.target[1]);
    if (u.shown && u.released) {
      poly(
        [
          [x, y],
          [tx, ty],
        ],
        gold,
        1.75,
        [5, 5],
      );
      R(tx, ty, 6, '#102226', gold, 1.5);
      poly(
        [
          [tx - 4, ty],
          [tx + 4, ty],
        ],
        gold,
        1.5,
      );
      poly(
        [
          [tx, ty - 4],
          [tx, ty + 4],
        ],
        gold,
        1.5,
      );
    }
    const unitRadius = Math.max(1.25, Math.min(3.4, ratio * 0.84)),
      roster = k?.members ?? [];
    points = [];
    let cursor = 0;
    f.units.forEach((g, i) => {
      const team = d.units[i].side,
        tint = i === selected ? gold : colors[team];
      if (!g.shown) return;
      const dim = team === unit.side && !roster.includes(i) && i !== selected;
      ctx.globalAlpha = dim ? 0.58 : 0.93;
      ctx.fillStyle = tint;
      for (let j = 0; j < g.shown; j++) {
        const px = X(f.dots[cursor++]),
          py = Y(f.dots[cursor++]);
        if (px < 0 || py < 0 || px > w || py > h) continue;
        points.push([px, py, i]);
        const r = unitRadius * (i === selected ? 1.45 : 1);
        R(px, py, r, tint, i === selected ? '#122325a0' : null, 0.6);
      }
      ctx.globalAlpha = 1;
      if (roster.includes(i) && i !== selected) R(X(g.x), Y(g.z), 6.5, null, colors[team] + 'bb');
    });
    d.zones.forEach((z, j) => {
      const r = z.radius * ratio,
        x = X(z.x) - r * 0.82,
        y = Y(z.z) - r * 0.82;
      const color = colors[f.leaders[j]] || '#d2e5df';
      R(x, y, 9, '#142829', color + 'dd');
      ctx.fillStyle = color;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = 'bold 11px system-ui';
      ctx.fillText(String.fromCharCode(65 + j), x, y);
    });
    if (u.shown && x >= 0 && y >= 0 && x <= w && y <= h) {
      R(x, y, 10, null, '#10242c', 4);
      R(x, y, 10, null, gold, 1.7);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = 'bold 12px system-ui';
      let text = unit.name;
      if (text.length > 23) text = text.slice(0, 22) + '…';
      const tw = ctx.measureText(text).width + 16,
        lx = Math.max(tw / 2 + 5, Math.min(w - tw / 2 - 5, x)),
        ly = y > 45 ? y - 28 : y + 28;
      ctx.fillStyle = gold;
      ctx.beginPath();
      ctx.roundRect(lx - tw / 2, ly - 11, tw, 22, 5);
      ctx.fill();
      ctx.fillStyle = '#132e2c';
      ctx.fillText(text, lx, ly + 0.5);
    }
    const dist = [5, 10, 20, 25, 50, 100].filter((v) => v * ratio < w * 0.15).pop() ?? 5;
    const y0 = h - 13;
    poly(
      [
        [16, y0 - 4],
        [16, y0],
        [16 + dist * ratio, y0],
        [16 + dist * ratio, y0 - 4],
      ],
      '#b4c9c3',
      1.3,
    );
    ctx.fillStyle = '#d0dcd7';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.font = '11px monospace';
    ctx.fillText(dist + ' m', 16, h - 18);
    map.setAttribute(
      'aria-label',
      d.name +
        ', tick ' +
        f.tick +
        '. ' +
        unit.name +
        ' is ' +
        u.status +
        '. ' +
        u.shown +
        ' visible people.',
    );
  }
  function overview(entry, name) {
    if (!entry) return '<div><b>' + safe(name) + '</b><p>No review for this position.</p></div>';
    const act =
      entry.choices === 1
        ? 'One legal option.'
        : entry.choices +
          ' options. Next choice was “' +
          safe(entry.alternative) +
          '”.' +
          (entry.gap != null
            ? ' ' + (entry.memory ? 'Logit' : 'Rule score') + ' gap ' + entry.gap.toFixed(3) + '.'
            : '');
    const memory = entry.memory;
    return (
      '<div><b>' +
      safe(name) +
      ' · ' +
      safe(entry.goal) +
      '</b><p>' +
      act +
      '</p>' +
      (memory
        ? '<p>' +
          memory.length +
          ' recurrent values · ' +
          entry.updates +
          ' updates</p><div class="memory" title="Teal is positive. Orange is negative. Each cell shows one recurrent value.">' +
          memory
            .map(
              (x, i) =>
                '<i title="Value ' +
                (i + 1) +
                ' · ' +
                x.toFixed(3) +
                '" style="background:' +
                (x > 0 ? colors[0] : colors[1]) +
                ';opacity:' +
                (0.12 + 0.88 * Math.abs(x)) +
                '"></i>',
            )
            .join('') +
          '</div>'
        : '') +
      '</div>'
    );
  }
  let proofKey = '';
  function reviewMovement(unit, tick) {
    const shifts = d.membership?.[unit.side]?.moves.filter((x) => x.id === unit.id) ?? [];
    const move = [...shifts].reverse().find((m) => m.tick <= tick) ?? shifts[0];
    const key = [d.digest, unit.id, move?.tick].join('/');
    if (key === proofKey) return;
    proofKey = key;
    const pane = $('eventProof');
    const tags = [
      names[unit.role],
      unit.drill,
      unit.shield ? 'Shield' : null,
      unit.protection,
      unit.ammo ? num(unit.ammo) + ' starting shots' : null,
    ].filter(Boolean);
    const label =
      '<div class="eyebrow">' +
      safe(unit.name) +
      ' · formation record</div><p>' +
      safe(tags.join(' · ')) +
      '</p>';
    if (!move) {
      pane.innerHTML =
        '<div>' +
        label +
        '</div><p>This formation never transferred directly between active commanders. An order can change while the formation stays with the same commander.</p>';
      return;
    }
    const at = d.reviews.find((x) => x.tick === move.tick).sides[unit.side];
    const start = move.startInside
      ? move.startInside + ' already present at issue.'
      : 'Nobody there at issue.';
    const reason = {
      unavailable: 'It became unavailable',
      reassigned: 'It changed commander again',
      'left-command': 'It left this command',
      'left-post': 'Its objective changed',
      finished: 'The game ended',
    };
    const outcome = move.arrived
      ? 'Held a presence for a full second by tick ' + move.arrived + '.'
      : (move.entry ? 'Entered briefly. ' : '') +
        reason[move.stop] +
        ' at tick ' +
        move.end +
        ' before sustained arrival.';
    const action = (t, l) => '<button type="button" data-time="' + t + '">' + l + ' · ' + t + '</button>';
    const title = safe(at.commanders[move.from].name) + ' → ' + safe(at.commanders[move.to].name);
    pane.innerHTML =
      '<div>' +
      label +
      '<strong>' +
      title +
      '</strong></div><div><p>' +
      safe(start) +
      ' Distance to the objective centre fell from ' +
      move.startDistance.toFixed(1) +
      ' m to a best of ' +
      move.bestDistance.toFixed(1) +
      ' m. <b>' +
      safe(outcome) +
      '</b></p><div class="timeLinks">' +
      action(move.tick, 'Transfer') +
      (move.moved ? action(move.moved, 'Moved 1 m') : '') +
      (move.entry && !move.startInside ? action(move.entry, 'First inside') : '') +
      (move.arrived ? action(move.arrived, 'Sustained') : '') +
      (move.revision ? action(move.revision, 'New order') : '') +
      '</div><small>Event times are exact ticks. A jump shows the first recorded frame at or after the event.</small></div>';
    if (move.startDistance === move.bestDistance)
      pane.querySelector('div:nth-child(2) p').innerHTML =
        safe(start) +
        ' No closer than ' +
        move.startDistance.toFixed(1) +
        ' m to the objective centre. <b>' +
        safe(outcome) +
        '</b>';
    pane.querySelectorAll('button').forEach((b) => (b.onclick = () => jump(+b.dataset.time)));
  }
  function changeUnit(i) {
    selected = i;
    $('unit').value = String(selected);
    paint();
  }
  function paint() {
    if (!d) return;
    const { f, u, unit, rev, a, k } = position(frame),
      r = a?.report;
    $('time').value = String(frame);
    set('timevalue', mmss(f.tick) + ' / ' + mmss(d.tick));
    set('clock', 'Tick ' + f.tick);
    $('time').setAttribute('aria-valuetext', mmss(f.tick) + ' · Tick ' + f.tick);
    const match = events.findIndex((e) => e.tick === f.tick && e.j === selected);
    $('event').value = String(match);
    $('prev').disabled = !f.tick;
    $('next').disabled = f.tick === d.tick;
    $('armies').innerHTML = d.armies
      .map(
        (name, i) =>
          '<span><i style="--color:' +
          colors[i] +
          '"></i><b>' +
          safe(name) +
          '</b> ' +
          num((f.points ?? f.present)[i]) +
          (f.points ? ' pts' : ' active') +
          '</span>',
      )
      .join('');
    set('directive', a?.goal ?? 'Awaiting the first review');
    set(
      'signal',
      r
        ? 'Reported ' +
            r.cause +
            ' · ' +
            d.units[r.source].name +
            ' · observed ' +
            r.observed +
            ', delivered ' +
            r.arrives
        : a
          ? 'Review at tick ' +
            rev.tick +
            ' · ' +
            (a.focus === -1 ? 'all commanders' : a.commanders[a.focus].name)
          : 'First scheduled at tick 20',
    );
    const t = a?.transfer.find((t) => t.unit === selected);
    set('post', k ? k.name + ' commander' : !u.released ? 'Army reserve' : 'Current command');
    set('tactic', k?.goal ?? (a ? 'Outside the active roster' : 'Initial deployment'));
    const priorRoster = k && d.reviews[f.review - 1]?.sides[unit.side].commanders[k.slot]?.members.length;
    const countLabel =
      k && typeof priorRoster === 'number' && priorRoster !== k.members.length
        ? ' · ' + priorRoster + ' → ' + k.members.length + ' groups'
        : '';
    const previous = t
      ? t.from >= 0
        ? a.commanders[t.from].name
        : t.from === -1
          ? 'army reserve'
          : 'rejoining duty'
      : '';
    set(
      'change',
      t
        ? (t.from === -2 ? 'Rejoined the roster' : 'Joined from ' + previous) +
            ' at tick ' +
            rev.tick +
            countLabel
        : k
          ? k.issued +
            ' new ' +
            (k.issued === 1 ? 'order' : 'orders') +
            ' · ' +
            k.members.length +
            ' groups at review'
          : a
            ? 'No active assignment at this review.'
            : 'No commander has issued orders yet.',
    );
    set('role', names[unit.role] + ' · ' + unit.drill);
    set('assignment', u.shown ? (u.released ? (methods[u.method] ?? u.task) : 'In reserve') : 'Out of play');
    const issuer = u.issuer !== undefined ? a?.commanders[u.issuer]?.name : null;
    set(
      'motion',
      (issuer ? issuer + ' ordered at ' + u.assigned + ' · ' : '') +
        'Now ' +
        u.status +
        (u.partner >= 0 ? ' · Linked to ' + d.units[u.partner].name : ''),
    );
    const third = unit.ammo
      ? ['Shots used', u.shots]
      : unit.shield
        ? ['Braces', u.braced]
        : u.mounted
          ? ['Charges', u.charges]
          : ['Damage taken', u.damage];
    $('counts').innerHTML = [['Alive', u.alive], ['On objective', u.inside], third]
      .map(([n, x]) => '<span><b>' + num(x) + '</b>' + safe(n) + '</span>')
      .join('');
    const ids = k?.members ?? (a && !u.released ? a.reserve : []);
    set(
      'cohort',
      k
        ? 'Group numbers under ' + k.name + ' command'
        : ids.length
          ? 'Reserve group numbers'
          : 'No active commander',
    );
    $('peers').replaceChildren(
      ...ids.map((i) => {
        const btn = document.createElement('button'),
          v = d.units[i];
        btn.textContent = v.name.match(/\d+$/)?.[0] ?? String(i + 1);
        btn.title = v.name;
        btn.type = 'button';
        btn.setAttribute('aria-label', v.name);
        btn.setAttribute('aria-pressed', String(i === selected));
        btn.onclick = () => {
          stop();
          changeUnit(i);
        };
        return btn;
      }),
    );
    $('details').innerHTML = overview(a, 'General') + overview(k, 'Commander');
    set(
      'mapfoot',
      num(d.units.reduce((n, v) => n + v.count, 0)) +
        ' people at the start · ' +
        d.reviews.length +
        ' reviews · ' +
        summary.moves +
        ' moves between commands. ' +
        (d.winner === 2 ? 'Draw.' : d.armies[d.winner] + ' won at tick ' + d.tick + '.'),
    );
    set('proof', 'Final state · ' + d.digest);
    reviewMovement(unit, f.tick);
    draw();
  }
  function jump(t, i) {
    stop();
    frame = d.frames.findIndex((f) => f.tick >= t);
    if (frame < 0) frame = d.frames.length - 1;
    changeUnit(i ?? selected);
  }
  function stop() {
    playing = false;
    clearTimeout(timeout);
    set('play', 'Play');
  }
  function advance() {
    if (!playing) return;
    if (frame >= d.frames.length - 1) {
      stop();
      return;
    }
    timeout = setTimeout(
      () => {
        frame++;
        paint();
        advance();
      },
      ((d.frames[frame + 1].tick - d.frames[frame].tick) * 50) / Number($('speed').value),
    );
  }
  async function load(index) {
    stop();
    const op = ++request,
      entry = dataset.maps[index];
    $('play-start').removeAttribute('href');
    $('save').disabled = $('copy').disabled = true;
    $('manual').hidden = true;
    set('copyStatus', '');
    const compressed = Uint8Array.from(atob(entry.gzip), (c) => c.charCodeAt(0));
    const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream('gzip'));
    const parsed = await new Response(stream).json();
    if (op !== request) return;
    $('play-start').href = 'https://battlelab-v3-playtest.edvaisman.chatgpt.site/command.html' + entry.launch;
    $('save').disabled = $('copy').disabled = false;
    d = parsed;
    focus = false;
    set('zoom', 'Focus');
    bounds = findBounds();
    const locations = d.reviews.flatMap((r) =>
      r.sides.flatMap((a, side) =>
        a.transfer
          .filter((t) => t.from >= 0)
          .map((t) => ({
            tick: r.tick,
            j: t.unit,
            signal: !!a.report,
            text:
              d.units[t.unit].name +
              ' · ' +
              a.commanders[t.from].name.replace(/^Square /, '') +
              ' → ' +
              a.commanders[t.to].name.replace(/^Square /, ''),
          })),
      ),
    );
    const orders = d.reviews.flatMap((r) =>
      r.sides.flatMap((a) =>
        a.issued.length
          ? [
              {
                tick: r.tick,
                j: a.issued[0].j,
                signal: !!a.report,
                text: d.units[a.issued[0].j].name + ' · ' + a.goal.split(' · ')[0],
              },
            ]
          : [],
      ),
    );
    const extra = orders
      .filter((e) => e.signal && !locations.some((t) => t.tick === e.tick && t.j === e.j))
      .slice(0, 10);
    events = [...locations, ...extra, ...orders.filter((e) => e.tick === 20).slice(0, 1)].sort(
      (a, b) => a.tick - b.tick,
    );
    const best = locations.find((e) => e.signal) ??
      locations[0] ??
      extra[0] ??
      orders[0] ?? { tick: 20, j: 0 };
    summary = { moves: locations.length };
    choose('event', [[-1, 'Choose a review…'], ...events.map((e, j) => [j, mmss(e.tick) + ' · ' + e.text])]);
    choose(
      'unit',
      d.units
        .map((v, i) => [i, v.name + ' · ' + names[v.role]])
        .sort((a, b) => d.units[a[0]].side - d.units[b[0]].side),
    );
    set('mode', d.controllers.every((c) => c === 'neural-v2') ? 'Neural v2 self-play' : 'Rules control');
    set('seed', 'Seed ' + d.seed);
    $('time').max = String(d.frames.length - 1);
    jump(best.tick, best.j);
  }
  $('time').oninput = () => {
    stop();
    frame = Number($('time').value);
    paint();
  };
  $('play').onclick = () => {
    if (playing) {
      stop();
      return;
    }
    if (frame === d.frames.length - 1) {
      frame = 0;
      paint();
    }
    playing = true;
    set('play', 'Pause');
    advance();
  };
  $('prev').onclick = () =>
    jump([...d.reviews].reverse().find((r) => r.tick < d.frames[frame].tick)?.tick ?? 0);
  $('next').onclick = () => jump(d.reviews.find((r) => r.tick > d.frames[frame].tick)?.tick ?? d.tick);
  $('zoom').onclick = () => {
    focus = !focus;
    set('zoom', focus ? 'Fit all' : 'Focus');
    draw();
  };
  $('unit').onchange = (e) => {
    stop();
    changeUnit(Number(e.target.value));
  };
  $('event').onchange = (e) => {
    const v = events[Number(e.target.value)];
    if (v) jump(v.tick, v.j);
  };
  $('board').onchange = (e) => load(Number(e.target.value)).catch(escapeFailure);
  $('save').onclick = () => {
    if (!d) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([d.scenario], { type: 'application/json' }));
    a.download = d.id + '-' + d.seed + '-' + d.controllers[0] + '.battlelab.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 3000);
  };
  $('copy').onclick = async () => {
    if (!d) return;
    const source = d.scenario,
      version = request;
    try {
      await navigator.clipboard.writeText(source);
      if (version !== request) return;
      $('manual').hidden = true;
      set('copyStatus', 'Copied. Import in Mission → Save → Paste JSON.');
    } catch {
      if (version !== request) return;
      const field = $('manual');
      field.value = source;
      field.hidden = false;
      field.focus();
      field.select();
      set('copyStatus', 'Copy the selected text and paste it in Mission → Save → Paste JSON.');
    }
  };
  map.onclick = (e) => {
    const xy = [e.offsetX, e.offsetY];
    let found = 22,
      id;
    for (const pt of points) {
      const delta = near(pt, xy);
      if (delta < found) {
        found = delta;
        id = pt[2];
      }
    }
    if (id != null) {
      stop();
      changeUnit(id);
    }
  };
  new ResizeObserver(draw).observe(map);
  choose(
    'board',
    dataset.maps.map((x, i) => [i, x.label]),
  );
  load(0).catch(escapeFailure);
})();
