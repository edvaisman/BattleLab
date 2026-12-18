try {
  const report = dataset.report,
    { summary, selection, training, preference, teacher, probes, checks, trace, moves, log, variations } =
      report;
  const p = summary.primary,
    ctr = p.controls,
    done = selection.selected,
    C = p.factorial,
    c = C.conditional;
  const boardLabels = {
    v3_district: 'Market District',
    neon_salt_plain_standard: 'Salt Plain',
    neon_four_bells_standard: 'Four Bells',
    neon_four_bells_mirrored: 'Four Bells · mirrored',
    neon_long_orchard_wooded: 'Long Orchard · wooded',
    v3_court: 'Courtyard',
    neon_league_games: 'League Games',
    neon_long_orchard_clearing: 'Orchard · clearing',
    mixed: 'Ridge · 5,000',
    challenge: 'Relay · 250 vs 40',
    peer: 'Relay · 40 vs 40',
    neon_north_market_peer_40v40: 'North Market · 40 vs 40',
    v3_bellstone: 'Bellstone',
  };
  const arm = {
    both: 'Neural v2',
    rules: 'Rules hierarchy',
    general: 'Learned General only',
    commanders: 'Learned commanders only',
    v1: 'Neural v1',
    fair: 'Fair',
    untrained: 'Untrained pair',
    teacher: 'Imitation only',
    memoryless: 'Memory reset',
  };
  const stages = {
    mixed: 'Scratch',
    guided: 'Imitation + self-play',
    league: 'Opponent rotation',
    repeat: 'Rotation after fix',
    preference: 'Paired choices',
    teacher: 'Imitation only',
    untrained: 'Untrained pair',
    rules: 'Rules hierarchy',
  };
  const type = {
    block: 'Spears',
    cohort: 'Swords',
    guard: 'Guard',
    relay: 'Ranged',
    warden: 'Riders',
    outrider: 'Mounted archers',
    team: 'Fireteam',
    support: 'Support',
  };
  const shot = {
    anchor: 'Anchor',
    push: 'Push',
    brace: 'Brace',
    paired: 'Paired',
    screen: 'Screen',
    sweep: 'Sweep',
    cover: 'Cover',
    rest: 'Rest',
  };
  const units = {
    id: 'Name / ID control',
    role: 'Role',
    drill: 'Drill',
    panel: 'Shield',
    mounted: 'Mounted',
    pace: 'Speed',
    stock: 'Ammunition',
    reach: 'Reach',
  };
  const board = (k) => safe(boardLabels[k] ?? k);
  const model = (name) => {
    const [run, step] = name.split('-');
    return safe((stages[run] ?? name) + (step ? ' · ' + step : ''));
  };
  const fill = (id, html) => ($(id).innerHTML = html);
  const fmt = (x, n = 1) =>
    x
      .toFixed(n)
      .replace(/\.0+$/, '')
      .replace(/(\.\d+?)0+$/, '$1');
  const pct = (x, n = 1) => fmt(100 * x, n) + '%';
  const signed = (x, n = 1) => (x > 0 ? '+' : x < 0 ? '−' : '') + fmt(Math.abs(x), n);
  const pp = (x) => signed(x * 100, 2) + ' pp';
  const band = (arr, func = (x) => pct(x, 2)) => arr.map(func).join(' to ');
  const wdl = (r) => r.wins + '–' + r.draws + '–' + r.losses;
  const line = (x) => '<p class="fine">' + x + '</p>';
  const h = (x) => '<h3>' + x + '</h3>';
  const expandable = (title, body) =>
    '<details class="fold"><summary>' + title + '</summary><div>' + body + '</div></details>';
  const wrap = (s) => '<div class="panel">' + s + '</div>';
  const tags = (s, n) => '<div><span class="micro">' + s + '</span><strong>' + n + '</strong></div>';
  const cards = (pairs) =>
    '<div class="figures">' + pairs.map(([title, num]) => tags(title, num)).join('') + '</div>';
  const tbl = (headers, rows, title, klass = '') =>
    '<div class="tableBox" tabindex="0" role="region" aria-label="' +
    safe(title) +
    '"><table class="' +
    klass +
    '"><thead><tr>' +
    headers.map((x) => '<th scope="col">' + x + '</th>').join('') +
    '</tr></thead><tbody>' +
    rows
      .map(
        (r) =>
          '<tr><th scope="row">' +
          r[0] +
          '</th>' +
          r
            .slice(1)
            .map(
              (x, i) =>
                '<td' +
                (klass.startsWith('stack') ? ' data-label="' + safe(headers[i + 1]) + '"' : '') +
                '>' +
                x +
                '</td>',
            )
            .join('') +
          '</tr>',
      )
      .join('') +
    '</tbody></table></div>';
  function compare(label, r, id, highlight = false) {
    const [lo, hi] = r.interval95;
    const cls = highlight ? 'hot' : hi < 0.5 ? 'below' : '';
    return (
      '<div class="scoreRow ' +
      cls +
      '"><button class="go" type="button" data-link="' +
      safe(id) +
      '" data-map="' +
      safe(r.id) +
      '" title="Show games">' +
      label +
      ' <span aria-hidden="true">↘</span></button>' +
      '<div class="wl">' +
      wdl(r) +
      '</div>' +
      '<div class="scoreDots" aria-hidden="true"><i style="left:' +
      pct(lo, 3) +
      ';width:' +
      pct(hi - lo, 3) +
      '"></i><b style="left:' +
      pct(r.score, 3) +
      '"></b></div>' +
      '<strong>' +
      pct(r.score, 2) +
      '</strong><span class="ci">' +
      band(r.interval95) +
      '</span>' +
      '<span class="seats"><small>Seats</small> ' +
      r.seats.map((s) => pct(s.score)).join(' / ') +
      '</span><span class="margin"><small>Margin</small> ' +
      (r.margin === null ? '—' : signed(r.margin)) +
      '</span></div>'
    );
  }
  const tablehead =
    '<div class="scoreHead" aria-hidden="true"><span>Open game list</span><span>W–D–L</span><div class="ticks"><span>0%</span><span>50%</span><span>100%</span></div><span>Score</span><span>95% interval</span><span>Seat 0 / 1</span><span>Margin</span></div>';
  const guide = line(
    'Win–draw–loss records. A win scores 1 and a draw ½. Dots show score. Each line spans the 95% interval obtained by resampling whole pairs of starting seats. The vertical mark is 50%. Margin is the mean point difference when scoring uses points.',
  );
  const result = {
    improvement: 'The neural pair cleared the predeclared threshold against Fair.',
    'below parity': 'The neural pair scored below Fair in this test.',
    inconclusive: 'The interval includes 50%. This test does not establish an advantage over Fair.',
  }[p.verdict];

  const cmp = (a, b, d) =>
    '<b>' +
    a +
    ' vs ' +
    b +
    '</b> &nbsp; ' +
    pp(d.delta) +
    ' with a 95% interval of ' +
    band(d.interval95, pp) +
    '.';
  const ruleFinding =
    c.combined.interval95[0] > 0
      ? 'The trained pair scored higher against Fair than the rules team did on the same starts.'
      : c.combined.interval95[1] < 0
        ? 'The scripted hierarchy scored higher on these worlds.'
        : 'The paired comparison with the scripted hierarchy is inconclusive.';
  fill(
    'verdict',
    '<div class="eyebrow">Market District · vs Fair</div><div class="numline"><strong>' +
      pct(p.score) +
      '</strong><span>' +
      wdl(p) +
      '<br>200 games</span></div><p>' +
      result +
      '</p><a href="#score">See the controlled test ↓</a>',
  );
  fill(
    'finding',
    cards([
      ['Score vs Fair', pct(p.score)],
      ['95% interval', p.interval95.map((x) => pct(x, 2)).join(' – ')],
      ['Gain over rules', pp(c.combined.delta)],
      ['Gain over Neural v1', pp(ctr.v1.candidateMinusControl.delta)],
    ]) +
      '<p class="callout">' +
      result +
      ' ' +
      ruleFinding +
      ' The separate trial opens with the trained pair against the rules team. The original game keeps its defaults.</p>',
  );
  const fairActivity = report.rivals['primary-both'].v3_district;
  const order = [
    'both',
    'rules',
    'general',
    'commanders',
    'v1',
    'fair',
    'untrained',
    'teacher',
    'memoryless',
  ];
  fill(
    'primary',
    h('One opening, nine continuations') +
      tablehead +
      order
        .map((key) => compare(arm[key], key === 'both' ? p : ctr[key], 'primary-' + key, key === 'both'))
        .join('') +
      guide +
      '<p>Fair reviewed the battle ' +
      num(fairActivity.reviews) +
      ' times after the shared opening. Its formations accepted ' +
      num(fairActivity.orders) +
      ' new orders in ' +
      num(fairActivity.withNewOrders) +
      ' games. In the other ' +
      num(fairActivity.withoutNewOrders) +
      ', they continued under their existing orders. All 200 games count.</p>' +
      expandable(
        'What changes between rows?',
        '<p>At tick 20 both armies run the published Neural v1. The test verifies the release of every reserve and records the complete state. At the next review on tick 120, the candidate in the row plays against the active deterministic Fair General. Fair plays both sides in the symmetry check. Both perspectives must yield identical worlds on all 100 seeds.</p><p>In the four hierarchy rows at the top, a level without a trained network uses the rules controller over the same legal orders. The untrained and imitation controls use two actors. The memory reset row gives both selected networks zeros for their prior memory at every decision. These extra controls and substitutions run offline.</p>',
      ),
  );
  const pairs = [
    ['General with scripted commanders', c.armyWithScriptedCommanders],
    ['General with learned commanders', c.armyWithLearnedCommanders],
    ['Commanders with scripted General', c.commandersWithScriptedArmy],
    ['Commanders with learned General', c.commandersWithLearnedArmy],
    ['Both networks vs scripted hierarchy', c.combined],
    ['Both networks vs v1', ctr.v1.candidateMinusControl],
    ['Both networks vs memory reset', ctr.memoryless.candidateMinusControl],
    ['Both networks vs untrained pair', ctr.untrained.candidateMinusControl],
    ['Both networks vs imitation', ctr.teacher.candidateMinusControl],
  ];
  fill(
    'factor',
    wrap(
      h('Which level made a difference?') +
        '<p>' +
        cmp('Neural v2', 'rules', c.combined) +
        ' Of 200 matched games, ' +
        c.combined.better +
        ' improved and ' +
        c.combined.worse +
        ' worsened with both neural policies. At least one of the four controller combinations changed the outcome in ' +
        C.changedCount +
        ' games.</p>' +
        tbl(
          ['Estimate', 'Average change', '95% interval'],
          [
            ['General', C.general],
            ['Commanders', C.commander],
            ['Interaction', C.interaction],
          ].map(([k, r]) => [k, pp(r.effect), band(r.interval95, pp)]),
          'Contributions of learned actors',
        ) +
        line(
          'Each main effect averages the change with the other level scripted and learned. The interaction measures how much the two shifts differ. Values are percentage points (pp). These paired differences use the same worlds, seats and opponent. The secondary intervals are exploratory.',
        ) +
        expandable(
          'Orders and regrouping at each level',
          tbl(
            ['Controller', 'Orders', 'Reserve releases', 'Transfers', 'Outside', 'Held 1 s*', 'Led 1 s*'],
            order.map((k) => {
              const a = k === 'both' ? p : ctr[k],
                m = a.membership;
              return [
                arm[k],
                num(a.candidateTotals.orders),
                num(a.candidateTotals.releases),
                num(m.shifts),
                num(m.shifts - m.alreadyInside),
                num(m.arrivedFromOutside),
                num(m.leadingFromOutside),
              ];
            }),
            'Primary command measurements',
          ) +
            line(
              '* Only transfers that started outside. Fair and v1 have no intermediate commanders. Orders exclude the prescribed opening on both seats.',
            ),
        ) +
        expandable(
          'All paired effects, gains and losses',
          tbl(
            ['Change', 'Effect', '95% interval', 'Better', 'Worse', 'Orders changed'],
            pairs.map(([k, v]) => [k, pp(v.delta), band(v.interval95, pp), v.better, v.worse, v.changed]),
            'Matched interventions',
          ) +
            line(
              'Better and worse count changes to the official win, draw or loss. Orders changed counts games with a different sequence of accepted jobs, destinations, pairings or methods.',
            ),
        ),
    ),
  );

  const opps = ['rules', 'fair', 'v1'];
  choose(
    'opponent',
    opps.map((k) => [k, arm[k]]),
  );
  const fieldArms = ['rules', 'general', 'commanders', 'both'];
  function compareOrdinary() {
    const opponent = $('opponent').value;
    const boards = summary.transfer[opponent];
    const control = report.rivals['transfer-' + opponent];
    const activity = boards.map((row) => {
      const s = control[row.id];
      return [
        board(row.id),
        s.withNewOrders + ' / ' + s.games,
        num(s.orders),
        num(s.routes),
        num(s.arrived),
        num(s.scoring),
      ];
    });
    fill(
      'ordinary',
      tablehead +
        boards.map((x) => compare(board(x.id), x, 'transfer-' + opponent)).join('') +
        line(
          '100 paired starts per board. The two sides can score differently even on symmetric terrain. Use each board name to see the games.',
        ) +
        '<p>In all ' +
        num(report.repeatedBells) +
        ' Four Bells starts, Fair and Neural v1 kept their existing orders. They produced matching order histories and outcomes. Count them as one comparison per layout. The rules hierarchy changed orders in 197 of 200 games on the original and 198 on the mirror.</p>' +
        expandable(
          'How often did ' + arm[opponent] + ' change orders?',
          tbl(
            ['Opponent on', 'Games with new orders', 'Orders', 'Journeys', 'Arrived', 'Led'],
            activity,
            'Orders accepted from ' + arm[opponent],
          ) +
            line(
              'Orders count accepted changes. Journeys count instructions to secure or relieve a post from outside. Arrived requires enough people inside for one second. Led requires holding the lead there for one second under that order. Local combat and movement can still happen without any new orders.',
            ),
        ),
    );
  }
  $('opponent').onchange = compareOrdinary;
  compareOrdinary();
  /*DIRECT*/
  const mainFair = [p, ...summary.transfer.fair, ...summary.field.map((x) => x.results[3])];
  const fieldBody = summary.field
    .map((x) => {
      const r = x.results[3];
      return expandable(
        board(r.id) +
          (r.id in report.listings.corrected.totals ? ' · listing issue' : '') +
          ' · ' +
          wdl(r) +
          ' · ' +
          pct(r.score),
        tablehead +
          x.results
            .map((row, i) => compare(arm[fieldArms[i]], row, 'field-' + fieldArms[i], i === 3))
            .join('') +
          tbl(
            [
              'Controller',
              'Seat 0 W–D–L',
              'Seat 1 W–D–L',
              'Orders',
              'Transfers',
              'Arrived*',
              'Fair changed orders',
            ],
            x.results.map((s, i) => [
              arm[fieldArms[i]],
              wdl(s.seats[0]),
              wdl(s.seats[1]),
              num(s.candidateTotals.orders),
              num(s.membership.shifts),
              num(s.membership.arrivedFromOutside),
              report.rivals['field-' + fieldArms[i]][r.id].withNewOrders + ' / ' + s.pairs * 2,
            ]),
            'Roles and seats',
          ) +
          line(
            '* Transfers that started outside and reached sustained presence. The runs that use the rules for one level replace that level only. A dash in the margin column means there is no point difference in this type of game.',
          ),
      );
    })
    .join('');
  const travel = log
    .filter((r) => ['primary-both', 'transfer-fair', 'field-both'].includes(r[0]))
    .flatMap((r) => r[17].filter((m) => !m.startInside).map((m) => ({ ...m, room: r[5] - m.tick })));
  if (travel.length !== (moves.fromOutside ?? 0))
    throw Error('Arrival tally does not match the individual games.');
  const windows = [
    ['Under 1 s', 0, 20],
    ['1 to <5 s', 20, 100],
    ['5 to <20 s', 100, 400],
    ['20 to <60 s', 400, 1200],
    ['60 s or longer', 1200, Infinity],
  ];
  const windowRows = windows.map(([title, a, b]) => {
    const chosen = travel.filter((m) => m.room >= a && m.room < b),
      count = (f) => num(chosen.filter(f).length);
    return [
      safe(title),
      num(chosen.length),
      count((m) => m.moved),
      count((m) => m.entry),
      count((m) => m.arrived),
      count((m) => !m.arrived && m.stop === 'unavailable'),
      count((m) => !m.arrived && m.stop === 'finished'),
    ];
  });
  const timing = expandable(
    'How much time did the transfers have?',
    tbl(
      ['Time to finish', 'Outside', 'Moved', 'Entered', 'Held 1 s', 'Unavailable*', 'Time ran out*'],
      windowRows,
      'Transfers by time remaining',
    ) +
      line(
        'Time is measured from transfer until the actual end of the game. That future is hidden from the controllers. * Counts formations that became unavailable or reached the final tick before holding for one second. The other interruptions include a change of commander or objective.',
      ) +
      '<button class="late" type="button" id="lateOnly">Find transfers in the final second ↓</button>',
  );
  // Distance is observed when responsibility changes. Remaining time
  // until the actual finish is known only afterwards.
  const districtMoves = log
    .filter((r) => r[0] === 'primary-both')
    .flatMap((r) => r[17].map((m) => ({ ...m, room: r[5] - m.tick })));
  const distanceRows = [
    ['Under 50 m', 0, 50],
    ['50 to <100 m', 50, 100],
    ['100 to <150 m', 100, 150],
    ['150 to <200 m', 150, 200],
    ['200 m or more', 200, Infinity],
  ].map(([key, lo, hi]) => {
    const list = districtMoves.filter((m) => m.startDistance >= lo && m.startDistance < hi);
    const long = list.filter((m) => m.room >= 1200);
    return [
      safe(key),
      list.length,
      list.filter((m) => m.moved).length,
      list.filter((m) => m.entry).length,
      list.filter((m) => m.arrived).length,
      long.length,
      long.filter((m) => m.arrived).length,
    ];
  });
  const distance =
    '<div id="distance">' +
    h('How far away was the help?') +
    '<p>The trained team made 669 transfers in the 200 Market District games with a shared opening. Of 161 transfers starting at least 200 metres from the new square’s centre, none put a person inside while the assignment lasted. Of those, 114 had at least a minute before the battle ended.</p>' +
    tbl(
      [
        'Distance at issue',
        'Transfers',
        'Moved',
        'Entered',
        'Held 1 s',
        '≥1 min left',
        'Held with ≥1 min left',
      ],
      distanceRows,
      'Transfers by starting distance',
      'stack',
    ) +
    line(
      'Distances are straight lines from each formation’s centre, rounded to a tenth of a metre. A longer route, a fight or a new order can intervene. Some orders provide support from outside. These groups were chosen after looking at results. The distances are descriptive and do not give a cutoff for issuing orders.',
    ) +
    '<button class="late" id="farOnly" type="button">Inspect games with a transfer of 200 m or more ↓</button></div>';
  const moveData = mainFair.map((r, i) => {
    const m = r.membership,
      outside = m.shifts - m.alreadyInside;
    const sizes = Object.keys(m.sizes)
      .map(Number)
      .filter((s) => s > 0);
    return [
      i === 0 ? 'District · matched' : board(r.id),
      sizes.length ? Math.min(...sizes) + '–' + Math.max(...sizes) : '—',
      num(m.shifts),
      num(m.moved),
      num(outside),
      num(m.enteredFromOutside),
      num(m.arrivedFromOutside),
      r.margin == null ? '—' : num(m.leadingFromOutside),
    ];
  });
  function sumHist(items) {
    const a = {};
    for (const t of items) for (const [k, n] of Object.entries(t)) a[k] = (a[k] ?? 0) + n;
    return a;
  }
  const roles = sumHist(mainFair.map((v) => v.assignments));
  const methods = Object.keys(roles).map((key) => key.split('/'));
  const active = [...new Set(methods.map((r) => r[1]))].sort();
  const roleRows = [...new Set(methods.map((r) => r[0]))]
    .sort()
    .map((k) => [type[k] ?? safe(k), ...active.map((m) => num(roles[k + '/' + m] ?? 0))]);
  const usage = ['directives', 'tactics']
    .map((key, i) => {
      const row = sumHist(mainFair.map((v) => v[key])),
        total = Object.values(row).reduce((a, b) => a + b, 0);
      const text = Object.keys(row)
        .sort((a, b) => row[b] - row[a])
        .map(
          (k) =>
            '<div class="use"><span>' +
            safe(k) +
            '</span><div><i style="width:' +
            pct(row[k] / total, 2) +
            '"></i></div><strong>' +
            pct(row[k] / total) +
            '</strong></div>',
        )
        .join('');
      return (
        '<div><span class="micro">' +
        (i ? 'Commanders' : 'General') +
        ' · ' +
        num(total) +
        ' choices</span>' +
        text +
        '</div>'
      );
    })
    .join('');
  const bExample =
    trace.examples.find((t) => t.original !== t.seat && t.other === t.seat) ??
    trace.examples.find((t) => t.original === t.other) ??
    trace.examples[0];
  const intervention = bExample
    ? '<p>For example, on ' +
      board(bExample.id) +
      ' at tick ' +
      bExample.tick +
      ', seat ' +
      bExample.seat +
      ' chose <b>' +
      safe(bExample.choice) +
      '</b>. Substituting <b>' +
      safe(bExample.alternative) +
      '</b> ' +
      (bExample.motion
        ? 'first changed motion at tick ' + bExample.motion
        : 'produced no measured motion difference before the earlier finish') +
      '. The candidate went from ' +
      outcomeText(bExample.original, bExample.seat).toLowerCase() +
      ' to ' +
      outcomeText(bExample.other, bExample.seat).toLowerCase() +
      ' on seed ' +
      bExample.seed +
      '.</p>'
    : '';
  function outcomeText(w, s) {
    return w === 2 ? 'Draw' : w === s ? 'Win' : 'Loss';
  }
  /*HOLD_FIELDS*/
  fill(
    'mixed',
    correctedFields() +
      wrap(
        h('Original mixed-force results against Fair') +
          '<p>The Ridge uses 16 swapped pairs. Each other matchup uses 40. The original 5,000-person Ridge and both Relay rows show what failed. Their initial positions changed with the order of the armies in the file. Use the corrected runs above for those fields. North Market passed the first-seed check on both sides. Expand a row to inspect each controller and starting side.</p>' +
          fieldBody,
      ) +
      wrap(
        h('Did formations get there?') +
          '<p>Across the ' +
          num(moves.worlds) +
          ' test games in which the complete neural pair faced Fair, there were ' +
          num(moves.total) +
          ' direct transfers in ' +
          num(moves.gamesWithShift) +
          ' games. Some formations were already on the objective at transfer. The totals describe the original runs, including the older Ridge and Relay fields. Read each field separately.</p>' +
          cards([
            ['Started outside', num(moves.fromOutside)],
            ['Held for 1 second', num(moves.arrivedFromOutside)],
            [
              'Share reaching it',
              moves.fromOutside ? pct(moves.arrivedFromOutside / moves.fromOutside) : '—',
            ],
            ['Order revised', num(moves.changedFirstOrder)],
          ]) +
          tbl(
            ['Board', 'Size', 'Transfers', 'Moved', 'Outside', 'Entered', 'Held 1 s', 'Led 1 s'],
            moveData,
            'Movement after a change of command',
          ) +
          line(
            'Size is the range of nonempty rosters at reviews. Moved requires at least one metre of displacement. The final three columns count only groups with nobody at the objective when transferred. Entered means at least one person got in. Held requires the presence threshold for 20 consecutive ticks. Led also requires leading there for those ticks in a points game. Order revisions count all transfers.',
          ) +
          timing +
          distance +
          expandable(
            'What is the presence threshold?',
            '<p>We use the lower of the current zone quorum and one fifth of the formation’s initial size rounded up. A new order from the receiving commander at the same post does not end observation. A change of commander or post, becoming unavailable, or the game ending stops observation. The official scoring and victory conditions are unchanged.</p>',
          ) +
          expandable(
            'Which orders did different units receive?',
            tbl(
              ['Role', ...active.map((k) => shot[k] ?? safe(k))],
              roleRows,
              'Accepted assignments by role',
            ) +
              line(
                'Each order is counted when accepted, including orders revised later. The two policies choose at different levels. The legal menu accounts for equipment and commitments before either actor ranks proposals.',
              ) +
              '<div class="duo">' +
              usage +
              '</div>' +
              line(
                'These frequencies count only decisions with more than one legal option. They combine boards with different objectives and numbers of formations.',
              ),
          ),
      ) +
      wrap(
        h('Change a single commander’s choice') +
          '<p>At the first eligible decision we replaced one commander’s choice with its runner-up. The General’s directive, the incoming state, other commanders and the recurrent update were identical at the fork. In ' +
          trace.eligible +
          ' eligible comparisons from ' +
          trace.all +
          ' starts, ' +
          trace.motion +
          ' changed motion, ' +
          trace.combat +
          ' changed combat and ' +
          trace.winners +
          ' changed the result.</p>' +
          intervention +
          expandable(
            'Inspect the individual interventions',
            tbl(
              [
                'Board',
                'Seed',
                'Seat',
                'Tick',
                'Chosen → second',
                'First motion Δ',
                'First combat Δ',
                'Result',
              ],
              trace.examples.map((t) => [
                board(t.id),
                t.seed,
                t.seat,
                t.tick,
                safe(t.choice) + ' → ' + safe(t.alternative),
                t.motion ?? '—',
                t.combat ?? '—',
                outcomeText(t.original, t.seat) + ' → ' + outcomeText(t.other, t.seat),
              ]),
              'One intervention per trial',
            ) +
              line(
                'Separate demonstrations on development seeds. A dash indicates no difference in those measurements up to the earlier finish. Both games are played to the end.',
              ),
          ),
      ),
  );

  const variants = { normal: 'Normal', first: 'Skip first', all: 'Skip all' };
  const retask = report.retask.studies;
  const retitle = (k) => (k === 'selected' ? 'Neural v2' : 'Rules');
  const compRows = retask.map((t) => [
    board(t.id) + ' / ' + retitle(t.mode),
    pct(t.normal.score),
    pct(t.first.result.score),
    pct(t.all.result.score),
    pp(t.all.effect.delta),
    band(t.all.effect.interval95, pp),
    t.all.effect.better,
    t.all.effect.worse,
  ]);
  const timingRows = retask.map((t) => [
    board(t.id) + ' / ' + retitle(t.mode),
    t.normal.pairs * 2,
    t.gamesWithoutAttempt,
    t.laterTransferAfterDelay,
    pp(t.first.effect.delta),
    band(t.first.effect.interval95, pp),
    t.first.effect.better,
    t.first.effect.worse,
  ]);
  const directGame = (t, k) =>
    '<button type="button" data-link="shifts-' +
    t.mode +
    '-' +
    k +
    '" data-map="' +
    safe(t.id) +
    '">' +
    variants[k] +
    ' · ' +
    wdl(k === 'normal' ? t.normal : t[k].result) +
    '</button>';
  const extra = retask
    .map(
      (t) =>
        '<div><p>' +
        board(t.id) +
        ' · ' +
        retitle(t.mode) +
        '</p><div class="timeLinks">' +
        Object.keys(variants)
          .map((k) => directGame(t, k))
          .join('') +
        '</div></div>',
    )
    .join('');
  const target = retask.find((x) => x.mode === 'selected' && x.id === 'v3_district'),
    e = target.all.effect;
  const retaskFinding =
    e.interval95[0] > 0
      ? 'The direct-transfer option helped the neural pair on these District worlds.'
      : e.interval95[1] < 0
        ? 'The neural pair did better here when we suppressed every direct-transfer plan.'
        : 'The District interval includes zero. These data cannot establish whether direct-transfer plans helped the neural pair.';
  $('mixed').insertAdjacentHTML(
    'beforeend',
    wrap(
      h('Did the option to regroup help?') +
        '<p>' +
        retaskFinding +
        ' On District the change with transfers available was <strong>' +
        pp(e.delta) +
        '</strong> (95% interval ' +
        band(e.interval95, pp) +
        ').</p>' +
        tbl(
          [
            'Board / hierarchy',
            'Normal',
            'Skip first',
            'Skip all',
            'Normal − skip all',
            '95% interval',
            'Better',
            'Worse',
          ],
          compRows,
          'Test of direct transfer proposals',
        ) +
        line(
          'An extra 1,680 games use fresh seeds. Each score compares a hierarchy to Fair. Both District armies begin with the same reserve release. The equal Relay uses the original ordinary opening with the file-order issue described above. It tests changes within a fixed listing and cannot establish strength on the current field. Better and worse compare the complete game outcomes, including all later orders.',
        ) +
        expandable(
          'How the substitution works, including delayed transfers',
          '<p>We scored the complete menu. When the General wanted to move a formation between active commanders, we took the top alternative without a direct transfer. The state before the first change, options, scores and next General memory had to match. The replacement can change the mission as well as membership. This estimates the effect of permitting that package of orders.</p>' +
            tbl(
              [
                'Board / hierarchy',
                'Games',
                'No attempt',
                'Later transfer',
                'Normal − skip first',
                '95% interval',
                'Better',
                'Worse',
              ],
              timingRows,
              'Delaying the first transfer',
            ) +
            line(
              'In Skip first the General is free to transfer later. The later transfer column counts games with such a move. If there was never an attempt, all three final state digests had to match.',
            ),
        ) +
        expandable('Inspect the paired games', '<div class="duo">' + extra + '</div>'),
    ),
  );

  const all = training.totals,
    runs = Object.entries(training.runs),
    fit = training.comparison,
    prior = teacher;
  const maxDelta = Math.max(
    ...runs.flatMap(([, r]) => Object.values(r.policies).map((p) => p.max_logit_error)),
  );
  fill(
    'models',
    '<p class="sub">The General and commander networks trained in the same games with separate optimizers and a shared team reward. Together they use 45,830 parameters in play. That is about 8.7 times the size of Neural v1. The simulation still determines each person’s movement and combat.</p>' +
      '<div class="duo architecture"><div><div class="eyebrow">Army · 32,243 parameters</div>' +
      h('General') +
      '<p>One 40-value recurrent state per army. Choose a mission for a sector or the whole army. Commit reserves, reinforce a thin roster or shift several eligible formations between commands.</p></div>' +
      '<div><div class="eyebrow">Local · 13,587 parameters</div>' +
      h('Commander') +
      '<p>One shared network and a private 24-value recurrent state per command. Choose a legal set of destinations, methods and partners for the formations in that roster. A transferred formation follows its receiving commander.</p></div></div>' +
      expandable(
        'Inputs, recurrence and legal actions',
        '<p>Each network combines 32 context features with summaries of the groups and legal options. It projects 40 features per formation and 56 per option, then uses a separate learned attention weight for each summary. A gated recurrent unit (GRU) updates the memory. For each proposal, a hidden layer combines that proposal, the memory and their elementwise product. The deployed actor chooses the highest score.</p>' +
          '<p>Friendly capability, condition, public information and delivered reports are available. Unit names, seed, opponent memory, hidden positions and scripted preference scores stay outside these features. Commands never take over player-locked formations. A command may have zero members. Reassignment moves whole formations under stable commanders, with no individual neural soldiers.</p>' +
          '<p>Reviews start at tick 20 and recur every 100 ticks. Training samples actions and uses separate value estimators. The shipped actors omit those estimators. Weights are rounded to six decimal places. The largest pre-update logit difference recorded between the trainer and TypeScript was ' +
          maxDelta.toExponential(2) +
          '.</p>',
      ),
  );
  const { parity, profile } = report;
  const rows = Object.entries(parity.roles).map(([name, m]) => [
    safe(name),
    m.decisions,
    num(m.scores),
    num(m.states),
    num(m.repeated),
    m.ties,
    m.before_rounding.different_picks,
  ]);
  const stamps = profile.records.map((r) => [
    board(r.id),
    num(r.people),
    r.general.decisions,
    r.commander.decisions,
    r.activeReviews,
    r.allDecisionsAtReview ? fmt(r.allDecisionsAtReview.medianUs / 1000, 3) + ' ms' : '—',
    r.allDecisionsAtReview ? fmt(r.allDecisionsAtReview.p95Us / 1000, 3) + ' ms' : '—',
  ]);
  $('models').insertAdjacentHTML(
    'beforeend',
    expandable(
      'Check the exported networks against the trainer',
      '<p>PyTorch recomputed ' +
        num(parity.sample_count) +
        ' decisions on ' +
        num(parity.streams) +
        ' private memory streams from the TypeScript player inputs. After the same rounding, every output score, next memory and top choice matched exactly.</p>' +
        tbl(
          ['Role', 'Calls', 'Scores', 'State values', 'With history', 'Top ties', 'Raw pick Δ'],
          rows,
          'Export validation',
        ) +
        line(
          'Raw pick Δ counts choices that would differ if we used the unrounded trainer output. The first option wins exact ties in play.',
        ) +
        (profile.iterations
          ? tbl(
              ['Field', 'People', 'Army calls', 'Local calls', 'Reviews*', 'Median', '95th pct.'],
              stamps,
              'Network cost on sample reviews',
            ) +
            line(
              '* Reviews that needed at least one network call. Times include both armies’ forward passes together. They exclude preparing features, generating orders, simulation physics and rendering. Measured with ' +
                safe(profile.node) +
                ' on ' +
                safe(profile.cpu) +
                ' over ' +
                profile.iterations +
                ' repetitions per observation. This does not measure frame rate.',
            )
          : '') +
        line(
          'Frozen weights occupy ' +
            num(profile.jsonBytes) +
            ' bytes as JSON or ' +
            num(profile.gzipBytes) +
            ' bytes compressed.',
        ),
    ),
  );
  const pref = preference.roles;
  const validation = (role) => prior[role].history.find((q) => q.epoch === prior[role].best).validation;
  const imit = (role) => {
    const t = validation(role);
    return num(t.hits) + ' of ' + num(t.choices);
  };
  const teachText =
    '<p>In 240 demonstration games the rules hierarchy provided a preferred move before occasional exploratory choices. We trained on 192 games and held out 48. On those labels the General agreed on ' +
    imit('general') +
    ' decisions and the commander on ' +
    imit('commander') +
    '. Agreement alone does not measure strength.</p>';
  const learnRows = runs.map(([k, r]) => [
    model(k),
    r.steps,
    num(r.games),
    num(r.opponents.self),
    num(r.policies.general.decisions),
    num(r.policies.commander.decisions),
    r.config.lr,
    r.config.epochs,
  ]);
  const armNames = { general: 'General', commander: 'Commander' };
  const prefRows = Object.entries(pref).map(([k, r]) => {
    const m = preference.counts[k];
    return [
      armNames[k],
      num(m.offered),
      num(m.changed_orders),
      num(m.changed_winner),
      num(r.training),
      num(r.validation),
      r.selected.epoch,
      fmt(r.history[0].validation_loss, 5) + ' → ' + fmt(r.selected.validation_loss, 5),
    ];
  });
  fill(
    'lessons',
    wrap(
      h('How the actors learned') +
        cards([
          ['PPO games', num(all.games)],
          ['Self-play', num(all.opponents.self)],
          ['Distinct starts', num(all.distinct_worlds)],
          ['Simulator ticks', num(all.ticks)],
        ]) +
        tbl(
          [
            'Training run',
            'Updates',
            'Games',
            'Self-play',
            'General picks',
            'Local picks',
            'Step size',
            'Passes',
          ],
          learnRows,
          'PPO training runs',
        ) +
        line(
          'Each update uses 48 complete matches. Across these runs ' +
            num(all.opponents.fair) +
            ' games used Fair as a fixed opponent and ' +
            num(all.opponents['command-rules']) +
            ' used the rules hierarchy. The two rotation runs intentionally reused initial worlds. Demonstrations, single-change replays and evaluation games are separate.',
        ) +
        expandable(
          'Imitation and self-play',
          teachText +
            '<p>The two actors use distinct Adam optimizers and critics. Proximal policy optimization (PPO) updates each role from its own actions and the shared team reward. It rewards score, remaining strength and the official result. Forced opening decisions receive no gradient. The discount is 0.995 per review interval, the advantage decay is 0.96 and the probability ratio is clipped to 0.8–1.2. Training uses the observed prior recurrent state for each PPO decision.</p>',
        ) +
        expandable(
          'Why repeat the opponent rotation?',
          '<p>The first two runs assigned feedback in 20-tick intervals. That could credit a choice with gains up to 19 ticks before it was issued. The rotations assign gains between the actual decisions of that actor. They also alternate self-play, fixed rules and Fair opponents.</p>' +
            '<p>Gemini’s checks exposed delayed or false handovers when a relief partner became unavailable. We repeated the rotation with the corrected handover logic. All ' +
            num(fit.paired_games) +
            ' scheduled games matched in map, seed and opponent. The starting policies matched. In the first batch, ' +
            fit.first_batch.different_finish +
            ' of ' +
            fit.first_batch.games +
            ' finishes differed and ' +
            fit.first_batch.different_winner +
            ' winners changed. The actors diverge after that first update.</p>',
        ) +
        expandable(
          'Separate preference fit from one changed decision',
          '<p>The guided checkpoint at update 20 supplied ' +
            num(preference.worlds) +
            ' reference starts. We ran up to two copies of each game, changing one army or one local choice. This used ' +
            num(preference.games) +
            ' complete games. Only the scoring heads were trainable. Each head could keep its reference weights at epoch zero.</p>' +
            tbl(
              [
                'Role',
                'Forks',
                'Orders Δ',
                'Result Δ',
                'Fit examples',
                'Validation',
                'Epoch',
                'Validation loss',
              ],
              prefRows,
              'Learning from paired decisions',
            ) +
            line(
              'Each branch uses the same pre-decision world and alternative-independent memory update. The target combines official win score, a quarter of normalized control margin and a tenth of relative force advantage. The first 128 seed groups train each head and the final 32 select its epoch. Lower validation loss is better.',
            ),
        ),
    ),
  );
  const confirm = selection.confirmation,
    first = confirm[0];
  function devTable(list) {
    return tbl(
      ['Policy', 'Weighted', 'Same open', 'Free open', 'Salt', 'Bells', 'Court', 'League', 'Orchard'],
      list.map((r) => [
        r.name === done.name ? '<b>' + model(r.name) + ' ✓</b>' : model(r.name),
        '<strong>' + pct(r.score, 2) + '</strong>',
        ...r.boards.map((q) => '<span title="' + wdl(q) + '">' + pct(q.score) + '</span>'),
      ]),
      'Development scores',
    );
  }
  fill(
    'finalists',
    h('Selecting the frozen pair') +
      '<p><strong>' +
      model(done.name) +
      '</strong> led the eligible self-play candidates at ' +
      pct(done.score, 2) +
      ' on fresh development worlds. ' +
      (first.name !== done.name
        ? model(first.name) + ' scored ' + pct(first.score, 2) + ' as a control. '
        : '') +
      'The choice was fixed before any of the 5,888 test games.</p>' +
      devTable(confirm) +
      line(
        'Weighted score gives 45% to District after a common opening, 15% to ordinary District and 8% to each remaining board. Each row uses 356 games. The untrained pair, imitation pair and rules hierarchy are ineligible controls. Identical pairs share one evaluation.',
      ) +
      expandable(
        'Earlier development screens',
        '<p>The original controller tested each checkpoint over 178 games. Only the listed checkpoints were eligible within each run.</p>' +
          devTable(selection.initial) +
          '<p>These next screens use the corrected relief behavior. The reference and preference pair are included for comparison.</p>' +
          devTable(selection.revised) +
          line(
            'The earlier trials identify candidates for confirmation. Scores from different engine revisions cannot isolate the effect of training. A development-only experiment suppressing wide deployment is excluded from selection.',
          ),
      ),
  );
  const probeRows = Object.keys(probes.general).map((k) => {
    const [g, l] = [probes.general[k], probes.commander[k]];
    return [
      safe(units[k] ?? k),
      num(g.decisions),
      num(g.preference),
      num(g.picks),
      num(l.decisions),
      num(l.preference),
      num(l.picks),
    ];
  });
  const vary = variations['vary-live'],
    vr = variations['vary-rules2'];
  const variantRows = Object.keys(vary).map((k) => {
    const r = vary[k];
    return [safe(k), vr[k].orders, r.own, r.plan, r.local, r.orders, r.motion, r.combat];
  });
  const evidence = report.observed.map((x) => {
    const t = x.effect;
    return [
      board(x.game),
      x.sizes.join(', '),
      num(x.swaps.length),
      t ? t.reported.arrives : '—',
      t ? t.tick : '—',
      x.events?.motion?.tick ?? '—',
      x.events?.combat?.tick ?? '—',
      x.missing ? (x.ordinary.winner === x.missing.winner ? 'Same' : 'Changed') : '—',
    ];
  });
  fill(
    'probes',
    wrap(
      h('Do the policies distinguish unit types?') +
        '<p>One experiment changes a single formation on Salt Plain before play. Each change has eight matched cases, measured for 1,200 ticks. The table counts the games with a difference. Equipment or drill can alter legal options and physical behavior directly.</p>' +
        tbl(
          [
            'Change',
            'Rules orders',
            'Own orders†',
            'Army plan',
            'Local plan',
            'Any orders',
            'Motion',
            'Combat',
          ],
          variantRows,
          'Matched changes to real units',
        ) +
        line(
          '† Own orders are those of the edited formation. All columns after Rules orders use Neural v2. Label is a negative control.',
        ) +
        expandable(
          'Hold the world and legal orders fixed',
          '<p>We separately edited one reported feature at actual decisions and left the menu and incoming hidden state fixed. This synthetic probe measures what the networks use. We never play the edited observation. A changed relative score can leave the winning proposal unchanged.</p>' +
            tbl(
              [
                'Edited feature',
                'Army calls',
                'Scores Δ',
                'Top pick Δ',
                'Local calls',
                'Scores Δ',
                'Top pick Δ',
              ],
              probeRows,
              'Counterfactual feature changes',
            ) +
            line(
              'The ID control changes only a label. Both networks must preserve logits and memory exactly.',
            ),
        ) +
        expandable(
          'Remove a delivered dispatch from the same battle',
          '<p>In a copy of each example game, withhold one delivered report for the review. We show the first tested omission that changed the orders. The times below are ticks. These examples illustrate a mechanism and do not estimate how often reports matter.</p>' +
            tbl(
              ['Field', 'Roster sizes', 'Moves', 'Delivered', 'Decision', 'Motion Δ', 'Combat Δ', 'Result'],
              evidence,
              'Impact of withholding one report',
            ) +
            line(
              'Moves count transfers between active commanders by either army in the intact replay. A dash means no event was observed. The ordinary games include both armies under learned control.',
            ),
        ),
    ),
  );

  function subject(name) {
    if (name === 'all') return 'All comparisons';
    const [family, key, setting] = name.split('-');
    if (family === 'shifts') return 'Transfers · ' + retitle(key) + ' · ' + variants[setting];
    if (family === 'transfer') return 'Ordinary · v2 vs ' + arm[key];
    return (family === 'primary' ? 'Common' : 'Mixed') + ' · ' + arm[key] + ' vs Fair';
  }
  function unique(rows, col) {
    return [...new Set(rows.map((r) => r[col]))];
  }
  function controls() {
    const q = $('field').value;
    const k = $('study').value;
    const filtered = k === 'all' ? log : log.filter((r) => r[0] === k);
    const ids = unique(filtered, 1);
    choose('field', [['all', 'All boards'], ...ids.map((id) => [id, boardLabels[id] ?? id])]);
    $('field').value = ids.includes(q) ? q : 'all';
  }
  choose('study', [['all', 'All comparisons'], ...unique(log, 0).map((v) => [v, subject(v)])]);
  $('study').value = 'primary-both';
  controls();
  const query = document.createElement('div');
  query.className = 'findRow';
  query.innerHTML =
    '<label>Seed <input id="find" type="text" maxlength="10" inputmode="numeric" placeholder="All seeds" autocomplete="off"></label><label>Transfers<select id="shift"><option value="all">Any status</option><option value="some">Changed commanders</option><option value="outside">Arrived from outside</option><option value="miss">Missed after transfer</option><option value="none">None</option><option value="late">v2 vs Fair · under 1 s left</option><option value="far">200 m or more</option></select></label><button id="csv" type="button">Save filtered CSV ↓</button><button id="clear" type="button">Clear filters</button>';
  $('matches').before(query);
  let results = [],
    pg = 0,
    idx = 0;
  const limit = 8;
  const matchTitle = (r) => [r[0], r[1], r[2], r[3]].join('_');
  const matchResult = (r) => outcomeText(r[4], r[3]);
  const nameOfRole = (k) => safe(type[k] ?? k);
  function meetingRows(r) {
    const study = r[0].split('-')[0] + '-';
    return log
      .filter((o) => o[0].startsWith(study) && o[1] === r[1] && o[2] === r[2] && o[3] === r[3])
      .map((o) => {
        const k = o[0].split('-')[1];
        const label = study === 'shifts-' ? retitle(k) + ' · ' + variants[o[0].split('-')[2]] : arm[k];
        return [
          o[0] === r[0] ? '<b>' + label + ' ✓</b>' : label,
          matchResult(o),
          o[7] == null ? '—' : signed(o[7]),
          num(o[9]),
          o[10],
          o[16],
          o[5],
        ];
      });
  }
  function detail(r) {
    if (!r) {
      fill('matchDetails', '');
      return;
    }
    const outcome = r[17].map((m) => [
      safe(m.id),
      nameOfRole(m.role),
      m.tick,
      m.from + 1 + ' → ' + (m.to + 1),
      safe(m.assignment),
      m.startInside ? m.startInside + ' inside' : 'Outside',
      fmt(m.startDistance) + ' m',
      fmt(m.bestDistance) + ' m',
      fmt((r[5] - m.tick) / 20, 2) + ' s',
      m.moved ?? '—',
      m.arrived ?? '—',
      m.leading ?? '—',
      m.revision ?? '—',
      safe(m.stop),
    ]);
    const links = meetingRows(r);
    fill(
      'matchDetails',
      '<div class="eyebrow">Selected game · ' +
        r[2] +
        ' / seat ' +
        r[3] +
        '</div>' +
        h(board(r[1]) + ' · ' + matchResult(r)) +
        '<p>' +
        safe(subject(r[0])) +
        '. Ended at tick ' +
        r[5] +
        ' (' +
        fmt(r[5] / 20, 2) +
        ' seconds) with reason <b>' +
        safe(r[6]) +
        '</b>. First independent plan <b>' +
        safe(r[8] ?? 'none') +
        '</b>.</p>' +
        cards([
          ['Accepted orders', num(r[9])],
          ['Reserve releases', r[11]],
          ['Transfers', r[10]],
          ['Held after transfer', r[16]],
        ]) +
        (outcome.length
          ? tbl(
              [
                'Formation',
                'Role',
                'Tick',
                'Command',
                'Method',
                'At issue',
                'Distance',
                'Nearest',
                'Time left',
                'Moved',
                'Held',
                'Led',
                'Revised',
                'End',
              ],
              outcome,
              'Transfers in this game',
            ) +
            line(
              'Distance and nearest measure the formation centre against the post centre in metres. Moved, held, led and revised are first event ticks. Command numbers refer to the stable local slots on this board.',
            )
          : '') +
        line(
          'On fresh secure and relief orders in points games, ' +
            r[12] +
            ' met the one-second arrival threshold before another order and ' +
            r[13] +
            ' did so while leading. These order counts include orders without transfers. The shared v1 opening is excluded from all order counts.',
        ) +
        expandable(
          'Other controllers on the same seed and seat',
          tbl(
            [
              r[0].startsWith('transfer') ? 'Opponent' : 'Candidate',
              'Result',
              'Margin',
              'Orders',
              'Transfers',
              'Held',
              'Last tick',
            ],
            links,
            'Same seed, seat and board',
          ),
        ) +
        '<p class="finger">Final state <code>' +
        safe(r[14]) +
        '</code>' +
        (r[15] ? ' &nbsp; Shared opening <code>' + safe(r[15]) + '</code>' : '') +
        '</p>',
    );
  }
  function showPage() {
    const wins = results.filter((r) => matchResult(r) === 'Win').length,
      draws = results.filter((r) => r[4] === 2).length;
    const n = results.length,
      pages = Math.ceil(n / limit),
      top = pg * limit;
    const slice = results.slice(top, top + limit);
    const heading =
      '<div class="total">' +
      (n
        ? '<strong>' +
          num(n) +
          ' ' +
          (n === 1 ? 'game' : 'games') +
          '</strong> &nbsp; ' +
          num(wins) +
          ' wins · ' +
          num(draws) +
          ' draws · ' +
          num(n - wins - draws) +
          ' losses'
        : '<strong>No games match these filters.</strong>') +
      '</div>';
    fill(
      'matches',
      heading +
        (n
          ? '<div class="gameHead"><span>Seed / seat</span><span>Board</span><span>Comparison</span><span>Result</span><span>Margin</span><span>Orders</span><span>Transfers</span></div>'
          : '') +
        slice
          .map(
            (r, k) =>
              '<button type="button" class="gameRow" data-result="' +
              (k + top) +
              '" aria-pressed="' +
              (idx === top + k) +
              '"><b>' +
              r[2] +
              ' / ' +
              r[3] +
              '</b><span>' +
              board(r[1]) +
              '</span><span>' +
              safe(subject(r[0])) +
              '</span><span class="' +
              matchResult(r) +
              '">' +
              matchResult(r) +
              '</span><span><small>Margin </small>' +
              (r[7] == null ? '—' : signed(r[7])) +
              '</span><span><small>Orders </small>' +
              r[9] +
              '</span><span><small>Transfers </small>' +
              r[10] +
              '</span></button>',
          )
          .join(''),
    );
    $('matches')
      .querySelectorAll('[data-result]')
      .forEach(
        (el) =>
          (el.onclick = () => {
            idx = Number(el.dataset.result);
            $('matches')
              .querySelectorAll('[data-result]')
              .forEach((b) => b.setAttribute('aria-pressed', String(el === b)));
            detail(results[idx]);
            $('matchDetails').scrollIntoView({ block: 'nearest' });
          }),
      );
    $('csv').disabled = !n;
    $('old').disabled = pg <= 0;
    $('new').disabled = pg + 1 >= pages;
    set('which', pages ? pg + 1 + ' / ' + pages : '—');
    detail(results[idx]);
  }
  function filterLog() {
    const a = $('study').value,
      b = $('field').value,
      c = $('seat').value,
      d = $('outcome').value,
      e = $('find').value.trim(),
      f = $('shift').value;
    results = log.filter(
      (r) =>
        (a === 'all' || r[0] === a) &&
        (b === 'all' || r[1] === b) &&
        (c === 'all' || String(r[3]) === c) &&
        (d === 'all' || matchResult(r) === d) &&
        (!e || String(r[2]).includes(e)) &&
        (f === 'all' ||
          (f === 'late' &&
            ['primary-both', 'transfer-fair', 'field-both'].includes(r[0]) &&
            r[17].some((m) => !m.startInside && r[5] - m.tick < 20)) ||
          (f === 'far' && r[17].some((m) => m.startDistance >= 200)) ||
          (f === 'some' && r[10] > 0) ||
          (f === 'none' && !r[10]) ||
          (f === 'outside' && r[17].some((m) => !m.startInside && m.arrived)) ||
          (f === 'miss' && r[17].some((m) => !m.startInside && !m.arrived))),
    );
    pg = 0;
    idx = 0;
    showPage();
  }
  function resetLog(a = 'all', b = 'all') {
    $('study').value = a;
    controls();
    $('field').value = b;
    $('find').value = '';
    for (const id of ['seat', 'outcome', 'shift']) $(id).value = 'all';
    filterLog();
  }
  $('clear').onclick = () => resetLog();
  $('farOnly').onclick = () => {
    resetLog('primary-both', 'v3_district');
    $('shift').value = 'far';
    filterLog();
    $('games').scrollIntoView();
  };
  $('lateOnly').onclick = () => {
    resetLog();
    $('shift').value = 'late';
    filterLog();
    $('games').scrollIntoView();
  };
  $('study').onchange = () => {
    controls();
    filterLog();
  };
  for (const key of ['field', 'outcome', 'seat', 'shift']) $(key).onchange = filterLog;
  $('find').oninput = filterLog;
  $('old').onclick = () => {
    pg--;
    idx = pg * limit;
    showPage();
  };
  $('new').onclick = () => {
    pg++;
    idx = pg * limit;
    showPage();
  };
  function download(name, text, mime) {
    const a = document.createElement('a');
    a.download = name;
    a.href = URL.createObjectURL(new Blob([text], { type: mime }));
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  const csvHead = [
    'comparison',
    'board',
    'seed',
    'seat',
    'winner',
    'tick',
    'reason',
    'margin',
    'firstPlan',
    'orders',
    'transfers',
    'releases',
    'orderArrivals',
    'orderLeads',
    'finalState',
    'openingState',
    'transferArrivals',
    'result',
    'fromOutside',
    'arrivedFromOutside',
  ];
  const cell = (x) => (typeof x === 'number' ? x : '"' + String(x ?? '').replace(/"/g, '""') + '"');
  $('csv').onclick = () => {
    const rows = results.map((r) => [
      ...r.slice(0, 17),
      matchResult(r),
      r[17].filter((m) => !m.startInside).length,
      r[17].filter((m) => !m.startInside && m.arrived).length,
    ]);
    download(
      'BattleLab-' + results.length + '-games.csv',
      [csvHead, ...rows].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n',
      'text/csv;charset=utf-8',
    );
  };
  $('evaluation').addEventListener('click', (e) => {
    const link = e.target.closest('[data-link]');
    if (!link) return;
    resetLog(link.dataset.link, link.dataset.map);
    $('games').scrollIntoView({ block: 'start' });
  });
  filterLog();
  /*REGROUP*/
  const base = 'https://github.com/edvaisman/BattleLab/';
  fill(
    'method',
    '<div class="duo notes"><div><h3>Evidence standard</h3><p>The primary estimate is the trained pair’s score against active Fair after the common v1 opening, minus 50%. The measured change is <strong>' +
      pp(p.effect) +
      '</strong> with a 95% interval of ' +
      band(p.effectInterval95, pp) +
      '. Improvement requires the lower bound to exceed zero. All other contrasts are secondary.</p>' +
      '<p>We resample each seed with both seat assignments together 10,000 times. The same bootstrapped seeds stay together when forming paired differences. The main 5,888 games and 1,680 games testing the transfer option are separate. A further 200 direct games against the rules team use the primary opening. These were added after seeing the ordinary scores and stay outside both totals. The primary seeds run from 30000000 to 30000099. Ordinary transfer games reuse those seed numbers across boards. Mixed-force games start at 31000000. Transfer substitutions start at 32000000. Do not pool these games into an overall skill estimate.</p></div>' +
      '<div><h3>Integrity checks</h3><p>Independent formation, capability and order checks from <a href="' +
      base +
      'issues/105">Gemini Neon</a> were run in ' +
      checks.audited +
      ' full games across ' +
      num(checks.reviews) +
      ' side reviews. The catalog check covered ' +
      checks.catalog +
      ' non-classic layouts through tick 121. The recovery sample has ' +
      num(checks.checkpoints) +
      ' state checks and ' +
      num(checks.reloads) +
      ' checkpoint reloads in ' +
      checks.recovery +
      ' games.</p>' +
      '<p>The recorded examples use separate seeds. Their maps reveal both teams for inspection. The models in those same games operate under the game’s ordinary report restrictions. Use <a href="https://battlelab-v3-playtest.edvaisman.chatgpt.site/command.html?setup">the command trial</a> for these saved games. See <a href="' +
      base +
      'pull/139">draft #139</a> for the code. For the corrected games below the opening comparison, use the <a href="https://battlelab-v3-playtest.edvaisman.chatgpt.site/matchups.html?setup">matchup build</a>. You can also <a href="https://battlelab-v3-playtest.edvaisman.chatgpt.site/ridge-orders.html">compare two reinforcement decisions</a> on the 3,000-person Ridge.</p></div></div>' +
      '<div class="proofs"><p>Frozen source <a href="' +
      base +
      'tree/' +
      safe(report.revision) +
      '"><code>' +
      safe(report.revision) +
      '</code></a></p><p>Weights SHA-256 <code>' +
      safe(done.weights) +
      '</code></p><p>Selection SHA-256 <code>' +
      safe(report.schedule.selection) +
      '</code></p></div>' +
      '<div class="timeLinks"><button type="button" id="resultsFile">Save scores &amp; game records ↓</button><button type="button" id="allGames">View all ' +
      num(log.length) +
      ' planned games ↑</button></div>',
  );
  $('resultsFile').onclick = () =>
    download(
      'BattleLab-command-results.json',
      JSON.stringify({
        ...report,
        logFields: [...csvHead.slice(0, 17), 'transferEvents'],
      }),
      'application/json',
    );
  $('allGames').onclick = () => {
    resetLog();
    $('games').scrollIntoView();
  };
} catch (e) {
  escapeFailure(e);
}
