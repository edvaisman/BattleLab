import {
  COMMODITIES,
  type Commodity,
  type CommodityConservation,
  type ConservationLedger,
  type DepotState,
  type SupplyBundle,
  type UnitState,
} from './types.js';

export function zeroBundle(): SupplyBundle {
  return { ammo: 0, rations: 0, fuel: 0, medkits: 0 };
}

export function cloneBundle(b: SupplyBundle): SupplyBundle {
  return {
    ammo: b.ammo,
    rations: b.rations,
    fuel: b.fuel,
    medkits: b.medkits,
  };
}

export function sumBundle(b: SupplyBundle): number {
  return b.ammo + b.rations + b.fuel + b.medkits;
}

export function assertNonNegativeInt(value: number, label: string): number {
  if (!Number.isFinite(value) || !Number.isInteger(value) || value < 0) {
    throw new Error(`D77 conservation invariant violation: ${label} must be a non-negative integer, got ${value}`);
  }
  return value;
}

export function addBundleInto(target: SupplyBundle, delta: SupplyBundle): void {
  for (const c of COMMODITIES) {
    const d = assertNonNegativeInt(delta[c], `add.${c}`);
    target[c] = assertNonNegativeInt(target[c] + d, `target.${c}`);
  }
}

export function transferBundle(
  from: SupplyBundle,
  to: SupplyBundle,
  amount: SupplyBundle,
  context: string,
): void {
  for (const c of COMMODITIES) {
    const qty = assertNonNegativeInt(amount[c], `${context}.${c}`);
    if (from[c] < qty) {
      throw new Error(
        `D77 conservation transfer underflow (${context}.${c}): available=${from[c]}, requested=${qty}`,
      );
    }
    from[c] -= qty;
    to[c] += qty;
  }
}

export function consumeCommodity(
  from: SupplyBundle,
  consumedSink: SupplyBundle,
  commodity: Commodity,
  requested: number,
): number {
  const req = assertNonNegativeInt(requested, `consume.${commodity}`);
  const actual = Math.min(from[commodity], req);
  from[commodity] -= actual;
  consumedSink[commodity] += actual;
  return actual;
}

export function loseCommodity(
  from: SupplyBundle,
  lostSink: SupplyBundle,
  commodity: Commodity,
  requested: number,
): number {
  const req = assertNonNegativeInt(requested, `lose.${commodity}`);
  const actual = Math.min(from[commodity], req);
  from[commodity] -= actual;
  lostSink[commodity] += actual;
  return actual;
}

/**
 * Computes exact integer supply conservation across all commodities:
 * spawned === inDepot + inTransit + delivered + consumed + lost
 */
export function computeConservationLedger(
  spawned: SupplyBundle,
  depots: DepotState[],
  units: UnitState[],
  delivered: SupplyBundle,
  consumed: SupplyBundle,
  lost: SupplyBundle,
): ConservationLedger {
  const byCommodity = {} as Record<Commodity, CommodityConservation>;
  let totalSpawned = 0;
  let totalInDepot = 0;
  let totalInTransit = 0;
  let totalDelivered = 0;
  let totalConsumed = 0;
  let totalLost = 0;
  let totalDrift = 0;
  let ok = true;

  for (const c of COMMODITIES) {
    const s = assertNonNegativeInt(spawned[c], `spawned.${c}`);
    let inDepot = 0;
    for (const d of depots) {
      inDepot += assertNonNegativeInt(d.stock[c], `depot(${d.id}).${c}`);
    }
    let inTransit = 0;
    for (const u of units) {
      inTransit += assertNonNegativeInt(u.cargo[c], `unit(${u.id}).cargo.${c}`);
      inTransit += assertNonNegativeInt(u.internalSupplies[c], `unit(${u.id}).internal.${c}`);
    }
    const del = assertNonNegativeInt(delivered[c], `delivered.${c}`);
    const con = assertNonNegativeInt(consumed[c], `consumed.${c}`);
    const lst = assertNonNegativeInt(lost[c], `lost.${c}`);
    const accounted = inDepot + inTransit + del + con + lst;
    const drift = accounted - s;
    const cOk = drift === 0;
    if (!cOk) ok = false;

    byCommodity[c] = {
      spawned: s,
      inDepot,
      inTransit,
      delivered: del,
      consumed: con,
      lost: lst,
      drift,
      ok: cOk,
    };

    totalSpawned += s;
    totalInDepot += inDepot;
    totalInTransit += inTransit;
    totalDelivered += del;
    totalConsumed += con;
    totalLost += lst;
    totalDrift += Math.abs(drift);
  }

  return {
    byCommodity,
    totalSpawned,
    totalInDepot,
    totalInTransit,
    totalDelivered,
    totalConsumed,
    totalLost,
    totalDrift,
    ok,
  };
}

export function assertConservationLedger(ledger: ConservationLedger): void {
  if (!ledger.ok || ledger.totalDrift !== 0) {
    const details = COMMODITIES.filter((c) => !ledger.byCommodity[c].ok)
      .map((c) => `${c}: drift=${ledger.byCommodity[c].drift}`)
      .join(', ');
    throw new Error(`D77 exact integer conservation drift detected: ${details}`);
  }
}
