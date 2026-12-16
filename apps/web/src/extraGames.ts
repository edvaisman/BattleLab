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

// Load a new validated copy on selection so editing cannot change a later run.
export const extraGames = new Map(
  [
    stonebridgeFairBridge,
    stonebridgeFairFord,
    lanternRelay,
    leagueGames,
    marinePlatoonPeer,
    reedCrossing,
    valleySeals,
    bellstoneWatch250,
    bellstoneWatchOpenControl,
    northMarketMounted1000,
    northMarketMountedOpenControl,
    northMarketPeer40V40,
    northMarketPeerOpenControl,
  ].map((raw) => [raw.id, raw] as const),
);
export function extraGame(id: string): ScenarioV1 | undefined {
  const data = extraGames.get(id);
  if (!data) return;
  const result = validateScenario(data);
  if (!result.ok || !result.value) throw Error(result.errors.join(', '));
  return result.value;
}
