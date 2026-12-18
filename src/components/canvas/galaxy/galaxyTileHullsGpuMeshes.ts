import * as THREE from 'three';
import {
  GALAXY_CONFIDENCE_FLOAT_CONFIRMED,
  type GalaxyEllipsoidInstanceBatch,
  type GalaxyHullPatternMode,
  type GalaxyMergedMeshChunk,
} from '../../../services/galaxy/galaxyTileStreamer';
import { NOOP_RAYCAST } from '../engineConfig';
import { CartographicHullMaterial } from '../materials/CartographicHullMaterial';
import { CARTOGRAPHIC_HULL_DEFAULT_OUTSIDE_ALPHA_SCALE } from '../materials/cartographicHullShaders';

const GALAXY_HULL_NEAR_FADE: readonly [number, number] = [0.08, 0.35];
const GALAXY_HULL_ZOOM_FADE: readonly [number, number] = [0.55, 6.0];
const GALAXY_HULL_CLOSE_OPACITY_SCALE = 0.72;
const GALAXY_HULL_OPACITY_SCALE = 1.0;
const RENDER_ORDER_HULLS = -2;

export interface LodGpuBucket {
  revision: number;
  readonly meshes: THREE.Mesh[];
  readonly instancedMeshes: THREE.InstancedMesh[];
}

export function createLodGpuBucket(): LodGpuBucket {
  return { revision: 0, meshes: [], instancedMeshes: [] };
}

export function createPooledHullMaterial(
  patternMode: GalaxyHullPatternMode,
  instanced: boolean,
  useVertexConfidence: boolean,
): CartographicHullMaterial {
  return new CartographicHullMaterial({
    patternMode,
    instanced,
    useVertexConfidence,
    confidence: GALAXY_CONFIDENCE_FLOAT_CONFIRMED,
    nearFadeRange: GALAXY_HULL_NEAR_FADE,
    zoomFadeRange: GALAXY_HULL_ZOOM_FADE,
    closeOpacityScale: GALAXY_HULL_CLOSE_OPACITY_SCALE,
    opacityScale: GALAXY_HULL_OPACITY_SCALE,
    outsideAlphaScale: CARTOGRAPHIC_HULL_DEFAULT_OUTSIDE_ALPHA_SCALE,
    side: THREE.DoubleSide,
  });
}

export function buildChunkMesh(
  chunk: GalaxyMergedMeshChunk,
  material: CartographicHullMaterial,
  bucket: LodGpuBucket,
): THREE.Mesh {
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(chunk.positionsKpc, 3));
  geom.setAttribute('normal', new THREE.BufferAttribute(chunk.normals, 3));
  geom.setAttribute('aConfidence', new THREE.BufferAttribute(chunk.aConfidence, 1));
  geom.setIndex(new THREE.BufferAttribute(chunk.indices, 1));
  geom.computeBoundingSphere();

  const mesh = new THREE.Mesh(geom, material);
  mesh.raycast = NOOP_RAYCAST;
  mesh.renderOrder = RENDER_ORDER_HULLS;
  bucket.meshes.push(mesh);
  return mesh;
}

export function buildEllipsoidInstancedMesh(
  unitSphereGeometry: THREE.SphereGeometry,
  batch: GalaxyEllipsoidInstanceBatch,
  material: CartographicHullMaterial,
  bucket: LodGpuBucket,
): THREE.InstancedMesh {
  const geom = unitSphereGeometry.clone();
  geom.setAttribute('aConfidence', new THREE.InstancedBufferAttribute(batch.aConfidence, 1));

  const instMesh = new THREE.InstancedMesh(geom, material, batch.count);
  if (instMesh.instanceMatrix.array instanceof Float32Array) {
    instMesh.instanceMatrix.array.set(batch.instanceMatrices);
  }
  instMesh.instanceMatrix.needsUpdate = true;
  instMesh.count = batch.count;
  instMesh.frustumCulled = false;
  instMesh.raycast = NOOP_RAYCAST;
  instMesh.renderOrder = RENDER_ORDER_HULLS;
  bucket.instancedMeshes.push(instMesh);
  return instMesh;
}

export function disposeLodBucket(bucket: LodGpuBucket, group: THREE.Group | null): void {
  for (let i = 0; i < bucket.meshes.length; i++) {
    const mesh = bucket.meshes[i];
    if (!mesh) continue;
    mesh.geometry.dispose();
    group?.remove(mesh);
  }
  for (let i = 0; i < bucket.instancedMeshes.length; i++) {
    const instMesh = bucket.instancedMeshes[i];
    if (!instMesh) continue;
    instMesh.geometry.dispose();
    instMesh.dispose();
    group?.remove(instMesh);
  }
  bucket.meshes.length = 0;
  bucket.instancedMeshes.length = 0;
}
