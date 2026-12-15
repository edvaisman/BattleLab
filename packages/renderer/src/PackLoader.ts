import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

/** Internal packs have embedded PNGs. Decode the supplied bytes directly so
 * a concurrent navigation cannot leave WebKit fetching an expired blob URL.
 * Other glTF layouts continue through the normal Three.js decoder. */
export function packLoader() {
  return new GLTFLoader().register((parser) => ({
    name: 'BattleLab_embedded_PNG',
    loadTexture(index) {
      if (typeof createImageBitmap !== 'function') return null;
      const texture = parser.json.textures[index];
      const image = parser.json.images?.[texture.source];
      if (image?.mimeType !== 'image/png' || !Number.isInteger(image.bufferView)) return null;
      const sampler = parser.json.samplers?.[texture.sampler];
      if (
        sampler &&
        (sampler.magFilter !== 9729 ||
          sampler.minFilter !== 9987 ||
          sampler.wrapS !== 33071 ||
          sampler.wrapT !== 33071)
      )
        return null;
      return parser.getDependency('bufferView', image.bufferView).then(async (buffer: ArrayBuffer) => {
        const blob = new Blob([buffer], { type: image.mimeType });
        const bitmap = await createImageBitmap(blob, {
          premultiplyAlpha: 'none',
          colorSpaceConversion: 'none',
        });
        const map = new THREE.Texture(bitmap);
        map.name = texture.name ?? '';
        map.flipY = false;
        if (!sampler) map.wrapS = map.wrapT = THREE.RepeatWrapping;
        map.needsUpdate = true;
        return map;
      });
    },
  }));
}
