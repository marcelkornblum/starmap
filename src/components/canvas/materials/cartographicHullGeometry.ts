import * as THREE from 'three';
import { DEG_TO_RADIANS } from '../../../utils/astroCoordinates';

export const HULL_SEMI_AXIS_MARGIN = 0.92;

const SPHERE_WIDTH_SEGMENTS = 32;
const SPHERE_HEIGHT_SEGMENTS = 20;

export interface CartographicHullInstance {
  readonly position: readonly [number, number, number];
  readonly semiAxes: readonly [number, number, number];
  readonly yawDeg: number;
}

/**
 * Merges analytical ellipsoid hull instances into a single indexed `THREE.BufferGeometry`
 * with `HULL_SEMI_AXIS_MARGIN`, Z-yaw rotation, and outward analytical normals.
 */
export function buildMergedHullGeometry(
  instances: readonly CartographicHullInstance[],
): THREE.BufferGeometry | null {
  if (instances.length === 0) return null;

  const baseGeom = new THREE.SphereGeometry(1, SPHERE_WIDTH_SEGMENTS, SPHERE_HEIGHT_SEGMENTS);
  const posAttr = baseGeom.getAttribute('position');
  const indexAttr = baseGeom.getIndex();
  if (!posAttr || !indexAttr) {
    baseGeom.dispose();
    return null;
  }

  const vertCount = posAttr.count;
  const idxCount = indexAttr.count;
  const totalVerts = instances.length * vertCount;
  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const indices = totalVerts > 65535
    ? new Uint32Array(instances.length * idxCount)
    : new Uint16Array(instances.length * idxCount);

  for (let h = 0; h < instances.length; h++) {
    const hull = instances[h];
    const rx = hull.semiAxes[0] * HULL_SEMI_AXIS_MARGIN;
    const ry = hull.semiAxes[1] * HULL_SEMI_AXIS_MARGIN;
    const rz = hull.semiAxes[2] * HULL_SEMI_AXIS_MARGIN;
    const yawRad = hull.yawDeg * DEG_TO_RADIANS;
    const cosY = Math.cos(yawRad);
    const sinY = Math.sin(yawRad);
    const [hx, hy, hz] = hull.position;
    const vertOffset = h * vertCount;

    for (let v = 0; v < vertCount; v++) {
      const ux = posAttr.getX(v);
      const uy = posAttr.getY(v);
      const uz = posAttr.getZ(v);

      const lx = ux * rx;
      const ly = uy * ry;
      const lz = uz * rz;

      const outIdx = (vertOffset + v) * 3;
      positions[outIdx] = hx + lx * cosY - ly * sinY;
      positions[outIdx + 1] = hy + lx * sinY + ly * cosY;
      positions[outIdx + 2] = hz + lz;

      const nxLocal = ux / rx;
      const nyLocal = uy / ry;
      const nzLocal = uz / rz;
      const nLen = Math.hypot(nxLocal, nyLocal, nzLocal);
      const invLen = nLen > 1e-8 ? 1 / nLen : 1;
      const nxNorm = nxLocal * invLen;
      const nyNorm = nyLocal * invLen;
      const nzNorm = nzLocal * invLen;

      normals[outIdx] = nxNorm * cosY - nyNorm * sinY;
      normals[outIdx + 1] = nxNorm * sinY + nyNorm * cosY;
      normals[outIdx + 2] = nzNorm;
    }

    const idxOffset = h * idxCount;
    for (let i = 0; i < idxCount; i++) {
      indices[idxOffset + i] = indexAttr.getX(i) + vertOffset;
    }
  }

  baseGeom.dispose();

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setIndex(new THREE.BufferAttribute(indices, 1));
  merged.computeBoundingSphere();
  return merged;
}

/**
 * Synchronises per-frame spatial aperture and camera uniforms on a cartographic hull material.
 */
export function updateHullFrameUniforms(
  material: THREE.ShaderMaterial | null,
  focusPoint: THREE.Vector3,
  camDist: number,
  apertureRadius: number,
  pixelRatio: number,
  instrumentFade: number,
): void {
  if (!material) return;
  const focusUniform = material.uniforms.uFocusTarget?.value;
  if (focusUniform instanceof THREE.Vector3) {
    focusUniform.copy(focusPoint);
  }
  if (material.uniforms.uCamDist) material.uniforms.uCamDist.value = camDist;
  if (material.uniforms.uApertureRadius) material.uniforms.uApertureRadius.value = apertureRadius;
  if (material.uniforms.uPixelRatio) material.uniforms.uPixelRatio.value = pixelRatio;
  if (material.uniforms.uInstrumentFade) material.uniforms.uInstrumentFade.value = instrumentFade;
}
