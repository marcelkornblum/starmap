import type React from 'react';
import { memo, useState, useRef, useEffect, useLayoutEffect, useCallback, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import {
  setPortalEntry,
  deletePortalEntry,
  subscribePortalIds,
  getPortalIdsSnapshot,
  getServerPortalIdsSnapshot,
  subscribePortalSlot,
  getPortalSlotSnapshot,
  getServerPortalSlotSnapshot,
} from './safeHtmlPortalStore';

interface SafeHtmlPortalSlotProps {
  portalId: string;
}

const SafeHtmlPortalSlot: React.FC<SafeHtmlPortalSlotProps> = memo(({ portalId }) => {
  const subscribe = useCallback(
    (listener: () => void) => subscribePortalSlot(portalId, listener),
    [portalId],
  );
  const getSnapshot = useCallback(() => getPortalSlotSnapshot(portalId), [portalId]);
  return useSyncExternalStore(subscribe, getSnapshot, getServerPortalSlotSnapshot);
});
SafeHtmlPortalSlot.displayName = 'SafeHtmlPortalSlot';

/**
 * Renders active SafeHtml portals inside the outer react-dom tree (outside R3F's <Canvas>)
 * so HTML/SVG children are reconciled by react-dom and inherit the full React Context tree.
 */
export const SafeHtmlPortalOutlet: React.FC = () => {
  const portalIds = useSyncExternalStore(
    subscribePortalIds,
    getPortalIdsSnapshot,
    getServerPortalIdsSnapshot,
  );
  return (
    <>
      {portalIds.map((id) => (
        <SafeHtmlPortalSlot key={id} portalId={id} />
      ))}
    </>
  );
};

export interface SafeHtmlProps {
  children?: React.ReactNode;
  position?: [number, number, number] | THREE.Vector3;
  calculatePosition?: (
    el: THREE.Object3D,
    camera: THREE.Camera,
    size: { width: number; height: number },
    target?: [number, number],
  ) => [number, number] | void;
  center?: boolean;
  wrapperClass?: string;
  className?: string;
  pointerEvents?: 'none' | 'auto';
  zIndexRange?: [number, number];
  onOcclude?: (hidden: boolean) => void;
  frustumCulled?: boolean;
  'data-testid'?: string;
}

let nextSafeHtmlPortalSeq = 0;

/**
 * SafeHtml: Crash-proof, React 18/19 concurrent-safe HTML overlay for R3F scenes.
 *
 * Replaces Drei's <Html> which suffers from fatal unhandled rejections during view/story switching:
 * 1. Synchronous root.unmount() during commit phase: "Attempted to synchronously unmount a root while React was already rendering".
 * 2. Unchecked target.removeChild(el) throwing NotFoundError when the canvas container is detached.
 *
 * Tunnels a react-dom createPortal out to SafeHtmlPortalOutlet (mounted outside R3F's <Canvas>)
 * so HTML/SVG children are reconciled by react-dom while preserving the outer React Context tree.
 */
const SafeHtmlClient: React.FC<SafeHtmlProps> = ({
  children,
  position,
  calculatePosition,
  center = true,
  wrapperClass,
  className,
  pointerEvents = 'none',
  zIndexRange,
  onOcclude,
  frustumCulled = true,
  'data-testid': dataTestId,
}) => {
  const groupRef = useRef<THREE.Group | null>(null);
  const scratchPos = useRef<THREE.Vector3>(new THREE.Vector3());
  const scratchNdc = useRef<THREE.Vector3>(new THREE.Vector3());
  const scratchV4 = useRef<THREE.Vector4>(new THREE.Vector4());
  const scratchTargetCoords = useRef<[number, number]>([0, 0]);
  const lastTransform = useRef<string>('');
  const lastX = useRef<number>(Number.NaN);
  const lastY = useRef<number>(Number.NaN);
  const lastCenter = useRef<boolean | null>(null);
  const lastZIndex = useRef<number | null>(null);
  const lastVisible = useRef<boolean | null>(null);

  const onOccludeRef = useRef(onOcclude);
  useLayoutEffect(() => {
    onOccludeRef.current = onOcclude;
  }, [onOcclude]);

  const nextHiddenRef = useRef<boolean | null>(null);
  const rafIdRef = useRef<number | null>(null);

  const flushOccludeRaf = useCallback(() => {
    rafIdRef.current = null;
    if (nextHiddenRef.current !== null && onOccludeRef.current) {
      onOccludeRef.current(nextHiddenRef.current);
      nextHiddenRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      if (rafIdRef.current !== null && typeof cancelAnimationFrame !== 'undefined') {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
    };
  }, []);

  const gl = useThree((s) => s.gl);
  const invalidate = useThree((s) => s.invalidate);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [portalId] = useState(() => `safe-html-portal-${++nextSafeHtmlPortalSeq}`);

  useLayoutEffect(() => {
    if (typeof document === 'undefined') return;

    const div = document.createElement('div');
    div.style.position = 'absolute';
    div.style.top = '0';
    div.style.left = '0';
    div.style.zIndex = '2';
    div.style.transformOrigin = '0 0';
    div.style.display = 'none';
    containerRef.current = div;
    lastX.current = Number.NaN;
    lastY.current = Number.NaN;
    lastCenter.current = null;
    lastZIndex.current = null;
    lastVisible.current = null;
    lastTransform.current = '';

    const target = (gl.domElement?.parentNode as HTMLElement | null) ?? document.body;
    target.appendChild(div);

    return () => {
      containerRef.current = null;
      lastVisible.current = null;
      deletePortalEntry(portalId);
      if (div.parentNode) {
        div.parentNode.removeChild(div);
      }
      invalidate();
    };
  }, [gl, invalidate, portalId]);

  useLayoutEffect(() => {
    const div = containerRef.current;
    if (!div) return;
    div.style.pointerEvents = pointerEvents;
    div.className = wrapperClass ?? '';

    setPortalEntry(
      portalId,
      createPortal(
        <div className={className} data-testid={dataTestId}>
          {children}
        </div>,
        div,
        portalId,
      ),
    );
    invalidate();
  }, [gl, invalidate, portalId, children, className, dataTestId, pointerEvents, wrapperClass]);

  useFrame(({ camera, size }) => {
    const activeContainer = containerRef.current;
    if (!activeContainer || !groupRef.current) return;

    let customCoords: [number, number] | void = undefined;
    if (calculatePosition) {
      scratchTargetCoords.current[0] = 0;
      scratchTargetCoords.current[1] = 0;
      customCoords = calculatePosition(
        groupRef.current,
        camera,
        size,
        scratchTargetCoords.current,
      );
    }

    groupRef.current.getWorldPosition(scratchPos.current);
    const pos = scratchPos.current;

    let isVisible = true;
    if (
      frustumCulled &&
      (camera instanceof THREE.PerspectiveCamera || camera instanceof THREE.OrthographicCamera)
    ) {
      scratchV4.current.set(pos.x, pos.y, pos.z, 1.0).applyMatrix4(camera.matrixWorldInverse);
      if (camera instanceof THREE.PerspectiveCamera) {
        isVisible = scratchV4.current.z < -camera.near && scratchV4.current.z > -camera.far;
      } else {
        isVisible = scratchV4.current.z <= -camera.near && scratchV4.current.z >= -camera.far;
      }
    }

    if (!isVisible) {
      if (lastVisible.current !== false) {
        lastVisible.current = false;
        activeContainer.style.display = 'none';
        if (onOccludeRef.current) {
          nextHiddenRef.current = true;
          if (rafIdRef.current === null && typeof requestAnimationFrame !== 'undefined') {
            rafIdRef.current = requestAnimationFrame(flushOccludeRaf);
          }
        }
      }
      return;
    }

    const ndc = scratchNdc.current;
    let x = 0;
    let y = 0;

    if (calculatePosition) {
      if (customCoords) {
        x = customCoords[0];
        y = customCoords[1];
      } else {
        x = scratchTargetCoords.current[0];
        y = scratchTargetCoords.current[1];
      }
    } else {
      ndc.copy(scratchPos.current).project(camera);
      x = ((ndc.x + 1) * size.width) / 2;
      y = ((-ndc.y + 1) * size.height) / 2;
    }

    const qX = Math.round(x);
    const qY = Math.round(y);
    if (lastX.current !== qX || lastY.current !== qY || lastCenter.current !== center) {
      lastX.current = qX;
      lastY.current = qY;
      lastCenter.current = center;
      const transform = center
        ? `translate3d(${qX}px, ${qY}px, 0) translate3d(-50%, -50%, 0)`
        : `translate3d(${qX}px, ${qY}px, 0)`;
      lastTransform.current = transform;
      activeContainer.style.transform = transform;
    }

    if (lastVisible.current !== true || activeContainer.style.display === 'none') {
      lastVisible.current = true;
      activeContainer.style.display = '';
      if (onOccludeRef.current) {
        nextHiddenRef.current = false;
        if (rafIdRef.current === null && typeof requestAnimationFrame !== 'undefined') {
          rafIdRef.current = requestAnimationFrame(flushOccludeRaf);
        }
      }
    }

    if (
      zIndexRange &&
      isVisible &&
      (camera instanceof THREE.PerspectiveCamera || camera instanceof THREE.OrthographicCamera)
    ) {
      const dist = scratchPos.current.distanceTo(camera.position);
      const aFactor = (zIndexRange[1] - zIndexRange[0]) / (camera.far - camera.near);
      const bFactor = zIndexRange[1] - aFactor * camera.far;
      const nextZIndex = Math.round(aFactor * dist + bFactor);
      if (lastZIndex.current !== nextZIndex) {
        lastZIndex.current = nextZIndex;
        activeContainer.style.zIndex = String(nextZIndex);
      }
    }
  });

  return <group ref={groupRef} position={position} />;
};

export const SafeHtml: React.FC<SafeHtmlProps> = (props) => {
  if (typeof document === 'undefined') {
    return <group position={props.position} />;
  }
  return <SafeHtmlClient {...props} />;
};
