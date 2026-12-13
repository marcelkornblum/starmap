import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
} from 'react';

const SWIPE_THRESHOLD_PX = 24;

interface DragSession {
  readonly pointerId: number | undefined;
  readonly startX: number;
  readonly startY: number;
  triggered: boolean;
}

export interface UseLayerCardTrayResult {
  readonly isTrayOpen: boolean;
  readonly trayId: string;
  readonly handlePointerDown: (event: PointerEvent<HTMLElement>) => void;
  readonly handleClickCapture: (event: MouseEvent<HTMLElement>) => void;
  readonly handleHandleClick: () => void;
  readonly handleHandleKeyDown: (event: KeyboardEvent<HTMLDivElement>) => void;
}

/**
 * Manages mobile pull-up secondary tray state, pointer swipe gestures,
 * click suppression after drags, and keyboard accessibility on the handle.
 */
export function useLayerCardTray(): UseLayerCardTrayResult {
  const [isTrayOpen, setIsTrayOpen] = useState(false);
  const trayId = useId();
  const suppressClickRef = useRef(false);
  const cleanupListenersRef = useRef<(() => void) | null>(null);

  const detachListeners = useCallback(() => {
    cleanupListenersRef.current?.();
    cleanupListenersRef.current = null;
  }, []);

  useEffect(() => detachListeners, [detachListeners]);

  const handlePointerDown = useCallback(
    (event: PointerEvent<HTMLElement>) => {
      if (event.pointerType === 'mouse' && event.button !== 0) {
        return;
      }

      const target = event.target instanceof Element ? event.target : null;
      const isHandle = Boolean(target?.closest('[data-testid="layer-card-tray-handle"]'));
      if (!isHandle && target?.closest('a, button')) {
        return;
      }

      suppressClickRef.current = false;
      detachListeners();

      const session: DragSession = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        triggered: false,
      };

      const matchesPointer = (ev: globalThis.PointerEvent): boolean =>
        session.pointerId === undefined ||
        ev.pointerId === undefined ||
        ev.pointerId === session.pointerId;

      const onPointerMove = (moveEvent: globalThis.PointerEvent) => {
        if (!matchesPointer(moveEvent) || session.triggered) {
          return;
        }
        const dx = moveEvent.clientX - session.startX;
        const dy = moveEvent.clientY - session.startY;
        if (Math.abs(dy) >= SWIPE_THRESHOLD_PX && Math.abs(dy) > Math.abs(dx)) {
          session.triggered = true;
          suppressClickRef.current = true;
          if (dy <= -SWIPE_THRESHOLD_PX) {
            setIsTrayOpen(true);
          } else {
            setIsTrayOpen(false);
          }
        }
      };

      const onPointerEnd = (endEvent: globalThis.PointerEvent) => {
        if (!matchesPointer(endEvent)) {
          return;
        }
        detachListeners();
      };

      window.addEventListener('pointermove', onPointerMove);
      window.addEventListener('pointerup', onPointerEnd);
      window.addEventListener('pointercancel', onPointerEnd);

      cleanupListenersRef.current = () => {
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerup', onPointerEnd);
        window.removeEventListener('pointercancel', onPointerEnd);
      };
    },
    [detachListeners],
  );

  const handleClickCapture = useCallback((event: MouseEvent<HTMLElement>) => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      event.preventDefault();
      event.stopPropagation();
    }
  }, []);

  const handleHandleClick = useCallback(() => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    setIsTrayOpen((prev) => !prev);
  }, []);

  const handleHandleKeyDown = useCallback((event: KeyboardEvent<HTMLDivElement>) => {
    switch (event.key) {
      case 'Enter':
      case ' ':
        event.preventDefault();
        setIsTrayOpen((prev) => !prev);
        break;
      case 'ArrowUp':
        event.preventDefault();
        setIsTrayOpen(true);
        break;
      case 'ArrowDown':
      case 'Escape':
        event.preventDefault();
        setIsTrayOpen(false);
        break;
    }
  }, []);

  return {
    isTrayOpen,
    trayId,
    handlePointerDown,
    handleClickCapture,
    handleHandleClick,
    handleHandleKeyDown,
  };
}
