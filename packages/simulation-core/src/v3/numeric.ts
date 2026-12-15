// Board coordinates are bounded. A two-term length needs no rescaling or
// platform-specific hypot reduction. Use the same operation order everywhere.
export function distance2(x: number, z: number) {
  return Math.sqrt(x * x + z * z);
}
// Passage exits were recorded with a scaled two-term norm. Math.hypot
// implementations can round the diagonal differently even for small
// inputs. Fix the reduction order here to preserve the recorded waypoints.
export function passageDistance(x: number, z: number) {
  const scale = Math.max(Math.abs(x), Math.abs(z));
  if (scale === 0) return 0;
  const a = x / scale,
    b = z / scale;
  return scale * Math.sqrt(a * a + b * b);
}
// Engines can differ by a few bits in atan2 and trigonometric functions.
// Encode headings on a turn lattice, preserving exact cardinal directions.
// This is a simulation choice. Raw snapshot comparisons still hash every bit.
const unit = Math.PI / 0x40000000;
export function heading(x: number, z: number) {
  return Math.round(Math.atan2(x, z) / unit) * unit;
}
export function sine(angle: number) {
  return Math.fround(Math.sin(angle));
}
export function cosine(angle: number) {
  return Math.fround(Math.cos(angle));
}
