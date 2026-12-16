import {
  isTravellingKit,
  marineEligible,
  outfitKeys,
  outfits,
  type AppearanceCast,
  type BattleRenderer,
} from '@battlelab/renderer';
import type { BattleSimulation } from '@battlelab/simulation-core';

/** Only offer costumes with a compatible, automatically dressed group.
 * Preferences survive reset/seek but never replace the next game's cast. */
export function configureCast(sim: BattleSimulation, renderer: BattleRenderer) {
  const game = sim.scenario;
  const cast = document.getElementById('m-cast') as HTMLSelectElement;
  const side = document.getElementById('m-outfit-side') as HTMLSelectElement;
  const sameGame = cast.dataset.game === game.id;
  const preference = sameGame
    ? cast.value
    : !cast.dataset.game
      ? new URLSearchParams(location.search).get('cast')
      : null;
  const foot = new Set<number>();
  const riders = new Set<number>();
  sim.mission?.current.groups.forEach((g, i) => {
    const f = game.formations[i];
    if (f.model && f.model !== 'auto') return;
    if (g.profile.rider) riders.add(f.armyId);
    else if (marineEligible(f)) foot.add(f.armyId);
  });
  const choices = new Map<AppearanceCast, string>([['stock', 'Original models']]);
  if (foot.size) choices.set('marine_platoon', 'Marine platoon · Squad badges');
  if (riders.size) choices.set('mongol_host', 'Mongol riders');
  if (foot.size && riders.size) choices.set('bellstone', 'Marines and Mongol riders');
  const custom = game.id.startsWith('custom_');
  const themed =
    game.mission?.kind === 'occupation' ||
    game.id.includes('bellstone') ||
    game.id.startsWith('neon_north_market_') ||
    game.id.startsWith('neon_stonebridge_');
  const modern = foot.size && (themed || (custom && game.armies.some((a) => a.name === 'Marine platoon')));
  const steppe =
    riders.size && (themed || (custom && game.armies.some((a) => a.factionId === 'steppe_nomads')));
  let initial: AppearanceCast = modern
    ? steppe
      ? 'bellstone'
      : 'marine_platoon'
    : steppe
      ? 'mongol_host'
      : 'stock';
  for (const key of outfitKeys) {
    const outfit = outfits[key];
    if (!(outfit.riding ? riders : foot).size) continue;
    choices.set(key, outfit.label);
    if (outfit.game === game.id) initial = key;
  }
  cast.replaceChildren(...Array.from(choices, ([id, label]) => new Option(label, id)));
  cast.dataset.game = game.id;
  cast.value = preference && choices.has(preference as AppearanceCast) ? preference : initial;
  document.getElementById('m-cast-field')!.hidden = choices.size < 2;
  function apply(reload: boolean, keepSide: boolean) {
    const id = cast.value as AppearanceCast;
    const selected = keepSide ? side.value : '';
    side.replaceChildren();
    if (isTravellingKit(id)) {
      const available = outfits[id].riding ? riders : foot;
      for (const i of [...available].sort()) side.add(new Option(game.armies[i].name, String(i)));
      if (available.size > 1) side.add(new Option('Both sides', '-1'));
      if (selected && Array.from(side.options).some((o) => o.value === selected)) side.value = selected;
    }
    document.getElementById('m-outfit-field')!.hidden = side.options.length <= 1;
    renderer.setAppearanceCast(id, reload ? sim : undefined, side.value ? Number(side.value) : -1);
  }
  cast.onchange = () => apply(true, false);
  side.onchange = () => apply(true, true);
  apply(false, sameGame);
}
