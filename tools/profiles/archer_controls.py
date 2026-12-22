"""Check additional cases without counting any duplicate play as a new start.

The 16 independent pairs use the first and last seeds of Gemini's 182-series.
The three formation studies are exploratory examples from the first 80, chosen
after reviewing outcomes. They intentionally include an adverse casualty case.
"""
import argparse
import json
from collections import Counter
from pathlib import Path

import archer_report as z

EXTRA = [46, 38, 69]
RIDGE = [94, 174, 254]


def signature(game):
    return game["map"], game["seed"], *game["generals"]


def check_independent(data):
    expected = set()
    for m, board in enumerate(z.MAPS):
        for offset, (a, b) in [(0, ("balanced-v1", "disciplined-v1")),
                               (7, ("daring-v1", "economical-v1"))]:
            for pair in [(a, b), (b, a)]:
                expected.add((board, 18200000 + m * 10000 + offset, *pair))
    assert len(data) == 16 and {signature(g) for g in data} == expected
    assert [g["j"] for g in data] == list(range(16))
    for g in data:
        a, b, shared = g["ordinary"], g["revised"], g["common"]
        assert shared["tick"] == min(a["tick"], b["tick"])
        z.check_arm(g, a)
        z.check_arm(g, b)
        if not g["first"]:
            assert a == b and not g["firstClaim"]
        if g["firstClaim"]:
            assert g["first"]["tick"] <= g["firstClaim"] <= shared["tick"]
        for k, end in (("base", a), ("trial", b)):
            assert all(0 <= end["alive"][j] <= shared[k]["alive"][j] <= 1500 for j in (0, 1))
            assert all(0 <= end["archers"][j] <= shared[k]["archers"][j] <= 300 for j in (0, 1))
    return {signature(g): g for g in data}


def check_masks(g, rows):
    assert len(rows) == 16 and {r["mask"] for r in rows} == set(range(16))
    assert len({r["checkpoint"] for r in rows}) == 1
    arms = {r["mask"]: r for r in rows}
    ids = arms[15]["enabled"]
    assert len(set(ids)) == 4 and [x.split("_")[0] for x in ids] == ["side0"]*2 + ["side1"]*2
    for m, row in arms.items():
        assert row["i"] == g["i"]
        assert row["enabled"] == [key for j, key in enumerate(ids) if m & (1 << j)]
        assert set(row["triggers"]).issubset(row["enabled"])
        assert all(t >= g["first"]["tick"] for t in row["triggers"].values())
        z.check_arm(g, row["end"])
        assert bool(row["atCommon"]) == (row["end"]["tick"] >= g["common"]["tick"])
    for mask, k in [(0, "ordinary"), (3, "only0"), (12, "only1"), (15, "revised")]:
        # The single-side runner retains seven endpoint fields. The two main
        # arms retain those and all the per-tick counters.
        assert {"winner", "digest", "reason", "alive", "archers", "tick", "control"} <= g[k].keys()
        assert all(arms[mask]["end"][key] == value for key, value in g[k].items()), (g["i"], mask, k)
    for mask, k in [(0, "base"), (15, "trial")]:
        assert arms[mask]["atCommon"] == g["common"][k]
    if g["i"] in EXTRA or g["i"] == 14:
        assert z.changed(g) and 2 not in (g["ordinary"]["winner"], g["revised"]["winner"])
    winner = g["revised"]["winner"]
    wins = sorted(m for m, row in arms.items() if row["end"]["winner"] == winner)
    # No monotonicity assumption. A successful subset can be undone by adding a group.
    minimal = [m for m in wins if not any(k != m and (m & k) == k for k in wins)]
    return dict(ordinary=g["ordinary"]["winner"], revised=winner, winning_masks=wins, minimal_sets=[arms[m]["enabled"] for m in minimal],
                required=[unit for unit in ids if all(unit in arms[m]["enabled"] for m in wins)],
                interaction=z.interaction(g), alive=z.delta(g), archers=z.delta(g, "archers"))


def reversal_counts(games):
    pairs = [g for g in games if z.changed(g) and 2 not in (g["ordinary"]["winner"], g["revised"]["winner"])]
    patterns = Counter(z.interaction(g) for g in pairs)
    def equal_time(g):
        revised = g["common"]["trial"]
        winner = g["revised"]["winner"]
        return (z.ahead(revised["control"]) == winner, z.ahead(revised["without"]) == winner)
    return dict(decisive_swaps=len(pairs), patterns=dict(patterns),
                revised_winner_ahead_before_extra_time=sum(equal_time(g)[0] for g in pairs),
                losing_that_lead_when_recounted=sum(equal_time(g) == (True, False) for g in pairs),
                revised_finished_later_same_earlier=z.sign(g["revised"]["tick"] - g["ordinary"]["tick"]
                                                           for g in pairs),
                ahead_when_ordinary_finished_first=sum(equal_time(g)[0] and
                                                      g["revised"]["tick"] > g["ordinary"]["tick"] for g in pairs),
                overall_survivor_gain_tie_loss=z.sign(z.delta(g) for g in pairs),
                archer_gain_with_nonarcher_loss=sum(z.delta(g, "archers") > 0 and
                                                    z.delta(g) < z.delta(g, "archers") for g in pairs))


def matched_orders(variants, games):
    """Compare three options only when the group, order, start and end match.

    Treat the third run as a whole-rule comparison. Other units can still
    respond during the window. Count every exclusion and show the older orders.
    """
    triples, omitted, ages = [], Counter(), {}
    for row in variants:
        i = row["i"]
        q, d = games[i]["order"], row["divergence"]
        if d:
            lag = d["t"] - d["issued"]
            # 100 ticks is the ordinary planning interval.
            age = "at_issue" if not lag else "within_first_review" if lag < 100 else "later_review"
            ages.setdefault(age, []).append(d)
        if not d:
            omitted["unchanged"] += 1
        elif not q:
            omitted["no_eligible_fresh_order"] += 1
        elif q["t"] != d["t"] or q["t"] != d["issued"] or q["unit"] != d["unit"]:
            omitted["different_order_or_time"] += 1
        elif len(d["changed"]) != 1:
            omitted["multiple_groups"] += 1
        elif q["last"] != d["last"]:
            omitted["different_end"] += 1
        else:
            assert (q["need"], q["initial"], q["standard"]) == (d["need"], d["initial"], d["hold"]), i
            assert q["firstTargetChange"] == d["t"]
            triples.append(dict(**d, follow=q["follow"], case=i))
    assert len(triples) + sum(omitted.values()) == len(variants)
    return dict(starts=len(variants), excluded=dict(omitted),
                same_order_window=[c["case"] for c in triples],
                comparison={mode: z.windows(triples, mode) for mode in ("hold", "follow", "press")},
                entry_vs_full_survivor_gain_tie_loss=z.sign(
                    c["press"]["last"]["alive"] - c["follow"]["last"]["alive"] for c in triples),
                entry_vs_full_margin_gain_tie_loss=z.sign(
                    c["press"]["last"]["margin"] - c["follow"]["last"]["margin"] for c in triples),
                all_changed_by_age={key: dict(count=len(group), hold=z.windows(group, "hold"),
                                              press=z.windows(group, "press")) for key, group in ages.items()})


def check_renewal(v, row):
    assert signature(v) == signature(row) and row["i"] == v["i"]
    assert v["final"]["press-entry"] == row["final"]["repeat"], ("repeated push", row["i"])
    check_window(row)


def check_window(row):
    d, ends, joint = row["first"], row["final"], row["common"]
    assert set(ends) == {"repeat", "once"}
    assert joint["tick"] == min(a["tick"] for a in ends.values())
    for name, end in ends.items():
        z.check_arm(row, end)
        at = joint[name]
        assert sum(at["control"]) <= joint["tick"]
        if joint["tick"] == end["tick"]:
            assert all(at[k] == end[k] for k in at)
        for side in (0, 1):
            assert 0 <= end["alive"][side] <= at["alive"][side] <= 1500
            assert 0 <= end["archers"][side] <= at["archers"][side] <= 300
    if not d:
        assert ends["repeat"] == ends["once"]
        return
    assert d["issued"] <= d["at"] < d["t"] <= joint["tick"]
    assert 0 <= d["last"] - d["t"] + 1 <= 400
    assert d["changed"][0] == d["unit"]
    for arm in ("repeat", "once"):
        window = d[arm]
        if window["entry"]:
            assert d["t"] <= window["entry"] <= d["last"]
        assert 0 <= window["last"]["inside"] <= window["last"]["alive"] <= d["initial"]["alive"]


def renewal_report(rows):
    active = [r["first"] for r in rows if r["first"]]
    def diff(key, metric):
        return [sum(r[key]["once"][metric]) - sum(r[key]["repeat"][metric]) for r in rows]
    def difference(a, b):
        return dict(gain_same_loss=z.sign(a), total=sum(a), archers=sum(b))
    return dict(starts=len(rows), changed=len(active),
                multiple=sum(len(d["changed"]) > 1 for d in active),
                met_at_issue=sum(d["issued"] == d["at"] for d in active),
                repeat=z.windows(active, "repeat"), once=z.windows(active, "once"),
                survivor_gain_same_loss=z.sign(d["once"]["last"]["alive"]
                                               - d["repeat"]["last"]["alive"] for d in active),
                margin_gain_same_loss=z.sign(d["once"]["last"]["margin"]
                                             - d["repeat"]["last"]["margin"] for d in active),
                changed_results=sum(r["final"]["once"]["winner"] != r["final"]["repeat"]["winner"] for r in rows),
                limits=[sum(r["final"][k]["reason"] in z.LIMIT for r in rows) for k in ("repeat", "once")],
                equal_time=difference(diff("common", "alive"), diff("common", "archers")),
                own_finish=difference(diff("final", "alive"), diff("final", "archers")))


def check_episodes(episodes, variants):
    assert [r["i"] for r in episodes] == [0, 9]
    for episode in episodes:
        i = episode["i"]
        v = variants[i]
        diag = v["divergence"]
        assert all(episode[k] == diag[k] for k in ("unit", "t", "issued"))
        assert episode["initial"]["t"] == episode["t"] - 1
        assert episode["initial"]["needed"] == diag["need"]
        assert len(episode["prefix"]) == 16
        arms = {a["id"]: a for a in episode["results"]}
        assert set(arms) == {"hold", "entry", "once"}
        for k, ref, outcome in [("hold", "hold", "hold"), ("entry", "press", "press-entry")]:
            a = arms[k]
            assert a["digest"] == v["final"][outcome]["digest"]
            assert a["peak"] == diag[ref]["peak"]
            assert a["entry"] == diag[ref]["entry"]
            assert a["trace"][-1]["alive"] == diag[ref]["last"]["alive"]
        assert arms["once"]["entry"] == arms["entry"]["entry"]
        assert arms["once"]["trace"][-1]["t"] == diag["last"]
        if i == 9:
            assert episode["history"][1]["inside"] == 109 and episode["history"][1]["needed"] == 78
            assert episode["lastInPosition"] == 7708
            assert [arms[k]["trace"][-1]["alive"] for k in ("hold", "entry", "once")] == [63, 51, 63]
            assert all(arms[k]["final"]["control"] == [1435, 1938] for k in arms)


def check_depth(data, order, positions):
    assert data["prefix"] == order["prefix"]
    assert data["need"] == 71 and data["alive"] == 113
    out = {r["id"]: r for r in data["results"]}
    checks = {r["id"]: r for r in order["results"]}
    assert set(out) == {"entry", "first-71", "first-113", *(f"review-{k}" for k in range(1, 5))}
    for name, ref in (("entry", "require-presence"), ("review-4", "one-assignment")):
        assert out[name]["digest"] == checks[ref]["digest"]
        assert out[name]["final"]["control"] == checks[ref]["final"]["control"]
    for row in out.values():
        assert row["enough"] == 6001 and row["winner"] == z.ahead(row["final"]["control"])
        assert len(row["digest"]) == 16
        for a in row["at"]:
            if a["t"] < 6320:
                assert a["issued"] == 5920 and a["alive"] == 113
    trail = data["trail"]
    assert [f["t"] for f in trail] == [f["t"] for f in positions["frames"]["one-assignment"]]
    for f in trail:
        for side in (0, 1):
            assert sum(a[3] for j, a in enumerate(f["units"])
                       if positions["ids"][j].startswith(f"side{side}_")) == f["inside"][side]
    for f in checks["require-presence"]["samples"]:
        sample = next(m for m in trail if m["t"] == f["t"])
        assert sample["units"][positions["selected"]][2:] == [f["alive"], f["inside"]]
        assert sample["score"] == f["control"] and sample["inside"] == f["zone"]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--collect", type=Path)
    args = parser.parse_args()
    if not __debug__:
        raise RuntimeError("Evidence checks require assertions")
    games = z.index(g for label in z.MAPS.values() for g in z.lines(z.PROOF / (label.lower()+".jsonl")))
    assert len(games) == 320
    root = args.collect or z.PROOF
    independent = z.lines(root/"independent.jsonl")
    check_independent(independent)
    masks = {i: z.lines(root/f"reversal-{i}.jsonl") for i in EXTRA}
    ridge = {i: z.lines(root/f"pair-{i}.jsonl") for i in RIDGE if games[i]["first"]}
    checks = {i: check_masks(games[i], rows) for i, rows in masks.items()}
    checks.update({i: check_masks(games[i], rows) for i, rows in ridge.items()})
    checks[14] = check_masks(games[14], z.lines(z.PROOF/"subsets.jsonl"))
    variants = [row for key in ("examples", "repeat")
                for row in z.lines(z.PROOF / f"variants-{key}.jsonl")]
    assert list(z.index(variants)) == list(range(80)) + list(range(240, 320))
    for row in variants:
        z.check_variant(games[row["i"]], row)
    depth = z.read_json(root/"depth.json")
    check_depth(depth, z.read_json(z.PROOF/"order.json"), z.read_json(z.PROOF/"positions.json"))
    episodes = z.lines(root/"episodes.jsonl")
    check_episodes(episodes, z.index(variants))
    if args.collect:
        source = [r for j in range(4) for r in z.lines(root/f"renewal{j}.jsonl")]
    else:
        source = z.lines(root/"renewal.jsonl")
    collected = z.index(source)
    assert set(collected) == set(z.index(variants))
    renewal = [collected[r["i"]] for r in variants]
    for v, row in zip(variants, renewal, strict=True):
        check_renewal(v, row)
    results = dict(cases={str(k): checks[k] for k in sorted(checks)},
                   windows={key: matched_orders(rows, games) for key, rows in
                            (("all", variants), ("examples", variants[:80]), ("repeat", variants[80:]))},
                   renewal={key: renewal_report(rows) for key, rows in
                            (("all", renewal), ("examples", renewal[:80]), ("repeat", renewal[80:]))},
                   all=reversal_counts(games.values()),
                   repeat=reversal_counts(g for k, g in games.items() if k >= 80))
    if args.collect:
        (z.PROOF/"depth.json").write_text(z.dump(depth)+"\n")
        for name, rows in [("independent", independent), ("episodes", episodes), ("renewal", renewal), *[(f"reversal-{i}", r) for i, r in masks.items()],
                           *[(f"pair-{i}", r) for i, r in ridge.items()]]:
            (z.PROOF/(name+".jsonl")).write_text("".join(z.dump(r)+"\n" for r in rows))
        (z.PROOF/"controls.json").write_text(json.dumps(results, indent=2)+"\n")
    assert z.read_json(z.PROOF/"controls.json") == results
    print(json.dumps(results, indent=2))


if __name__ == "__main__":
    main()
