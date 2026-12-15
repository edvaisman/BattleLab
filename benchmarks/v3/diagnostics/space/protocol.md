# Friendly space in the courtyard

Freeze rule 8 at fbe34e4. Use the existing [behavior experiment](../intent/README.md),
[place inspection](../intent/review/README.md) and the [foundation reuse decision](../../../../docs/architecture/v3-foundation-decision.md).
The planning problem is competition for the same ground after deployment.
The existing utility selector, review scheduler, grid, collision solver,
per-person place lookup and rank closure remain authoritative. Test
coordination at the level of friendly formation movement. Keep it bounded
and deterministic. A second navigation mesh or autonomous world would
have to duplicate the same formation constraints and checkpoint state.

## Protocol before changing movement

* Develop on the public eight-minute setup revision 7, seeds 1000001 through
  1000004. Use the separate 12-minute Daring/Cautious case as a stress test.
  After choosing one candidate, check seeds 1000011 through 1000014, once
  each per rule. This is a sensitivity check on one map, separate from
  release qualification. Report regressions and the base case individually.
* Take one observation per whole second throughout the game. Include the
  approach and all ordinary visiting groups in play. For each active unseated
  member, count a contested assignment when they are at least four units
  away and the nearest other active person within one unit of their assigned
  place is from a different friendly group. Also count destinations within
  one unit of another friendly group's destination, regardless of arrival.
  A second analysis restricts times to a regroup in progress in each run,
  including interruptions and expiries. Attempts are endogenous. Those
  windows cannot be treated as matched.
* Pair the same group and second when active in both games. Weight each
  pair by the smaller live membership, using rates within each group.
  Inspect the first two minutes separately from the remaining game, plus
  both sides, per-group gaps and actual mixing. Show the unpaired
  denominators too. Avoid credit for disappearance, delaying at the gate
  or simply cancelling orders.
* Seek lower paired conflict and mean error, more sustained recovery
  and fewer expiries without sacrificing access to the inner half or
  increasing congestion. Report gate occupancy, progress, ordinary and
  specialist actions and how long formed groups stay formed. Keep the same
  success criterion, scoring, geometry, roster, deadlines, resources and
  speeds. No objective for casualties or winner.
* Check overrides, no privileged access to rivals, sealed and moving gates,
  alternative boards, save/restore, Worker replay and the previous live
  behavior gates. No inference about physical devices from automated tests.
