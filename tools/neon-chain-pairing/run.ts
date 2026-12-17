/** CLI diagnostic for PR #123: tracks real partners across natural baselines,
 * labeled tactic interventions, single-partner player hold/release disruptions,
 * and offline trace-audit controls. */
import assert from 'node:assert/strict';
import {
  PAIRING_BOARDS,
  PAIRING_SEEDS,
  PAIRING_SIDES,
  auditPairingTrace,
  runPairingBaseline,
  runPlayerHoldPartnerDisruption,
  type BaselinePairingResult,
  type PairingTraceEntry,
} from './study.js';

function main() {
  // 1. Natural baselines across all 5 boards x 4 seeds x both seats (40 seat-runs)
  const baselines: BaselinePairingResult[] = [];
  for (const board of PAIRING_BOARDS) {
    for (const seed of PAIRING_SEEDS) {
      for (const side of PAIRING_SIDES) {
        baselines.push(runPairingBaseline(board, seed, side));
      }
    }
  }

  // 2. Labeled offline interventions forcing one legal `combine` (and `sweep` on Ridge)
  const interventions = [
    runPairingBaseline('neon_salt_plain_standard', 17000000, 0, {
      intervention: { side: 0, tactic: 'combine', minTick: 20 },
    }),
    runPairingBaseline('neon_lantern_relay', 17000000, 0, {
      intervention: { side: 0, tactic: 'combine', minTick: 20 },
    }),
    runPairingBaseline('neon_north_market_peer_40v40', 17000000, 0, {
      intervention: { side: 0, tactic: 'combine', minTick: 20 },
    }),
    runPairingBaseline('v3_district', 17000000, 0, {
      intervention: { side: 0, tactic: 'combine', minTick: 20 },
    }),
    runPairingBaseline('v3_ridge', 17000000, 0, {
      intervention: { side: 0, tactic: 'sweep', minTick: 20 },
    }),
  ];

  // 3. Single-partner player hold/release disruptions across all 5 boards (9 probes)
  const disruptions = [
    // Ridge: natural one-sided links from ranged (relay) and mounted (warden) to guard partner
    runPlayerHoldPartnerDisruption('v3_ridge', 17000000, 0),
    runPlayerHoldPartnerDisruption('v3_ridge', 17000000, 1),
    runPlayerHoldPartnerDisruption('v3_ridge', 17000001, 0),
    // Ridge: hold after tick 125 when relay archers actively have support-gap behind side0_1
    runPlayerHoldPartnerDisruption('v3_ridge', 17000000, 0, {
      startTick: 125,
      intervention: { side: 0, tactic: 'combine', minTick: 120 },
    }),
    // Team boards with forced `combine` so mutual `paired` links are active right at tick 20
    runPlayerHoldPartnerDisruption('neon_salt_plain_standard', 17000000, 0, {
      intervention: { side: 0, tactic: 'combine', minTick: 20 },
    }),
    runPlayerHoldPartnerDisruption('neon_salt_plain_standard', 17000000, 1, {
      intervention: { side: 1, tactic: 'combine', minTick: 20 },
    }),
    runPlayerHoldPartnerDisruption('neon_lantern_relay', 17000000, 0, {
      intervention: { side: 0, tactic: 'combine', minTick: 20 },
    }),
    runPlayerHoldPartnerDisruption('neon_north_market_peer_40v40', 17000000, 0, {
      intervention: { side: 0, tactic: 'combine', minTick: 20 },
    }),
    runPlayerHoldPartnerDisruption('v3_district', 17000000, 0, {
      intervention: { side: 0, tactic: 'combine', minTick: 20 },
    }),
  ];

  // 4. Deliberately broken trace control
  const brokenTrace: PairingTraceEntry[] = [
    {
      tick: 50,
      unitId: 'u_locked',
      unitArmy: 0,
      unitRole: 'guard',
      unitDrill: 'flexible',
      unitOwnerSlot: null,
      unitLock: 'hold',
      unitIntent: 'join',
      unitReason: 'Advance on the objective',
      task: 'secure',
      method: 'push',
      partnerId: null,
      partnerArmy: null,
      partnerAlive: false,
      partnerRouting: false,
      partnerLock: null,
      partnerRecovering: false,
      partnerOwnerSlot: null,
      partnerDefects: [],
      activeReliance: 'none',
      withinFormationPairedActive: false,
    },
    {
      tick: 60,
      unitId: 'u_support',
      unitArmy: 0,
      unitRole: 'relay',
      unitDrill: 'flexible',
      unitOwnerSlot: 0,
      unitLock: null,
      unitIntent: 'join',
      unitReason: 'Keep a working gap behind Guard 1',
      task: 'support',
      method: 'cover',
      partnerId: 'u_locked',
      partnerArmy: 0,
      partnerAlive: true,
      partnerRouting: false,
      partnerLock: 'hold',
      partnerRecovering: false,
      partnerOwnerSlot: null,
      partnerDefects: ['locked'],
      activeReliance: 'support-gap',
      withinFormationPairedActive: false,
    },
    {
      tick: 70,
      unitId: 'u_self',
      unitArmy: 0,
      unitRole: 'team',
      unitDrill: 'pairs',
      unitOwnerSlot: 0,
      unitLock: null,
      unitIntent: 'rotate',
      unitReason: 'Cover the other team’s advance',
      task: 'secure',
      method: 'paired',
      partnerId: 'u_self',
      partnerArmy: 0,
      partnerAlive: true,
      partnerRouting: false,
      partnerLock: null,
      partnerRecovering: false,
      partnerOwnerSlot: 0,
      partnerDefects: [],
      activeReliance: 'paired-cover',
      withinFormationPairedActive: true,
    },
    {
      tick: 80,
      unitId: 'u_cross',
      unitArmy: 0,
      unitRole: 'warden',
      unitDrill: 'flexible',
      unitOwnerSlot: 0,
      unitLock: null,
      unitIntent: 'join',
      unitReason: 'Approach the open side of the linked group',
      task: 'wing',
      method: 'sweep',
      partnerId: 'enemy_1',
      partnerArmy: 1,
      partnerAlive: true,
      partnerRouting: false,
      partnerLock: null,
      partnerRecovering: false,
      partnerOwnerSlot: null,
      partnerDefects: ['reassigned'],
      activeReliance: 'wing-offset',
      withinFormationPairedActive: false,
    },
  ];
  const brokenFindings = auditPairingTrace(brokenTrace);
  const brokenCodes = Array.from(new Set(brokenFindings.map((f) => f.code)));
  assert(brokenCodes.includes('PLAYER_LOCK_VIOLATED'));
  assert(brokenCodes.includes('ACTIVE_RELIANCE_ON_LOCKED_PARTNER'));
  assert(brokenCodes.includes('SELF_PARTNER_LINK'));
  assert(brokenCodes.includes('CROSS_SIDE_PARTNER_LINK'));

  // Aggregate baselines by board
  const byBoard = PAIRING_BOARDS.map((board) => {
    const group = baselines.filter((b) => b.board === board);
    const sum = (fn: (b: (typeof baselines)[number]) => number) => group.reduce((acc, b) => acc + fn(b), 0);
    return {
      board,
      runs: group.length,
      offeredCombineReviews: sum((b) => b.offeredCombineReviews),
      oddSlotUnpartneredCount: sum((b) => b.oddSlotUnpartneredCount),
      oneSidedLinkSamples: sum((b) => b.oneSidedLinkSamples),
      mutualLinkSamples: sum((b) => b.mutualLinkSamples),
      handoffCount: sum((b) => b.handoffCount),
      withinFormationPairedTicks: sum((b) => b.withinFormationPairedTicks),
      betweenFormationSupportedTicks: sum((b) => b.betweenFormationSupportedTicks),
      staleMetadataSamples: sum((b) => b.staleMetadataSamples),
      activeStaleRelianceSamples: sum((b) => b.activeStaleRelianceSamples),
      delegatedStaleSamples: sum((b) => b.delegatedStaleSamples),
      delegatedStaleReasons: sum((b) => b.delegatedStaleReasons),
      findingsCount: sum((b) => b.findingsCount),
      sampleActiveStale: group.find((b) => b.firstActiveStale)?.firstActiveStale ?? null,
    };
  });

  console.log(
    JSON.stringify(
      {
        study: 'neon-chain-pairing',
        distinction:
          'Within-formation pair drills (team + drill=pairs + intent=rotate) alternate individual soldiers inside one formation even with partner=-1; between-formation coordination uses order.partner for paired advance, support gap/screen, wing offset, and relief handoff.',
        units:
          'Natural samples are taken every fifth tick. Active reliance means a matching reason with a link. During holds freshLegs also requires a newly adopted leg. Orders with null issuedBy were not delegated. Matches by seat on the same board and seed repeat a world.',
        byBoard,
        interventions,
        disruptions: disruptions.map((d) => ({
          ...d,
          findingsCount: d.findings.length,
          findings: d.findings.slice(0, 3),
        })),
        brokenTraceControl: {
          entries: brokenTrace.length,
          caughtCodes: brokenCodes,
          findingsCount: brokenFindings.length,
        },
        baselines,
      },
      null,
      2,
    ),
  );
}

main();
