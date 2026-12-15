import * as THREE from 'three';

/**
 * A Three geometry, material, texture or instance batch owns dispose listeners
 * installed by the renderer that first drew it. WebGLRenderer replaces its
 * internal caches on restoration. Release those listeners while the old
 * context is lost. Keep the CPU arrays, source images and scene intact.
 */
export function releaseDeviceResources(scene: THREE.Scene) {
  const pending = new Set<{ dispose(): void }>();
  function texture(item: unknown) {
    if (item instanceof THREE.Texture && !item.isRenderTargetTexture) pending.add(item);
  }
  function material(item: THREE.Material | undefined) {
    if (!item || pending.has(item)) return;
    pending.add(item);
    for (const property of Object.values(item)) texture(property);
    if (item instanceof THREE.ShaderMaterial)
      for (const uniform of Object.values(item.uniforms)) texture(uniform.value);
  }
  texture(scene.background);
  texture(scene.environment);
  scene.traverse((node) => {
    if (node instanceof THREE.InstancedMesh) pending.add(node);
    if (node instanceof THREE.DirectionalLight) pending.add(node.shadow);
    if (
      node instanceof THREE.Mesh ||
      node instanceof THREE.Line ||
      node instanceof THREE.Points ||
      node instanceof THREE.Sprite
    ) {
      pending.add(node.geometry);
      const materials = node.material;
      if (Array.isArray(materials)) materials.forEach(material);
      else material(materials);
      material(node.customDepthMaterial);
      material(node.customDistanceMaterial);
    }
  });
  for (const item of pending) item.dispose();
}
