import { validateScenario, type ScenarioV1 } from '@battlelab/scenario-schema';
import stonebridgeFairBridge from '../../../content/scenarios/neon-stonebridge/stonebridge_fair_bridge.battlelab.json' with { type: 'json' };
import stonebridgeFairFord from '../../../content/scenarios/neon-stonebridge/stonebridge_fair_ford.battlelab.json' with { type: 'json' };
import lanternRelay from '../../../content/scenarios/neon/lantern_relay.battlelab.json' with { type: 'json' };
import leagueGames from '../../../content/scenarios/neon/league_games.battlelab.json' with { type: 'json' };
import marinePlatoonPeer from '../../../content/scenarios/neon/marine_platoon_peer.battlelab.json' with { type: 'json' };
import reedCrossing from '../../../content/scenarios/neon/reed_crossing.battlelab.json' with { type: 'json' };
import valleySeals from '../../../content/scenarios/neon/valley_seals.battlelab.json' with { type: 'json' };
import bellstoneWatch250 from '../../../content/scenarios/neon-bellstone/bellstone_watch_250.battlelab.json' with { type: 'json' };
import bellstoneWatchOpenControl from '../../../content/scenarios/neon-bellstone/bellstone_watch_open_control.battlelab.json' with { type: 'json' };
import northMarketMounted1000 from '../../../content/scenarios/neon-bellstone/north_market_mounted_1000.battlelab.json' with { type: 'json' };
import northMarketMountedOpenControl from '../../../content/scenarios/neon-bellstone/north_market_mounted_open_control.battlelab.json' with { type: 'json' };
import northMarketPeer40V40 from '../../../content/scenarios/neon-bellstone/north_market_peer_40v40.battlelab.json' with { type: 'json' };
import northMarketPeerOpenControl from '../../../content/scenarios/neon-bellstone/north_market_peer_open_control.battlelab.json' with { type: 'json' };

import longOrchardWooded from '../../../content/scenarios/neon-long-orchard/long_orchard_wooded.battlelab.json' with { type: 'json' };
import longOrchardClearing from '../../../content/scenarios/neon-long-orchard/long_orchard_clearing.battlelab.json' with { type: 'json' };
import windmillRidgeHill from '../../../content/scenarios/neon-windmill-ridge/windmill_ridge_hill.battlelab.json' with { type: 'json' };
import windmillRidgeFlat from '../../../content/scenarios/neon-windmill-ridge/windmill_ridge_flat.battlelab.json' with { type: 'json' };
import fourBellsStandard from '../../../content/scenarios/neon-four-bells/four_bells_standard.battlelab.json' with { type: 'json' };
import fourBellsMirrored from '../../../content/scenarios/neon-four-bells/four_bells_mirrored.battlelab.json' with { type: 'json' };
import oldCourthouseOpen from '../../../content/scenarios/neon-old-courthouse/old_courthouse_open.battlelab.json' with { type: 'json' };
import oldCourthouseDouble from '../../../content/scenarios/neon-old-courthouse/old_courthouse_double.battlelab.json' with { type: 'json' };
import saltPlainStandard from '../../../content/scenarios/neon-salt-plain/salt_plain_standard.battlelab.json' with { type: 'json' };
import saltPlainSwapped from '../../../content/scenarios/neon-salt-plain/salt_plain_swapped.battlelab.json' with { type: 'json' };

import andeanRunners from '../../../content/scenarios/neon-andean-runners/andean_runners.battlelab.json' with { type: 'json' };
import brassIndigo from '../../../content/scenarios/neon-brass-indigo/brass_indigo.battlelab.json' with { type: 'json' };
import closingTimeHard from '../../../content/scenarios/neon-closing-time/closing_time_hard.battlelab.json' with { type: 'json' };
import closingTimeStandard from '../../../content/scenarios/neon-closing-time/closing_time_standard.battlelab.json' with { type: 'json' };
import glassworks from '../../../content/scenarios/neon-glassworks/glassworks.battlelab.json' with { type: 'json' };
import heianFestival from '../../../content/scenarios/neon-heian-festival/heian_festival.battlelab.json' with { type: 'json' };
import hillObservatory from '../../../content/scenarios/neon-hill-observatory/hill_observatory.battlelab.json' with { type: 'json' };
import lanternTrainHard from '../../../content/scenarios/neon-lantern-train/lantern_train_hard.battlelab.json' with { type: 'json' };
import lanternTrainStandard from '../../../content/scenarios/neon-lantern-train/lantern_train_standard.battlelab.json' with { type: 'json' };
import lastFerryHard from '../../../content/scenarios/neon-last-ferry/last_ferry_hard.battlelab.json' with { type: 'json' };
import lastFerryStandard from '../../../content/scenarios/neon-last-ferry/last_ferry_standard.battlelab.json' with { type: 'json' };
import lateRomanCouriers from '../../../content/scenarios/neon-late-roman-couriers/late_roman_couriers.battlelab.json' with { type: 'json' };
import missingBannerHard from '../../../content/scenarios/neon-missing-banner/missing_banner_hard.battlelab.json' with { type: 'json' };
import missingBannerStandard from '../../../content/scenarios/neon-missing-banner/missing_banner_standard.battlelab.json' with { type: 'json' };
import ochreStation from '../../../content/scenarios/neon-ochre-station/ochre_station.battlelab.json' with { type: 'json' };
import purpleGate from '../../../content/scenarios/neon-purple-gate/purple_gate.battlelab.json' with { type: 'json' };
import roadPorters from '../../../content/scenarios/neon-road-porters/road_porters.battlelab.json' with { type: 'json' };
import sahelCaravan from '../../../content/scenarios/neon-sahel-caravan/sahel_caravan.battlelab.json' with { type: 'json' };
import whiteCliffs from '../../../content/scenarios/neon-white-cliffs/white_cliffs.battlelab.json' with { type: 'json' };

// These are authored pairs. A comparison must never silently turn a multi-zone
// game into a single-zone game, remove an order, or rewrite the running setup.
const pairs = [
  [{ game: stonebridgeFairBridge, label: 'Central bridge' }, { game: stonebridgeFairFord, label: 'West ford' }],
  [{ game: longOrchardWooded, label: 'Wooded valley' }, { game: longOrchardClearing, label: 'Clearing' }],
  [{ game: windmillRidgeHill, label: 'Hilltop' }, { game: windmillRidgeFlat, label: 'Flat ground' }],
  [{ game: fourBellsStandard, label: 'Original start' }, { game: fourBellsMirrored, label: 'Mirrored start' }],
  [{ game: oldCourthouseOpen, label: 'Open gate' }, { game: oldCourthouseDouble, label: 'Wider opening' }],
  [{ game: saltPlainStandard, label: 'Original colors' }, { game: saltPlainSwapped, label: 'Swap names and colors' }],
  [{ game: bellstoneWatch250, label: 'Town' }, { game: bellstoneWatchOpenControl, label: 'Open field' }],
  [{ game: northMarketMounted1000, label: 'District' }, { game: northMarketMountedOpenControl, label: 'Open field' }],
  [{ game: northMarketPeer40V40, label: 'District' }, { game: northMarketPeerOpenControl, label: 'Open field' }],
  [{ game: closingTimeStandard, label: 'Standard' }, { game: closingTimeHard, label: 'Curfew Rush' }],
  [{ game: lanternTrainStandard, label: 'Standard' }, { game: lanternTrainHard, label: 'Heavy Resistance' }],
  [{ game: lastFerryStandard, label: 'Standard' }, { game: lastFerryHard, label: 'High Pressure' }],
  [{ game: missingBannerStandard, label: 'Standard' }, { game: missingBannerHard, label: 'Delayed Reserve' }],
] as const;
const singles = [lanternRelay, leagueGames, marinePlatoonPeer, reedCrossing, valleySeals, andeanRunners, brassIndigo, glassworks, heianFestival, hillObservatory, lateRomanCouriers, ochreStation, purpleGate, roadPorters, sahelCaravan, whiteCliffs];

export function comparisonFor(id: string) {
  for (const [a, b] of pairs) {
    if (id === a.game.id) return b;
    if (id === b.game.id) return a;
  }
}

const scenarios = [...pairs.flatMap(([a,b]) => [a.game,b.game]), ...singles];
// Load a new validated copy on selection so editing cannot change a later run.
export const extraGames = new Map(scenarios.map(raw => [raw.id, raw] as const));

export function extraGame(id: string, version: 'reference' | 'matched' = 'reference'): ScenarioV1 | undefined {
  const data = extraGames.get(id);
  if (!data) return;
  const result = validateScenario(data);
  if (!result.ok || !result.value) throw Error(result.errors.join(', '));
  const game = result.value;
  // Before the points release four collection links put a visiting group
  // on the other team. Reproduce those links only, never new starts or JSON.
  if (version === 'reference') {
    const historical = new Map([
      ['neon_league_games', 'car_center'],
      ['neon_valley_seals', 'cin_center'],
      ['neon_reed_crossing', 'ht_shield'],
      ['neon_lantern_relay', 'cob_runners'],
    ]).get(id);
    if (historical) {
      game.formations.find((f) => f.id === historical)!.armyId = 0;
      delete game.mission!.scoring;
      game.mission!.sustain = 15;
    }
  }
  return game;
}
