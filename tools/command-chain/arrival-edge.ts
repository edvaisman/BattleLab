/** At every review Mission.prepare has just updated the centroid. The end
 * of the preceding tick can still have the previous coordinate (up to five
 * ticks old). Check the last distance before overwriting the accepted goal. */
export interface Edge {
  tick: number;
  unit: string;
  distance: number;
  decision: 'replaced' | 'kept';
}
export function atReview(
  events: Edge[] | undefined,
  tick: number,
  f: { id: string; centroidX: number; centroidZ: number },
  target: { x: number; z: number },
  decision: Edge['decision'],
) {
  if (!events) return;
  const distance = Math.hypot(f.centroidX - target.x, f.centroidZ - target.z);
  if (distance <= 12) events.push({ tick, unit: f.id, distance, decision });
}
