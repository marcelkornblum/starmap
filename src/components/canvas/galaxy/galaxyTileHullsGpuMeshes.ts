import * as THREE from 'three';
import { GALAXY_CONFIDENCE_FLOAT_CONFIRMED } from '../../../config/galacticConstants';
import {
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
const CONSTRAINED_SUBPIXEL_MESH_APERTURE_RATIO = 0.05;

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
  meshSide: THREE.Side = THREE.DoubleSide,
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
    side: instanced ? THREE.FrontSide : meshSide,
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
  const bs = geom.boundingSphere;
  if (bs && chunk.positionsKpc.length >= 3) {
    const pos = chunk.positionsKpc;
    const idx = chunk.indices;
    let minCenterBoundSq = Number.POSITIVE_INFINITY;
    let minOriginBoundSq = Number.POSITIVE_INFINITY;

    if (idx.length >= 3) {
      for (let i = 0; i + 2 < idx.length; i += 3) {
        const a = (idx[i] ?? 0) * 3;
        const b = (idx[i + 1] ?? 0) * 3;
        const c = (idx[i + 2] ?? 0) * 3;
        const ax = pos[a] ?? 0, ay = pos[a + 1] ?? 0, az = pos[a + 2] ?? 0;
        const bx = pos[b] ?? 0, by = pos[b + 1] ?? 0, bz = pos[b + 2] ?? 0;
        const cx = pos[c] ?? 0, cy = pos[c + 1] ?? 0, cz = pos[c + 2] ?? 0;
        const d0Sq = (ax - bs.center.x) ** 2 + (ay - bs.center.y) ** 2 + (az - bs.center.z) ** 2;
        const d1Sq = (bx - bs.center.x) ** 2 + (by - bs.center.y) ** 2 + (bz - bs.center.z) ** 2;
        const d2Sq = (cx - bs.center.x) ** 2 + (cy - bs.center.y) ** 2 + (cz - bs.center.z) ** 2;
        const o0Sq = ax * ax + ay * ay + az * az;
        const o1Sq = bx * bx + by * by + bz * bz;
        const o2Sq = cx * cx + cy * cy + cz * cz;
        const e01Sq = (ax - bx) ** 2 + (ay - by) ** 2 + (az - bz) ** 2;
        const e12Sq = (bx - cx) ** 2 + (by - cy) ** 2 + (bz - cz) ** 2;
        const e20Sq = (cx - ax) ** 2 + (cy - ay) ** 2 + (cz - az) ** 2;
        const triMaxEdgeThird = Math.max(e01Sq, e12Sq, e20Sq) / 3;
        const triCenterBound = Math.max(0, Math.min(d0Sq, d1Sq, d2Sq) - triMaxEdgeThird);
        const triOriginBound = Math.max(0, Math.min(o0Sq, o1Sq, o2Sq) - triMaxEdgeThird);
        if (triCenterBound < minCenterBoundSq) minCenterBoundSq = triCenterBound;
        if (triOriginBound < minOriginBoundSq) minOriginBoundSq = triOriginBound;
      }
    } else {
      for (let i = 0; i < pos.length; i += 3) {
        const px = pos[i] ?? 0, py = pos[i + 1] ?? 0, pz = pos[i + 2] ?? 0;
        const dSq = (px - bs.center.x) ** 2 + (py - bs.center.y) ** 2 + (pz - bs.center.z) ** 2;
        const oSq = px * px + py * py + pz * pz;
        if (dSq < minCenterBoundSq) minCenterBoundSq = dSq;
        if (oSq < minOriginBoundSq) minOriginBoundSq = oSq;
      }
    }

    geom.userData.innerClearRadius = Number.isFinite(minCenterBoundSq) ? Math.sqrt(minCenterBoundSq) : 0;
    geom.userData.originClearRadius = Number.isFinite(minOriginBoundSq) ? Math.sqrt(minOriginBoundSq) : 0;
  }

  const mesh = new THREE.Mesh(geom, material);
  mesh.raycast = NOOP_RAYCAST;
  mesh.renderOrder = RENDER_ORDER_HULLS;
  bucket.meshes.push(mesh);
  return mesh;
}

export function updateLodBucketVisibility(
  bucket: LodGpuBucket,
  focusPoint: THREE.Vector3,
  safeAperture: number,
  hideInstancedEllipsoids = false,
): void {
  const farEdge = 6.5 * safeAperture;
  const dOrigin = focusPoint.length();
  for (let i = 0; i < bucket.meshes.length; i++) {
    const mesh = bucket.meshes[i];
    const bs = mesh?.geometry?.boundingSphere;
    if (!mesh || !bs) continue;
    const d = focusPoint.distanceTo(bs.center);
    const innerClear = typeof mesh.geometry.userData?.innerClearRadius === 'number'
      ? mesh.geometry.userData.innerClearRadius
      : 0;
    const originClear = typeof mesh.geometry.userData?.originClearRadius === 'number'
      ? mesh.geometry.userData.originClearRadius
      : 0;
    mesh.visible = !(
      d - bs.radius >= farEdge ||
      innerClear - d >= farEdge ||
      originClear - dOrigin >= farEdge ||
      (hideInstancedEllipsoids && bs.radius < safeAperture * CONSTRAINED_SUBPIXEL_MESH_APERTURE_RATIO)
    );
  }
  for (let i = 0; i < bucket.instancedMeshes.length; i++) {
    const inst = bucket.instancedMeshes[i];
    if (inst) inst.visible = !hideInstancedEllipsoids;
  }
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
