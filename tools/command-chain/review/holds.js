function correctedFields() {
  const { original, corrected, riders } = report.listings;
  const starts = corrected.links;
  const rows = ['mixed', 'challenge', 'peer'].flatMap((key) => {
    const setup =
      key === 'mixed'
        ? ['3,000 visitors', '2,000 guards']
        : key === 'challenge'
          ? ['250 riders', '40 defenders']
          : ['40 attackers', '40 defenders'];
    return corrected.totals[key].map((s, i) => {
      const link = starts.find((a) => a.board === key && a.seat === i);
      return [
        '<a target="_blank" rel="noopener" href="https://battlelab-v3-playtest.edvaisman.chatgpt.site/matchups.html' +
          safe(link.suffix) +
          '">' +
          (key === 'mixed' ? 'Ridge' : key === 'challenge' ? 'Relay' : 'Equal Relay') +
          ' · ' +
          (i ? 'Defend' : 'Attack') +
          ' <svg aria-hidden="true" width="11" height="11" viewBox="0 0 12 12"><path d="M2 10L10 2M3 2H10V9" fill="none" stroke="currentColor" stroke-width="1.45"/></svg></a>',
        wdl(s),
        setup[i],
        setup[1 - i],
        num(s.orders),
        num(s.replies),
      ];
    });
  });
  const reversal = original.find((r) => r.id === 'peer' && r.seat === 1);
  const seen = corrected.matches.find((r) => r.board === 'peer' && r.seat === 1 && r.seed === reversal.seed);
  const duration = (a) => fmt(a.tick / 20, 2) + ' s';
  return (
    '<div id="corrected" class="panel"><div class="eyebrow">Versioned replay check · Matchup build</div>' +
    h('What changed when we reversed the army lists?') +
    '<p>Reversing the order of the two armies in the setup file should leave the fighting unchanged. In the older Ridge and Relay scenarios it changed the random starting positions. In the equal Relay on seed ' +
    reversal.seed +
    ', the trained defenders won in ' +
    duration(reversal.result[0]) +
    ' but lost in ' +
    duration(reversal.result[1]) +
    ' after that change alone.</p>' +
    '<p>The current field rules assign those random draws in a stable order. The same defenders won in ' +
    duration(seen.result[0]) +
    ' under both listings. All ' +
    corrected.games +
    ' corrected starts matched on the observed orders, movement, condition and outcome. Each start counts once here. The results stay separate from the old benchmark.</p>' +
    tbl(
      ['Play the first start', 'W–D–L', 'Trained side', 'Fair side', 'Orders', 'Fair orders'],
      rows,
      'Corrected starts with both army listings',
      'stack launches',
    ) +
    line(
      'Use a battle name to play the first seed from that side. Press Start on the map. The 5,000-person Ridge is an asymmetric assault, separate from the 3,000-person Contested Ridge used in the five-profile league.',
    ) +
    '<p>The 250 riders won all 40 attacks under Fair without changing their initial orders. The General found no new work on ' +
    riders.noWork +
    ' reviews and no eligible change on ' +
    riders.noChange +
    '. The first riders entered after ' +
    riders.entry.map((t) => fmt(t / 20, 2)).join('–') +
    ' seconds. At peak occupancy, ' +
    riders.peak.join('–') +
    ' riders were inside together. The trained defenders issued ' +
    num(corrected.totals.challenge[1].orders) +
    ' orders across those 40 games.</p>' +
    '<p>In the equal Relay the defenders won ' +
    num(corrected.totals.peer[0].losses + corrected.totals.peer[1].wins) +
    ' of 80 games across both assignments. These results depend heavily on which side the trained team controls.</p>' +
    expandable(
      'What was checked?',
      '<p>The first declared seed ran from both seats of each of 11 comparisons in the older trial. We exchanged whole army lists, keeping the order of formations within each army. Six of 22 checks differed at deployment. The other 16 matched, including Market District with shared and independent openings.</p>' +
        '<p>For each affected field we replayed every original starting position for the trained team against Fair on <a href="https://github.com/edvaisman/BattleLab/pull/141">the current matchup rules</a>. The two file orders were compared per formation, including positions and velocities, health, ammunition, energy, orders and objective progress. Both games had to finish with the same winner and tick. A whole-world fingerprint includes array indices and can differ across listings.</p>' +
        '<p>This repeat also uses updated field tactics. It does not measure the separate effect of the starting positions. The other three combinations of trained and scripted roles remain unqualified on these hold missions.</p>',
    ) +
    '</div>'
  );
}
