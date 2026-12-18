// A read-only viewer for synchronized end-of-step observations.
(() => {
  'use strict';
  const el = (id) => document.getElementById(id);
  const data = JSON.parse(el('data').textContent);
  const local = location.protocol === 'file:';
  const path = (x) => (local ? x.replace(/^matchups\.html/, 'BattleLab-Matchups.html') : x);
  const names = ['Vermilion', 'Indigo'],
    color = ['#ff9f81', '#9fcaff'];
  const sectors = ['Left', 'Center', 'Right'];
  const methods = {
    anchor: 'Hold position',
    brace: 'Shield line',
    sweep: 'Flank',
    push: 'Push',
    screen: 'Screen',
    cover: 'Cover',
    rest: 'Regroup',
    rally: 'Rally',
    paired: 'Work in pairs',
    reserve: 'In reserve',
    secure: 'Secure',
    wing: 'Flank',
    support: 'Support',
  };
  const style = (s) => s[0].toUpperCase() + s.slice(1).split('-')[0];
  const clock = (t) => Math.floor(t / 1200) + ':' + String(Math.floor(t / 20) % 60).padStart(2, '0');
  const points = (pair, i) => [pair[i], pair[1 - i]].map((n) => Math.floor(n / 20)).join('–');
  const plural = (n, s) => n + ' ' + s + (n === 1 ? '' : 's');
  const make = (type, body = '', cls = '') => {
    const n = document.createElement(type);
    n.textContent = body;
    n.className = cls;
    return n;
  };
  const ids = ['normal', 'alternative'];
  const cards = ids.map((id, i) => {
    const a = make('article'),
      title = make('div'),
      h = make('h3'),
      score = make('strong', '', 'score');
    title.append(make('div', i ? 'One change' : 'Original plan', 'caps'), h);
    const row = make('div', '', 'row');
    row.append(title, score);
    const meta = make('p', '', 'meta'),
      map = make('canvas'),
      read = make('div', '', 'read');
    map.setAttribute('role', 'img');
    a.append(row, meta, map, read);
    el('fields').append(a);
    return { id, h, score, meta, map, read };
  });
  let study, unit, ticks, pos, marks, playing;
  function open(i) {
    stop();

    study = data.studies[i];
    const who = study.decision.alternative.transfers[0].unit;
    unit = who;
    const group = study.roster[who][0];
    el('daring').setAttribute('aria-pressed', String(!i));
    el('balanced').setAttribute('aria-pressed', String(!!i));
    el('intro').textContent = i
      ? 'At 0:51 the left was under pressure. Sending spears from the center saved 122 soldiers across the trained army, but widened its loss to Balanced from 111–113 to 108–120.'
      : 'At 0:41 the trained General held the center and lost 0–120. Replaying that decision with reinforcements on the right turned it into a 120–17 win.';
    el('watch').href = path(data.games[i].path + '&group=' + group);
    el('watch').textContent = 'Watch the original against ' + style(study.rival);
    el('contact').textContent = i
      ? 'At 0:49 the Left Outriders reported pressure. The General received the message one second later. At 0:51 it had the option to send the Center Spears left.'
      : 'The Right Outriders spotted contact at 39.85 seconds. The report reached the trained General at 41 seconds. That was the first chance to change commanders after both reserves had been released.';
    el('action').textContent = i
      ? 'Both plans called for shields. In the original, two spear formations accepted orders from the center. In the alternative, the left commander took the Center Spears and issued one new order.'
      : 'The center commander ordered two spear lines to brace with archers covering them. In the alternative the right commander took the Reserve Spears, ordered the outriders to screen and sent the heavy cavalry forward.';
    el('finding').textContent = i
      ? 'Twenty seconds later, 128 of those spears were inside the circle under the left commander. The original formation had withdrawn. The immediate gain did not last. Balanced reached 120 points in the alternative.'
      : 'The two spear formations started moving differently after a quarter of a second. The redirected spears entered the circle 0.9 seconds earlier. At 2:41 the original team trailed 0–59. In the alternative it led 24–17.';
    const match = data.games[i];
    cards[0].h.textContent = 'Protect the center';
    cards[1].h.textContent = i ? 'Reinforce the left' : 'Reinforce the right';
    el('focus').replaceChildren(...study.roster.map(([, name], k) => new Option(name, String(k))));
    el('focus').value = String(who);
    ticks = [...new Set(ids.flatMap((id) => study[id].frames.map((f) => f.t)))].sort((a, b) => a - b);
    el('time').max = String(ticks.length - 1);
    const start = study.decision.tick;
    const keyTicks = [start, i ? 1420 : 1480, i ? 4220 : 3220, ticks.at(-1)];
    marks = keyTicks.map((t, j) => {
      const b = make(
        'button',
        [
          'Orders · ' + clock(t),
          i ? 'Pressure · 1:11' : 'Arrival · 1:14',
          i ? 'Control · 3:31' : 'Lead · 2:41',
          'Both finishes',
        ][j],
      );
      b.onclick = () => {
        stop();
        show(ticks.indexOf(t));
      };
      return { t, b };
    });
    el('jumps').replaceChildren(...marks.map((x) => x.b));
    el('setup').href = path('matchups.html?setup');
    el('build').textContent =
      'Field v4 · Starting seed ' +
      data.seed +
      ' · Playable build ' +
      data.version.slice(0, 7) +
      ' · Model ' +
      data.weights.slice(0, 12) +
      ' · ' +
      style(match.opponent) +
      ' reference ' +
      match.comparison +
      '.';
    show(0);
  }

  function extent(frames) {
    let x = 85,
      z = 86;
    for (const f of frames)
      for (const [i, a] of f.bodies.entries()) {
        if (!a[2] && i !== unit) continue;
        x = Math.max(x, Math.abs(a[0]) + 15);
        z = Math.max(z, Math.abs(a[1]) + 15);
        if (i === unit && a[2] > 0) {
          x = Math.max(x, Math.abs(a[8]) + 9);
          z = Math.max(z, Math.abs(a[9]) + 9);
        }
      }
    return [x, z];
  }
  function draw(canvas, current, history, range) {
    const W = canvas.clientWidth,
      H = canvas.clientHeight;
    if (!W || !H) return;
    const dpr = Math.min(3, Math.max(1, devicePixelRatio));
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const scale = Math.min((W - 12) / (2 * range[0]), (H - 8) / (2 * range[1]));
    const size = Math.min(6, Math.max(2.4, W / 82)),
      x = (u) => W / 2 + u * scale,
      y = (v) => H / 2 + v * scale;
    const line = (p, q, stroke, width = 1) => {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(...p);
      ctx.lineTo(...q);
      ctx.stroke();
    };
    const circle = (cx, cy, r) => {
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
    };
    const fade = ctx.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, W * 0.6);
    fade.addColorStop(0, '#224f49');
    fade.addColorStop(1, '#133135');
    ctx.fillStyle = fade;
    ctx.fillRect(0, 0, W, H);
    const cell = scale * (scale < 0.75 ? 50 : 25);
    for (let i = 0; i * cell <= Math.max(W, H) / 2; i++)
      for (const d of i ? [1, -1] : [1]) {
        const o = cell * d * i;
        line([W / 2 + o, 0], [W / 2 + o, H], '#d5e4c412');
        line([0, H / 2 + o], [W, H / 2 + o], '#d5e4c412');
      }
    const zone = study.zone;
    circle(x(zone.x), y(zone.z), zone.radius * scale);
    ctx.fillStyle = '#e1b75e19';
    ctx.fill();
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = '#efcc7b';
    ctx.stroke();
    const a = current.bodies[unit],
      sx = x(a[0]),
      sz = y(a[1]),
      tx = x(a[8]),
      tz = y(a[9]);
    if (a[2]) {
      ctx.beginPath();
      ctx.strokeStyle = '#fffdf0';
      ctx.lineWidth = 1.7;
      history.slice(-16).forEach((f, i) => {
        const [px, pz] = f.bodies[unit];
        if (i) ctx.lineTo(x(px), y(pz));
        else ctx.moveTo(x(px), y(pz));
      });
      ctx.stroke();
    }
    const paint = (i) => {
      const b = current.bodies[i],
        team = study.roster[i][2];
      if (!b[2]) return;
      const cx = x(b[0]),
        cy = y(b[1]);
      const r = size * (i === unit ? 1.2 : Math.min(1.12, 0.6 + Math.sqrt(b[2] / 200) * 0.5));
      ctx.save();
      ctx.translate(cx, cy);
      if (team === 0) circle(0, 0, r);
      else {
        ctx.rotate(Math.PI / 4);
        ctx.beginPath();
        ctx.rect(-r * 0.91, -r * 0.91, r * 1.82, r * 1.82);
      }
      ctx.strokeStyle = '#0b2327';
      ctx.lineWidth = 1.1;
      ctx.fillStyle = color[team];
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    };
    current.bodies.forEach((b, i) => {
      if (i !== unit) paint(i);
    });
    if (a[2]) {
      ctx.setLineDash([3, 3]);
      line([sx, sz], [tx, tz], '#fff9d9', 1.7);
      ctx.setLineDash([]);
      line([tx - 4, tz], [tx + 4, tz], '#fffad9', 1.6);
      line([tx, tz - 4], [tx, tz + 4], '#fffad9', 1.6);
      paint(unit);
      circle(sx, sz, size * 1.65 + 2);
      ctx.strokeStyle = '#0a1f22';
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.strokeStyle = '#fffdec';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    const bar = 25 * scale;
    line([11, H - 10], [11 + bar, H - 10], '#c8d6cc', 2);
    ctx.fillStyle = '#d5e3da';
    ctx.font = '11px system-ui';
    ctx.fillText('25 m', 11, H - 15);
    canvas.setAttribute(
      'aria-label',
      study.roster[unit][1] + ' at ' + clock(current.t) + ', ' + a[2] + ' alive, ' + a[3] + ' in the circle',
    );
  }

  function show(k) {
    pos = Math.min(ticks.length - 1, Math.max(0, k));
    const t = ticks[pos];
    el('time').value = String(pos);
    el('clock').textContent = clock(t);
    el('time').setAttribute('aria-valuetext', clock(t));
    marks.forEach(({ t: b, b: button }) => button.classList.toggle('active', t === b));
    const histories = ids.map((id) => study[id].frames.filter((f) => f.t <= t));
    const rows = histories.map((v) => v.at(-1));
    const range = extent(rows);
    const us = study.side;
    const label = 'Trained team on ' + (us === 1 ? 'B · Indigo' : 'A · Vermilion');
    el('readout').textContent =
      label +
      ' · Trained score first · ' +
      (t === study.decision.tick
        ? 'The same positions at the order'
        : plural(Math.floor((t - study.decision.tick) / 20), 'second') + ' after the order');
    cards.forEach(({ id, score, meta, map, read }, i) => {
      const frame = rows[i];
      const done = frame.t === study[id].result.tick;
      const a = frame.bodies[unit];
      score.textContent = points(frame.control, us);
      meta.textContent =
        (done ? 'Final · ' : '') +
        clock(frame.t) +
        ' · ' +
        (done ? (study[id].result.winner === us ? 'Win' : 'Loss') : 'In play');
      const item = (value, desc) => {
        const s = make('span');
        s.append(make('strong', String(value)), ' ' + desc);
        return s;
      };
      const position = a[5] === -1 ? 'Outside command' : sectors[a[5]] + ' command';
      const task = a[2] ? position + ' · ' + (methods[a[6]] ?? style(a[6])) : 'Out of play';
      read.replaceChildren(
        make('strong', task, 'job'),
        item(a[2], 'alive'),
        item(a[3], 'inside'),
        item(a[4], 'kills'),
      );
      draw(map, frame, histories[i], range);
    });
  }
  function stop() {
    if (playing) clearInterval(playing);
    playing = 0;
    el('play').textContent = 'Play';
  }
  el('play').onclick = () => {
    if (playing) {
      stop();
      return;
    }
    if (pos === ticks.length - 1) show(0);
    el('play').textContent = 'Pause';
    playing = setInterval(() => {
      show(pos + 1);
      if (pos === ticks.length - 1) stop();
    }, 250);
  };
  el('back').onclick = () => {
    stop();
    show(ticks.findLastIndex((t) => t <= ticks[pos] - 100));
  };
  el('next').onclick = () => {
    stop();
    const k = ticks.findIndex((t) => t >= ticks[pos] + 100);
    show(k < 0 ? ticks.length - 1 : k);
  };
  el('time').oninput = (e) => {
    stop();
    show(Number(e.target.value));
  };
  el('focus').onchange = (e) => {
    unit = Number(e.target.value);
    show(pos);
  };
  for (const [i, key] of ['daring', 'balanced'].entries())
    el(key).onclick = () => {
      try {
        history.replaceState(null, '', '#' + key);
      } catch {}
      open(i);
    };
  for (const name of data.profiles) {
    const tr = make('tr'),
      th = make('th', style(name));
    th.scope = 'row';
    tr.append(th);
    for (const side of [0, 1]) {
      const g = data.games.find((x) => x.side === side && x.opponent === name);
      const won = g.winner === g.side;
      const cell = make('td', '', won ? 'win' : 'loss'),
        a = make('a', (won ? 'Won ' : 'Lost ') + points(g.control, side));
      a.href = path(g.path + '&group=side' + side + '_9');
      a.setAttribute('aria-label', style(name) + ', trained on ' + (side ? 'B' : 'A') + ', ' + a.textContent);
      cell.append(a, make('small', plural(g.offers, 'offer')));
      tr.append(cell);
    }
    el('gamesBody').append(tr);
  }
  open(location.hash === '#balanced' ? 1 : 0);
  window.addEventListener('resize', () => show(pos));
  window.addEventListener('hashchange', () => open(location.hash === '#balanced' ? 1 : 0));
})();
