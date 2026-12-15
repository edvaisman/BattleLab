'use strict';
const $ = (id) => document.getElementById(id);
const D = JSON.parse($('data').textContent);
$('data').remove();
const fmt = (n) => n.toLocaleString('en-US');
const num = (n, digits = 1) => Number(n.toFixed(digits)).toLocaleString('en-US');
const pct = (n) => num(100 * n) + '%';
const pp = (n) => (n > 0 ? '+' : n < 0 ? '−' : '') + num(100 * Math.abs(n)) + ' pp';
const pValue = (p) => (p < 0.001 ? 'below 0.001' : '= ' + num(p, 3));
const seconds = (n) => (n == null ? 'never' : num(n, 2) + ' s');
const time = (n) => {
  const tenths = Math.round(n * 10);
  return Math.floor(tenths / 600) + ':' + ((tenths % 600) / 10).toFixed(1).padStart(4, '0');
};
const write = (id, value) => {
  $(id).textContent = value;
};
const error = (e) => {
  $('fault').hidden = false;
  write('fault', 'Some results could not load. ' + e.message);
};
window.addEventListener('error', (e) => error(e.error || e));
window.addEventListener('unhandledrejection', (e) => error(e.reason));
const choice = (id, label, value) => $(id).add(new Option(label, value));
function table(id, cells) {
  const row = $(id).insertRow();
  for (const [i, s] of cells.entries()) {
    const cell = document.createElement(i === 0 ? 'th' : 'td');
    if (i === 0) cell.scope = 'row';
    cell.textContent = s;
    row.append(cell);
  }
}
function description(id, title, copy) {
  const heading = document.createElement('b');
  heading.textContent = title;
  $(id).replaceChildren(heading, copy);
}
const setup = [
  'Grand Siege · Original',
  'Grand Siege · Both edited',
  'Grand Siege · Custom attacker',
  'Grand Siege · Disciplined defender',
  'Hilltop Siege · Original',
];
const profiles = ['Original', 'Both edited', 'Custom attacker', 'Disciplined defender', 'Hilltop · Original'];
const arms = ['intact', 'gaps', 'open'];
const armLabels = ['Intact start', 'Two openings', 'Open front'];
const cases = [
  'Original commanders',
  'Both generals edited',
  'Two openings at the start',
  'Front removed',
  'Six orders changed',
];
const scenarioText = [
  'The published 5,000 vs 5,000 preset. Both commanders use the original plan.',
  'The second save changes the attacker to 100 / 100 / 50 and the defender to Disciplined.',
  'The same starting layout, with the two usual openings present from the beginning.',
  'Only the nine front segments are absent. The hill and the side and rear walls remain.',
  'Six garrison groups use Hold instead of Advance. All starting positions match the original.',
];
const colors = ['#ffae83', '#88d7ee'];
const primary = D.release.primary;
const rateText = (c) => c.garrison + ' of ' + c.n;
const onCourt = D.court.battlelab,
  inRecoil = D.court.recoil;
const subject = D.court.variants;
const nameOf = ['Attacker win', 'Garrison win', 'Draw'];
const resultLabel = (r) => nameOf[r.winner] ?? 'Time limit';
let startUrl;
function selectSeed() {
  const i = +$('profile').value;
  const { scenario, trials, generals } = D.starts[i];
  const j = +$('trial-seed').value;
  const { seed, outcomes } = trials[j];
  write(
    'trial-description',
    setup[i] +
      ' · ' +
      (j === 0
        ? 'Published seed, excluded from the rates above.'
        : 'Matched seed ' + j + ' of ' + (trials.length - 1) + '.'),
  );
  $('trial-body').replaceChildren();
  const metrics = [
    ['Result', resultLabel],
    ['Game clock', (r) => time(r.ticks / 20)],
    ['First attacker inside', (r) => (r.entry === null ? 'Never' : seconds(r.entry / 20))],
    ['Peak attackers inside', (r) => fmt(r.peakInside)],
    ['Active attackers at end', (r) => fmt(r.active[0])],
    ['Active garrison at end', (r) => fmt(r.active[1])],
    ['HUD fingerprint', (r) => r.hud],
  ];
  for (const [label, render] of metrics) table('trial-body', [label, ...outcomes.map(render)]);
  if (startUrl) URL.revokeObjectURL(startUrl);
  const json = JSON.stringify({ ...scenario, seed }, null, 2);
  startUrl = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
  const link = $('trial-save');
  link.download = [scenario.id, generals, seed].join('-') + '.battlelab.json';
  link.href = startUrl;
}
function listSeeds(i) {
  const field = $('trial-seed');
  const selected = Math.max(0, field.selectedIndex);
  field.replaceChildren();
  D.starts[i].trials.forEach(({ seed, outcomes }, j) => {
    choice('trial-seed', (j === 0 ? 'Preset · ' : j + ' · ') + seed + ' · ' + resultLabel(outcomes[0]), j);
  });
  field.selectedIndex = selected;
  field.onchange = selectSeed;
  selectSeed();
}
function releaseTable() {
  const i = Number($('profile').value);
  listSeeds(i);
  const r = D.release.results[i],
    a = r.intact,
    b = r.open,
    v = r.intactVsOpen;
  const kpis = [
    ['Intact', pct(a.rate), rateText(a) + ' garrison wins'],
    ['Open front', pct(b.rate), rateText(b) + ' garrison wins'],
    ['Wall effect', pp(v.delta), 'Percentage points'],
  ];
  $('kpis').innerHTML = kpis
    .map(
      ([name, big, small]) =>
        '<div><label>' + name + '</label><strong>' + big + '</strong><small>' + small + '</small></div>',
    )
    .join('');
  const fills = ['defense', 'attack', 'tie', 'limit'];
  $('bars').replaceChildren();
  arms.forEach((arm, i) => {
    const c = r[arm],
      values = [c.garrison, c.visitors, c.draws, c.timeouts];
    const description =
      values[0] +
      ' garrison wins, ' +
      values[1] +
      ' attacker wins, ' +
      values[2] +
      ' draws, ' +
      values[3] +
      ' timeouts';
    const row = document.createElement('div');
    row.className = 'bar';
    row.title = description;
    row.setAttribute('aria-label', armLabels[i] + '. ' + description);
    row.innerHTML =
      '<span>' +
      armLabels[i] +
      '</span><div class="stack">' +
      values
        .map((n, k) => '<i class="' + fills[k] + '" style="width:' + (100 * n) / c.n + '%"></i>')
        .join('') +
      '</div><b>' +
      rateText(c) +
      ' · ' +
      pct(c.rate) +
      '</b>';
    $('bars').append(row);
  });
  const lower = pct(a.interval[0]),
    upper = pct(a.interval[1]);
  const verdict = i === 0 ? 'Primary result · ' + primary.decision + '. ' : 'Secondary comparison. ';
  write(
    'stats',
    verdict +
      'The garrison won only the intact run in ' +
      v.gains +
      ' pairs and only the open-front run in ' +
      v.losses +
      '. Its intact win rate has a 95% Wilson interval of ' +
      lower +
      ' to ' +
      upper +
      '. The paired sign test gives p ' +
      pValue(v.p) +
      '.',
  );
  write(
    'timing',
    (i === 4 ? '1,130 attackers vs 900 defenders. ' : '5,000 per side. ') +
      'Median time to the first opening was ' +
      seconds(a.seconds.open) +
      '. Visitors entered in ' +
      (a.n - a.noEntry) +
      ' intact runs' +
      (a.noEntry < a.n ? ', at a median of ' + seconds(a.seconds.entry) : '') +
      '. With two openings at the start, ' +
      r.gaps.draws +
      ' of ' +
      r.gaps.n +
      ' ended in a draw.',
  );
}
function findings() {
  write('deck', D.decision.summary);
  write('headline', D.decision.headline);
  write('why', D.decision.headline);
  for (const reason of D.decision.reasons) {
    const li = document.createElement('li');
    li.textContent = reason;
    $('reasons').append(li);
  }
  write('next', D.decision.next);
  write('version', 'Recoil ' + D.version);
  const n = primary.intact.n;
  write(
    'method',
    fmt(D.release.confirmatory) +
      ' runs across ' +
      n +
      ' matched world seeds. Each open-front control keeps the hill, side walls, rear wall and starting armies. The ' +
      D.release.known +
      ' published-seed reproductions are separate. The primary test requires at least 65% intact garrison wins, a gain of 15 percentage points, a lower interval above 50%, p below 0.05 and no more than 5% unresolved per arm. These are game design thresholds.',
  );
  D.release.results.forEach((r, i) => {
    choice('profile', setup[i], i);
    table('matrix', [
      profiles[i],
      ...arms.map((k) => [r[k].garrison, r[k].draws, r[k].timeouts].join(' / ')),
    ]);
  });
  const effects = D.release.effects[0];
  write(
    'profiles',
    'Each cell lists wins / draws / timeouts, out of ' +
      n +
      '. With the front intact and one original general held fixed, the custom attacker changed the garrison win rate by ' +
      pp(effects.customVsOriginal.delta) +
      ' and the Disciplined defender changed it by ' +
      pp(effects.disciplinedVsOriginal.delta) +
      '. The two edited profiles together changed it by ' +
      pp(effects.bothVsOriginal.delta) +
      '. These changes need not add up.',
  );
  $('profile').addEventListener('change', releaseTable);
  releaseTable();
  const names = {
    high: 'Max',
    low: 'Min',
    widenHigh: 'Max · widen later',
    widenLow: 'Min · widen later',
    open: 'Open at start',
  };
  for (const map of D.strength) {
    $('strength').hidden = false;
    for (const c of map.conditions)
      table('strength-body', [
        map.preset === 'siege_10k' ? 'Grand Siege' : 'Hilltop',
        names[c.condition],
        seconds(c.first),
        seconds(c.second),
        rateText(c),
        c.draws,
        c.noEntry,
      ]);
  }
  const gaps = D.tracks[2].summary;
  write(
    'stalls',
    'The released game checks remaining active groups and a 90-second inactivity rule. It does not score ownership of the courtyard. On the published seed with two openings, ' +
      fmt(gaps.end[1]) +
      ' active defenders and ' +
      fmt(gaps.end[0]) +
      ' active visitors were inside at the end. The result was a draw.',
  );
  if (D.occupancy) {
    const r = D.occupancy.comparisons.find((c) => c.front === 'intact' && c.preset === 'siege_10k');
    write(
      'hold',
      'On eight fresh Grand Siege seeds with the front intact, switching six garrison orders to Hold changed the median peak outside from ' +
        fmt(r.original.medianPeakOutside) +
        ' to ' +
        fmt(r.hold.medianPeakOutside) +
        ' active defenders. Draws changed from ' +
        r.original.draws +
        ' to ' +
        r.hold.draws +
        '. This separate sensitivity check has a small sample.',
    );
  }
  write(
    'symmetry',
    'In a separate flat-field test, swapping only the list order of two equally initialized groups changed the result on ' +
      (D.order.pairs - D.order.sameSide) +
      ' of ' +
      D.order.pairs +
      ' paired seeds. The first listed group won ' +
      D.order.firstWins +
      ' of ' +
      D.order.pairs * 2 +
      ' runs. Once a path changes, later random draws can also change.',
  );
  write('seed', 'Seed ' + D.firstSeed);
  const a = onCourt.intact,
    b = inRecoil.intact,
    native = D.court.verifiedNativeFrames;
  write('court-caption', a.n + ' matched seeds · 24 visitors and 24 garrison members per run');
  write(
    'court-note',
    'The engines chose different winners on ' +
      (a.n - D.court.between.find((v) => v.mode === 'intact').sameWinner) +
      ' of ' +
      a.n +
      ' paired seeds with the timed gate. When orders went out on the gate-removal frame, Recoil admitted all 24 visitors in ' +
      subject[0].allEntered +
      ' of ' +
      a.n +
      ' trials. Deferring orders by one native frame (about 33 ms) changed that to ' +
      b.allEntered +
      ' of ' +
      a.n +
      '. The same-frame result is a test of the order handoff.',
  );
  const outOf =
    (k, n = 1) =>
    (r) =>
      fmt(r[k]) + ' / ' + fmt(n * r.n);
  const pairs = [
    ['Garrison wins', outOf('garrison')],
    ['Wins with front removed', (_, c) => rateText(c.open)],
    ['All visitors entered', outOf('allEntered')],
    ['Still outside 20 s after opening', outOf('late', 24)],
    ['Sustained stalls', outOf('stalled', 24)],
    ['Invalid crossings', (r) => r.badCrossings],
    ['Moved back on recall', outOf('recalled', 12)],
    ['Returned after recall', outOf('recovered', 12)],
    ['Dispersed group samples', (r) => pct(r.dispersionFraction)],
    ['Matches with replenishment', outOf('refilled')],
    ['Panel blocks', (r) => fmt(r.blocks)],
    ['Median first entry', (r) => seconds(r.firstEntry)],
  ];
  for (const [label, fn] of pairs) table('court-metrics', [label, fn(a, onCourt), fn(b, inRecoil)]);
  write(
    'court-desc',
    'A stall requires about eight seconds with under one unit of movement per second outside the open gate. A dispersed group has at least one member more than 12 units from its center. A successful recall requires moving back one unit and recovery requires two units of progress toward the circle. Both engines score every 0.2 seconds.',
  );
  subject.forEach((r) =>
    table('handoff', [
      r.delay + ' frames',
      r.allEntered + ' / ' + r.n,
      r.entered + ' / ' + r.n * 24,
      r.stalled,
      r.garrison + ' / ' + r.n,
    ]),
  );
  write(
    'guard',
    'In the permanently sealed control, ' +
      onCourt.sealed.entered +
      ' visitors entered in BattleLab and ' +
      inRecoil.sealed.entered +
      ' in Recoil. With panels disabled, block counts were ' +
      onCourt.noWard.blocks +
      ' and ' +
      inRecoil.noWard.blocks +
      '. With recall disabled, garrison wins were ' +
      onCourt.steady.garrison +
      ' and ' +
      inRecoil.steady.garrison +
      '.',
  );
  write(
    'senses',
    'BattleLab recorded loss of contact in ' +
      a.lost +
      ' trials and expiry of the last observation in ' +
      a.expired +
      '. Recoil recorded those events in ' +
      b.lost +
      ' and ' +
      b.expired +
      '. The TypeScript checker independently recomputed the policy on ' +
      fmt(native) +
      ' samples from Recoil. The same rules run in both engines, so this checks translation and observations. Unit tests check the rulebook separately.',
  );
  write(
    'order-control',
    'Mirroring the lanes yielded ' +
      onCourt.mirror.garrison +
      ' garrison wins in BattleLab and ' +
      inRecoil.mirror.garrison +
      ' in Recoil. ' +
      b.allJoints +
      ' of ' +
      b.n +
      ' timed Recoil runs showed movement through all five tracked joint checks. Gait and panel transitions were measured in model space. Visual readability still requires review.',
  );
  if (D.shots.length) {
    $('gallery').hidden = false;
    write(
      'photo-text',
      'These frames come from the graphical Recoil build on a Linux software renderer. The charts and replays use the headless observations.',
    );
    const labels = [
      'Overview of both teams before the gate opens',
      'The gate as the visitors enter',
      'The contest in the gold circle',
    ];
    D.shots.forEach((src, i) => {
      const figure = document.createElement('figure'),
        img = new Image(),
        caption = document.createElement('figcaption');
      img.loading = 'lazy';
      img.src = src;
      img.alt = labels[i];
      caption.textContent = labels[i];
      figure.append(img, caption);
      $('shots').append(figure);
    });
  }
  D.scale.forEach((r) => {
    for (const [id, name] of [
      ['battlelab', 'BattleLab'],
      ['recoil', 'Recoil'],
    ]) {
      const x = r[id];
      table('scale-body', [
        fmt(r.count),
        name,
        ...(x.completed
          ? [fmt(x.withinOne), fmt(x.withinThree), num(x.p95, 2), num(x.elapsedMs, 1) + ' ms']
          : ['Failed', '—', '—', '—']),
      ]);
    }
  });
  write(
    'scale-desc',
    'Timings include movement orders and stepping. Installation, loading, initial placement and rendering are excluded. Recoil requests up to 100× simulation speed. BattleLab runs an uncapped Node loop. The engines run different amounts of work per simulated second. These values do not predict display frame rates or mobile capacity.',
  );
}

// Both timelines use the simulation clock. Speed settings only select which
// recorded sample to draw. Freeze the shorter trial at its terminal sample.
let running = null;
function timeline(id, display) {
  let t = 0,
    duration = 1,
    playing = false,
    last,
    raf;
  const slider = $(id + '-position'),
    play = $(id + '-play'),
    speed = $(id + '-speed');
  function paint(v) {
    t = Math.max(0, Math.min(duration, v));
    slider.value = t;
    slider.setAttribute('aria-valuetext', time(t) + ' of ' + time(duration));
    display(t, duration);
  }
  function pause() {
    playing = false;
    play.textContent = t >= duration ? 'Restart' : 'Play';
    cancelAnimationFrame(raf);
    if (running === pause) running = null;
  }
  function step(stamp) {
    if (!playing) return;
    const dt = Math.max(0, (stamp - last) / 1000);
    last = stamp;
    paint(t + Math.min(0.12, dt) * parseFloat(speed.value));
    if (t >= duration) pause();
    else raf = requestAnimationFrame(step);
  }
  function seek(v) {
    pause();
    paint(v);
    pause();
  }
  play.onclick = () => {
    if (playing) return pause();
    if (running) running();
    if (t >= duration) paint(0);
    last = performance.now();
    play.textContent = 'Pause';
    playing = true;
    running = pause;
    raf = requestAnimationFrame(step);
  };
  slider.oninput = () => seek(+slider.value);
  return {
    pause,
    setup(end, buttons, initial = 0) {
      pause();
      duration = end;
      slider.max = duration;
      const list = $(id + '-steps');
      list.replaceChildren();
      for (const [name, at] of [['Start', 0], ...buttons, ['Result', end]]) {
        if (at == null || at > end) continue;
        const b = document.createElement('button');
        b.textContent = name;
        b.title = time(at);
        b.onclick = () => seek(at);
        list.append(b);
      }
      seek(initial);
    },
    repaint() {
      display(t, duration);
    },
  };
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden && running) running();
});
function background(ctx, w, h) {
  ctx.fillStyle = '#091d26';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#17313b';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let i = (w / 2) % 52; i < w; i += 52) {
    ctx.moveTo(i, 0);
    ctx.lineTo(i, h);
  }
  for (let i = (h / 2) % 52; i < h; i += 52) {
    ctx.moveTo(0, i);
    ctx.lineTo(w, i);
  }
  ctx.stroke();
}
function line(ctx, x, z, toX, toZ, width, color) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(x, z);
  ctx.lineTo(toX, toZ);
  ctx.stroke();
}
function circle(ctx, x, z, r, fill, stroke, width = 1) {
  ctx.beginPath();
  ctx.arc(x, z, r, 0, 2 * Math.PI);
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = width;
    ctx.stroke();
  }
}
async function decodeTrack(track) {
  if (!window.DecompressionStream) throw Error('The full track needs a recent browser with gzip support.');
  const text = atob(track.poses);
  const bytes = new Uint8Array(text.length);
  for (let j = 0; j < text.length; j++) bytes[j] = text.charCodeAt(j);
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  const buf = await new Response(stream).arrayBuffer();
  const n = track.agents;
  if (buf.byteLength !== 4 * n * track.samples.length) throw Error('Position data is incomplete.');
  const xy = new Int16Array(buf);
  if (new Uint8Array(new Uint16Array([1]).buffer)[0] !== 1) {
    const view = new DataView(buf);
    for (let i = 0; i < xy.length; i++) xy[i] = view.getInt16(2 * i, true);
  }
  const prev = new Int16Array(n * 2);
  for (let t = 0; t < track.samples.length; t++)
    for (let i = 0; i < n; i++) {
      const offset = (t * n + i) * 2,
        dx = xy[offset];
      if (dx === -32768) continue;
      const extra = dx > 8192 ? 16384 : 0;
      prev[2 * i] += dx - extra;
      prev[2 * i + 1] += xy[offset + 1];
      xy[offset] = prev[2 * i] + extra;
      xy[offset + 1] = prev[2 * i + 1];
    }
  return xy;
}
let track,
  decoded,
  loadId = 0,
  lastIndex = -1;
const field = $('field'),
  fc = field.getContext('2d');
const map = document.createElement('canvas');
map.width = field.width;
map.height = field.height;
const sx = 530,
  sz = 535,
  unit = 1.29;
function mapBase() {
  const ctx = map.getContext('2d');
  background(ctx, map.width, map.height);
  ctx.save();
  ctx.translate(sx, sz);
  ctx.scale(unit, unit);
  const g = ctx.createLinearGradient(0, -266, 0, -18);
  g.addColorStop(0, '#214048');
  g.addColorStop(1, '#183840');
  ctx.fillStyle = g;
  ctx.fillRect(-266, -266, 532, 248);
  ctx.strokeStyle = '#304c53';
  ctx.lineWidth = 1.4;
  ctx.strokeRect(-380, -380, 760, 760);
  ctx.fillStyle = '#89acaf';
  ctx.font = '500 14px system-ui';
  ctx.textAlign = 'center';
  ctx.fillText('COURTYARD', 0, -285);
  ctx.fillText('ATTACKER START', 0, 302);
  ctx.restore();
}
function chart(t) {
  const count = t.samples;
  const n = Math.max(...count.map((s) => Math.max(...s.inside)), 1);
  const paths = [0, 1].map((i) =>
    count
      .map((s) => numPath((s.tick / t.summary.ticks) * 398 + 1) + ',' + numPath(103 - (s.inside[i] / n) * 98))
      .join(' '),
  );
  function numPath(v) {
    return v.toFixed(2);
  }
  $('history').innerHTML =
    '<rect x="0" y="0" width="400" height="108" fill="#0d222c"/>' +
    paths
      .map(
        (pts, i) =>
          '<polyline fill="none" stroke="' + colors[i] + '" stroke-width="2" points="' + pts + '"/>',
      )
      .join('') +
    '<path id="mark" d="M0 0V108" stroke="#f7edca" stroke-width="2"/>';
  write('elapsed', time(t.summary.ticks / 20));
}
function fieldDisplay(t, end) {
  if (!track || !decoded) return;
  const { summary, samples } = track;
  const index = t >= end ? samples.length - 1 : Math.min(Math.floor(t / 2 + 0.00001), samples.length - 1);
  const s = samples[index];
  write('fort-time', time(t) + ' / ' + time(end));
  $('mark').setAttribute('transform', 'translate(' + (1 + (t / end) * 398) + ' 0)');
  if (index === lastIndex) return;
  lastIndex = index;
  const focus = +$('formation').value;
  fc.drawImage(map, 0, 0);
  fc.save();
  fc.translate(sx, sz);
  fc.scale(unit, unit);
  const open = new Set(s.gaps);
  track.walls.forEach(([x, z, u, v], i) => {
    if (open.has(i)) {
      line(fc, x, z, u, v, 2, '#ab8956');
      return;
    }
    line(fc, x, z, u, v, 8, i === 4 ? '#f6c775' : '#b6c6bd');
    fc.fillStyle = '#dfe0ce';
    fc.fillRect(x - 5, z - 5, 10, 10);
  });
  let selected = 0,
    routing = 0;
  for (const [idx, g] of track.groups.entries()) {
    const hot = focus === idx;
    fc.fillStyle = colors[g.side];
    const size = hot ? 4.5 : 2.15;
    for (let i = g.first; i < g.first + g.count; i++) {
      const k = (index * track.agents + i) * 2,
        a = decoded[k];
      if (a === -32768) continue;
      const fleeing = a > 8192,
        x = (a - (fleeing ? 16384 : 0)) / 2,
        z = decoded[k + 1] / 2;
      if (hot) {
        if (fleeing) routing++;
        else selected++;
      }
      fc.globalAlpha = focus !== -1 && !hot ? 0.135 : fleeing ? 0.28 : 1;
      fc.fillRect(x - size / 2, z - size / 2, size, size);
    }
  }
  fc.restore();
  write(
    'fort-live',
    t >= end ? nameOf[summary.winner] : s.gaps.length ? s.gaps.length + ' open segments' : 'Front intact',
  );
  for (const i of [0, 1]) {
    write('active' + i, fmt(s.active[i]));
    write('inside' + i, fmt(s.inside[i]) + ' inside');
  }
  write(
    'unit-info',
    focus === -1
      ? 'Active counts exclude routing and withdrawn characters.'
      : fmt(selected) +
          ' active · ' +
          fmt(routing) +
          ' routing · ' +
          fmt(track.groups[focus].count) +
          ' at the start',
  );
}
const fort = timeline('fort', fieldDisplay);
async function loadTrack() {
  const id = ++loadId;
  const index = +$('case').value;
  $('busy').hidden = false;
  write('busy', 'Reading positions…');
  fort.pause();
  track = null;
  decoded = null;
  $('fort-controls').inert = true;
  const next = D.tracks[index];
  description('case-description', cases[index], scenarioText[index]);
  const summary = next.summary;
  description(
    'fort-end',
    nameOf[summary.winner] + ' · ' + time(summary.ticks / 20),
    summary.winner === 2
      ? 'The game applied its stalemate rule. ' +
          fmt(summary.end[0]) +
          ' attackers and ' +
          fmt(summary.end[1]) +
          ' defenders remained active inside.'
      : fmt(summary.peakVisitors) +
          ' attackers reached the courtyard at the busiest sample. Up to ' +
          fmt(summary.maxOutside) +
          ' active defenders were outside.',
  );
  try {
    const xy = await decodeTrack(next);
    if (id !== loadId) return;
    decoded = xy;
    track = next;
    lastIndex = -1;
    $('formation').replaceChildren();
    choice('formation', 'All formations', -1);
    track.groups.forEach((g, i) => choice('formation', (g.side ? 'Garrison' : 'Attack') + ' · ' + g.name, i));
    chart(track);
    mapBase();
    const source = track.source;
    const buttons = [];
    if (source?.breach > 0) buttons.push(['First opening', Math.ceil(source.breach / 40) * 2]);
    if (source?.entry != null) buttons.push(['Entry', Math.ceil(source.entry / 40) * 2]);
    if (summary.firstMajority != null)
      buttons.push(['Sustained majority', Math.ceil(summary.firstMajority / 40) * 2]);
    if (summary.winner === 2) buttons.push(['Last 90 s', summary.ticks / 20 - 90]);
    fort.setup(summary.ticks / 20, buttons, 0);
    $('fort-controls').inert = false;
    $('busy').hidden = true;
  } catch (e) {
    if (id === loadId) write('busy', e.message);
  }
}
function initFort() {
  D.tracks.forEach((r, i) => choice('case', r.title, i));
  $('case').onchange = loadTrack;
  $('formation').onchange = () => {
    lastIndex = -1;
    fort.repaint();
  };
  loadTrack();
}

const arenaCanvases = ['lab', 'native'];
const courtColors = [colors[1], colors[0]];
const icons = ['Visitors win', 'Garrison holds', 'Draw'];
let pair, mode, shown;
function showCourt(id, frames, i, mode) {
  const ctx = $(id).getContext('2d');
  const f = frames[i];
  const closed = mode === 'sealed' || (mode === 'intact' && i < 60);
  const zoom = 3.68;
  background(ctx, 840, 638);
  ctx.save();
  ctx.translate(420, 354);
  ctx.scale(zoom, zoom);
  ctx.translate(0, 54);
  ctx.fillStyle = '#163741';
  ctx.fillRect(-102, -118, 204, 100);
  for (const [j, w] of D.walls.entries()) {
    if ((j < 9 && mode === 'open') || (j === 4 && !closed)) continue;
    ctx.fillStyle = j === 4 ? '#e7ac5e' : '#92aaa7';
    ctx.fillRect(w.x / 10 - w.w / 20, w.z / 10 - w.d / 20, w.w / 10, w.d / 10);
  }
  circle(ctx, 0, -54, 16, '#ae8e4d38', '#f1cd79', 0.85);
  circle(ctx, 0, -54, 1.4, '#f1cd79');
  for (const [index, p] of f.positions.entries()) {
    const team = index < 24 ? 0 : 1;
    const [x, z] = [p[0] / 10, p[1] / 10];
    const mounted = index % 24 >= 12;
    const rad = mounted ? 1.8 : 1.55;
    const ring = p[4] & 1 ? '#ffe099' : '#0b232d';
    const tail = frames[Math.max(i - 6, 0)].positions[index];
    ctx.globalAlpha = 0.26;
    line(ctx, tail[0] / 10, tail[1] / 10, x, z, 0.72, courtColors[team]);
    ctx.globalAlpha = p[4] & 2 ? 0.3 : 1;
    if (mounted) {
      ctx.save();
      ctx.translate(x, z);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = courtColors[team];
      ctx.fillRect(-1.28, -1.28, 2.56, 2.56);
      ctx.strokeStyle = ring;
      ctx.lineWidth = 0.4;
      ctx.strokeRect(-1.28, -1.28, 2.56, 2.56);
      ctx.restore();
    } else circle(ctx, x, z, rad, courtColors[team], ring, p[4] & 1 ? 0.56 : 0.36);
    line(ctx, x, z, x + p[2] * rad * 0.009, z + p[3] * rad * 0.009, 0.34, '#19333b');
  }
  ctx.globalAlpha = 1;
  for (const [kind, from, to] of f.events) {
    const a = f.positions[from],
      b = f.positions[to];
    if (kind === 'block') circle(ctx, a[0] / 10, a[1] / 10, 3.1, null, '#f8e68e', 0.56);
    if (kind === 'light') line(ctx, a[0] / 10, a[1] / 10, b[0] / 10, b[1] / 10, 0.44, '#ead68e');
  }
  ctx.restore();
  const out = f.winner >= 0 ? icons[f.winner] : closed ? 'Gate closed' : 'Open';
  const p = (side) => seconds(f.score[side] / 5);
  $(id + '-score').innerHTML =
    '<b>' +
    out +
    '</b><span class="defense ink">Visitors ' +
    p(0) +
    '</span><span class="attack ink">Garrison ' +
    p(1) +
    '</span>';
  const status = {
    recall: 'Recalling',
    return: 'Returning',
    remember: 'Last contact',
    refill: 'Refilling',
    wait: 'Waiting',
    advance: 'Advancing',
    contest: 'Contesting',
  };
  const group = [...new Set(f.orders.slice(0, 4).map((k) => status[k] || k))];
  const extra = f.winner < 0 ? group.join(' · ') : 'Final at ' + time(i / 5);
  write(id + '-log', f.entered + ' of 24 visitors entered · ' + extra);
}
const arenaClock = timeline('arena', (t, end) => {
  write('arena-time', time(t) + ' / ' + time(end));
  pair.forEach((frames, j) => {
    const i = Math.min(frames.length - 1, Math.floor(5 * t + 0.000001));
    if (i !== shown[j]) showCourt(arenaCanvases[j], frames, i, mode);
    shown[j] = i;
  });
});
function compare() {
  const key = $('comparison').value;
  mode = key.split('-')[0];
  pair = [D.frames['battlelab-' + mode + '-0'], D.frames['recoil-' + key]];
  shown = [-1, -1];
  const buttons = [
    ['Recall', 3],
    ['Resume', 7],
  ];
  if (mode === 'intact') buttons.push(['Open gate', 12]);
  buttons.push(['Score begins', 20], ['32 seconds', 32]);
  arenaClock.setup((Math.max(...pair.map((f) => f.length)) - 1) / 5, buttons, mode === 'intact' ? 15 : 10);
}

let currentQueue,
  queueVersion = 0,
  queueIndex = -1;
function plotQueue(id, set, xy, t) {
  const ctx = $(id).getContext('2d');
  const n = set.agents;
  background(ctx, 930, 550);
  ctx.save();
  ctx.translate(465, 415);
  ctx.scale(1.42, 1.42);
  ctx.fillStyle = '#15353e';
  ctx.fillRect(-266, -262, 532, 244);
  const segments = D.segments;
  const open = set.face === 'open',
    timed = set.face === 'timed';
  for (let i = 0; i < 9; i++) {
    line(ctx, segments[i], -262, segments[i + 1], -262, 4, '#a5b7ae');
    if (!open && !(timed && ((t >= 12 && i === 4) || (t >= 43 && i === 5))))
      line(ctx, segments[i], -18, segments[i + 1], -18, 4, '#a5b7ae');
  }
  for (const x of [-266, 266]) line(ctx, x, -262, x, -18, 4, '#a5b7ae');
  const r = n <= 200 ? 3.1 : n < 5000 ? 2.6 : 1.95;
  ctx.fillStyle = '#577178';
  for (let i = 0; i < 2 * n; i += 2) ctx.fillRect(xy[i] / 10 - 0.63, xy[i + 1] / 10 - 133 - 0.63, 1.26, 1.26);
  let nearCount = 0,
    inCount = 0;
  for (let i = 0; i < 2 * n; i += 2) {
    const idx = 2 * n * t + i;
    const near = (xy[idx] - xy[i]) ** 2 + (xy[idx + 1] - xy[i + 1] + 1330) ** 2 <= 900;
    if (near) nearCount++;
    if (Math.abs(xy[idx]) < 2660 && xy[idx + 1] < -200 && xy[idx + 1] > -2620) inCount++;
    ctx.fillStyle = near ? '#fcd388' : '#91d8ed';
    ctx.fillRect(xy[idx] / 10 - r * 0.5, xy[idx + 1] / 10 - r * 0.5, r, r);
  }
  ctx.restore();
  const [inside, , near, , spread] = set.samples[t];
  if (inCount !== inside || nearCount !== near) throw Error('Position and count mismatch in the queue.');
  $(id + '-result').innerHTML =
    '<span>' +
    fmt(inside) +
    ' inside</span><b>' +
    fmt(near) +
    ' in place</b><span>' +
    spread +
    ' split groups</span>';
}
const queueClock = timeline('queue', (t, end) => {
  if (!currentQueue) return;
  write('queue-time', time(t) + ' / ' + time(end));
  const j = Math.floor(t + 0.00001);
  if (queueIndex !== j) {
    queueIndex = j;
    currentQueue.forEach(({ item, xy }, i) => plotQueue(i === 0 ? 'queue-lab' : 'queue-native', item, xy, j));
  }
});
async function loadQueue(initial = 54) {
  const token = ++queueVersion;
  queueClock.pause();
  currentQueue = null;
  queueIndex = -1;
  const [n, face] = $('queue-option').value.split('-');
  const hasRefresh = D.passages.some((r) => r.agents === +n && r.face === face && r.engine === 'refresh');
  $('native-approach').disabled = !hasRefresh;
  if (!hasRefresh) $('native-approach').value = 'recoil';
  const records = [$('approach').value, $('native-approach').value].map((engine) =>
    D.passages.find((r) => r.agents === +n && r.face === face && r.engine === engine),
  );
  write('queue-caption', 'Reading positions…');
  $('queue-controls').inert = true;
  const results = await Promise.all(records.map(async (item) => ({ item, xy: await decodeTrack(item) })));
  if (token !== queueVersion) return;
  currentQueue = results;
  $('queue-view').hidden = $('queue-legend').hidden = $('queue-controls').inert = false;
  write('queue-caption', fmt(+n) + ' movers · 1 Hz');
  const steps =
    face === 'timed'
      ? [
          ['First opening', 12],
          ['Second opening', 43],
          ['Halfway', 100],
        ]
      : [
          ['Move order', 12],
          ['Halfway', 100],
        ];
  queueClock.setup(200, steps, initial);
}
function queue() {
  const names = { battlelab: 'BattleLab', recoil: 'Recoil' };
  const modes = {
    timed: 'Timed openings',
    open: 'Open front',
    sealed: 'Sealed control',
  };
  const order = [5000, 1250, 200];
  for (const n of order)
    for (const face of Object.keys(modes)) {
      const rows = D.passages.filter((r) => r.agents === n && r.face === face && r.engine !== 'refresh');
      if (rows.length === 3) choice('queue-option', fmt(n * 2) + ' actors · ' + modes[face], n + '-' + face);
    }
  if ($('queue-option').options.length && window.DecompressionStream) {
    $('queue-pick').hidden = false;
    $('queue-option').onchange = () => loadQueue().catch(error);
    $('approach').onchange = () => loadQueue(+$('queue-position').value).catch(error);
    $('native-approach').onchange = $('approach').onchange;
    loadQueue().catch(error);
  }
  for (const r of D.passage.filter((r) => r.face === 'timed')) {
    const a = r.primary;
    table('queue-table', [
      fmt(r.count / 2),
      names[r.engine],
      ...(a.error
        ? ['Incomplete', '—', '—', '—']
        : [fmt(a.entered), fmt(a.three), fmt(a.stalls), pct(a.spread)]),
    ]);
  }
  const same = D.passage.filter((r) => r.same).length;
  for (const r of D.refresh) {
    const a = D.passage.find(
      (p) => p.face === 'timed' && p.engine === 'recoil' && p.count === r.count,
    )?.primary;
    const b = r.primary;
    if (!a || a.error || b.error) {
      table('refreshed', [fmt(r.count / 2), 'Incomplete', '—', '—', '—', '—']);
    } else {
      const change = b.three - a.three;
      table('refreshed', [
        fmt(r.count / 2),
        fmt(b.refresh.sent),
        fmt(a.three),
        fmt(b.three),
        (change > 0 ? '+' : '') + fmt(change),
        r.same ? 'Yes' : 'No',
      ]);
    }
  }
  const routes = { battlelab: 'BattleLab · corridor', front: 'BattleLab · front', recoil: 'Recoil' };
  for (const s of D.spacing.filter((r) => r.face === 'timed').sort((a, b) => a.count - b.count)) {
    $('spacing').hidden = false;
    table('spacing-body', [
      fmt(s.count / 2),
      routes[s.engine],
      fmt(s.quarter.peak),
      s.quarter.second ? time(s.quarter.second) : '—',
      num(100 * s.quarter.fraction, 3) + '%',
      fmt(s.coincident.peak),
    ]);
  }
  for (const r of D.front.filter((r) => r.face === 'timed')) {
    const a = D.passage.find(
      (p) => p.face === 'timed' && p.engine === 'battlelab' && p.count === r.count,
    )?.primary;
    const b = r.primary;
    if (!a || a.error || b.error) {
      table('alternative', [fmt(r.count / 2), 'Incomplete', '—', '—', '—', '—']);
    } else {
      const change = b.three - a.three;
      table('alternative', [
        fmt(r.count / 2),
        fmt(a.three),
        fmt(b.three),
        (change > 0 ? '+' : '') + fmt(change),
        fmt(b.stalls),
        r.same ? 'Yes' : 'No',
      ]);
    }
  }
  for (const r of D.crossings) {
    $('walls').hidden = false;
    table('walls-body', [
      fmt(r.count / 2),
      names[r.engine],
      fmt(r.flagged),
      r.hz + ' Hz',
      fmt(r.highFlags),
      fmt(r.highActors),
    ]);
  }
  const open = D.passage.filter((r) => r.face === 'open' && r.count === 10000);
  if (open.length === 2 && open.every((r) => !r.primary.error)) {
    write(
      'queue-note',
      'With the full front open, ' +
        fmt(open[0].primary.three) +
        ' of 5,000 movers finished within three units of their assigned places in BattleLab and ' +
        fmt(open[1].primary.three) +
        ' in Recoil. ' +
        same +
        ' of ' +
        D.passage.length +
        ' engine and layout pairs repeated exactly.',
    );
  }
  write(
    'queue-method',
    'A stall counts a visitor outside with under one unit of movement in each of 15 consecutive seconds. A split means over 10% of a group strayed farther than half its starting diagonal plus 18 units from its mean position. The percentage is over all group observations. A stall may be temporary. These are movement tests with a new layout, separate from Grand Siege.',
  );
  const a = D.scale.find((r) => r.count === 10000)?.recoil,
    b = D.fixed.find((r) => r.count === 10000)?.recoil;
  if (a?.completed === 3 && b?.completed === 3) {
    write(
      'pose-cost',
      'With 10,000 actors, the median Recoil time changed from ' +
        seconds(a.elapsedMs / 1000) +
        ' to ' +
        seconds(b.elapsedMs / 1000) +
        ' with synchronized joint updates disabled. The model and movement commands stayed in place. BattleLab already keeps its GPU character animation out of the headless process.',
    );
  }
}
try {
  findings();
  queue();
  initFort();
  compare();
  $('comparison').onchange = compare;
} catch (e) {
  error(e);
}
