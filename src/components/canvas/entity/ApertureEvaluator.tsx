import React, { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { useIsomorphicLayoutEffect } from '../../../hooks/useIsomorphicLayoutEffect';
import type { ApertureCandidateSource } from '../../../services/aperture/apertureTypes';
import { buildBodyApertureCandidates } from '../../../services/aperture/suppliers/bodyApertureSupplier';
import { subscribeDeviceTier } from '../../../services/deviceTierService';
import { useApertureStore } from '../../../stores/useApertureStore';
import type { ReferenceFrame, SpatialEntityDefinition } from '../../../types/spatial';
import {
  scaleScalarWorldToData,
  scaleTupleWorldToData,
  writeVector3WorldToData,
} from '../../../utils/frameScale';
import { ApertureEngineController } from '../aperture/ApertureEngineController';
import { FRAME_PRIORITY } from '../engineConfig';
import { useSpatialFrameSafe } from '../instrument/spatialFrameContext';
import { useSpatialEntityStoreApi } from './SpatialEntityContext';
import type { SpatialEntityStore } from './SpatialEntityStore';

const FALLBACK_VIEWPORT_WIDTH_PX = 1440;

export interface ApertureEvaluatorProps {
  readonly candidateSource?: ApertureCandidateSource;
  readonly sourceRevision?: number;
  readonly isHydrated?: boolean;
  readonly fallbackEntities?: readonly SpatialEntityDefinition[];
  readonly outerStore?: SpatialEntityStore;
  readonly onCommittedActiveEntities?: (entities: SpatialEntityDefinition[]) => void;
}

function resolveViewportWidthPx(r3fWidth: number | undefined): number {
  if (typeof r3fWidth === 'number' && Number.isFinite(r3fWidth) && r3fWidth > 0) {
    return r3fWidth;
  }
  if (typeof window !== 'undefined' && Number.isFinite(window.innerWidth) && window.innerWidth > 0) {
    return window.innerWidth;
  }
  return FALLBACK_VIEWPORT_WIDTH_PX;
}

function normalizeEntityToDataSpace(
  entity: SpatialEntityDefinition,
  frame: ReferenceFrame | undefined,
): SpatialEntityDefinition {
  if (!frame || frame.worldUnitsPerPc === 1) return entity;
  const pos = entity.position;
  const tuple: readonly [number, number, number] = Array.isArray(pos)
    ? [pos[0], pos[1], pos[2]]
    : [pos.x, pos.y, pos.z];
  return { ...entity, position: scaleTupleWorldToData(tuple, frame) };
}

function buildFallbackBodySource(
  storeEntities: Readonly<Record<string, SpatialEntityDefinition>>,
  fallbackEntities?: readonly SpatialEntityDefinition[],
  frame?: ReferenceFrame,
): ApertureCandidateSource {
  const needsScale = frame !== undefined && frame.worldUnitsPerPc !== 1;
  if ((!fallbackEntities || fallbackEntities.length === 0) && !needsScale) {
    return buildBodyApertureCandidates(storeEntities);
  }
  const merged: Record<string, SpatialEntityDefinition> = {};
  if (fallbackEntities) {
    for (let i = 0; i < fallbackEntities.length; i++) {
      const ent = fallbackEntities[i];
      if (ent) merged[ent.id] = ent;
    }
  }
  for (const id in storeEntities) {
    if (!Object.prototype.hasOwnProperty.call(storeEntities, id)) continue;
    const ent = storeEntities[id];
    if (ent) merged[id] = needsScale ? normalizeEntityToDataSpace(ent, frame) : ent;
  }
  return buildBodyApertureCandidates(merged);
}

/**
 * Thin R3F host wrapping `ApertureEngineController` across every scale (`galaxy`, `galactic`,
 * `system`, `planet`). Contains zero `frame.id` branches and zero scene-specific store imports.
 */
export const ApertureEvaluator: React.FC<ApertureEvaluatorProps> = ({
  candidateSource,
  sourceRevision = 0,
  isHydrated = true,
  fallbackEntities,
  outerStore,
  onCommittedActiveEntities,
}) => {
  const frameCtx = useSpatialFrameSafe();
  const storeApi = useSpatialEntityStoreApi();
  const invalidate = useThree((s) => s.invalidate);
  const getThreeState = useThree((s) => s.get);
  const scratchFocusRef = useRef<[number, number, number]>([0, 0, 0]);
  const activeFallbackEntities = candidateSource === undefined ? fallbackEntities : undefined;
  const controllerRef = useRef<ApertureEngineController | null>(null);
  const revisionRef = useRef(sourceRevision);
  const lastAppliedSourceRef = useRef<{
    candidateSource: ApertureCandidateSource | undefined;
    sourceRevision: number;
    isHydrated: boolean;
    activeFallbackEntities: readonly SpatialEntityDefinition[] | undefined;
  } | null>(null);
  const latestRef = useRef({
    candidateSource,
    sourceRevision,
    isHydrated,
    fallbackEntities: activeFallbackEntities,
    outerStore,
    onCommittedActiveEntities,
    invalidate,
    getThreeState,
    scope: frameCtx?.frame.id ?? 'default',
    frameCtx,
    storeApi,
  });

  useIsomorphicLayoutEffect(() => {
    latestRef.current = {
      candidateSource,
      sourceRevision,
      isHydrated,
      fallbackEntities: activeFallbackEntities,
      outerStore,
      onCommittedActiveEntities,
      invalidate,
      getThreeState,
      scope: frameCtx?.frame.id ?? 'default',
      frameCtx,
      storeApi,
    };
    controllerRef.current?.syncRefs(storeApi, outerStore, onCommittedActiveEntities, invalidate);
  });

  useIsomorphicLayoutEffect(() => {
    const refs = latestRef.current;
    const initialSource =
      refs.candidateSource ??
      buildFallbackBodySource(refs.storeApi.getState().entities, refs.fallbackEntities, refs.frameCtx?.frame);
    const controller = new ApertureEngineController({
      scope: refs.scope,
      source: initialSource,
      storeApi: refs.storeApi,
      outerStore: refs.outerStore,
      sourceRevision: refs.sourceRevision,
      isHydrated: refs.isHydrated,
      onCommittedActiveEntities: refs.onCommittedActiveEntities,
      onInvalidate: refs.invalidate,
    });
    controllerRef.current = controller;
    lastAppliedSourceRef.current = {
      candidateSource: refs.candidateSource,
      sourceRevision: refs.sourceRevision,
      isHydrated: refs.isHydrated,
      activeFallbackEntities: refs.fallbackEntities,
    };

    const frameState = refs.frameCtx?.frameRef?.current;
    if (refs.candidateSource === undefined && frameState) {
      const r3fWidth = typeof refs.getThreeState === 'function' ? refs.getThreeState()?.size?.width : undefined;
      const focusTuple = writeVector3WorldToData(scratchFocusRef.current, frameState.focusPoint, refs.frameCtx?.frame);
      controller.seedInitial(
        focusTuple,
        scaleScalarWorldToData(frameState.apertureRadius, refs.frameCtx?.frame),
        resolveViewportWidthPx(r3fWidth),
      );
    }

    return () => {
      controller.dispose();
      if (controllerRef.current === controller) {
        controllerRef.current = null;
        lastAppliedSourceRef.current = null;
      }
    };
  }, [storeApi]);

  useEffect(() => {
    const controller = controllerRef.current;
    if (!controller) return;
    const last = lastAppliedSourceRef.current;
    if (
      last &&
      last.candidateSource === candidateSource &&
      last.sourceRevision === sourceRevision &&
      last.isHydrated === isHydrated &&
      last.activeFallbackEntities === activeFallbackEntities
    ) {
      return;
    }
    lastAppliedSourceRef.current = {
      candidateSource,
      sourceRevision,
      isHydrated,
      activeFallbackEntities,
    };
    const refs = latestRef.current;
    const nextRevision = sourceRevision > 0 ? sourceRevision : (revisionRef.current + 1);
    revisionRef.current = nextRevision;
    const nextSource =
      candidateSource ??
      buildFallbackBodySource(storeApi.getState().entities, activeFallbackEntities, refs.frameCtx?.frame);
    controller.updateSource(nextSource, nextRevision, isHydrated);

    const frameState = refs.frameCtx?.frameRef?.current;
    if (candidateSource === undefined && frameState) {
      const r3fWidth = typeof refs.getThreeState === 'function' ? refs.getThreeState()?.size?.width : undefined;
      const focusTuple = writeVector3WorldToData(scratchFocusRef.current, frameState.focusPoint, refs.frameCtx?.frame);
      controller.seedInitial(
        focusTuple,
        scaleScalarWorldToData(frameState.apertureRadius, refs.frameCtx?.frame),
        resolveViewportWidthPx(r3fWidth),
      );
    } else {
      invalidate?.();
    }
  }, [candidateSource, sourceRevision, isHydrated, activeFallbackEntities, storeApi, invalidate]);

  useEffect(() => {
    return storeApi.subscribe((state, prev) => {
      const controller = controllerRef.current;
      if (!controller) return;
      const refs = latestRef.current;

      if (refs.candidateSource === undefined && state.entities !== prev.entities) {
        revisionRef.current += 1;
        controller.updateSource(
          buildFallbackBodySource(state.entities, refs.fallbackEntities, refs.frameCtx?.frame),
          revisionRef.current,
          refs.isHydrated,
        );
        const frameState = refs.frameCtx?.frameRef?.current;
        if (frameState) {
          const r3fWidth = typeof refs.getThreeState === 'function' ? refs.getThreeState()?.size?.width : undefined;
          const focusTuple = writeVector3WorldToData(scratchFocusRef.current, frameState.focusPoint, refs.frameCtx?.frame);
          controller.seedInitial(
            focusTuple,
            scaleScalarWorldToData(frameState.apertureRadius, refs.frameCtx?.frame),
            resolveViewportWidthPx(r3fWidth),
          );
        }
        return;
      }

      if (
        state.focusedId !== prev.focusedId ||
        state.selectedIds !== prev.selectedIds ||
        state.hoveredId !== prev.hoveredId
      ) {
        controller.rebuildActiveEntities();
      }

      if (
        state.apertureIds !== prev.apertureIds &&
        !controller.matchesCommittedApertureIds(state.apertureIds)
      ) {
        controller.resyncIfOutOfSync();
        refs.invalidate?.();
      }
    });
  }, [storeApi]);

  useEffect(() => {
    let prevOverride = useApertureStore.getState().focusedOverrideEntity;
    return useApertureStore.subscribe((state) => {
      if (state.focusedOverrideEntity === prevOverride) return;
      prevOverride = state.focusedOverrideEntity;
      controllerRef.current?.rebuildActiveEntities();
      latestRef.current.invalidate?.();
    });
  }, []);

  useEffect(() => subscribeDeviceTier(() => {
    latestRef.current.invalidate?.();
  }), []);

  useFrame((r3fState) => {
    const frameState = frameCtx?.frameRef?.current;
    const controller = controllerRef.current;
    if (!frameState || !controller) return;
    const focusTuple = writeVector3WorldToData(
      scratchFocusRef.current,
      frameState.focusPoint,
      frameCtx?.frame,
    );
    const storeState = storeApi.getState();
    const overrideEntity = useApertureStore.getState().focusedOverrideEntity;
    const pinnedFocusedId = overrideEntity ? overrideEntity.id : storeState.focusedId;
    controller.tickFrame(
      focusTuple,
      scaleScalarWorldToData(frameState.apertureRadius, frameCtx?.frame),
      resolveViewportWidthPx(r3fState?.size?.width),
      pinnedFocusedId,
      storeState.selectedIds,
      storeState.hoveredId,
    );
  }, FRAME_PRIORITY.entityAperture);

  return null;
};
