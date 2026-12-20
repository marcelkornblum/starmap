import * as THREE from 'three';
import { getApertureActiveCutoff, isRegisteredGpuConstrained } from '../../../services/deviceTierService';
import {
  GalaxyApertureThrottleController, THROTTLE_INTERVAL_MS, areOrderedIdsEqual,
  rankGalaxyApertureCandidates, type GalaxyApertureEvaluationResult,
} from '../../../services/galaxy/galaxyApertureRanking';
import { GALAXY_CONFIDENCE_FLOAT_CONFIRMED, type GalaxyHullPatternMode } from '../../../services/galaxy/galaxyTileMeshPacker';
import {
  MAX_NEIGHBOURHOOD_ISM_DRAW_CALLS, buildNeighbourhoodIsmCommitOutputs,
  type NeighbourhoodIsmBatchSnapshot, type NeighbourhoodIsmEntityMetadata,
} from '../../../services/galaxy/neighbourhoodIsmPacker';
import { NeighbourhoodIsmStreamer, type NeighbourhoodIsmStreamerOptions } from '../../../services/galaxy/neighbourhoodIsmStreamer';
import { useNeighbourhoodIsmStore } from '../../../stores/useNeighbourhoodIsmStore';
import type { GalaxyShardsIndexManifest } from '../../../types/galaxyShards';
import { CartographicHullMaterial } from '../materials/CartographicHullMaterial';
import { CARTOGRAPHIC_HULL_DEFAULT_OUTSIDE_ALPHA_SCALE } from '../materials/cartographicHullShaders';
import { buildChunkMesh, buildEllipsoidInstancedMesh, createLodGpuBucket, disposeLodBucket, updateLodBucketVisibility, type LodGpuBucket } from './galaxyTileHullsGpuMeshes';

/** Parsec-calibrated near-camera fade range `[startPc, endPc]` for Neighbourhood ISM hulls. */
export const NEIGHBOURHOOD_HULL_NEAR_FADE_PC: readonly [number, number] = [1.5, 8.0];

const CAVITY_ZOOM_FADE_PC: readonly [number, number] = [10.0, 120.0];
const CLOUD_ZOOM_FADE_PC: readonly [number, number] = [10.0, 120.0];
const CAVITY_CLOSE_OPACITY_SCALE = 0.62, CAVITY_OPACITY_SCALE = 0.72, CAVITY_OUTSIDE_ALPHA_SCALE = CARTOGRAPHIC_HULL_DEFAULT_OUTSIDE_ALPHA_SCALE;
const CLOUD_CLOSE_OPACITY_SCALE = 0.56, CLOUD_OPACITY_SCALE = 0.72, CLOUD_OUTSIDE_ALPHA_SCALE = CARTOGRAPHIC_HULL_DEFAULT_OUTSIDE_ALPHA_SCALE;
const DEFAULT_APERTURE_PC = 10.0, DEFAULT_CAM_DIST_PC = 40.0;
const APERTURE_EVAL_EPSILON_PC = 1e-3, APERTURE_FRAME_EPSILON_PC = 0.5;
const SPHERE_WIDTH_SEGMENTS = 20, SPHERE_HEIGHT_SEGMENTS = 14;
const CONSTRAINED_SPHERE_WIDTH_SEGMENTS = 8, CONSTRAINED_SPHERE_HEIGHT_SEGMENTS = 6;

interface NeighbourhoodIsmCommitSnapshot {
  readonly orderedIds: readonly string[];
  readonly evaluation: GalaxyApertureEvaluationResult;
  readonly focusPointPc: readonly [number, number, number];
  readonly apertureRadiusPc: number;
  readonly batchRevision: number;
  readonly focusedId: string | null;
  readonly selectedId: string | null;
  readonly hoveredId: string | null;
}

function createNeighbourhoodHullMaterial(
  patternMode: GalaxyHullPatternMode,
  instanced: boolean,
  useVertexConfidence: boolean,
  meshSide: THREE.Side = THREE.DoubleSide,
): CartographicHullMaterial {
  const isCavity = patternMode === 'cavity-hatch';
  return new CartographicHullMaterial({
    patternMode, instanced, useVertexConfidence, confidence: GALAXY_CONFIDENCE_FLOAT_CONFIRMED,
    nearFadeRange: NEIGHBOURHOOD_HULL_NEAR_FADE_PC,
    zoomFadeRange: isCavity ? CAVITY_ZOOM_FADE_PC : CLOUD_ZOOM_FADE_PC,
    closeOpacityScale: isCavity ? CAVITY_CLOSE_OPACITY_SCALE : CLOUD_CLOSE_OPACITY_SCALE,
    opacityScale: isCavity ? CAVITY_OPACITY_SCALE : CLOUD_OPACITY_SCALE,
    outsideAlphaScale: isCavity ? CAVITY_OUTSIDE_ALPHA_SCALE : CLOUD_OUTSIDE_ALPHA_SCALE,
    side: instanced ? THREE.FrontSide : meshSide,
  });
}

/** Imperative WebGL and aperture controller for `/neighbourhood` `LOD 2` ISM volumetric hulls. */
export class NeighbourhoodIsmController {
  private readonly streamer: NeighbourhoodIsmStreamer;
  private readonly isConstrainedGpu: boolean;
  private readonly unitSphereGeometry: THREE.SphereGeometry;
  private readonly cloudMaterials: readonly [CartographicHullMaterial, CartographicHullMaterial];
  private readonly cavityMaterials: readonly [CartographicHullMaterial, CartographicHullMaterial];
  private readonly allMaterials: readonly CartographicHullMaterial[];
  private readonly gpuBucket: LodGpuBucket;
  private readonly throttle: GalaxyApertureThrottleController<NeighbourhoodIsmCommitSnapshot>;
  private readonly scratchFocusPc: [number, number, number] = [0, 0, 0];
  private readonly lastEvaluatedFocusPc: [number, number, number] = [0, 0, 0];
  private readonly scratchQueryIndices: number[] = [];
  private activeGroup: THREE.Group | null = null;
  private readonly defaultGetMaxUploads: (() => number) | undefined;
  private fetchImplOverride: typeof fetch | undefined;
  private maxUploadsOverride: (() => number) | undefined;
  private onActiveEntitiesChange: ((entities: readonly NeighbourhoodIsmEntityMetadata[]) => void) | undefined;
  private lastNotifiedRevision = -1;
  private pendingNotificationScheduled = false;
  private inFrameTick = false;
  private pendingMicrotaskSnapshot: NeighbourhoodIsmCommitSnapshot | null = null;
  private commitMicrotaskScheduled = false;
  private batchDirty = false;
  private hasEvaluatedFocus = false;
  private lastEvaluatedRadiusPc: number | null = null;
  private lastEvaluatedCutoff: number | null = null;
  private lastEvaluatedFocusedId: string | null = null;
  private lastEvaluatedSelectedId: string | null = null;
  private lastEvaluatedHoveredId: string | null = null;
  private lastCommittedFocusPc: readonly [number, number, number] | null = null;
  private lastCommittedRadiusPc: number | null = null;
  private lastCommittedBatchRevision = -1;
  private lastCommittedHoveredId: string | null = null;
  private isDisposed = false;
  private readonly notifyEntitiesTask: () => void;
  private readonly flushMicrotaskCommit: () => void;

  constructor(streamerOptions: NeighbourhoodIsmStreamerOptions = {}) {
    this.fetchImplOverride = streamerOptions.fetchImpl;
    this.defaultGetMaxUploads = streamerOptions.getMaxUploadsPerFrame;
    this.streamer = new NeighbourhoodIsmStreamer({
      ...streamerOptions,
      fetchImpl: (input, init) => (this.fetchImplOverride ?? fetch)(input, init),
      getMaxUploadsPerFrame: () => (this.maxUploadsOverride ?? this.defaultGetMaxUploads)?.() ?? 1,
    });
    this.isConstrainedGpu = isRegisteredGpuConstrained();
    this.unitSphereGeometry = new THREE.SphereGeometry(
      1,
      this.isConstrainedGpu ? CONSTRAINED_SPHERE_WIDTH_SEGMENTS : SPHERE_WIDTH_SEGMENTS,
      this.isConstrainedGpu ? CONSTRAINED_SPHERE_HEIGHT_SEGMENTS : SPHERE_HEIGHT_SEGMENTS,
    );
    const cloudMeshMat = createNeighbourhoodHullMaterial('cloud-hachure', false, true, this.isConstrainedGpu ? THREE.FrontSide : THREE.DoubleSide);
    const cloudInstMat = createNeighbourhoodHullMaterial('cloud-hachure', true, false);
    const cavityMeshMat = createNeighbourhoodHullMaterial('cavity-hatch', false, true);
    const cavityInstMat = createNeighbourhoodHullMaterial('cavity-hatch', true, false);
    this.cloudMaterials = [cloudMeshMat, cloudInstMat];
    this.cavityMaterials = [cavityMeshMat, cavityInstMat];
    this.allMaterials = [cloudMeshMat, cloudInstMat, cavityMeshMat, cavityInstMat];
    this.gpuBucket = createLodGpuBucket();
    this.throttle = new GalaxyApertureThrottleController<NeighbourhoodIsmCommitSnapshot>(
      (snapshot) => { this.applyCommit(snapshot); },
      THROTTLE_INTERVAL_MS,
    );
    this.notifyEntitiesTask = () => {
      this.pendingNotificationScheduled = false;
      if (this.isDisposed || !this.onActiveEntitiesChange) return;
      const snapshot = this.streamer.getBatchSnapshot();
      if (snapshot.revision === this.lastNotifiedRevision) return;
      this.lastNotifiedRevision = snapshot.revision;
      this.onActiveEntitiesChange(snapshot.activeIsmEntities);
    };
    this.flushMicrotaskCommit = () => {
      this.commitMicrotaskScheduled = false;
      if (this.isDisposed || !this.pendingMicrotaskSnapshot) return;
      const next = this.pendingMicrotaskSnapshot;
      this.pendingMicrotaskSnapshot = null;
      this.commitSnapshotToStore(next);
    };
  }

  attachGroup(group: THREE.Group | null): void { this.activeGroup = group; }
  setOnActiveEntitiesChange(cb: ((entities: readonly NeighbourhoodIsmEntityMetadata[]) => void) | undefined): void { this.onActiveEntitiesChange = cb; }
  setFetchImpl(fetchImpl: typeof fetch | undefined): void { this.fetchImplOverride = fetchImpl; }
  setGetMaxUploadsPerFrame(getMaxUploads: (() => number) | undefined): void { this.maxUploadsOverride = getMaxUploads; }
  setManifest(manifest: GalaxyShardsIndexManifest): void { if (!this.isDisposed) this.streamer.setManifest(manifest); }

  updateColors(categoryPlanet: string, stateFocus: string, categoryOrbit: string, gridSecondaryColor: string): void {
    if (this.isDisposed) return;
    for (let i = 0; i < this.cloudMaterials.length; i++) {
      this.cloudMaterials[i]?.setColor(categoryPlanet);
      this.cloudMaterials[i]?.setSecondaryColor(stateFocus);
    }
    for (let i = 0; i < this.cavityMaterials.length; i++) {
      this.cavityMaterials[i]?.setColor(categoryOrbit);
      this.cavityMaterials[i]?.setSecondaryColor(gridSecondaryColor);
    }
  }

  updateOpacity(opacity: number): void {
    if (this.isDisposed) return;
    const safeOpacity = Number.isFinite(opacity) ? Math.min(1, Math.max(0, opacity)) : 1;
    for (let i = 0; i < this.allMaterials.length; i++) this.allMaterials[i]?.setOpacity(safeOpacity);
  }

  tickFrame(
    group: THREE.Group | null, focusPoint: THREE.Vector3, apertureRadiusPc: number, cameraDistancePc: number,
    pixelRatio: number, viewportWidthPx: number | undefined, focusedId: string | null, selectedId: string | null, hoveredId: string | null, invalidate?: () => void,
  ): void {
    if (this.isDisposed || !group) return;
    this.inFrameTick = true;
    try {
      this.activeGroup = group;
      const safeAperturePc = Number.isFinite(apertureRadiusPc) && apertureRadiusPc > 0 ? apertureRadiusPc : DEFAULT_APERTURE_PC;
      const safeCamDistPc = Number.isFinite(cameraDistancePc) && cameraDistancePc > 0 ? cameraDistancePc : DEFAULT_CAM_DIST_PC;
      const safeDpr = Number.isFinite(pixelRatio) && pixelRatio >= 1 ? pixelRatio : 1;
      for (let i = 0; i < this.allMaterials.length; i++) {
        this.allMaterials[i]?.setScope(focusPoint, safeAperturePc, safeCamDistPc);
        this.allMaterials[i]?.setPixelRatio(safeDpr);
      }
      const tickResult = this.streamer.tick(focusPoint.x, focusPoint.y, focusPoint.z, safeAperturePc, safeCamDistPc);
      if (tickResult.changed) {
        this.rebuildGroup(group, tickResult.batch);
        this.batchDirty = true;
        invalidate?.();
        if (this.onActiveEntitiesChange && !this.pendingNotificationScheduled) {
          this.pendingNotificationScheduled = true;
          queueMicrotask(this.notifyEntitiesTask);
        }
      } else if (this.streamer.getPendingUploadCount() > 0) invalidate?.();
      let hideInstanced = false;
      if (this.isConstrainedGpu) {
        const grid = tickResult.batch.spatialGridPc;
        const isIsmPinned = Boolean((focusedId && grid.getItemIndexById(focusedId) !== undefined) || (selectedId && grid.getItemIndexById(selectedId) !== undefined));
        hideInstanced = !isIsmPinned && (safeCamDistPc <= 9.0 || (focusedId !== null && safeCamDistPc <= 28.0));
      }
      updateLodBucketVisibility(this.gpuBucket, focusPoint, safeAperturePc, hideInstanced);
      this.tickAperture(focusPoint, safeAperturePc, viewportWidthPx, focusedId, selectedId, hoveredId, tickResult.batch);
    } finally {
      this.inFrameTick = false;
    }
  }

  private tickAperture(
    focusPoint: THREE.Vector3, apertureRadiusPc: number, viewportWidthPx: number | undefined,
    focusedId: string | null, selectedId: string | null, hoveredId: string | null, batch: NeighbourhoodIsmBatchSnapshot,
  ): void {
    const cutoff = getApertureActiveCutoff(viewportWidthPx);
    const prev = this.lastEvaluatedFocusPc;
    if (
      !this.batchDirty && this.hasEvaluatedFocus && this.lastEvaluatedRadiusPc !== null &&
      cutoff === this.lastEvaluatedCutoff && focusedId === this.lastEvaluatedFocusedId && selectedId === this.lastEvaluatedSelectedId && hoveredId === this.lastEvaluatedHoveredId &&
      Math.abs(focusPoint.x - prev[0]) <= APERTURE_EVAL_EPSILON_PC && Math.abs(focusPoint.y - prev[1]) <= APERTURE_EVAL_EPSILON_PC &&
      Math.abs(focusPoint.z - prev[2]) <= APERTURE_EVAL_EPSILON_PC && Math.abs(apertureRadiusPc - this.lastEvaluatedRadiusPc) <= APERTURE_EVAL_EPSILON_PC
    ) return;
    this.batchDirty = false;
    prev[0] = focusPoint.x; prev[1] = focusPoint.y; prev[2] = focusPoint.z;
    this.hasEvaluatedFocus = true; this.lastEvaluatedRadiusPc = apertureRadiusPc; this.lastEvaluatedCutoff = cutoff;
    this.lastEvaluatedFocusedId = focusedId; this.lastEvaluatedSelectedId = selectedId; this.lastEvaluatedHoveredId = hoveredId;
    if (batch.spatialGridPc.itemCount === 0 && this.throttle.getLastCommittedIds() === null) return;
    this.scratchFocusPc[0] = focusPoint.x; this.scratchFocusPc[1] = focusPoint.y; this.scratchFocusPc[2] = focusPoint.z;
    const evaluation = rankGalaxyApertureCandidates({
      grid: batch.spatialGridPc, focusKpc: this.scratchFocusPc, apertureRadiusKpc: apertureRadiusPc,
      maxActiveEntities: cutoff, focusedEntityId: focusedId, selectedEntityId: selectedId,
      onlyLabelLandmarks: true, scratchIndices: this.scratchQueryIndices,
    });
    const lastIds = this.throttle.getLastCommittedIds();
    const idsChanged = lastIds === null || !areOrderedIdsEqual(lastIds, evaluation.orderedIds);
    if (!idsChanged && this.lastCommittedBatchRevision === batch.revision && hoveredId === this.lastCommittedHoveredId) {
      const pf = this.lastCommittedFocusPc, pr = this.lastCommittedRadiusPc;
      const moved = pf === null || pr === null ||
        Math.abs(focusPoint.x - pf[0]) > APERTURE_FRAME_EPSILON_PC || Math.abs(focusPoint.y - pf[1]) > APERTURE_FRAME_EPSILON_PC ||
        Math.abs(focusPoint.z - pf[2]) > APERTURE_FRAME_EPSILON_PC || Math.abs(apertureRadiusPc - pr) > APERTURE_FRAME_EPSILON_PC;
      if (!moved) return;
    }
    this.throttle.submit({
      orderedIds: evaluation.orderedIds, evaluation, focusPointPc: [focusPoint.x, focusPoint.y, focusPoint.z],
      apertureRadiusPc, batchRevision: batch.revision, focusedId, selectedId, hoveredId,
    }, !idsChanged);
  }

  private applyCommit(snapshot: NeighbourhoodIsmCommitSnapshot): void {
    if (this.isDisposed) return;
    this.lastCommittedFocusPc = snapshot.focusPointPc;
    this.lastCommittedRadiusPc = snapshot.apertureRadiusPc;
    this.lastCommittedBatchRevision = snapshot.batchRevision; this.lastCommittedHoveredId = snapshot.hoveredId;
    if (this.inFrameTick) {
      this.pendingMicrotaskSnapshot = snapshot;
      if (!this.commitMicrotaskScheduled) {
        this.commitMicrotaskScheduled = true;
        queueMicrotask(this.flushMicrotaskCommit);
      }
      return;
    }
    this.pendingMicrotaskSnapshot = null;
    this.commitSnapshotToStore(snapshot);
  }

  private commitSnapshotToStore(snapshot: NeighbourhoodIsmCommitSnapshot): void {
    const { rankedIsmCandidates, activeIsmSpatialEntities } = buildNeighbourhoodIsmCommitOutputs(snapshot.evaluation, {
      apertureRadiusPc: snapshot.apertureRadiusPc, focusedId: snapshot.focusedId, selectedId: snapshot.selectedId, hoveredId: snapshot.hoveredId,
    });
    useNeighbourhoodIsmStore.getState().commitIsmSnapshot({
      rankedIsmCandidates, activeOrderedIsmIds: snapshot.orderedIds, activeIsmSpatialEntities,
      focusPointPc: snapshot.focusPointPc, apertureRadiusPc: snapshot.apertureRadiusPc, revision: snapshot.batchRevision,
    });
  }

  private rebuildGroup(group: THREE.Group, batch: NeighbourhoodIsmBatchSnapshot): void {
    const totalCalls = batch.meshChunks.length + batch.ellipsoidBatches.length;
    if (batch.totalDrawCalls > MAX_NEIGHBOURHOOD_ISM_DRAW_CALLS || totalCalls > MAX_NEIGHBOURHOOD_ISM_DRAW_CALLS) {
      throw new Error(`Neighbourhood ISM draw call cap exceeded: ${totalCalls} > ${MAX_NEIGHBOURHOOD_ISM_DRAW_CALLS}`);
    }
    disposeLodBucket(this.gpuBucket, group);
    for (let i = 0; i < batch.meshChunks.length; i++) {
      const chunk = batch.meshChunks[i];
      if (!chunk || chunk.vertexCount === 0 || chunk.indexCount === 0) continue;
      group.add(buildChunkMesh(chunk, chunk.patternMode === 'cavity-hatch' ? this.cavityMaterials[0] : this.cloudMaterials[0], this.gpuBucket));
    }
    for (let i = 0; i < batch.ellipsoidBatches.length; i++) {
      const ellBatch = batch.ellipsoidBatches[i];
      if (!ellBatch || ellBatch.count <= 0) continue;
      group.add(buildEllipsoidInstancedMesh(this.unitSphereGeometry, ellBatch, ellBatch.patternMode === 'cavity-hatch' ? this.cavityMaterials[1] : this.cloudMaterials[1], this.gpuBucket));
    }
    this.gpuBucket.revision = batch.revision;
  }

  dispose(): void {
    if (this.isDisposed) return;
    this.isDisposed = true;
    this.pendingMicrotaskSnapshot = null;
    this.commitMicrotaskScheduled = false;
    this.onActiveEntitiesChange = undefined;
    this.throttle.dispose();
    disposeLodBucket(this.gpuBucket, this.activeGroup);
    this.activeGroup?.clear(); this.activeGroup = null;
    this.unitSphereGeometry.dispose();
    for (let i = 0; i < this.allMaterials.length; i++) this.allMaterials[i]?.dispose();
    this.streamer.dispose();
  }
}
