// Board coordinates are bounded. A two-term length needs no rescaling or
// platform-specific hypot reduction. Use the same operation order everywhere.
export function distance2(x: number, z: number) {
  return Math.sqrt(x * x + z * z);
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
