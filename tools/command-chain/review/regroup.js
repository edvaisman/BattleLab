// Link the three games sharing one starting seat. The plan changes as a
// whole. The pre-decision state can be checked in the exported record.
{
  const groups = report.regroup.map((record) => {
    const games = log.slice(record.row, record.row + 3);
    const [run, delayed] = games;
    const mode = run[0].split('-')[1];
    const names = ['normal', 'first', 'all'];
    if (
      games.some(
        (r, i) =>
          r[0] !== 'shifts-' + mode + '-' + names[i] || r[1] !== run[1] || r[2] !== run[2] || r[3] !== run[3],
      )
    )
      throw Error('Mismatched transfer games.');
    const result = (r) => (r[4] === 2 ? 0.5 : Number(r[4] === r[3]));
    const net = result(run) - result(delayed);
    const verdict = !record.proposal ? 'none' : net > 0 ? 'gain' : net < 0 ? 'loss' : 'same';
    return { ...record, run, games, mode, verdict };
  });
  const stamp = (tick) =>
    Math.floor(tick / 1200) +
    ':' +
    String(Math.floor(tick / 20) % 60).padStart(2, '0') +
    (tick % 20 ? '.' + String((tick % 20) * 5).padStart(2, '0') : '');
  const filters = [
    ['any', 'Every start'],
    ['gain', 'Accepting helped'],
    ['loss', 'Accepting hurt'],
    ['same', 'Same result'],
    ['none', 'No transfer proposed'],
  ];
  const tags = {
    gain: 'Better result',
    loss: 'Worse result',
    same: 'Same result',
    none: 'No transfer proposal',
  };
  const src = { v3_district: ['Lumen', 'Cobalt'], peer: ['Challengers', 'Forty'] };
  const posts = { v3_district: ['Square A', 'Square B', 'Square C', 'Square D'], peer: ['Left', 'Right'] };
  const methods = {
    push: 'Push',
    paired: 'Work in pairs',
    relieve: 'Relieve',
    secure: 'Secure',
    sweep: 'Sweep',
    anchor: 'Hold near edge',
    screen: 'Screen',
    cover: 'Provide cover',
    brace: 'Brace',
  };
  const actions = {
    reinforce: 'Reinforce',
    regroup: 'Regroup at',
    protect: 'Protect',
    press: 'Press',
    continue: 'Continue',
    rebuild: 'Rebuild',
    send: 'Send',
    deploy: 'Deploy to',
  };
  const headings = ['Accept the plan', 'Skip the first plan', 'Skip all transfer plans'];
  const host = $('regroup');
  host.innerHTML =
    h('Follow the first change of commander') +
    '<p>Each start uses the same army and opponent three times. Compare the original plan with the highest-ranked alternative without a direct transfer. See whether changing that first decision helped, hurt or left the result unchanged.</p>' +
    '<div class="chooser"><label>Battle<select id="moveBoard"></select></label><label>Command team<select id="moveMode"></select></label><label>Accept vs skip first<select id="moveFilter"></select></label><label>Start and side<select id="moveStart"></select></label></div>' +
    '<p class="fine" id="moveCount"></p><div id="moveStory" aria-live="polite"></div>' +
    line(
      'Each intervention substitutes a whole plan. Other formations can receive different orders too. These comparisons measure the whole plan and its follow-up.',
    );
  choose(
    'moveBoard',
    ['v3_district', 'peer'].map((k) => [k, boardLabels[k]]),
  );
  choose('moveMode', [
    ['selected', 'Neural v2'],
    ['rules', 'Rules hierarchy'],
  ]);
  choose('moveFilter', filters);
  const name = (key) => src[key.run[1]][key.run[3]];
  const tick = (t) => '<b>' + stamp(t) + '</b> <span class="faceTick">tick ' + t + '</span>';
  const showTransfer = () => {
    const selected = groups.find((x) => String(x.row) === $('moveStart').value);
    if (!selected) {
      fill('moveStory', '<p>No starts match. Choose another result to compare.</p>');
      return;
    }
    const { run, proposal, games, scores, verdict } = selected;
    const zones = posts[run[1]];
    const plan = (p) => {
      const [action, destination] = p.split('/');
      return (
        safe(actions[action] ?? action) + (Number(destination) >= 0 ? ' ' + safe(zones[destination]) : '')
      );
    };
    const grade = (r, i) => {
      const sc = scores[i],
        who = r[3];
      const title = matchResult(r) + (sc ? ' ' + sc[who] + '–' + sc[1 - who] : ' at ' + stamp(r[5]));
      const transfers = r[17].length;
      const marker = transfers
        ? (i ? 'First change at ' : 'Changed at ') + stamp(r[17][0].tick)
        : 'No change of commander';
      return (
        '<article class="armCard"><div class="eyebrow">' +
        headings[i] +
        '</div><strong class="' +
        matchResult(r) +
        '">' +
        title +
        '</strong><span>' +
        num(r[9]) +
        ' orders · ' +
        transfers +
        ' transfer' +
        (transfers === 1 ? '' : 's') +
        '</span><span>' +
        marker +
        '</span><button type="button" data-view="' +
        i +
        '">Inspect game ↓</button></article>'
      );
    };
    const moveName = (m) => {
      const number = m.id.split('_').at(-1);
      return name(selected) + ' ' + safe(number);
    };
    let note = '<b>' + safe(name(selected)) + ' · ' + tags[verdict] + '</b><br>';
    if (proposal) {
      note +=
        'At ' +
        tick(proposal.tick) +
        ' the General chose <b>' +
        plan(proposal.chosen) +
        '</b>. The best alternative without a direct transfer was <b>' +
        plan(proposal.alternative) +
        '</b>, ranked ' +
        proposal.rank +
        '.';
    } else {
      note +=
        'The General never proposed a direct transfer. All three games reached the identical final state.';
    }
    if (selected.replay && run[2] === 32000003) {
      note +=
        ' Lumen 5 fired three shots in the next 20 seconds. With the other plan it remained at Square D and fired none. Three more formations changed commander later in the winning game.';
    } else if (selected.replay && run[2] === 32000022) {
      note +=
        ' When the first plan was skipped, Lumen 11 still changed commander five seconds later. Both copies were about 223 m from Square D at 20 seconds. Compare the following decisions as well as the scores.';
    }
    const stops = {
      finished: 'battle ended',
      reassigned: 'new commander',
      unavailable: 'became unavailable',
      'left-post': 'left the post',
      'left-command': 'left the command',
    };
    const journeys = proposal
      ? run[17]
          .filter((m) => m.tick === proposal.tick)
          .map((m) => {
            const events = [
              ['Received', m.tick],
              ['Moved 1 m', m.moved],
              [m.startInside ? 'Already inside' : 'Entered', m.startInside ? m.tick : m.entry],
              ['Stayed 1 s', m.arrived],
              ['New order', m.revision],
              [stops[m.stop] ?? m.stop, m.end],
            ]
              .filter(([, ts]) => ts != null)
              .sort((a, b) => a[1] - b[1]);
            const result = m.arrived
              ? 'Enough troops stayed inside for a full second.'
              : m.entry || m.startInside
                ? 'Present without reaching the one-second threshold.'
                : 'No entry before this assignment ended.';
            const line =
              '<ol class="journey">' +
              events.map(([key, t]) => '<li>' + tick(t) + '<span>' + safe(key) + '</span></li>').join('') +
              '</ol>';
            return (
              '<div class="journeyCase"><h4>' +
              moveName(m) +
              ' · ' +
              safe(zones[m.from]) +
              ' → ' +
              safe(zones[m.to]) +
              ' · ' +
              safe(methods[m.assignment] ?? m.assignment) +
              '</h4>' +
              line +
              '<p class="fine">' +
              result +
              ' The formation center started ' +
              fmt(m.startDistance) +
              ' m from the objective center and came as close as ' +
              fmt(m.bestDistance) +
              ' m. ' +
              (m.startInside
                ? m.startInside + ' already inside at the handoff.'
                : 'Nobody inside at the handoff.') +
              '</p></div>'
            );
          })
          .join('')
      : '';
    const proof = proposal
      ? expandable(
          'Verify the common decision',
          '<p>All three records match before the first change. The General evaluated the same options in each copy. The replacement changed the plan sent down the chain.</p><p class="finger">Prior state <code>' +
            safe(proposal.before) +
            '</code> · Input <code>' +
            safe(proposal.input) +
            '</code> · Scores and next memory <code>' +
            safe(proposal.transition) +
            '</code></p>',
        )
      : '';
    fill(
      'moveStory',
      '<p id="movePlan">' +
        note +
        '</p><div class="armCards">' +
        games.map(grade).join('') +
        '</div>' +
        journeys +
        proof,
    );
    // These recorded District decisions let the three games share
    // the exact comparison tick. Use the original receiving square for all.
    if (selected.replay && proposal) {
      const batch = run[17].filter((m) => m.tick === proposal.tick);
      const switcher = document.createElement('label');
      switcher.className = 'whoShift';
      switcher.innerHTML = 'Track a reassigned formation<select id="moveUnit"></select>';
      const box = document.createElement('div');
      box.className = 'memberBox';
      $('moveStory').insertBefore(switcher, $('moveStory').querySelector('details'));
      $('moveStory').insertBefore(box, $('moveStory').querySelector('details'));
      choose(
        'moveUnit',
        batch.map((m) => [m.id, moveName(m) + ' · ' + zones[m.from] + ' → ' + zones[m.to]]),
      );
      $('moveUnit').disabled = batch.length < 2;
      let lastTick = proposal.tick + 400;
      function chooseTrack() {
        const move = batch.find((m) => m.id === $('moveUnit').value);
        const arms = selected.replay.map((v) => ({ ...v, samples: v.tracks[move.id] })),
          focus = moveName(move);
        const stop = Math.min(...arms.map((x) => x.tick));
        const rows = arms[0].samples
          .filter((s) => s.tick >= proposal.tick && s.tick <= stop)
          .map((s) => s.tick);
        const pickAt = (t) =>
          Math.max(
            0,
            rows.findLastIndex((n) => n <= t),
          );
        const members = (a, slot) => {
          const command = a.change.commanders[slot];
          return (
            command.members
              .map(
                (k) =>
                  '<span class="token' +
                  (k === move.id ? ' recipient' : '') +
                  '">' +
                  safe(k.split('_').at(-1)) +
                  '</span>',
              )
              .join('') || 'Empty'
          );
        };
        const roster = arms.map((a, i) => {
          const given = a.change.accepted.find((x) => x.id === move.id);
          const method = given
            ? safe(methods[given.method] ?? given.method ?? given.task)
            : 'Previous order kept';
          return [headings[i], members(a, move.from), members(a, move.to), method];
        });
        box.innerHTML =
          '<h4>Who commanded ' +
          focus +
          '?</h4>' +
          '<p>At ' +
          stamp(proposal.tick) +
          ' the highlighted formation could stay with ' +
          zones[move.from] +
          ' or move to ' +
          zones[move.to] +
          '. The rosters below show who belonged to each commander immediately after the choice.</p>' +
          tbl(
            ['Plan', zones[move.from], zones[move.to], focus + ' order'],
            roster,
            'Command rosters at the decision',
            'stack rosters',
          ) +
          '<div class="frameBar"><button type="button" id="moveBack">On receipt</button><button type="button" id="moveAhead">20 s later</button>' +
          (move.arrived != null && move.arrived <= stop
            ? '<button type="button" id="moveAt">When help arrived</button>'
            : '') +
          '<output for="moveTime" id="moveClock"></output></div><input type="range" id="moveTime" min="0" max="' +
          (rows.length - 1) +
          '" aria-label="Time after the transfer decision" step="1"><div id="memberProgress"></div>' +
          line(
            'The distance is from the formation center to ' +
              zones[move.to] +
              ' in all three games. A dash means the formation had a different post, so its local count cannot show who was inside this square. Shots and kills count from the decision. Samples run once a second through the shortest game, with an extra reading at arrival. Each commander can revise orders after the first choice.',
          );
        function snapshot(index) {
          const at = rows[index];
          lastTick = at;
          $('moveTime').value = String(index);
          set('moveClock', stamp(at) + ' · tick ' + at);
          const readings = arms.map((a, i) => {
            const s = a.samples.find((q) => q.tick === at),
              origin = a.samples[0];
            const role = s.routing ? 'Routing' : s.alive === 0 ? 'Lost' : (zones[s.slot] ?? 'Unavailable');
            return [
              headings[i],
              role,
              fmt(s.distance) + ' m',
              s.insideTarget ?? '—',
              s.alive,
              s.fired - origin.fired,
              s.kills - origin.kills,
            ];
          });
          fill(
            'memberProgress',
            tbl(
              [focus, 'Commander', 'Distance', 'Inside', 'Alive', 'Shots', 'Kills'],
              readings,
              'Same formation after each decision',
              'stack',
            ),
          );
        }
        $('moveTime').oninput = () => snapshot(+$('moveTime').value);
        $('moveBack').onclick = () => snapshot(0);
        $('moveAhead').disabled = stop < proposal.tick + 400;
        $('moveAhead').onclick = () => snapshot(pickAt(proposal.tick + 400));
        if ($('moveAt')) $('moveAt').onclick = () => snapshot(pickAt(move.arrived));
        snapshot(pickAt(lastTick));
      }
      $('moveUnit').onchange = chooseTrack;
      chooseTrack();
    }
    $('moveStory')
      .querySelectorAll('[data-view]')
      .forEach((btn) => {
        btn.onclick = () => {
          const r = games[+btn.dataset.view];
          resetLog(r[0], r[1]);
          $('seat').value = String(r[3]);
          $('find').value = String(r[2]);
          filterLog();
          $('games').scrollIntoView({ block: 'start' });
        };
      });
  };
  function updateTransfer() {
    const subset = groups
      .filter((x) => x.run[1] === $('moveBoard').value && x.mode === $('moveMode').value)
      .sort((a, b) => a.run[2] - b.run[2] || a.run[3] - b.run[3]);
    const count = (k) => subset.filter((x) => x.verdict === k).length;
    const filter = $('moveFilter').value;
    const picks = subset.filter((x) => filter === 'any' || x.verdict === filter);
    const old = $('moveStart').selectedOptions[0]?.textContent;
    choose(
      'moveStart',
      picks.map((x) => [x.row, x.run[2] + ' · ' + name(x)]),
    );
    $('moveStart').disabled = !picks.length;
    const previous = [...$('moveStart').options].find((o) => o.textContent === old);
    if (previous) $('moveStart').value = previous.value;
    set(
      'moveCount',
      picks.length +
        ' of ' +
        subset.length +
        ' starts · Accepting helped in ' +
        count('gain') +
        ', hurt in ' +
        count('loss') +
        ' and gave the same result in ' +
        count('same') +
        '. No proposal in ' +
        count('none') +
        '.',
    );
    showTransfer();
  }
  for (const id of ['moveBoard', 'moveMode', 'moveFilter']) $(id).onchange = updateTransfer;
  const quick = document.createElement('div');
  quick.className = 'frameBar';
  quick.setAttribute('role', 'group');
  quick.setAttribute('aria-label', 'Follow a recorded transfer');
  const narrative = document.createElement('p');
  narrative.className = 'fine';
  narrative.textContent =
    'The first example follows two units sent together. The others show the first win and first loss reversed by skipping the initial transfer plan. In both reversals the unit never reached the new square.';
  const records = groups.filter(
    (g) => g.mode === 'selected' && g.run[1] === 'v3_district' && g.replay && g.proposal,
  );
  for (const [name, title] of [
    ['same', 'Two units move'],
    ['gain', 'Win with the plan'],
    ['loss', 'Loss with the plan'],
  ]) {
    const record = records.find((r) => r.verdict === name);
    if (!record) continue;
    const button = document.createElement('button');
    button.type = 'button';
    button.id = 'show-' + name;
    button.textContent = title;
    button.onclick = () => {
      $('moveBoard').value = 'v3_district';
      $('moveMode').value = 'selected';
      $('moveFilter').value = 'any';
      updateTransfer();
      $('moveStart').value = String(record.row);
      showTransfer();
    };
    quick.append(button);
  }
  if (quick.childElementCount === 3) host.querySelector('.chooser').before(quick, narrative);
  $('moveStart').onchange = showTransfer;
  updateTransfer();
}
