import { lazy, type ComponentType, type LazyExoticComponent } from 'react';
import {
  preloadSceneEntry,
  type SpatialCanvasScope,
} from '../../../services/navigation/scalePreloader';
import type { CanvasWebGLHostProps } from './CanvasWebGLHost';
import { canMountWebGLCanvas } from './webglSupport';

/**
 * Lazily-loaded WebGL host component, declared statically at module scope.
 */
export const LazyCanvasWebGLHost: LazyExoticComponent<
  ComponentType<CanvasWebGLHostProps>
> = lazy(() => import('./CanvasWebGLHost'));

/**
 * Eagerly warms the lazy WebGL host and initial scene chunks in parallel with route views.
 */
export function preloadWebGLHost(initialScope: SpatialCanvasScope): void {
  if (!canMountWebGLCanvas()) return;
  void import('./CanvasWebGLHost');
  void preloadSceneEntry(initialScope);
}
