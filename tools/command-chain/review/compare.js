(async () => {
  const stream = new Blob([Uint8Array.from(atob(dataset.pairs), (x) => x.charCodeAt(0))])
    .stream()
    .pipeThrough(new DecompressionStream('gzip'));
  const { board, examples, rows, seed } = await new Response(stream).json();
  const h = (k, v) => ($(k).innerHTML = v);
  const clock = (t) => Math.floor(t / 1200) + ':' + String(Math.floor(t / 20) % 60).padStart(2, '0');
  const methods = {
    anchor: 'Hold near edge',
    sweep: 'Sweep',
    paired: 'Alternate in pairs',
    push: 'Press ahead',
    cover: 'Cover',
    rest: 'Rebuild',
    screen: 'Screen',
    brace: 'Shield line',
  };
  const result = (r) =>
    r.learned.won > r.rules.won ? 'trained' : r.learned.won < r.rules.won ? 'scripted' : 'same';
  const count = (filter) => rows.filter((r) => result(r) === filter).length;
  const cols = ['#88e6d5', '#ff9f87'];
  const sideName = (n) => ['Lumen', 'Cobalt'][n];
  const winner = (arm) => (arm.won === 1 ? 'Win' : arm.won === 0 ? 'Loss' : 'Draw');
  const points = (a, i) => a[i] + '–' + a[1 - i];
  const title = (g, i) => winner(g) + ' ' + points(g.points, i);
  const current = () => examples[Number($('switchSeat').value)];
  const seconds = () => +$('switchTime').value;
  const stamp = () => current().learned.commands[current().first].tick;
  const unit = () => +$('switchUnit').value;
  const compare = () => rows.find((r) => r.seed === seed && r.seat === current().seat);
  const help = count('trained'),
    hurt = count('scripted');
  set(
    'switchResult',
    'With the same trained General and the same opening against Fair, trained commanders won ' +
      help +
      ' games that scripted commanders lost. They lost ' +
      hurt +
      ' that the scripted commanders won. The other ' +
      count('same') +
      ' ended with the same winner.',
  );
  set(
    'switchCaveat',
    'Seed ' +
      seed +
      ' was chosen after seeing the scores. It is the first seed where changing commanders reversed both results in opposite directions. Their later choices change too. The comparison shows the effect of replacing a controller for the whole battle. It cannot establish that the first order decided the game.',
  );
  choose('switchFilter', [
    ['all', 'All 200 starts'],
    ['trained', 'Trained won alone · ' + help],
    ['scripted', 'Scripted won alone · ' + hurt],
    ['same', 'Same winner · ' + count('same')],
  ]);
  choose(
    'switchSeat',
    examples.map((x) => [x.seat, (x.seat ? 'B' : 'A') + ' · ' + sideName(x.seat)]),
  );
  const row = (v, i) => '<td data-win="' + (v.won === 1) + '">' + safe(title(v, i)) + '</td>';
  function showTable() {
    const q = $('switchFilter').value,
      f = $('switchSeed').value.trim();
    const visible = rows.filter((r) => (q === 'all' || result(r) === q) && String(r.seed).includes(f));
    const pair = (r, k) => r.learned[k] + ' / ' + r.rules[k];
    set('switchCount', visible.length + ' of ' + rows.length + ' starts');
    h(
      'switchTable',
      visible
        .map(
          (r) =>
            '<tr class="' +
            (r.seed === seed ? 'duelFocus' : '') +
            '"><th scope="row">' +
            r.seed +
            '</th><td>' +
            sideName(r.seat) +
            '</td>' +
            row(r.learned, r.seat) +
            row(r.rules, r.seat) +
            '<td>' +
            pair(r, 'orders') +
            '</td><td>' +
            pair(r, 'transfers') +
            '</td><td>' +
            safe(r.common) +
            '</td></tr>',
        )
        .join('') || '<tr><td colspan="7">No starts match.</td></tr>',
    );
    $('switchTable').parentElement.parentElement.scrollTop = 0;
  }
  $('switchFilter').onchange = showTable;
  $('switchSeed').oninput = showTable;
  showTable();
  const selection = (key, id) => {
    const game = current()[key];
    const n = Math.min(game.steps.length - 1, seconds() - 1);
    const f = game.steps[n];
    const u = f.groups[unit()];
    return {
      id,
      key,
      frame: f,
      u,
      finished: n === game.steps.length - 1,
      trail: game.steps
        .slice(Math.max(0, n - 20), n + 1)
        .map((x) => x.groups[unit()])
        .filter((v) => v[2] > 0),
    };
  };
  function extent(pair) {
    const focus = current().learned.commands[current().first].army.focus;
    const zone = board.zones[focus];
    const anchors = [[zone.x, zone.z], ...pair.flatMap((v) => [v.u, ...v.trail])];
    const limits = (i) => [Math.min(...anchors.map((p) => p[i])), Math.max(...anchors.map((p) => p[i]))];
    const [l, r] = limits(0),
      [t, b] = limits(1);
    return {
      x: (l + r) / 2,
      z: (t + b) / 2,
      width: Math.max(120, r - l + 62),
      height: Math.max(124, b - t + 62),
    };
  }
  function paint(v, area) {
    const canvas = $(v.id + 'Map');
    const w = canvas.clientWidth,
      h = canvas.clientHeight;
    if (!w || !h) return;
    const dpi = Math.min(devicePixelRatio || 1, 2.5);
    canvas.width = Math.round(w * dpi);
    canvas.height = Math.round(h * dpi);
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpi, 0, 0, dpi, 0, 0);
    const scale = Math.min(w / area.width, h / area.height),
      X = (x) => w / 2 + (x - area.x) * scale,
      Y = (z) => h / 2 + (z - area.z) * scale;
    const dot = (x, y, r, fill, edge, width = 1) => {
      ctx.beginPath();
      ctx.arc(X(x), Y(y), r, 0, Math.PI * 2);
      if (fill) {
        ctx.fillStyle = fill;
        ctx.fill();
      }
      if (edge) {
        ctx.strokeStyle = edge;
        ctx.lineWidth = width;
        ctx.stroke();
      }
    };
    for (const s of board.streets) {
      ctx.fillStyle = '#304a4a';
      ctx.strokeStyle = '#48625e';
      const rect = [X(s.x - s.halfX), Y(s.z - s.halfZ), 2 * scale * s.halfX, 2 * scale * s.halfZ];
      ctx.fillRect(...rect);
      ctx.strokeRect(...rect);
    }
    board.zones.forEach((z, i) => {
      dot(z.x, z.z, z.radius * scale, '#eaeab00c', '#8aaba2', 1.2);
      ctx.font = 'bold 13px system-ui';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#b4ccc3';
      ctx.fillText(String.fromCharCode(65 + i), X(z.x), Y(z.z) + 4);
    });
    const gold = '#ffce83';
    const points = v.trail;
    if (points.length) {
      ctx.beginPath();
      points.forEach(([x, z], i) => (i ? ctx.lineTo(X(x), Y(z)) : ctx.moveTo(X(x), Y(z))));
      ctx.strokeStyle = gold;
      ctx.lineWidth = 2.4;
      ctx.lineJoin = 'round';
      ctx.stroke();
    }
    const radius = w < 280 ? 2.4 : 3.5;
    v.frame.groups.forEach(([x, z, alive], j) => {
      if (!alive || unit() === j) return;
      dot(x, z, radius, cols[board.units[j].side], '#162f32', 1);
    });
    const [x, z, living] = v.u;
    if (living) {
      dot(x, z, radius + 3.8, '#162f32', gold, 2.4);
      dot(x, z, radius, cols[current().seat]);
    } else {
      ctx.textAlign = 'center';
      ctx.fillStyle = gold;
      ctx.font = '20px system-ui';
      ctx.fillText('×', X(x), Y(z) + 5);
    }
    ctx.font = '11px system-ui';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#112628d9';
    ctx.fillRect(6, h - 26, 48, 20);
    ctx.fillStyle = '#d5ebe6';
    ctx.fillText(clock(v.frame.tick), 14, h - 12);
  }
  function label(v) {
    const f = v.frame,
      u = v.u,
      seat = current().seat;
    const outcome = compare()[v.key];
    const order = methods[u[9]] || u[8];
    const stats = (value, name) => '<span><b>' + num(value) + '</b>' + name + '</span>';
    set(v.id + 'Points', (v.finished ? winner(outcome) + ' ' : '') + points(f.score, seat));
    const status = v.finished
      ? 'Finished at ' + clock(f.tick)
      : !u[2]
        ? 'No survivors'
        : u[7] >= 0
          ? 'Square ' + String.fromCharCode(65 + u[7]) + ' · ' + clock(u[6])
          : 'Local order · ' + clock(u[6]);
    h(
      v.id + 'Status',
      '<div class="duelOrder">' +
        safe(u[2] ? order : 'Formation lost') +
        '</div><div class="duelAction">' +
        safe(status) +
        '</div><div class="duelStats">' +
        stats(u[2], 'Alive') +
        stats(u[3], 'Shots') +
        stats(u[4], 'Kills') +
        '</div>',
    );
    $(v.id + 'Map').setAttribute(
      'aria-label',
      board.units[unit()].name +
        ' at ' +
        clock(f.tick) +
        ', ' +
        u[2] +
        ' alive, ' +
        (u[2] ? order : 'formation lost') +
        ', score ' +
        points(f.score, seat),
    );
  }
  function display() {
    const pair = [selection('learned', 'trained'), selection('rules', 'scripted')],
      view = extent(pair);
    const [a, b] = pair;
    for (const v of pair) {
      paint(v, view);
      label(v);
    }
    const tick = Math.max(a.frame.tick, b.frame.tick);
    set('switchClock', clock(tick));
    $('switchTime').setAttribute('aria-valuetext', clock(tick));
    for (const [id, n] of [
      ['switchFirst', stamp() / 20],
      ['switchLater', stamp() / 20 + 50],
      ['switchEnd', +$('switchTime').max],
    ]) {
      $(id).setAttribute('aria-pressed', String(seconds() === n));
    }
    const name = board.units[unit()].name;
    const where = Math.hypot(a.u[0] - b.u[0], a.u[1] - b.u[1]).toFixed(1);
    const txt =
      a.finished && b.finished
        ? 'Final scores for ' +
          sideName(current().seat) +
          ' · Trained ' +
          title(compare().learned, current().seat) +
          ' · Scripted ' +
          title(compare().rules, current().seat) +
          '.'
        : a.finished || b.finished
          ? 'One game has finished. The other is still in play.'
          : !a.u[2] || !b.u[2]
            ? name +
              ' has been lost in ' +
              (!a.u[2] && !b.u[2]
                ? 'both games.'
                : !a.u[2]
                  ? 'the run with trained commanders.'
                  : 'the run with scripted commanders.')
            : name +
              ' · ' +
              where +
              ' m between formation centres. Shots and kills are cumulative for this formation.';
    set('switchDistance', txt);
  }
  const jump = (n) => {
    $('switchTime').value = n;
    display();
  };
  function setup() {
    const x = current(),
      primary = x.learned.commands[x.first],
      other = x.rules.commands[x.first];
    const index = $('switchUnit').selectedIndex;
    choose(
      'switchUnit',
      x.changed.map((j) => [j, board.units[j].name]),
    );
    $('switchUnit').selectedIndex = index < 0 ? x.changed.indexOf(primary.accepted[0].j) : index;
    $('switchTime').min = 1;
    $('switchTime').max = Math.max(x.learned.steps.length, x.rules.steps.length);
    set(
      'switchMove',
      'At ' +
        clock(primary.tick) +
        ', the General in both copies chose to protect ' +
        primary.commanders[primary.army.focus].name +
        '. The trained commander sent ' +
        primary.accepted.length +
        ' formations on a sweep. The scripted commander ordered ' +
        other.accepted.length +
        ' to hold the near edge. Switch sides to see the outcome reverse.',
    );
    jump(index >= 0 ? seconds() : stamp() / 20);
  }
  $('switchFirst').onclick = () => jump(stamp() / 20);
  $('switchLater').onclick = () => jump(stamp() / 20 + 50);
  $('switchEnd').onclick = () => jump(+$('switchTime').max);
  $('switchSeat').onchange = () => {
    const end = seconds() === +$('switchTime').max;
    setup();
    if (end) jump(+$('switchTime').max);
  };
  $('switchUnit').onchange = display;
  $('switchTime').oninput = display;
  setup();
  new ResizeObserver(display).observe(document.querySelector('.duelGrid'));
})().catch(escapeFailure);
