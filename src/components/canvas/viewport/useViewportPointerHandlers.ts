import { useCallback, useRef } from 'react';
import type * as THREE from 'three';
import { invalidate as r3fInvalidate, type ThreeEvent } from '@react-three/fiber';
import {
  type SpatialEntityStore,
  type useOcclusionManager,
  activateEntity,
  focusEntity,
  clearInteraction,
} from '../entity';
import { getStageCallbacks } from '../../../stores/canvasStageCallbacks';
import { useUIStore } from '../../../stores/useUIStore';
import {
  isCoarsePointerDevice,
  POINTER_TAP_SLOP_MOUSE_PX,
  POINTER_TAP_SLOP_TOUCH_PX,
} from '../engineConfig';

function readClickDetail(value: unknown): number | undefined {
  if (typeof value !== 'object' || value === null || !('detail' in value)) {
    return undefined;
  }
  return typeof value.detail === 'number' ? value.detail : undefined;
}

export interface ViewportPointerHandlerOptions {
  readonly storeApi: SpatialEntityStore;
  readonly occlusionManager: ReturnType<typeof useOcclusionManager>;
  readonly transitionTo: (
    target: [number, number, number] | THREE.Vector3,
    options?: { duration?: number },
  ) => void;
  readonly invalidate?: () => void;
  readonly enableFocusTransition?: boolean;
  readonly focusTransitionDuration?: number;
  readonly onInspect?: (id: string) => void;
  readonly onSelect?: (id: string | null) => void;
  readonly onFocusChange?: (id: string | null) => void;
  readonly onDoubleClick?: (id: string, e: ThreeEvent<MouseEvent>) => void;
  readonly onTouchPointerMissed?: () => boolean;
}

export function useViewportPointerHandlers({
  storeApi,
  occlusionManager,
  transitionTo,
  invalidate,
  enableFocusTransition = true,
  focusTransitionDuration,
  onInspect,
  onSelect,
  onFocusChange,
  onDoubleClick,
  onTouchPointerMissed,
}: ViewportPointerHandlerOptions) {
  const triggerInvalidate = invalidate ?? r3fInvalidate;
  const lastPointerDownRef = useRef<{ pointerType: string; x: number; y: number } | null>(null);
  const lastPointerTypeRef = useRef<string | null>(null);
  const suppressNextClickMissRef = useRef(false);

  const recordPointerDown = useCallback(
    (e: { pointerType?: string; clientX?: number; clientY?: number }) => {
      suppressNextClickMissRef.current = false;
      const pointerType = e.pointerType || null;
      if (pointerType) {
        lastPointerTypeRef.current = pointerType;
      }
      lastPointerDownRef.current = {
        pointerType: pointerType ?? '',
        x: typeof e.clientX === 'number' ? e.clientX : Number.NaN,
        y: typeof e.clientY === 'number' ? e.clientY : Number.NaN,
      };
    },
    [],
  );

  // Single click: select, or advance cyclic selection when re-clicking the selected entity
  const handleEntityClick = useCallback(
    (id: string, e?: ThreeEvent<MouseEvent>) => {
      const directDetail = readClickDetail(e);
      const nativeDetail = readClickDetail(e?.nativeEvent);
      if (
        (directDetail !== undefined && directDetail >= 2) ||
        (nativeDetail !== undefined && nativeDetail >= 2)
      ) {
        return;
      }

      useUIStore.getState().markCanvasEntityClick();
      activateEntity(storeApi, id, (targetId) =>
        occlusionManager.getCyclicSelectionTarget(targetId),
      );
      triggerInvalidate();
      const state = storeApi.getState();
      const entityId = state.focusedId ?? state.selectedId;
      if (onFocusChange) {
        onFocusChange(state.focusedId);
      } else {
        onSelect?.(entityId);
      }
    },
    [storeApi, occlusionManager, triggerInvalidate, onSelect, onFocusChange],
  );

  // Double click: centre the instrument, focus the entity, and inspect
  const handleEntityDoubleClick = useCallback(
    (id: string, e: ThreeEvent<MouseEvent>) => {
      useUIStore.getState().clearCanvasEntityClick();
      const entity = storeApi.getState().entities[id];
      const tp = entity?.data?.truePosition;
      const focusTarget: [number, number, number] | THREE.Vector3 | undefined =
        Array.isArray(tp) &&
        tp.length >= 3 &&
        typeof tp[0] === 'number' &&
        typeof tp[1] === 'number' &&
        typeof tp[2] === 'number'
          ? [tp[0], tp[1], tp[2]]
          : entity?.position;
      if (focusTarget && enableFocusTransition) {
        transitionTo(
          focusTarget,
          focusTransitionDuration !== undefined ? { duration: focusTransitionDuration } : undefined,
        );
      }

      focusEntity(storeApi, id);
      triggerInvalidate();
      if (onInspect) {
        onInspect(id);
      } else if (onFocusChange) {
        onFocusChange(id);
      } else {
        onSelect?.(id);
      }
      onDoubleClick?.(id, e);
    },
    [
      storeApi,
      enableFocusTransition,
      focusTransitionDuration,
      transitionTo,
      triggerInvalidate,
      onInspect,
      onDoubleClick,
      onSelect,
      onFocusChange,
    ],
  );

  const handlePointerMissed = useCallback(
    (event?: {
      readonly type?: string;
      readonly button?: number;
      readonly pointerType?: string;
      readonly clientX?: number;
      readonly clientY?: number;
    }) => {
      if (suppressNextClickMissRef.current && event?.type === 'click') {
        suppressNextClickMissRef.current = false;
        return;
      }
      if (
        event?.type === 'contextmenu' ||
        (event && typeof event.button === 'number' && event.button !== 0)
      ) {
        lastPointerDownRef.current = null;
        return;
      }
      const eventPointerType =
        event && typeof event.pointerType === 'string' && event.pointerType.length > 0
          ? event.pointerType
          : null;
      const effectivePointerType = eventPointerType ?? lastPointerTypeRef.current;
      const isTouch =
        effectivePointerType === 'touch' ||
        (!effectivePointerType && isCoarsePointerDevice());

      const down = lastPointerDownRef.current;
      lastPointerDownRef.current = null;
      if (
        down &&
        Number.isFinite(down.x) &&
        Number.isFinite(down.y) &&
        event &&
        typeof event.clientX === 'number' &&
        typeof event.clientY === 'number'
      ) {
        const dragDist = Math.hypot(event.clientX - down.x, event.clientY - down.y);
        const tapSlopPx = isTouch ? POINTER_TAP_SLOP_TOUCH_PX : POINTER_TAP_SLOP_MOUSE_PX;
        if (dragDist > tapSlopPx) {
          return;
        }
      }

      if (isTouch) {
        const touchMissHandler = onTouchPointerMissed ?? getStageCallbacks().onTouchPointerMissed;
        if (touchMissHandler?.()) {
          triggerInvalidate();
          return;
        }
      }

      useUIStore.getState().clearCanvasEntityClick();
      clearInteraction(storeApi);
      triggerInvalidate();
      onSelect?.(null);
      onFocusChange?.(null);
    },
    [storeApi, triggerInvalidate, onSelect, onFocusChange, onTouchPointerMissed],
  );

  const handleDomTouchPointerUp = useCallback(
    (
      e: { pointerType?: string; clientX?: number; clientY?: number },
      wasMultiTouch: boolean,
      hitEntity: boolean,
    ): boolean => {
      if (e.pointerType !== 'touch') return false;
      const down = lastPointerDownRef.current;
      if (wasMultiTouch) {
        lastPointerDownRef.current = null;
        suppressNextClickMissRef.current = true;
        return false;
      }
      if (hitEntity || !down) {
        lastPointerDownRef.current = null;
        return false;
      }
      if (
        Number.isFinite(down.x) &&
        Number.isFinite(down.y) &&
        typeof e.clientX === 'number' &&
        typeof e.clientY === 'number'
      ) {
        const dragDist = Math.hypot(e.clientX - down.x, e.clientY - down.y);
        if (dragDist > POINTER_TAP_SLOP_TOUCH_PX) {
          lastPointerDownRef.current = null;
          return false;
        }
      }
      handlePointerMissed(e);
      suppressNextClickMissRef.current = true;
      return true;
    },
    [handlePointerMissed],
  );

  return {
    handleEntityClick,
    handleEntityDoubleClick,
    handlePointerMissed,
    recordPointerDown,
    handleDomTouchPointerUp,
  };
}
