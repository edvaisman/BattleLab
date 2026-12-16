/** Resample the baked terrain only when the map changes size. Copy complete
 * RGBA pixels, preserving both endpoints even on a small, rectangular map.
 * Using ImageData avoids a canvas-to-canvas scale that crashes desktop WPE
 * WebKit on the first draw of the 126px minimap. */
export function resizeTerrain(source: ImageData, target: ImageData): void {
  const input = new Uint32Array(source.data.buffer, source.data.byteOffset, source.data.length / 4);
  const output = new Uint32Array(target.data.buffer, target.data.byteOffset, target.data.length / 4);
  const { width, height } = target;
  const cols = new Uint32Array(width);
  for (let x = 0; x < width; x++) {
    cols[x] = Math.round((width > 1 ? x / (width - 1) : 0.5) * (source.width - 1));
  }
  for (let y = 0; y < height; y++) {
    const row = Math.round((height > 1 ? y / (height - 1) : 0.5) * (source.height - 1)) * source.width;
    for (let x = 0; x < width; x++) output[y * width + x] = input[row + cols[x]];
  }
}
