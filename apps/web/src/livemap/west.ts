import type { BattleSimulation } from '@battlelab/simulation-core';

/** Two decisions during the same pause. Neither choice implies the other.
 * The live order tape is authoritative after a receipt, a seek or a retry. */
export const westChoices = {
  west: { group: 'side0_8', order: 'supply-west', label: 'Cavalry west' },
  center: { group: 'side0_8', order: 'supply-center', label: 'Cavalry center' },
  spears: { group: 'side0_2', order: 'supply-center', label: 'Spears center' },
} as const;
export type WestChoice = keyof typeof westChoices;
export const options = Object.keys(westChoices) as WestChoice[];
export const westTick = 520;
export function westStep(world: BattleSimulation) {
  const t = world.tick;
  const early = t < westTick;
  const queued = early ? [] : world.mission!.spec.orders.filter((o) => o.tick === westTick + 1);
  const selected = options.filter((key) => {
    const { group, order } = westChoices[key];
    return queued.some((o) => o.group === group && o.order === order);
  });
  const canSend = (key: WestChoice) =>
    t === westTick && world.winnerArmyId < 0 && !queued.some((o) => o.group === westChoices[key].group);
  const label = selected.map((key) => westChoices[key].label).join(' + ');
  return {
    early,
    stop: early ? westTick : undefined,
    choosing: t === westTick && world.winnerArmyId < 0,
    selected,
    canSend,
    label,
  };
}

export function westResult(world: BattleSimulation) {
  const { label, selected } = westStep(world);
  const orders = world.mission!.spec.orders;
  const group = (id: string) => world.formations.find((f) => f.id === id)!;
  const cavalry = group(westChoices.west.group);
  const spears = group(westChoices.spears.group);
  const title = !orders.length
    ? 'Delegated both'
    : orders.length === selected.length
      ? label
      : 'Other orders';
  return {
    title,
    remaining: `Cavalry ${cavalry.aliveCount}/${cavalry.initialCount} · Spears ${spears.aliveCount}/${spears.initialCount}`,
  };
}
