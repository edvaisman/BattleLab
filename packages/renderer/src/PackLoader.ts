import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

/** Internal packs have embedded PNGs. Decode the supplied bytes directly so
 * a concurrent navigation cannot leave WebKit fetching an expired blob URL.
 * Other glTF layouts continue through the normal Three.js decoder. */
export function packLoader() {
  return new GLTFLoader().register((parser) => ({
    name: 'BattleLab_embedded_PNG',
    loadTexture(index) {
      if (typeof Image !== 'function') return null;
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
        // Some WebKit builds implement createImageBitmap(Blob) through another
        // document-scoped URL. A data URL stays self-contained during reload.
        const encoded: string[] = [];
        const bytes = new Uint8Array(buffer);
        const step = 3 * 4096;
        for (let i = 0; i < bytes.length; i += step)
          encoded.push(btoa(String.fromCharCode(...bytes.subarray(i, i + step))));
        const bitmap = new Image();
        bitmap.src = 'data:image/png;base64,' + encoded.join('');
        await bitmap.decode();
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
