# What the two layers remembered

[Player example](https://github.com/edvaisman/BattleLab/blob/7190f24a250b7d375b9b001d05548c239ec2dc78/tools/field-lessons/desk/replies.md) · [Design](response-plan.md) · [158 verified endings](evidence.jsonl)

We repeated the 32 small and 32 mixed starts with a passive recorder. On the small fields this covers three endings per start. On the mixed fields, 30 offered both a transfer and an alternative and two had no such choice. Each archived ending matches the earlier game's physical and accepted-order records and identities. We separately checked casualties, people still on the field and people who withdrew. For example, across the 30 mixed transfers 24,935 people on our side became casualties and 267 withdrew. Without the transfer the corresponding counts were 24,907 and 143.

## Which inputs changed the orders?

The opposing General first changed work after the intervention on all 30 eligible starts. The player had a later order change on all 30. We took a copy of each side's information at those two reviews in each of the two games. Every original plan in the copy reproduced the actual assignments. Then we changed one source of information and planned again. A change in accepted work includes the task, formation, partner, method, post or exact destination. No edited observation went back into a live battle.

| Input removed | Different enemy replies / choices | Different later friendly orders / choices |
| --- | ---: | ---: |
| Latest sighting and every delivered dispatch | 33 / 60 | 19 / 52 |
| All dispatches, among reviews with mail | 26 / 48 | 15 / 50 |
| Latest sighting, among reviews with one | 7 / 60 | 6 / 52 |
| General's recurrent state | scripted | 1 / 52 |
| All field commanders' recurrent states | scripted | 14 / 52 |

Eight later friendly reviews had no choice and are absent from the denominators. Removing a particular dispatch changed the jobs on 19 of 93 enemy probes and 20 of 107 friendly probes. Several probes can belong to one review. The changes span 19 enemy reviews and 15 friendly ones. Removing a sighting also erases its derived information. On one enemy review the original directive ceased to be available. These are sensitivities of the whole planning process.

Each of the fourteen local memory changes switched one commander. Removing memory changed Hold near edge to Spread out eight times, Combine arms to Carry on four times and Hold near edge to Combine arms twice. Only the army-level change shifted the focus. On Ridge 19000003, Indigo against Daring in the transfer game, at 61 seconds the General protected the right with memory and the left without it.

The fourteen and one counts show **where orders depended on memory**. Their value needs a separate test. These reviews were selected because earlier orders diverged. Their results apply to these selected reviews. The [follow-up](memory-plan.md) isolates the changed orders.

Recheck the source evidence with `python3 -B tools/titan-trial/neon-field/evidence.py` from the repository root. To repeat all 64 starts, run that script with `--run /tmp/t3-evidence --workers 2`, then `--archive /tmp/t3-evidence`. The archive step rejects a change in the original records. Verify the counts with `python3 -B tools/titan-trial/neon-field/results.py --observed`.
