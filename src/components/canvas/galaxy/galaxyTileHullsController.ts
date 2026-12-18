import * as THREE from 'three';
import {
  GalaxyTileStreamer,
  MAX_GALAXY_HULL_DRAW_CALLS,
  type GalaxyConfidenceTier,
  type GalaxyEllipsoidInstanceBatch,
  type GalaxyHullBatchSnapshot,
  type GalaxyHullPatternMode,
  type GalaxyMergedMeshChunk,
  type GalaxyTileStreamerOptions,
} from '../../../services/galaxy/galaxyTileStreamer';
import type { GalaxyShardsIndexManifest } from '../../../types/galaxyShards';
import type { GalaxyTileEntityMetadata } from '../../../utils/galaxyTileCodec';
import { NOOP_RAYCAST } from '../engineConfig';
import { CartographicHullMaterial } from '../materials/CartographicHullMaterial';
import { CARTOGRAPHIC_HULL_DEFAULT_OUTSIDE_ALPHA_SCALE } from '../materials/cartographicHullShaders';

const GALAXY_HULL_NEAR_FADE: readonly [number, number] = [0.08, 0.35];
const GALAXY_HULL_ZOOM_FADE: readonly [number, number] = [0.55, 6.0];
const GALAXY_HULL_CLOSE_OPACITY_SCALE = 0.72;
const GALAXY_HULL_OPACITY_SCALE = 1.0;
const RENDER_ORDER_HULLS = -2;
const DEFAULT_APERTURE_KPC = 3.0;
const DEFAULT_CAM_DIST_KPC = 28.0;
const CONFIDENCE_CONFIRMED = 1.0;
const CONFIDENCE_CANDIDATE = 0.67;
const CONFIDENCE_PROJECTED = 0.33;
const SPHERE_WIDTH_SEGMENTS = 20;
const SPHERE_HEIGHT_SEGMENTS = 14;

function createPooledMaterial(
  patternMode: GalaxyHullPatternMode,
  instanced: boolean,
  confidence: number,
): CartographicHullMaterial {
  return new CartographicHullMaterial({
    patternMode,
    instanced,
    confidence,
    nearFadeRange: GALAXY_HULL_NEAR_FADE,
    zoomFadeRange: GALAXY_HULL_ZOOM_FADE,
    closeOpacityScale: GALAXY_HULL_CLOSE_OPACITY_SCALE,
    opacityScale: GALAXY_HULL_OPACITY_SCALE,
    outsideAlphaScale: CARTOGRAPHIC_HULL_DEFAULT_OUTSIDE_ALPHA_SCALE,
    side: THREE.DoubleSide,
  });
}

export class GalaxyTileHullsController {
  private readonly streamer: GalaxyTileStreamer;
  private readonly unitSphereGeometry: THREE.SphereGeometry;
  private readonly cloudConfirmedMat: CartographicHullMaterial;
  private readonly cloudCandidateMat: CartographicHullMaterial;
  private readonly cloudProjectedMat: CartographicHullMaterial;
  private readonly cavityConfirmedMat: CartographicHullMaterial;
  private readonly cavityCandidateMat: CartographicHullMaterial;
  private readonly cavityProjectedMat: CartographicHullMaterial;
  private readonly cloudInstancedMat: CartographicHullMaterial;
  private readonly cavityInstancedMat: CartographicHullMaterial;
  private readonly cloudMaterials: readonly CartographicHullMaterial[];
  private readonly cavityMaterials: readonly CartographicHullMaterial[];
  private readonly allMaterials: readonly CartographicHullMaterial[];
  private readonly activeGeometries: THREE.BufferGeometry[] = [];
  private activeGroup: THREE.Group | null = null;
  private readonly defaultGetMaxUploads: (() => number) | undefined;
  private fetchImplOverride: typeof fetch | undefined;
  private maxUploadsOverride: (() => number) | undefined;
  private onActiveEntitiesChange: ((entities: readonly GalaxyTileEntityMetadata[]) => void) | undefined;
  private lastNotifiedRevision = -1;
  private pendingNotificationScheduled = false;
  private isDisposed = false;
  private readonly notifyEntitiesTask: () => void;

  constructor(streamerOptions: GalaxyTileStreamerOptions = {}) {
    this.fetchImplOverride = streamerOptions.fetchImpl;
    this.defaultGetMaxUploads = streamerOptions.getMaxUploadsPerFrame;
    this.streamer = new GalaxyTileStreamer({
      ...streamerOptions,
      fetchImpl: (input, init) => (this.fetchImplOverride ?? fetch)(input, init),
      getMaxUploadsPerFrame: () => {
        if (this.maxUploadsOverride) return this.maxUploadsOverride();
        if (this.defaultGetMaxUploads) return this.defaultGetMaxUploads();
        return 1;
      },
    });
    this.unitSphereGeometry = new THREE.SphereGeometry(
      1,
      SPHERE_WIDTH_SEGMENTS,
      SPHERE_HEIGHT_SEGMENTS,
    );

    this.cloudConfirmedMat = createPooledMaterial('cloud-hachure', false, CONFIDENCE_CONFIRMED);
    this.cloudCandidateMat = createPooledMaterial('cloud-hachure', false, CONFIDENCE_CANDIDATE);
    this.cloudProjectedMat = createPooledMaterial('cloud-hachure', false, CONFIDENCE_PROJECTED);
    this.cavityConfirmedMat = createPooledMaterial('cavity-hatch', false, CONFIDENCE_CONFIRMED);
    this.cavityCandidateMat = createPooledMaterial('cavity-hatch', false, CONFIDENCE_CANDIDATE);
    this.cavityProjectedMat = createPooledMaterial('cavity-hatch', false, CONFIDENCE_PROJECTED);
    this.cloudInstancedMat = createPooledMaterial('cloud-hachure', true, CONFIDENCE_CONFIRMED);
    this.cavityInstancedMat = createPooledMaterial('cavity-hatch', true, CONFIDENCE_CONFIRMED);

    this.cloudMaterials = [
      this.cloudConfirmedMat,
      this.cloudCandidateMat,
      this.cloudProjectedMat,
      this.cloudInstancedMat,
    ];
    this.cavityMaterials = [
      this.cavityConfirmedMat,
      this.cavityCandidateMat,
      this.cavityProjectedMat,
      this.cavityInstancedMat,
    ];
    this.allMaterials = [...this.cloudMaterials, ...this.cavityMaterials];

    this.notifyEntitiesTask = () => {
      this.pendingNotificationScheduled = false;
      if (this.isDisposed || !this.onActiveEntitiesChange) return;
      const snapshot = this.streamer.getBatchSnapshot();
      if (snapshot.revision === this.lastNotifiedRevision) return;
      this.lastNotifiedRevision = snapshot.revision;
      this.onActiveEntitiesChange(snapshot.activeEntities);
    };
  }

  attachGroup(group: THREE.Group | null): void {
    this.activeGroup = group;
  }

  setOnActiveEntitiesChange(
    callback: ((entities: readonly GalaxyTileEntityMetadata[]) => void) | undefined,
  ): void {
    this.onActiveEntitiesChange = callback;
  }

  setFetchImpl(fetchImpl: typeof fetch | undefined): void {
    this.fetchImplOverride = fetchImpl;
  }

  setGetMaxUploadsPerFrame(getMaxUploads: (() => number) | undefined): void {
    this.maxUploadsOverride = getMaxUploads;
  }

  setManifest(manifest: GalaxyShardsIndexManifest): void {
    if (this.isDisposed) return;
    this.streamer.setManifest(manifest);
  }

  updateColors(
    categoryPlanet: string,
    stateFocus: string,
    categoryOrbit: string,
    gridSecondaryColor: string,
  ): void {
    if (this.isDisposed) return;
    for (let i = 0; i < this.cloudMaterials.length; i++) {
      const mat = this.cloudMaterials[i];
      if (!mat) continue;
      mat.setColor(categoryPlanet);
      mat.setSecondaryColor(stateFocus);
    }
    for (let i = 0; i < this.cavityMaterials.length; i++) {
      const mat = this.cavityMaterials[i];
      if (!mat) continue;
      mat.setColor(categoryOrbit);
      mat.setSecondaryColor(gridSecondaryColor);
    }
  }

  updateOpacity(opacity: number): void {
    if (this.isDisposed) return;
    const safeOpacity = Number.isFinite(opacity) ? Math.min(1, Math.max(0, opacity)) : 1;
    for (let i = 0; i < this.allMaterials.length; i++) {
      this.allMaterials[i]?.setOpacity(safeOpacity);
    }
  }

  tickFrame(
    group: THREE.Group | null,
    focusPoint: THREE.Vector3,
    apertureRadius: number,
    cameraDistance: number,
    pixelRatio: number,
    invalidate?: () => void,
  ): void {
    if (this.isDisposed || !group) return;
    this.activeGroup = group;

    const safeAperture =
      Number.isFinite(apertureRadius) && apertureRadius > 0
        ? apertureRadius
        : DEFAULT_APERTURE_KPC;
    const safeCamDist =
      Number.isFinite(cameraDistance) && cameraDistance > 0
        ? cameraDistance
        : DEFAULT_CAM_DIST_KPC;
    const safeDpr = Number.isFinite(pixelRatio) && pixelRatio >= 1 ? pixelRatio : 1;

    for (let i = 0; i < this.allMaterials.length; i++) {
      const mat = this.allMaterials[i];
      if (!mat) continue;
      mat.setScope(focusPoint, safeAperture, safeCamDist);
      mat.setPixelRatio(safeDpr);
    }

    const tickResult = this.streamer.tick(
      focusPoint.x,
      focusPoint.y,
      focusPoint.z,
      safeAperture,
      safeCamDist,
    );
    if (!tickResult.changed) return;

    this.rebuildGroup(group, tickResult.batch);
    invalidate?.();
    if (this.onActiveEntitiesChange && !this.pendingNotificationScheduled) {
      this.pendingNotificationScheduled = true;
      queueMicrotask(this.notifyEntitiesTask);
    }
  }

  private resolveChunkMaterial(
    mode: GalaxyHullPatternMode,
    tier: GalaxyConfidenceTier | 'mixed',
  ): CartographicHullMaterial {
    if (mode === 'cavity-hatch') {
      if (tier === 'candidate') return this.cavityCandidateMat;
      if (tier === 'projected') return this.cavityProjectedMat;
      return this.cavityConfirmedMat;
    }
    if (tier === 'candidate') return this.cloudCandidateMat;
    if (tier === 'projected') return this.cloudProjectedMat;
    return this.cloudConfirmedMat;
  }

  private buildChunkMesh(chunk: GalaxyMergedMeshChunk): THREE.Mesh {
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(chunk.positionsKpc, 3));
    geom.setAttribute('normal', new THREE.BufferAttribute(chunk.normals, 3));
    geom.setIndex(new THREE.BufferAttribute(chunk.indices, 1));
    geom.computeBoundingSphere();

    const mat = this.resolveChunkMaterial(chunk.patternMode, chunk.confidenceTier);
    const mesh = new THREE.Mesh(geom, mat);
    mesh.raycast = NOOP_RAYCAST;
    mesh.renderOrder = RENDER_ORDER_HULLS;
    this.activeGeometries.push(geom);
    return mesh;
  }

  private buildEllipsoidInstancedMesh(batch: GalaxyEllipsoidInstanceBatch): THREE.InstancedMesh {
    const geom = new THREE.BufferGeometry();
    const posAttr = this.unitSphereGeometry.getAttribute('position');
    const normAttr = this.unitSphereGeometry.getAttribute('normal');
    const indexAttr = this.unitSphereGeometry.getIndex();
    if (posAttr) geom.setAttribute('position', posAttr);
    if (normAttr) geom.setAttribute('normal', normAttr);
    if (indexAttr) geom.setIndex(indexAttr);
    geom.setAttribute('aConfidence', new THREE.InstancedBufferAttribute(batch.aConfidence, 1));

    const mat =
      batch.patternMode === 'cavity-hatch' ? this.cavityInstancedMat : this.cloudInstancedMat;
    const instMesh = new THREE.InstancedMesh(geom, mat, batch.count);
    if (instMesh.instanceMatrix.array instanceof Float32Array) {
      instMesh.instanceMatrix.array.set(batch.instanceMatrices);
    }
    instMesh.instanceMatrix.needsUpdate = true;
    instMesh.count = batch.count;
    instMesh.frustumCulled = false;
    instMesh.raycast = NOOP_RAYCAST;
    instMesh.renderOrder = RENDER_ORDER_HULLS;
    this.activeGeometries.push(geom);
    return instMesh;
  }

  private disposeActiveGeometries(group: THREE.Group | null): void {
    for (let i = 0; i < this.activeGeometries.length; i++) {
      this.activeGeometries[i]?.dispose();
    }
    this.activeGeometries.length = 0;
    group?.clear();
  }

  private rebuildGroup(group: THREE.Group, batch: GalaxyHullBatchSnapshot): void {
    const totalCalls = batch.meshChunks.length + batch.ellipsoidBatches.length;
    if (batch.totalDrawCalls > MAX_GALAXY_HULL_DRAW_CALLS || totalCalls > MAX_GALAXY_HULL_DRAW_CALLS) {
      throw new Error(
        `Galaxy hull draw call cap exceeded: ${totalCalls} > ${MAX_GALAXY_HULL_DRAW_CALLS}`,
      );
    }

    this.disposeActiveGeometries(group);

    for (let i = 0; i < batch.meshChunks.length; i++) {
      const chunk = batch.meshChunks[i];
      if (!chunk || chunk.vertexCount === 0 || chunk.indexCount === 0) continue;
      group.add(this.buildChunkMesh(chunk));
    }

    for (let i = 0; i < batch.ellipsoidBatches.length; i++) {
      const ellBatch = batch.ellipsoidBatches[i];
      if (!ellBatch || ellBatch.count <= 0) continue;
      group.add(this.buildEllipsoidInstancedMesh(ellBatch));
    }
  }

  dispose(): void {
    if (this.isDisposed) return;
    this.isDisposed = true;
    this.onActiveEntitiesChange = undefined;
    this.disposeActiveGeometries(this.activeGroup);
    this.activeGroup = null;
    this.unitSphereGeometry.dispose();
    for (let i = 0; i < this.allMaterials.length; i++) {
      this.allMaterials[i]?.dispose();
    }
    this.streamer.dispose();
  }
}
