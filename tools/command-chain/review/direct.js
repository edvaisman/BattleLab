// The post-study test has its own list. Its control already belongs to
// the main schedule. Keep both sides of each comparison together.
{
  const extra = report.direct,
    ordinary = summary.transfer.rules.find((t) => t.id === 'v3_district'),
    shared = extra.summary;
  const rows = extra.rows;
  if (!extra.supplemental || rows.length !== 200) throw Error('Incomplete comparison');
  const label = (x) => (x.result === 1 ? 'Win' : x.result === 0 ? 'Loss' : 'Draw');
  const direction = (r) => Math.sign(r.release.result - r.free.result);
  const both = [ordinary, shared].map((x, index) => [
    index ? 'Shared release' : 'Own opening',
    wdl(x),
    pct(x.score),
    band(x.interval95),
    wdl(x.seats[0]),
    wdl(x.seats[1]),
    signed(x.margin),
  ]);
  fill(
    'direct',
    '<div class="eyebrow">Market District · Separate follow-up</div>' +
      h('Neural v2 against the scripted team') +
      '<p>Here the two teams face each other directly. Both could choose their own opening in the ordinary games above. In 200 extra games, both sides inherited the same first orders as in the test against Fair.</p>' +
      tbl(
        ['Opening', 'W–D–L', 'Score', '95% interval', 'Seat 0', 'Seat 1', 'Mean margin'],
        both,
        'Opening orders in the head-to-head games',
        'stack scores',
      ) +
      '<p>The shared release changed the trained team’s score by <strong>' +
      pp(extra.delta) +
      '</strong> with a paired 95% interval of ' +
      band(extra.interval95, pp) +
      '. The result improved in ' +
      extra.better +
      ' games, worsened in ' +
      extra.worse +
      ' and stayed the same in ' +
      (rows.length - extra.better - extra.worse) +
      '.</p>' +
      line(
        'We added this comparison after seeing the ordinary results. It changes the opening plan for both teams, including assignments and the timing of their first independent decision. It cannot isolate the effect of releasing a particular reserve. The opponents, weights, seeds and seat assignments match.',
      ) +
      '<div class="directTools"><label>Result after release<select id="directFilter"></select></label>' +
      '<label>Starting position<select id="directStart"></select></label></div>' +
      '<div id="directGame" aria-live="polite"></div>',
  );
  const filter = $('directFilter'),
    start = $('directStart');
  const groups = [
    ['all', 'All starts'],
    ['1', 'Improved'],
    ['-1', 'Worsened'],
    ['0', 'Unchanged'],
  ];
  choose(
    'directFilter',
    groups.map(([n, name]) => [
      n,
      name + ' · ' + rows.filter((r) => n === 'all' || direction(r) === Number(n)).length,
    ]),
  );
  function show() {
    if (start.value === '') {
      set('directGame', 'No games matched this filter.');
      return;
    }
    const r = rows[Number(start.value)];
    const sorted = (p) => (r.seat ? [p[1], p[0]] : p);
    const detail = [r.free, r.release].map((game, i) => [
      i ? 'Shared release' : 'Own opening',
      label(game),
      sorted(game.points).join('–'),
      (game.tick / 20).toFixed(2) + ' s',
      signed(game.margin),
      num(game.orders),
      num(game.replies),
    ]);
    fill(
      'directGame',
      tbl(
        ['Opening', 'Result', 'Points', 'Finish', 'Margin', 'Neural orders', 'Scripted orders'],
        detail,
        'Matched outcomes for seed ' + r.seed,
        'stack scores',
      ) +
        line(
          'Points show the trained team first. Order counts start when each controller takes over, at 1 second for the ordinary opening and 6 seconds for the shared one.',
        ) +
        expandable(
          'Verify this start',
          '<div class="finger">Opening at 1 s <code>' +
            safe(r.common) +
            '</code><br>Own opening finish <code>' +
            safe(r.free.digest) +
            '</code><br>Shared release finish <code>' +
            safe(r.release.digest) +
            '</code></div>' +
            line(
              'The opening fingerprint matches the original trial against Fair. Compare final fingerprints with the two saved game records.',
            ),
        ),
    );
  }
  function list() {
    const previous = start.value;
    const options = rows.flatMap((r, i) =>
      filter.value === 'all' || direction(r) === Number(filter.value)
        ? [[i, r.seed + ' · seat ' + r.seat + ' · ' + label(r.free) + ' → ' + label(r.release)]]
        : [],
    );
    choose('directStart', options);
    if (options.some(([k]) => String(k) === previous)) start.value = previous;
    start.disabled = !options.length;
    show();
  }
  filter.onchange = list;
  start.onchange = show;
  list();
}
