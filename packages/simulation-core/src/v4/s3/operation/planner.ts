import type { ArmyId, Directive, FormationPlacement, ScenarioV1, TacticalStance } from '@battlelab/scenario-schema';
import type {
  GroupObjectivePlan,
  OperationOptionSpec,
  OperationState,
  PlanningRole,
  SideObjectivePlan,
} from './types.js';

function roleMultiplier(
  roleHint: 'line' | 'wing' | 'ranged' | 'reserve',
  objectiveIndex: number,
  isEvacuation: boolean,
  isScout: boolean,
): number {
  if (isEvacuation) {
    if (roleHint === 'reserve' || roleHint === 'wing') return objectiveIndex === 0 ? 1.25 : 0.9;
    return objectiveIndex === 1 ? 1.2 : 0.85;
  }
  if (isScout) {
    if (roleHint === 'wing') return objectiveIndex === 0 ? 1.3 : 1.05;
    if (roleHint === 'ranged') return objectiveIndex === 1 ? 1.15 : 0.95;
    return objectiveIndex === 0 ? 1.1 : 1.0;
  }
  if (roleHint === 'wing') return objectiveIndex > 0 ? 1.28 : 0.88;
  if (roleHint === 'line') return objectiveIndex === 0 ? 1.22 : 0.9;
  if (roleHint === 'ranged') return objectiveIndex === 0 ? 1.12 : 1.02;
  return objectiveIndex === 0 ? 1.0 : 0.95;
}

function inferRoleHint(f: FormationPlacement): 'line' | 'wing' | 'ranged' | 'reserve' {
  if (f.duty === 'wing' || f.unitType === 'cavalry') return 'wing';
  if (f.unitType === 'archers' || f.unitType === 'han_archers') return 'ranged';
  if (f.duty === 'reserve') return 'reserve';
  return 'line';
}

function chooseRoleAndStance(
  armyId: ArmyId,
  option: OperationOptionSpec,
  roleHint: 'line' | 'wing' | 'ranged' | 'reserve',
  objectiveIndex: number,
  fatigue: number,
  ammoRatio: number,
): { role: PlanningRole; stance: TacticalStance; directive: Directive; rationale: string } {
  const isEvac = option.variant === 'evacuation';
  const isScout = option.stageId === 'stage-1-scout-dusk';

  if (armyId === 0) {
    if (isEvac) {
      if (roleHint === 'line') {
        return {
          role: 'rearguard',
          stance: 'hold',
          directive: 'hold',
          rationale: 'Anchor the rearguard screen while surviving columns clear the exit corridor.',
        };
      }
      if (roleHint === 'ranged') {
        return {
          role: 'screen',
          stance: 'hold',
          directive: 'hold',
          rationale:
            ammoRatio < 0.35
              ? 'Conserve dwindling ammunition in overwatch covering the withdrawal corridor.'
              : 'Provide covering fire along the evacuation approach.',
        };
      }
      return {
        role: 'evacuate',
        stance: 'advance',
        directive: 'release',
        rationale: 'Push mobile elements toward the southern evacuation corridor.',
      };
    }

    if (isScout) {
      if (roleHint === 'wing') {
        return {
          role: 'scout',
          stance: 'advance',
          directive: 'release',
          rationale: 'Screen the flank approach at dusk and confirm crossing condition.',
        };
      }
      return {
        role: objectiveIndex === 0 ? 'main' : 'screen',
        stance: fatigue > 0.55 ? 'hold' : 'advance',
        directive: fatigue > 0.55 ? 'hold' : 'release',
        rationale:
          fatigue > 0.55
            ? 'Fatigued formation holds steady overwatch instead of overextending at dusk.'
            : 'Advance to contest the primary dusk reconnaissance objective.',
      };
    }

    if (roleHint === 'wing' && objectiveIndex > 0) {
      return {
        role: 'flank',
        stance: fatigue > 0.65 ? 'advance' : 'charge',
        directive: 'release',
        rationale: 'Exploit open flank lane to turn the enemy objective defense.',
      };
    }
    if (roleHint === 'ranged') {
      return {
        role: 'screen',
        stance: 'hold',
        directive: 'hold',
        rationale:
          ammoRatio < 0.3
            ? 'Low ammo: hold tight close-range screen rather than expending long volleys.'
            : 'Suppress enemy defenders holding the primary objective.',
      };
    }
    if (roleHint === 'reserve') {
      return {
        role: 'reserve',
        stance: 'hold',
        directive: 'hold',
        rationale: 'Stage in reserve to reinforce the highest-value contested objective.',
      };
    }
    return {
      role: 'main',
      stance: option.variant === 'assault' && fatigue < 0.5 ? 'advance' : 'hold',
      directive: 'release',
      rationale: 'Form the main effort contesting the primary objective.',
    };
  }

  // Enemy side (Army 1): doctrine values each objective independently (defend crossings, ambush draws, press evac).
  if (isEvac) {
    if (roleHint === 'wing') {
      return {
        role: 'flank',
        stance: 'charge',
        directive: 'release',
        rationale: 'Cut off the withdrawal corridor along the western ford watch.',
      };
    }
    return {
      role: objectiveIndex === 1 ? 'main' : 'screen',
      stance: 'advance',
      directive: 'release',
      rationale: 'Press the rearguard screen before friendly relief arrives.',
    };
  }
  if (roleHint === 'wing' && objectiveIndex > 0) {
    return {
      role: 'flank',
      stance: 'advance',
      directive: 'release',
      rationale: 'Contest the secondary flanking objective to deny a free bypass.',
    };
  }
  if (roleHint === 'ranged') {
    return {
      role: 'screen',
      stance: 'hold',
      directive: 'hold',
      rationale: 'Anchor firing line covering the highest-value defended objective.',
    };
  }
  return {
    role: objectiveIndex === 0 ? 'hold' : 'reserve',
    stance: 'hold',
    directive: 'hold',
    rationale: 'Hold the key terrain objective against the approaching assault.',
  };
}

/**
 * Compute an objective-valuing tactical plan for one army without inspecting
 * hidden enemy unit positions. Uses only public stage objectives, terrain route
 * tags, bridge state, scout reports, and this army's own carryover condition.
 */
export function buildObjectivePlan(
  option: OperationOptionSpec,
  state: OperationState,
  armyId: ArmyId,
  scenario: ScenarioV1,
): SideObjectivePlan {
  const formations = scenario.formations.filter((f) => f.armyId === armyId);
  const isEvac = option.variant === 'evacuation';
  const isScout = option.stageId === 'stage-1-scout-dusk';
  const bridgeImpaired = state.bridgeState === 'damaged' || state.bridgeState === 'destroyed';

  const groupLookup = new Map(state.groups.map((g) => [g.groupId, g]));
  const assignments: GroupObjectivePlan[] = [];
  let totalUtility = 0;

  for (const f of formations) {
    const roleHint = inferRoleHint(f);
    const carried = armyId === 0 ? groupLookup.get(f.id) : undefined;
    const fatigue = carried?.fatigue ?? 0.1;
    const ammoRatio =
      carried && carried.ammoInitial > 0 ? carried.ammoRemaining / carried.ammoInitial : 1.0;

    let bestIdx = 0;
    let bestScore = -Infinity;

    for (let i = 0; i < option.objectives.length; i++) {
      const obj = option.objectives[i];
      let baseValue = armyId === 0 ? obj.friendlyValue : obj.enemyValue;

      // Penalize damaged/destroyed bridge for friendly main approaches.
      if (armyId === 0 && bridgeImpaired && obj.id === 'central_bridge') {
        baseValue *= 0.45;
      }
      // Scout report bonus for confirmed flanking routes.
      if (
        armyId === 0 &&
        state.discoveredRoutes.includes('west_ford_recon') &&
        obj.id === 'west_ford'
      ) {
        baseValue *= 1.18;
      }
      if (
        armyId === 0 &&
        state.discoveredRoutes.includes('central_bridge_recon') &&
        obj.id === 'central_bridge' &&
        !bridgeImpaired
      ) {
        baseValue *= 1.12;
      }

      // Distance preference keeps formations responsive to realistic local sectors.
      const dist = Math.hypot(f.x - obj.x, f.z - obj.z);
      const distFactor = 1 / (1 + dist / 450);

      // Ranged low-ammo units prefer safer central/rearward objectives.
      const ammoFactor = roleHint === 'ranged' && ammoRatio < 0.35 && i > 0 ? 0.78 : 1.0;

      // Fatigue biases toward closer objectives instead of deep flanking sweeps.
      const fatigueFactor = fatigue > 0.6 && i > 0 ? 0.8 : 1.0;

      const score =
        baseValue *
        roleMultiplier(roleHint, i, isEvac, isScout) *
        distFactor *
        ammoFactor *
        fatigueFactor;

      if (score > bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }

    const obj = option.objectives[bestIdx];
    const decision = chooseRoleAndStance(armyId, option, roleHint, bestIdx, fatigue, ammoRatio);

    // Subtle lateral alignment toward the chosen objective while respecting scenario bounds.
    const shiftX = Math.max(-28, Math.min(28, (obj.x - f.x) * 0.14));
    const startX = Number((f.x + shiftX).toFixed(2));
    const startZ = Number(f.z.toFixed(2));

    const roundedUtility = Number(bestScore.toFixed(4));
    totalUtility += roundedUtility;

    assignments.push({
      groupId: f.id,
      groupName: f.name,
      armyId,
      role: decision.role,
      objectiveId: obj.id,
      objectiveLabel: obj.label,
      targetX: obj.x,
      targetZ: obj.z,
      startX,
      startZ,
      stance: decision.stance,
      directive: decision.directive,
      utilityScore: roundedUtility,
      rationale: decision.rationale,
    });
  }

  const primaryObjective = [...option.objectives].sort((a, b) =>
    armyId === 0 ? b.friendlyValue - a.friendlyValue : b.enemyValue - a.enemyValue,
  )[0];

  const doctrine =
    armyId === 0
      ? isEvac
        ? 'evacuation-rearguard-v1'
        : isScout
          ? 'recon-objective-screen-v1'
          : option.variant === 'assault'
            ? 'objective-assault-v1'
            : 'flank-bypass-v1'
      : isEvac
        ? 'pursuit-cutoff-v1'
        : 'objective-defense-v1';

  return {
    armyId,
    doctrine,
    primaryObjectiveId: primaryObjective.id,
    totalUtility: Number(totalUtility.toFixed(4)),
    assignments,
  };
}
