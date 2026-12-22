/** Whitelist the information a player receives before committing an order. */
import assert from 'node:assert/strict';
import { FIELD_RULES } from '@battlelab/scenario-schema';
import type { Council } from '../../../packages/simulation-core/src/v3/chain/review.js';
type Choice = Parameters<Council['pick']>;
export function brief([b, slot, duty, units, proposals]: Choice) {
  const { v } = b;
  assert(v.vision === 'fair-reports' && v.contest && b.fieldRevision === FIELD_RULES);
  const other = v.groups.filter((g) => g.relation === 'other');
  assert(other.length <= 1 && Boolean(other.length) === Boolean(b.contact));
  const contact = b.contact;
  if (contact)
    assert(
      contact.observed <= contact.received &&
        contact.received <= v.tick &&
        v.tick - contact.observed < 120 &&
        b.units.some((u) => u.index === contact.source) &&
        other[0].id === 'report-' + contact.source + '-' + contact.observed,
    );
  const report = contact
    ? {
        observed: contact.observed,
        received: contact.received,
        source: contact.source,
        engaged: contact.engaged,
        x: other[0].x,
        z: other[0].z,
      }
    : null;
  const friendly = b.units.map((u) => ({
    index: u.index,
    x: u.x,
    z: u.z,
    role: u.role,
    people: u.people,
    sector: u.sector,
    held: u.heldBack,
    recovering: u.retreating,
    available: u.available,
  }));
  const command = units.map((u) => u.index);
  assert(friendly.every((g) => v.groups.some((x) => x.relation === 'own' && x.index === g.index)));
  return {
    tick: v.tick,
    side: v.side,
    slot,
    duty,
    own: v.contest.own,
    other: v.contest.other,
    target: v.requiredTicks,
    minimum: v.contest.minimum,
    inside: v.own.inside,
    present: v.own.present,
    report,
    friendly,
    command,
    menu: proposals.map((p) => ('focus' in p ? [p.id, p.focus] : [p.id, slot])),
    zones: v.zones.map(({ x, z, radius, leader }) => ({ x, z, radius, leader })),
  };
}
