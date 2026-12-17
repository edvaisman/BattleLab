"""Reconcile recorded command changes with membership and execution.

Inspect only the declared league and transfer traces. A change of commander
between two reviews need not be an active transfer. An army can temporarily
withdraw a formation to reserve and assign it to a new commander.
"""
import argparse
import json
from collections import Counter
from pathlib import Path

from qualify import arrivals, load, order_map, save, scenario_paths, styles


def membership(trace):
    previous = [{}, {}]
    result = Counter()
    changes = []
    armies = [{f["i"] for f in trace["formations"] if f["side"] == side} for side in range(2)]
    original = {f["i"] for f in trace["formations"] if f["held"]}
    deployed = set()
    for row in trace["reviews"]:
        side, tick = row["side"], row["tick"]
        prior = previous[side]
        teams = [(i, c["slot"]) for c in row["commanders"] for i in c["members"]]
        owners = dict(teams)
        assert len(owners) == len(teams), "two owners"
        roster = [*owners, *row["reserves"], *row["unavailable"]]
        assert len(roster) == len(set(roster)) and set(roster) == armies[side], "bad roster"
        states = {u["i"]: u for u in row["units"]}
        assert set(states) == armies[side] and len(states) == len(row["units"])
        assert all(states[i]["side"] == side for i in states)
        assert all(not states[i]["locked"] for i in owners), "locked member"
        assert all(not states[i]["held"] for i in owners), "undeployed member"
        assert len({c["slot"] for c in row["commanders"]}) == len(row["commanders"])
        moves = {m["unit"]: m for m in row["transfers"]}
        assert len(moves) == len(row["transfers"]), "two transfers"
        issued = {o["i"]: o["slot"] for o in row["orders"]}
        assert len(issued) == len(row["orders"])
        assert all(owners.get(i) == slot for i, slot in issued.items())
        for i in owners.keys() & prior.keys():
            if prior[i] != owners[i]:
                assert i in moves, "unrecorded reassignment"
                result["reassigned"] += 1
        for i, m in moves.items():
            assert issued.get(i) == m["to"] == owners[i]
            if m["from"] >= 0:
                assert prior.get(i) == m["from"] != m["to"] and "reserveSince" not in m
                result["active"] += 1
                continue
            assert m["from"] == -1
            if "reserveSince" not in m:
                assert i not in prior and i in original and i not in deployed, "phantom opening reserve"
                deployed.add(i)
                result["openingReserves"] += 1
                continue
            assert 0 < m["reserveSince"] <= tick
            result["fromRecovery"] += 1
            if i in prior and prior[i] != owners[i]:
                assert tick - 100 <= m["reserveSince"]
                changes.append(dict(side=side, tick=tick, prior=prior[i], **m))
        previous[side] = owners
    assert result["reassigned"] == result["active"] + len(changes)
    assert result["reassigned"] == trace["summary"]["counts"]["transferred"]
    return result, changes


def recovered(trace, unit):
    # The movement counter gives the exact start/end. The status snapshots
    # are sampled at command times. Count losses between the samples only.
    end = unit["retreatEnd"]
    start = end - unit["retreat"] + 1
    steps, messages = [], set()
    for r in trace["reviews"]:
        if r["side"] != unit["side"] or not start <= r["tick"] <= end:
            continue
        state = next(u for u in r["units"] if u["i"] == unit["i"])
        steps.append(dict(tick=r["tick"], **{k: state[k] for k in (
            "x", "z", "people", "intent", "kills", "fired", "energy", "stress", "inside")}))
        for m in (r.get("input") or {}).get("messages", []):
            if m["source"] == unit["i"]:
                messages.add((m["observed"], m["arrives"], m["cause"]))
    after = next((r for r in trace["reviews"] if r["tick"] > end and r["side"] == unit["side"]), None)
    later = next(u for u in after["units"] if u["i"] == unit["i"]) if after else unit["last"]
    return dict(formation=unit["id"], ticks=unit["retreat"], start=start, end=end,
                samples=steps, messages=sorted(messages), nextIntent=later["intent"],
                nextPopulation=later["people"], finalKills=unit["last"]["kills"])


def analyze(root, stage):
    counters, examples, transitions = {}, {}, Counter()
    through_reserve, wing, inert, slow = [], [], [], []
    outcomes = {"active": Counter(), "reserve": Counter()}
    for path in scenario_paths(root, stage):
        t = load(path)
        game = path.name.removesuffix(".json.gz")
        key = t["summary"]["id"]
        counts, changes = membership(t)
        transitions.update(counts)
        through_reserve.extend(dict(game=game, **m) for m in changes)
        moves = list(arrivals(t, game))
        assert len(moves) == sum(counts[k] for k in ("active", "openingReserves", "fromRecovery"))
        for row in moves:
            summary = outcomes["active" if row["source"] >= 0 else "reserve"]
            summary[row["result"]] += 1
            if row["result"] == "missed":
                summary["engagedDuringMiss"] += int(bool(row["engaged"]))
                summary["nextTimelyArrival"] += int(row["next_in_window"])
                summary["sameCommanderNextEntry"] += int(row["same_command"] and bool(row["next_entry"]))
                summary["nextOrder"] += int(bool(row["revised"]))
        labels = styles(t["summary"]) if stage == "league" else (key, key)
        orders = order_map(t)
        reviews = {(r["tick"], r["side"]): r for r in t["reviews"]}
        for f in t["formations"]:
            label = labels[f["side"]]
            per = counters.setdefault(label, Counter())
            per["formations"] += 1
            per["noAction"] += int(f["firstAction"] is None)
            per["idlePeak"] = max(per["idlePeak"], f["idle"])
            per["longWithdrawal"] += int(f["retreat"] >= 800)
            per["withdrawalAtEnd"] += int(f["retreat"] >= 800 and f["retreatEnd"] == t["summary"]["tick"])
            if f["idle"] >= 200:
                slow.append(dict(game=game, unit=f["id"], idle=f["idle"], end=f["idleEnd"],
                                 action=f["firstAction"], entry=f["firstEntry"]))
            if f["retreat"] > examples.get(label, {}).get("ticks", 0):
                examples[label] = dict(game=game, **recovered(t, f))
        for e in t["effects"]:
            i, side, tick = e["i"], e["side"], e["tick"]
            role = orders[tick, i]
            info = reviews[tick, side]
            per = counters[labels[side]]
            flat = not e["inside"] and not e.get("entry") and not e.get("engaged")
            if role["task"] == "wing":
                per["wing"] += 1
                if flat:
                    per["wingNoContact"] += 1
            weak = not e["inside"] and not e.get("moved") and not e.get("engaged")
            if weak or (flat and role["task"] == "wing"):
                public = (info.get("input") or {}).get("public") or {}
                case = dict(game=game, tick=tick, unit=t["formations"][i]["id"],
                            plan=info["plan"], order=role["reason"], public=public, end=e["end"],
                            stop=e["stop"], metres=round(e["delta"], 2), initialStock=e["stock"])
                if weak:
                    inert.append(case)
                if flat and role["task"] == "wing":
                    wing.append(case)
    return dict(field=json.loads((root / "field.json").read_bytes())["field"], stage=stage,
                groups=counters, membership=transitions, viaReserve=through_reserve, moves=outcomes,
                longest=examples, wingNoContact=wing, belowOneMetre=inert, quiet=slow)


def transfer_reports(root):
    """Keep headquarters' sight, separate dispatches and ensuing orders distinct.

    The noSight rescore withholds reported presence as well as the sighting.
    No enemy group ID (including the offline flag) enters a choice.
    """
    games = []
    for path in scenario_paths(root, "transfer"):
        trace = load(path)
        effects = {(e["tick"], e["i"]): e for e in trace["effects"]}
        details = []
        for row in trace["reviews"]:
            seen = row.get("input") or {}
            if not seen.get("contact"):
                continue
            c, tick, side = seen["contact"], row["tick"], row["side"]
            assert c["role"] == "unknown"
            assert c["observed"] <= c["received"] <= tick < c["observed"] + 120
            assert trace["formations"][c["source"]]["side"] == side
            assert seen["choice"][:2] == [row["plan"], row["focus"]]
            sight = {k: v for k, v in c.items() if k != "flag"}
            follow = []
            for order in row["orders"]:
                i = order["i"]
                e = effects[tick, i]
                assert e["side"] == side
                follow.append(dict(group=trace["formations"][i]["id"], commander=order["slot"],
                                   method=order.get("method"), task=order["task"],
                                   end=e["end"], stop=e["stop"], displacement=round(e["delta"], 2),
                                   present=e["inside"], entry=e.get("entry"), combat=e.get("engaged"),
                                   fired=e["fired"], kills=e["gains"]))
            details.append(dict(side=side, tick=tick, sight=sight, dispatchCount=len(seen["messages"]),
                                chosen=seen["choice"], withoutSight=seen["noSight"],
                                withoutReports=seen["noReports"], actualOrders=follow))
        games.append(dict(game=path.name.removesuffix(".json.gz"), details=details,
                          changedSight=sum(d["chosen"] != d["withoutSight"] for d in details),
                          changedReports=sum(d["chosen"] != d["withoutReports"] for d in details)))
    return games


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("root", type=Path)
    root = p.parse_args().root
    checks = {name: analyze(root, name) for name in ("league", "transfer")}
    save(root / "results/transfer-reports.json", transfer_reports(root))
    save(root / "results/followthrough.json", checks)
    for phase, block in checks.items():
        print(phase, dict(block["membership"]), len(block["wingNoContact"]), len(block["belowOneMetre"]))
