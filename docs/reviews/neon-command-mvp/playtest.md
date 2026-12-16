# Command and behavior MVP playtest

[Integrated engine checkpoint](../../plans/v3-behavior-priorities.md) · [Issue #25](https://github.com/edvaisman/BattleLab/issues/25)

**Status — awaiting implementation and playtest.** Use the existing command-v1 world, Worker and replay. Start with one mixed Ridge run. Pick a group, follow its first assignment through a setback, then follow the responding group until its new assignment visibly changes play. Reuse each working layer. Implement the smallest missing behavior needed to complete the chain.

## Follow one decision through the game

For every row, record the source module, tick, group or member ID and observed state change from that same replay. Mark missing links explicitly.

| Layer | What the player should be able to verify | Replay evidence |
| --- | --- | --- |
| Perception and reports | A local observation reaches the responsible controller. Record when it happened and when it became available. | Pending |
| Command | The commander divides an objective among groups, keeps a reserve and issues distinct assignments that reach their recipients. | Pending |
| Group behavior | A group uses its assignment, doctrine, local knowledge and condition to choose and persist with a tactic. Show what causes it to change. | Pending |
| Formation and movement | The group translates the choice into positions. Members move, hold or regroup under actual space and cohesion constraints. | Pending |
| Individual behavior | Follow one member responding to a local event while carrying out the order. Identify the requested action and any constraint that blocks it. | Pending |
| Shared rules | Show a legal action changing game state through capability, protection, fatigue or resource use. The same rules apply to both sides. | Pending |
| Feedback and replanning | A reported setback causes a revised assignment. Follow delivery, execution and its measurable effect on the objective or another group. | Pending |

## Review before optimization

- [ ] Supply a playable browser build or local launch steps, exact commit, rules revision, scenario, seed and replay commands. Repeating the same setup reproduces the trace and digest.
- [ ] In the mixed encounter, point to visible consequences of shield response, mounted harassment and committed movement followed by recovery. Include an equipment-only change and a separate doctrine-only change. Record what changed and what stayed the same.
- [ ] Run fixed-40 and its peer control through the same interfaces. Document resource and support assumptions. Keep scenario names out of decision logic.
- [ ] Add deterministic regression tests for the new behavior. Record typecheck, tests, build results and remaining failures. A change of intent alone does not demonstrate execution.
- [ ] Review the whole loop before tuning individual behaviors, performance, scale or outcomes. Record any movement change required to unblock the demonstration.

## Interpreting results

Use identical forces and deployments mirrored on level, featureless ground with identical objectives, no designated attacker or defender, paired seeds and swapped sides for balance checks. Report persistent side preference separately from variation between runs.

Sieges should strongly favor defenders. Attackers should generally need overwhelming superiority to stand a chance. Preserve that asymmetry without hard-coding a winner. A defender win, attacker losses or a failed entry alone do not indicate a defect. Track directional artifacts separately under [#31](https://github.com/edvaisman/BattleLab/issues/31).
