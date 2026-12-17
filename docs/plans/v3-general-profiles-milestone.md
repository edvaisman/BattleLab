# BattleLab V3: distinct Generals and a convincing command loop

Owner handoff — 17 December 2026  
Repository: https://github.com/edvaisman/BattleLab

## 1. Build the next playable milestone

Astra and Gemini: implement a browser-playable battle in which distinct, competent General profiles command real formations, respond to one another, and expose weaknesses through a small opponent league.

The product goal remains: specify two forces, terrain, objectives and constraints; watch an understandable battle; add new scenarios largely through data and supported behaviors. Equipment, training, doctrine, morale, ammunition, movement and command must cause meaningful differences. We need recognizable armies and coherent decisions at formation scale. Joint-level simulation and AAA presentation can wait.

This is an implementation assignment for both agents. Deliver a working integrated encounter, selectable profiles, reproducible evidence and the next concrete weaknesses. Begin building after a brief check of current work; another architecture proposal or diagnostic campaign alone does not fulfill the task.

## 2. Start from the current work

Refresh [PR #119](https://github.com/edvaisman/BattleLab/pull/119), [queue #105](https://github.com/edvaisman/BattleLab/issues/105), and the latest Gemini deliveries before editing. The latest checked head was `d8e88736ee631876c957bcda6cec5f1add8a3435`; use the current compatible integration head and record it.

Preserve the existing General-to-commander hierarchy, formation transfers, legal-order validation, player authority, coordination, replay, Worker, browser shell, full-game runners and training tools. The `command-rules` hierarchy already plays. The new learned pair has not yet become a frozen browser-selectable release. Relevant #123–126 deliveries have arrived; #127 examines timing and #128 examines the tactical repertoire. Integrate useful completed work rather than recreating it.

The neural-v1 evidence sets the standard: it beat ordinary Fair 162–38 on District, but a reserve-release rule followed by Fair won 164 of 200 against that same opponent. With identical openings, active Fair beat neural-v1 113–87. Keep these controls. Learning has not earned an assumption of superiority. The latest hierarchy development scores also do not constitute independent proof.

Inspect the old `CommanderTraits` wiring: aggression, creativity and discipline affect the older general path, while the reviewed command-chain implementation does not consume them. New profiles must affect the active hierarchy's actual choices.

## 3. Parallel implementation ownership

Use one shared integration target and agree on a small profile interface in the existing modules. Keep ownership clear in the current coordination thread; avoid duplicate controllers or a new project-management structure.

**Astra owns army decisions and integration:** profile schema/registry and serialization; `chain/general.ts`; reserve and transfer timing; profile selection for both sides in the existing UI; the small league runner/results using current tools; integration and the playable candidate. Astra must implement runtime behavior as well as integrate.

**Gemini owns field-command execution:** `chain/commander.ts`, `tactics.ts` and the agreed coordination paths; the mixed-force scenario data; physically effective role-specific actions; focused regressions and counterplay evidence. Return working runtime changes and a playable reproduction. For this milestone, this assignment replaces the earlier diagnostics-only restriction on Gemini's agreed V3 paths.

Coordinate edits to shared files before changing them. Preserve existing evidence, stable IDs, licenses and the frozen legacy versions.

## 4. Five General profiles on one competent foundation

Implement a neutral baseline plus four profiles. Historical names are optional playful aliases for fictional design profiles, not validated recreations of historical minds. Store explicit behavioral preferences; names and portraits must have no mechanical effect.

| Profile | Preferences and tradeoff | Required adaptation |
| --- | --- | --- |
| **Balanced — Staff Officer** | Contests the mission, supports formations, uses favorable ground and retains a useful reserve. | Responds to threats, opportunities, readiness and objective urgency without a strong stylistic bias. |
| **Daring — Alexander** | Concentrates at a promising point, accepts more uncertainty, commits reserves sooner and pursues a credible opportunity for a decisive gain. Accepts more exposure to gain initiative. | Stops an unsupported attack, protects a threatened flank and disengages when the opportunity disappears. |
| **Disciplined — Wellington** | Favors supported formations, protected approaches, cohesion and a reserve for counteraction. Trades some initiative for reliable execution. | Advances or commits when the opportunity or victory condition makes waiting costly. |
| **Maneuvering — Hannibal** | Prefers reachable flanks, isolating exposed formations and pressure from complementary directions. Accepts travel time and some separation to improve the engagement. | Abandons an unproductive detour and uses direct pressure when routes, readiness or time make it preferable. |
| **Economical — Fabius** | Favors useful exchanges, recovery and preservation of effective formations; can yield lesser ground to improve the next engagement. Trades early progress for retained strength. | Commits when waiting threatens defeat or an affordable opportunity appears. Preservation serves the mission. |

Use a small versioned configuration to influence the existing hierarchy's scoring, reserve commitment, pursuit, commitment duration and replanning thresholds. Reuse existing traits where their meanings fit. Keep profile preferences separate from unit equipment, drill/doctrine, observations and mission rules.

All profiles share observation restrictions, command budgets, legal actions, movement and combat rules. No bonuses to damage, morale, vision, speed, luck or resources. Opponent profile identity, hidden state, future reports, scenario names and random seeds are not tactical intelligence.

Every profile can attack, defend, maneuver, reinforce and withdraw. Preferences change tradeoffs; they must not become rigid scripts. A General's style cannot override the equipment, training or command capabilities of its army. Profiles should agree when one action is plainly better. Keep each profile stable during a match while its tactics adapt. Do not introduce online weight training to create apparent adaptability.

Keep common safeguards against repeated order reversal, indefinite withdrawal or detouring, and reserve retention that makes the mission unattainable. Profiles may vary commitment and replanning within those safeguards. Material changes in feasibility or mission urgency must allow every profile to reconsider its preferred behavior.

Initially implement these as reliable rule-based preferences. Preserve ordinary Fair and frozen neural-v1 as controls. The new profile mode can use Balanced as its neutral default without silently changing old saved modes.

## 5. Prerequisites must work in the demonstration

Before interpreting tournament scores or starting additional training sweeps, establish the following through the ordinary game path:

- Orders are legal, respect player locks and unit eligibility, and have one actual receiving commander. Transfers and recovery preserve people and identity.
- An assigned formation makes progress, is legitimately engaged or waiting, or reports a failure that command can address. Silent indefinite inactivity is a failure.
- Reinforcement decisions account for current distance, speed, readiness, commitments and remaining mission time. An order that cannot arrive in time does not earn reinforcement credit.
- Relief waits for an eligible replacement to arrive and become ready. Interrupted or unavailable partners cannot leave stale dependencies.
- Shield posture/protection has real effects and movement tradeoffs. Mounted harassment is physically distinct from heavy cavalry commitment and recovery. Ranged support, fatigue, ammunition and cohesion affect execution.
- Equipment-only and doctrine-only changes pass through the same rules and command interfaces. Reuse existing paired checks and add only the missing proof for this encounter.
- Each command level uses its authorized information. Local reactions can precede headquarters' report receipt; headquarters must not react to unavailable knowledge.

Address the known roster-order-dependent sight and crowd defects through the existing isolated corrections and focused controls. Preserve legacy replay semantics through versioning. A reproduced material artifact blocks a profile-strength claim until corrected; do not train around it or quietly remove the failing setup.

Fix failures that block this encounter at the shared mechanism responsible. If repeated patches expose a structural limit, implement a bounded correction or replacement of that component and retest the battle. Do not restart the engine survey or pursue perfect crowd motion everywhere.

## 6. Primary test: The Contested Ridge — 3,000 people

Create one data-only configuration on the existing open/rolling command field, with a meaningful ground-control objective, room for a center and two usable approaches, and space for mounted movement. Reuse existing terrain, assets, capabilities and scoring.

Use identical armies of **1,500 each**, with ten formations per side:

- Four shield/spear infantry formations of 200: 800.
- Two foot archer formations of 150: 300.
- Two mounted archer formations of 100: 200.
- Two heavy cavalry formations of 100: 200.

Start one infantry formation and one heavy cavalry formation in reserve on each side. Keep starting rosters and geometry fixed when comparing profiles. All profiles may subsequently commit those reserves.

Choose the match horizon once, from measured travel and decision times, so the game permits approach, contact, response and a subsequent redeployment or relief. Do not tune the clock to manufacture a winner. Avoid the existing unmodified deathmatch branch as the primary demonstration: its reviewed command menus largely collapse to search behavior.

Expose the encounter and both profile selectors through the existing setup flow. The owner must be able to watch either pairing and take command using existing controls.

### A. Ordinary counterplay

Begin with Daring versus Disciplined on three recorded development seeds, exchanging starting sides: **six complete matches**. Preserve all results.

In at least two of the three seed pairs, demonstrate a coherent exchange:

1. A General commits or reallocates formations.
2. Its commanders deliver accepted orders and the formations execute them.
3. The opponent observes a relevant consequence and receives the necessary report.
4. The opponent responds.
5. The first side then makes a meaningful adjustment to the changed situation.

At least one exchange must coordinate two formations with different roles. A physical response may be reinforcement, redirection, refusal or withdrawal. Sensibly maintaining a plan is acceptable behavior, but does not alone satisfy the required demonstration of a physical counter-response. Preserve such runs honestly; create an ordinary reachable opportunity through scenario data or the declared legal intervention rather than forcing gratuitous replanning. Another identical order without an observable consequence is insufficient. Neither a scripted sequence nor a particular winner is required.

### B. Matched causal checks

Use existing checkpoint/intervention tools on one informative decision state, chosen for the opportunity it offers rather than a desired winner:

- **Threat versus hold:** in two copies, issue one ordinary legal enemy reserve order in one arm and retain the existing order in the other. Hand control back consistently. Observe when information reaches the relevant controller and whether its response changes appropriately.
- **Dispatch control:** from the same state, suppress only the selected new response order in the diagnostic arm; keep movement, combat and all other simulation running. Verify that delivering the response changes actual participation, movement or engagement.
- **Null continuation:** identical state and orders must reproduce the same continuation.

These are offline test interventions. Normal play must not contain a hidden director, injected losses, forced morale changes or predetermined counters. If the intended stimulus never reaches the observer, report an uninformative test and choose a reachable ordinary action rather than claiming failure or success.

For each consequential decision retain the available observation/report, selected plan, accepted recipients, timing, actual movement/arrival and subsequent consequence. Use the existing inspector and traces. Distinguish a new arrival from troops already at the objective; record cancelled, blocked and unfinished attempts honestly. Explanations must use actual decision records, not invented post-hoc narration.

## 7. A small opponent league

After the six-match functional gate passes, freeze Balanced and the four profiles as versioned reference opponents. Run a small complete round robin on the same primary encounter:

**10 unordered pairings × 2 starting sides × 4 declared seeds = 80 games.**

Reuse completed matches where their exact versions and seeds qualify. This is a diagnostic screen for diversity and weaknesses, not a statistical claim of historical or general superiority. Complete one declared league sweep for this milestone and retain all failures and incomplete games. Repair reproducible prerequisite failures and rerun affected comparisons. Further strength tuning and training are follow-up work; a weaker but coherent profile does not delay delivery. Illegal decisions, unusable actions or failure to pursue the mission remain defects.

Report a compact matchup table plus objective outcomes, losses, reserve timing, failed/late commands and the existing traces for informative cases. For each nonneutral profile, show at least one relevant matched situation where changing only the profile changes an accepted decision or its timing, with an observable execution consequence. Reuse these games' checkpoints and traces. Check all five profiles for repeated reversals, unproductive detours, endless withdrawal and unusably late commitment. Do not force distinct choices in every situation, impose a minimum win rate per style, or rebalance equipment to equalize their wins.

Use the frozen pool with uniform opponent sampling in the existing learner when testing a learned candidate. Keep at most one earlier champion initially. Preserve opponents that expose repeatable weaknesses, including an effective simple opening; do not discard them because the candidate loses.

Keep training/development worlds separate from the existing locked evaluation. Record rules, profile and weight versions. A simulation or observation change invalidates old strength comparisons until the affected evaluation is repeated. Do not tune on held-out outcomes.

Before promoting a learned policy, use the existing equal-opening test against active Fair and the rules hierarchy, and check results by opponent. Averages must not conceal collapse against one style. Use the existing army-only/commander-only controls if needed to identify which learned component helps. A rule-based or hybrid winner is an acceptable product outcome.

This borrows AlphaStar's useful lesson: diverse opponents expose weaknesses and reduce self-play forgetting. It does not require a new league service, separate model for every historical name, or novel transformer architecture.

## 8. Small transfer check, through the same engine

After primary counterplay works, run three configurations on two fresh declared seeds each:

1. The same 3,000-person mixed armies on an existing constrained approach or crossing.
2. The existing fixed forty modern troops against approximately 250 preindustrial/mounted opponents.
3. The same forty against approximately 1,000, preserving the modern equipment, ammunition and support assumptions.

Use existing Relay/Bellstone material where appropriate. Record what commanders know about unfamiliar enemy capabilities. Keep the ordinary mission objective explicit. Do not scale ammunition automatically with the enemy or require either side to win.

These six games check whether formations participate, supported capabilities matter, commanders adapt and the same interfaces remain usable. Keep historical outcome accuracy and broad strength claims separate. A tiny peer fixture may isolate a discovered bug; it cannot replace the requested group-scale demonstrations.

No scenario-name-specific tactics, enemy-name exceptions or separate bespoke battle logic. New setups built from supported mechanisms should require data changes. An unsupported mechanism must be identified and implemented honestly when necessary.

## 9. Definition of the next milestone

Deliver the integrated review build as soon as the primary encounter, profile selectors and one verified command exchange work. Continue six-match qualification, the league and transfer checks on that same build lineage. Do not hold the playable candidate until the tournament finishes. Label this first delivery provisional; the full milestone still requires the evidence below.

The completed milestone contains:

- The five selectable profiles, with both human-versus-General and General-versus-General use through existing controls.
- The primary mixed battle and the three transfer configurations.
- Working army intent → commander orders → unit execution → combat consequences → revised command.
- The six ordinary counterplay matches, causal checks, compact league report and transfer results, including failures.
- Representative complete replays and a short explanation of where profile preferences actually changed play.
- Portable setup/profile serialization, compatible replay/recovery, and the existing automated Chromium/WebKit and Worker/local checks appropriate to changed paths.
- Exact source/rules/profile/weight versions, launch instructions and a concise list of unresolved limitations.

Measure the integrated browser build at the primary size. Identify hardware and distinguish simulated, represented and rendered counts. Report automated phone-size tests separately from physical phone/iPad and embedded ChatGPT checks. Keep the save/copy fallback for embedded download failures. Provide a playable review build promptly; unresolved hardware review must be stated without turning it into a reason to do only more planning.

The core milestone remains open if commands do not execute, role distinctions are absent, information leaks or bookkeeping artifacts drive the result, or the causal exchange cannot be demonstrated. Present a partial build honestly and continue addressing the named blocker. Passing unit tests, a high training win rate, different profile labels or a selected highlight reel do not close it.

## 10. Focus and delivery constraints

Keep individual execution rules-driven and runtime decisions local in the browser. Preserve the CPU Worker/WebGL2 path, seeded determinism, legacy versions and licenses. Reuse the researched open-source components and existing tools. No required paid or closed-source runtime, installed Windows executable, or per-decision hosted model.

Prioritize behavior, counterplay and transfer. Defer portraits, new art packs, cinematic effects, detailed animation, extra eras, larger crowds, a new hosting project and speculative architecture research. Readable orders, unit states and movement remain part of the playable milestone.

Both agents should implement and verify in short complete iterations. A bug fix should state the blocked behavior it restores; further optimization needs an observed bottleneck. Keep current useful training work as a bounded parallel experiment, and finish the playable rules baseline without waiting for neural superiority.

GitHub remains authoritative. Put code, scenarios, configurations, evidence and handover there; import Gemini delivery patches through the established workflow. Use one compact milestone report. Preserve the existing release policy and keep development review separate from production publication.

End the handover with: **what I can play now; one concrete exchange showing the command loop; what still fails; the next single behavior improvement justified by that failure.**

## Evidence and reuse references

- [Current hierarchy and training status — PR #119](https://github.com/edvaisman/BattleLab/pull/119)
- [Gemini coordination — #105](https://github.com/edvaisman/BattleLab/issues/105)
- [Neural-v1 controls, including equal openings](https://github.com/edvaisman/BattleLab/blob/78aeed8ca32c25297c26dfecf54054efa45442bf/benchmarks/v3/neural/README.md)
- [Existing hierarchy evaluation protocol](https://github.com/edvaisman/BattleLab/blob/d8e88736ee631876c957bcda6cec5f1add8a3435/benchmarks/v3/chain/protocol.md)
- [Existing mission definitions](https://github.com/edvaisman/BattleLab/blob/d8e88736ee631876c957bcda6cec5f1add8a3435/packages/scenario-schema/src/missions.ts)
- [Original integrated-engine checkpoint](v3-behavior-priorities.md#blocking-checkpoint-deliver-the-integrated-rules-and-ai-engines)
- [DeepMind's account of AlphaStar's opponent league and forgetting](https://deepmind.google/blog/alphastar-grandmaster-level-in-starcraft-ii-using-multi-agent-reinforcement-learning/)
