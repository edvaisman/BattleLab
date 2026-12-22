"""Build the first complete 80 starts without changing the larger study's gates."""
import argparse
from pathlib import Path

import archer_controls as controls
import archer_report as report
import archer_release as release


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("destination", type=Path)
    output = parser.parse_args().destination
    p = report.PROOF
    games = report.lines(p / "evening.jsonl")
    extra = report.lines(p / "evening-variants.jsonl")
    assert [g["i"] for g in games] == list(range(80))
    assert [g["i"] for g in extra] == list(range(20))
    refs = report.lines(p / "subsets.jsonl")
    order = report.read_json(p / "order.json")
    report.validate(games, refs, order, starts=80)
    report.check_exchange(refs, report.lines(p / "exchange.jsonl"))
    trail = report.verify_positions(p / "positions.json", order)
    depth = report.load_depth(order, trail)
    assert depth
    for g in extra:
        report.check_variant(games[g["i"]], g)
    controls.check_episodes(report.lines(p / "episodes.jsonl"), report.index(extra))
    summary = report.report(games)
    assert summary["winner_changed"] == 8 and summary["equal_time"]["alive"] == 7479
    assert summary["at_limit"] == [4, 11] and summary["rule_wdl"] == [80, 0, 80]
    output.mkdir(parents=True, exist_ok=True)
    first = report.variant_report(extra)
    comparison = release.comparison(extra)
    print(report.dump(comparison["totals"]))
    report.make_html(games, refs, order, trail, output / "archers.html",
                     variants={"examples": first, "all": first}, depth=depth, release=comparison)
    report.table(games, output / "archers.csv")
    report.variant_table(extra, output / "archer-variants.csv")
    print(report.dump(summary))


if __name__ == "__main__":
    main()
