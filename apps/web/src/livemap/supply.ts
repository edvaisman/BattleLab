import { SUPPLY_PHASES, SUPPLY_POSTS } from '@battlelab/scenario-schema';
import { supplied, type BattleSimulation } from '@battlelab/simulation-core';

/** Public scoreboard. The map may show faction control, never the strength
 * of an unseen enemy or who has been ordered to a location. */
export function supplyReadout(sim: BattleSimulation, host: HTMLElement) {
  const score = sim.mission?.current.score,
    supply = score?.supply;
  host.hidden = !supply;
  if (!supply || !score) return;
  const phase = SUPPLY_PHASES[supply.phase];
  const next = SUPPLY_PHASES[supply.phase + 1];
  const text = (key: string, value: string) => {
    const row = host.querySelector<HTMLElement>('[data-field="' + key + '"]')!;
    if (row.textContent !== value) row.textContent = value;
  };
  text('target', 'First to ' + sim.mission!.spec.sustain + ' points');
  text(
    'change',
    score.reason
      ? 'Final'
      : next
        ? next.name + ' in ' + Math.ceil((next.from - sim.tick) / 20) + 's'
        : Math.ceil((sim.mission!.spec.seconds * 20 - sim.tick) / 20) + 's left',
  );
  for (let i = 0; i < 5; i++) {
    const holder = score.zones[i].leader;
    const post = host.children[1].children[i] as HTMLElement;
    const color = holder === -1 ? '#75674c' : sim.scenario.armies[holder].primaryColor;
    if (post.dataset.color !== color) {
      post.dataset.color = color;
      post.style.borderColor = color;
    }
    const label = SUPPLY_POSTS[i].name + ' · ' + phase.weights[i] / 10;
    const owner = holder === -1 ? 'Unclaimed' : sim.scenario.armies[holder].name;
    const marker = holder === -1 ? '' : holder === 0 ? '● ' : '◆ ';
    if (post.textContent !== marker + label) post.textContent = marker + label;
    post.setAttribute('aria-label', label + ' points per second · ' + owner);
  }
  for (const side of [0, 1]) {
    const linked = supplied(score.zones, side);
    const msg = linked
      ? 'linked +50%'
      : score.zones[3 + side].leader === side
        ? 'needs a front'
        : 'needs depot';
    text('link' + side, (side ? '◆ North ' : '● South ') + msg);
  }
}
