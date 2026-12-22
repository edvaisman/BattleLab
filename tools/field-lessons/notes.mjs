export const battles = {
  ridge: {
    label: 'Contested Ridge',
    foe: 'Daring',
    alt: 'near',
    who: 10,
    prompt: 'Protect the left. Should the spears advance under archer cover or brace on the near edge?',
  },
  return: {
    label: 'Contested Ridge',
    foe: 'Daring',
    alt: 'near',
    who: 12,
    prompt:
      'Same hill, opposite wing. This commander orders only the mounted groups. Try adding the spears now instead of waiting five seconds.',
  },
  valley: {
    label: 'Wooded Valley',
    foe: 'Balanced',
    alt: 'combine',
    who: 12,
    prompt:
      'The right wing faces an army led by Balanced. The mounted groups get the same orders either way. See what changes if the spears join them now.',
  },
  market: {
    label: 'North Market',
    foe: 'Neural B',
    alt: 'near',
    who: 0,
    prompt:
      'Five soldiers, one order and an enemy on the point. Does linking up for a wide approach help, or should the team move straight to its post?',
  },
};
export const names = { combine: 'Combine', sweep: 'Mounted only', spread: 'Spread out', near: 'Near edge' };
export const verbs = {
  brace: 'Brace',
  anchor: 'Hold position',
  cover: 'Cover',
  screen: 'Screen',
  push: 'Push',
  sweep: 'Sweep',
  rest: 'Recover',
  paired: 'Pair up',
  secure: 'Take ground',
  reserve: 'Reserve',
  support: 'Support',
  wing: 'Turn the line',
  rally: 'Regroup',
  relieve: 'Relieve',
};
export const time = (t) => {
  const s = Math.floor(t / 20);
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
};
export const sec = (t) => Number((t / 20).toFixed(2)) + 's';
export const pts = (p) => Math.floor(p / 20);
export const seat = (s) => (s ? 'B' : 'A');
export const short = (s) => s.replace(/^(Indigo|Vermilion) /, '');
const action = (r) => (r.work.length ? r.goal.split(' · ').slice(0, 2).join(' · ') : 'No new orders');
const report = (r) =>
  r.report ? ' The ' + r.report.cause + ' report came in at ' + sec(r.report.arrives) + '.' : '';

export function moments(key, row, left, right, alt) {
  const t = row.decision.tick,
    last = Math.max(row.base.ticks, alt.ticks),
    s = row.seat,
    o = 1 - s;
  const namesMap = row.map.groups,
    ev = right.events,
    list = [];
  const entry = (tick, tab, title, copy) => list.push({ tick, tab, title, copy });
  const issued = (d, t, side) => d.reviews.find((v) => v.tick === t).orders[side];
  const near = alt.label === 'near';
  const who = short(namesMap[battles[key].who].name);
  const other = battles[key].foe;
  const original = names[row.decision.labels[row.decision.selected]];
  const chosen = names[alt.label];
  const label = seat(s);
  const pointResult = (r) => pts(r.points[s]) + '–' + pts(r.points[o]);
  const first = (k) => sec(ev[k]);
  const after = (tick, side, tab) => {
    const a = issued(left, tick, side),
      b = issued(right, tick, side);
    const sideName = side === s ? 'The neural General' : other;
    entry(
      tick,
      tab,
      sideName + ' issues different orders',
      original +
        ' led to “' +
        action(a) +
        '”. ' +
        chosen +
        ' led to “' +
        action(b) +
        '”.' +
        report(b) +
        ' Both armies have been free to react since ' +
        sec(t) +
        '.',
    );
  };
  if (key === 'ridge') {
    entry(
      t,
      'Order',
      'Where should the spears brace?',
      near
        ? 'The left outriders saw contact at 33.8s. The report reached the General at 35s. At 36s the commander gave the same archers the same covering order in both battles. Only the spears’ destination changed, by 30.72 metres.'
        : 'The left outriders saw contact at 33.8s. The report arrived at 35s. Both commanders order the spears to brace and the archers to cover them. Spreading out shifts both destinations.',
    );
    entry(
      800,
      'Contact',
      'A small head start',
      'The first change in who stood inside the circle came at ' +
        first('inside') +
        '. Control time differed at ' +
        first('points') +
        '. The scoreboard shows only whole seconds. A faster start does not settle the outcome.',
    );
    if (near) {
      entry(
        1020,
        'Reply',
        'Daring protects the centre',
        'In the alternate battle, Daring receives a sighting at 51s from 49.75s. Centre spears get a brace order and archers get a cover order. In the original, Daring keeps all current assignments.',
      );
      entry(
        1120,
        'Counter',
        'The spears swap destinations',
        'A pressure report from the left wardens reaches the neural General at 56s. The commander now sends the spears forward. In the original battle the same spears get the near-edge order instead. Look at the two crosses.',
      );
    } else {
      after(ev.follow, s, 'Follow-up');
      after(ev.opponent, o, 'Reply');
    }
    entry(
      3920,
      'Control',
      'The lead changes hands',
      'Compare the soldiers inside the circle. Points accumulate when a side holds enough of an advantage. The team that was behind can recover even while the other side keeps its earlier points.',
    );
  } else if (key === 'market') {
    entry(
      t,
      'Order',
      'Same five soldiers, different jobs',
      'Spread out sends this team around the wing with a partner. Near edge gives the team its own position to hold. Both teams are still moving to join the fight.',
    );
    entry(
      1620,
      'Wait',
      'The next review comes first',
      'Five seconds have passed. The order is different, but the soldiers have followed the same path so far. Judging the commander now would miss the effect.',
    );
    entry(
      1632,
      'Movement',
      'First different step at ' + first('motion'),
      'It takes 5.6 seconds for a soldier to move differently. Individual positions are checked every twentieth of a second. A small change can be too subtle to see on this map.',
    );
    entry(
      1695,
      'Control',
      'The points start to differ',
      'The number inside the objective first differs at 84.7s. The control clocks split a twentieth of a second later. The soldiers are now changing the battle.',
    );
    entry(
      1761,
      'Team',
      'Cover and recovery',
      'At 88.05s two of the five soldiers were still alive and recovering in the original. Three were still alive and rotating in the alternate battle. Numbers alone are a poor guide to the final result.',
    );
  } else {
    entry(
      t,
      'Order',
      'Do the spears go too?',
      original +
        ' sends the outriders to screen and the reserve wardens to hold. ' +
        chosen +
        ' also orders ' +
        who +
        ' to brace. The two mounted orders stay the same.',
    );
    entry(
      520,
      'Follow-up',
      'Five seconds later',
      'In the original battle, the spears now get an order. With the spears already committed, the alternate commander can receive different instructions. Check the last order time below.',
    );
    entry(
      800,
      'Arrival',
      'The first difference inside',
      'At ' +
        first('inside') +
        ' the number of soldiers on the objective starts to differ. At ' +
        first('points') +
        ' the control clocks split. Earlier orders can still be shaping events after a new decision.',
    );
    if (ev.opponent) after(ev.opponent, o, 'Reply');
    const tick = key === 'return' ? 4600 : 3000;
    const frame = (d) => d.frames.find((f) => f.tick === tick);
    entry(
      tick,
      'Control',
      'Check the clock',
      original +
        ' has ' +
        pts(frame(left).points[s]) +
        ' control points for ' +
        label +
        '. ' +
        chosen +
        ' has ' +
        pts(frame(right).points[s]) +
        '. Each side needs 120 points to win on control.',
    );
  }
  const da = alt.losses[s] - row.base.losses[s];
  let end =
    original +
    ' finished ' +
    pointResult(row.base) +
    ' for ' +
    label +
    '. ' +
    chosen +
    ' finished ' +
    pointResult(alt) +
    '. ';
  if (key === 'market')
    end =
      'Both battles ended when only one army remained on the field. A won the original with two present despite trailing on points. A lost the alternate. Holding the point matters only while both armies can still contest the field.';
  else if (key === 'return' && near)
    end +=
      'The near edge won on the other wing in the first example. Here it stopped 1.8 seconds of control short. The opponent, timing and position all matter.';
  else
    end +=
      'The change cost ' +
      label +
      ' ' +
      (da === 0
        ? 'the same number of soldiers'
        : Math.abs(da) +
          ' ' +
          (Math.abs(da) === 1 ? 'soldier' : 'soldiers') +
          (da > 0 ? ' more' : ' fewer')) +
      '. One example cannot tell us which commander is stronger overall.';
  entry(
    last,
    'Result',
    row.base.winner === alt.winner ? 'Same winner, different paths' : 'The winner changes',
    end,
  );
  return list.sort((a, b) => a.tick - b.tick);
}
