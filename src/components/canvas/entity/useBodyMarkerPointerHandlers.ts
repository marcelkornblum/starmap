import { useCallback, useEffect, useRef } from 'react';
import type { ThreeEvent } from '@react-three/fiber';
import {
  POINTER_TAP_SLOP_MOUSE_PX,
  POINTER_TAP_SLOP_TOUCH_PX,
  promoteCoarseTouch,
} from '../engineConfig';
import {
  captureThreePointer,
  getPointerCoord,
  getThreePointerDetail,
  getThreePointerId,
  isRapidMarkerDoubleClick,
  markEntityPointerActive,
  releaseThreePointer,
  type LastMarkerClickState,
} from './bodyMarkerHelpers';

export interface UseBodyMarkerPointerHandlersOptions {
  readonly id: string;
  readonly interactive: boolean;
  readonly onTouchDetected: () => void;
  readonly onClick?: (id: string, e: ThreeEvent<MouseEvent>) => void;
  readonly onDoubleClick?: (id: string, e: ThreeEvent<MouseEvent>) => void;
  readonly onPointerOver?: (id: string, e: ThreeEvent<PointerEvent>) => void;
  readonly onPointerOut?: (id: string, e: ThreeEvent<PointerEvent>) => void;
}

export interface BodyMarkerPointerHandlers {
  readonly handlePointerDown: (e: ThreeEvent<PointerEvent>) => void;
  readonly handlePointerUp: (e: ThreeEvent<PointerEvent>) => void;
  readonly handlePointerCancel: (e: ThreeEvent<PointerEvent>) => void;
  readonly handleDoubleClick: (e: ThreeEvent<MouseEvent>) => void;
  readonly handlePointerOver: (e: ThreeEvent<PointerEvent>) => void;
  readonly handlePointerOut: (e: ThreeEvent<PointerEvent>) => void;
}

function getThreePointerType(e: ThreeEvent<PointerEvent>): string | undefined {
  if (e.pointerType) return e.pointerType;
  const nativeEvent: unknown = e.nativeEvent;
  if (
    typeof nativeEvent === 'object' &&
    nativeEvent !== null &&
    'pointerType' in nativeEvent &&
    typeof nativeEvent.pointerType === 'string'
  ) {
    return nativeEvent.pointerType;
  }
  return undefined;
}

/**
 * Manages tap-slop, pointer capture, rapid double-click suppression, and hover cursor
 * lifecycle for a {@link BodyMarker} hitarea mesh.
 */
export function useBodyMarkerPointerHandlers({
  id,
  interactive,
  onTouchDetected,
  onClick,
  onDoubleClick,
  onPointerOver,
  onPointerOut,
}: UseBodyMarkerPointerHandlersOptions): BodyMarkerPointerHandlers {
  const pointerDownRef = useRef<{ x: number; y: number; isTouch: boolean } | null>(null);
  const lastClickRef = useRef<LastMarkerClickState | null>(null);
  const isLocalHoveredRef = useRef(false);

  const handlePointerDown = useCallback(
    (e: ThreeEvent<PointerEvent>) => {
      e.stopPropagation();
      captureThreePointer(e);
      markEntityPointerActive(getThreePointerId(e));
      const isTouch = getThreePointerType(e) === 'touch';
      if (isTouch) {
        promoteCoarseTouch();
        onTouchDetected();
      }
      const coords = getPointerCoord(e);
      pointerDownRef.current = { x: coords.x, y: coords.y, isTouch };
    },
    [onTouchDetected],
  );

  const handlePointerUp = useCallback(
    (e: ThreeEvent<PointerEvent>) => {
      e.stopPropagation();
      releaseThreePointer(e);
      if (!pointerDownRef.current) return;
      const { x: startX, y: startY, isTouch: downTouch } = pointerDownRef.current;
      const isTouch = downTouch || getThreePointerType(e) === 'touch';
      pointerDownRef.current = null;
      const { x, y } = getPointerCoord(e);
      const tapSlopPx = isTouch ? POINTER_TAP_SLOP_TOUCH_PX : POINTER_TAP_SLOP_MOUSE_PX;
      if (Math.hypot(x - startX, y - startY) <= tapSlopPx) {
        const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
        if (
          getThreePointerDetail(e) >= 2 ||
          isRapidMarkerDoubleClick(lastClickRef.current, id, nowMs, x, y, tapSlopPx)
        ) {
          lastClickRef.current = null;
          return;
        }
        lastClickRef.current = { id, at: nowMs, x, y };
        onClick?.(id, e as unknown as ThreeEvent<MouseEvent>);
      }
    },
    [id, onClick],
  );

  const handlePointerCancel = useCallback((e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    releaseThreePointer(e);
    pointerDownRef.current = null;
  }, []);

  const handleDoubleClick = useCallback(
    (e: ThreeEvent<MouseEvent>) => {
      e.stopPropagation();
      lastClickRef.current = null;
      onDoubleClick?.(id, e);
    },
    [id, onDoubleClick],
  );

  const handlePointerOver = useCallback(
    (e: ThreeEvent<PointerEvent>) => {
      e.stopPropagation();
      if (e.pointerType === 'touch' || e.buttons > 0) return;
      isLocalHoveredRef.current = true;
      if (document.body.style.cursor !== 'pointer') document.body.style.cursor = 'pointer';
      onPointerOver?.(id, e);
    },
    [id, onPointerOver],
  );

  const handlePointerOut = useCallback(
    (e: ThreeEvent<PointerEvent>) => {
      e.stopPropagation();
      if (e.pointerType === 'touch' || e.buttons > 0) return;
      isLocalHoveredRef.current = false;
      if (document.body.style.cursor !== 'auto') document.body.style.cursor = 'auto';
      onPointerOut?.(id, e);
    },
    [id, onPointerOut],
  );

  useEffect(() => {
    if (!interactive && isLocalHoveredRef.current) {
      isLocalHoveredRef.current = false;
      if (typeof document !== 'undefined' && document.body.style.cursor !== 'auto') {
        document.body.style.cursor = 'auto';
      }
    }
  }, [interactive]);

  useEffect(() => {
    return () => {
      if (isLocalHoveredRef.current) {
        isLocalHoveredRef.current = false;
        if (typeof document !== 'undefined') document.body.style.cursor = 'auto';
      }
    };
  }, []);

  return {
    handlePointerDown,
    handlePointerUp,
    handlePointerCancel,
    handleDoubleClick,
    handlePointerOver,
    handlePointerOut,
  };
}
