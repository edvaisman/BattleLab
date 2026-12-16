import {
  RULES_REVISION,
  available,
  features,
  isCapability,
  capabilityCheck,
  profile,
  fieldProfile,
  MISSION_NAMES,
} from '@battlelab/scenario-schema';
import type { BattleSimulation } from '@battlelab/simulation-core';

/** A reproducible description of the starting rules and actual deployment.
 * This reads immutable placements even when requested late in a game. */
export function missionCard(w: BattleSimulation) {
  const s = w.scenario,
    m = s.mission;
  if (!m) throw Error('Requires a V3 mission');
  const t = w.terrain;
  const caps = available(s.terrain, s.formations, m);
  const keys = Object.keys(features)
    .filter(isCapability)
    .filter((k) => caps[k]);
  const checks = capabilityCheck(s, keys);
  const limits: string[] = [];
  if (m.revision !== RULES_REVISION)
    limits.push('An earlier playtest setup is running with the current rules. Results can change.');
  if (m.stock === 0)
    limits.push(m.engine ? 'The starting supply is empty.' : 'The starting marker supply is empty.');
  if (m.engine)
    limits.push(
      'Game values only. Load affects pace. Direction, cover and current readiness affect damage. Reports arrive after one second.',
    );
  if (m.opening === 'sealed') limits.push('The enclosure is intentionally unreachable from outside.');
  if (m.opening === 'switch')
    limits.push('The alternate entrance opens on a timer. The old opening closes when clear.');
  if (m.kind === 'deathmatch')
    limits.push('No time limit. The last side with active members wins. Withdrawing groups leave play permanently. A simultaneous exit is a draw.');
  if (m.scoring === 'cumulative')
    limits.push('Each controlled zone earns one point per second. Scores persist through ties. First to ' +
      m.sustain + ' points wins, or the higher whole score at the deadline. Equal scores draw. ' +
      'When no opponent can return, securing an objective wins immediately.');
  if (m.kind === 'occupation')
    limits.push(
      'A group counts in one ward after six seconds with at least 40% of its starting roster and at least three people. Tied splits count nowhere. Only active members on foot or mounted count.',
      'An established defender interrupts a ward’s clock. Visitors need the same three wards continuously. With no capable opposition, control of three wards settles the game early. Defenders win if they occupy town when fewer than three visiting groups remain or at the deadline.',
    );
  if (caps.blocks) limits.push('Buildings are solid blocks. There are no indoor routes.');
  if (caps.crossings) limits.push('Deep cells block all centers. The bridge and shallow fords are passable.');
  if (caps.crews)
    limits.push('Each cart draws four staff from the roster. Only district carts can carry a passenger.');
  if (caps.riders) limits.push('A mount changes movement. Its rider still counts as one person.');
  if (t.hasFortifications)
    limits.push(
      'Closed walls block passage and markers at every height. The opening strip is a timed game objective.',
    );
  if (w.agentCount > 10000) limits.push('This roster exceeds the 10,000-person development target.');
  if (s.formations.some((f) => f.unitType.startsWith('modern_')))
    limits.push('Arena teams use abstract rotating pairs. They do not model a real organization.');
  if (!s.historicalNote?.facts.length)
    limits.push('No historical strength evidence is attached to this setup.');
  const roster = w.deployment.formations.map((f, i) => {
    const p = m.engine ? fieldProfile(f) : profile(f),
      first = w.formations[i].startAgentIdx;
    return {
      id: f.id,
      name: f.name,
      team: f.armyId,
      first,
      last: first + f.count - 1,
      count: f.count,
      start: {
        x: f.x,
        z: f.z,
        facing: f.facing,
        shape: f.shape,
        stance: f.stance,
        duty: f.duty ?? 'line',
        tempo: f.tempo ?? 1,
        spacing: f.spacing ?? 1,
        initiallyReleased: f.duty !== 'reserve' && f.duty !== 'relief',
      },
      style: p.drill,
      role: p.role,
      ...(m.engine ? { protection: f.protection ?? 'standard' } : {}),
      guard: p.panel,
      riders: p.rider ? f.count : 0,
      tokensPerPerson: Math.round((p.stock * m.stock) / 100),
      recoveryTicks: p.interval,
      boardReach: p.reach,
      carts: Array.from({ length: f.platforms ?? 0 }, (_, c) => {
        const id = first + 4 * c;
        return { relay: id, driver: id + 1, alternate: id + 2, extra: id + 3 };
      }),
      paired: p.role === 'team' ? Math.floor(f.count / 2) : 0,
    };
  });
  const teams = s.armies.map((a) => {
    const groups = roster.filter((f) => f.team === a.id);
    return {
      name: a.name,
      command: s.commanders?.sides[a.id] ?? null,
      people: groups.reduce((n, f) => n + f.count, 0),
      groups: groups.length,
      riders: groups.reduce((n, f) => n + f.riders, 0),
      carts: groups.reduce((n, f) => n + f.carts.length, 0),
      pairs: groups.reduce((n, f) => n + f.paired, 0),
      tokens: groups.reduce((n, f) => n + f.tokensPerPerson * f.count, 0),
      delayed: groups.filter((f) => !f.start.initiallyReleased).map((f) => f.id),
    };
  });
  return {
    schema: 1,
    id: s.id,
    name: s.name,
    rosterDate: m.authored ?? null,
    rules: RULES_REVISION,
    policy: m.policy,
    seed: s.seed,
    terrainSeed: s.terrain.seed,
    objective: MISSION_NAMES[m.kind],
    seconds: m.kind === 'deathmatch' ? null : m.seconds,
    goals: structuredClone(m),
    brief: s.description,
    era: s.era,
    teams,
    roster,
    assumptions: structuredClone(s.assumptions),
    board: {
      units: 'board units',
      width: t.width,
      depth: t.depth,
      surfacePitch: t.cellSize,
      terrain: structuredClone(s.terrain),
      crossings: structuredClone(t.crossings),
      blocks: t.blocks.length,
      barriers: t.fortifications.length,
      exit: 'Members must reach the exit by walking. The home edge is 13 units in. An inside garrison leaves at the rear of the enclosure.',
    },
    timing: {
      ticksPerSecond: 20,
      groupReviewPeriod: 10,
      reviewBudget: 8,
      routeBudget: 2,
      reportPeriod: m.engine ? 20 : 40,
      memory: 120,
      initial: 'Seeded energy between 92% and 100%. No observed banners at tick zero.',
      priority: m.kind === 'deathmatch'
        ? 'Count both sides after all actions and departures for the tick.'
        : 'Resolve all movement, contacts and exits for a tick together. Check the objective before absence and deadline conditions.',
    },
    support:
      m.engine && !m.district
        ? 'No external support or replenishment. Supplies are finite per member. Only nearby active teammates with stock can cover a partner.'
        : 'Reserves are already in the roster. District relief transfers two existing tokens to a nearby eligible teammate at most once per group per second.',
    evidence: s.historicalNote ? structuredClone(s.historicalNote) : null,
    scope: 'A fictional board game. These outcomes cannot predict historical odds.',
    requirements: m.requires?.slice() ?? [],
    checks,
    limits,
  };
}
