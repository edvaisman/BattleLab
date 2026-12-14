#!/usr/bin/env python3
"""Plot measured behavior counts; does not run or change the simulation."""
from pathlib import Path
import json
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt

ROOT = Path(__file__).resolve().parent.parent
data = json.loads((ROOT / "results/behavior/index.json").read_text())["cases"]
groups = [
    ("base-horse-archer", "Base horse archer", "hcav"),
    ("mongol-horse-archer", "Mongol horse archer: stock", "mg_harcher"),
    ("mongol-horse-archer-flag-only", "Mongol: skirm flag only", "mg_harcher"),
    ("mongol-horse-archer-patched", "Mongol: flag + range", "mg_harcher"),
    ("mongol-light-horse-archer", "Light horse archer: stock", "mg_lightcav"),
    ("mongol-light-horse-archer-patched", "Light: flag + range", "mg_lightcav"),
    ("heavy-cavalry", "Heavy cataphract", "cata"),
]
plt.rcParams.update({"font.family": "DejaVu Sans", "font.size": 10})
fig, axes = plt.subplots(1, 2, figsize=(12, 5.2), gridspec_kw={"width_ratios": [1.7, 1]})
colors = {7: "#167d9a", 19: "#e08027", 41: "#7958a4"}
for y, (name, label, unit) in enumerate(groups):
    for offset, seed in zip([-0.16, 0, 0.16], [7, 19, 41]):
        row = next(c for c in data if c["name"] == name and c["seed"] == seed)
        for ax, key in zip(axes, ["shotCounts", "meleeCalls"]):
            value = row[key].get("0:" + unit, 0)
            ax.scatter(value, y + offset, color=colors[seed], s=42,
                       label=f"Seed {seed}" if y == 0 else None, zorder=3)
    axes[0].axhline(y, color="#e7e9eb", lw=0.7, zorder=0)
    axes[1].axhline(y, color="#e7e9eb", lw=0.7, zorder=0)
for ax in axes:
    ax.set_ylim(len(groups) - 0.5, -0.5)
    ax.spines[["top", "right", "left"]].set_visible(False)
    ax.tick_params(axis="y", length=0)
    ax.set_xlim(left=-5)
axes[0].set_yticks(range(len(groups)), [g[1] for g in groups])
axes[1].set_yticks(range(len(groups)), [""] * len(groups))
axes[0].set_xlabel("Actual arrow launches by mounted subjects")
axes[1].set_xlabel("Melee resolution calls\nby mounted subjects")
handles, labels = axes[0].get_legend_handles_labels()
fig.legend(handles, labels, loc="upper right", bbox_to_anchor=(.98, .91), ncol=3, frameon=False)
fig.suptitle("Legiomachia: advertised role versus executed behavior", fontsize=15, weight="bold", x=.02, ha="left")
fig.text(.02, .895, "Eight riders versus 32 sword infantry • 90 simulated seconds • Three fixed seeds", fontsize=10)
fig.text(.02, .025, "Experimental flag + range overrides exist only in the harness. Counts measure executed actions, not historical accuracy or battle balance.\nPinned source b03eb764; fixed 1/60 s Node simulation; army-level AI disabled in these isolated arenas.", fontsize=8, color="#48525a")
fig.tight_layout(rect=[0, .1, 1, .88])
(ROOT / "figures").mkdir(exist_ok=True)
fig.savefig(ROOT / "figures/behavior-comparison.png", dpi=180, facecolor="white")
fig.savefig(ROOT / "figures/behavior-comparison.svg", facecolor="white")
