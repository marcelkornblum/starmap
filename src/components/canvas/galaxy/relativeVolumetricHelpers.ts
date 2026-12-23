import * as THREE from 'three';
import { classifyDeviceTier, isRegisteredGpuConstrained } from '../../../services/deviceTierService';
import type { GalaxyFieldBounds, GalaxyFieldPayload } from '../../../utils/galaxyFieldCodec';
import { VOLUMETRIC_LOCKED_Z_EXAG } from '../materials/relativeVolumetricShaders';

export interface VolumetricGpuResources {
  readonly placeholderMacro: THREE.Data3DTexture;
  readonly placeholderLocal: THREE.Data3DTexture;
  readonly geometry: THREE.BoxGeometry;
  readonly material: THREE.ShaderMaterial;
}

export interface VolumetricTokenColors {
  readonly gridPrimaryColor: string;
  readonly gridSecondaryColor: string;
  readonly bearingCoreColor: string;
  readonly stateFocus: string;
  readonly categoryPlanet: string;
  readonly categoryOrbit: string;
}

export interface VolumetricStepBudget {
  readonly raymarchSteps: number;
  readonly washSteps: number;
}

export interface BaselineDensityCache {
  macroField: GalaxyFieldPayload | undefined;
  localField: GalaxyFieldPayload | undefined;
  x: number;
  y: number;
  z: number;
  value: number;
  hasValue: boolean;
}

export interface VolumetricBoundsCache {
  constrained: boolean;
  bounds: GalaxyFieldBounds | null;
  x: number;
  y: number;
  z: number;
  aperture: number;
}

export const MIN_POSITIVE_METRIC = 1e-4;
export const RENDER_ORDER_BACKDROP = -10;
export const BASELINE_MOVE_EPSILON_SQ = 5 * 5;
export const CONSTRAINED_VOLUMETRIC_APERTURE_SCALE = 0.48;
export const CONSTRAINED_VOLUMETRIC_HALF_Z_PC = 120;

export function resolveVolumetricStepBudget(): VolumetricStepBudget {
  if (isRegisteredGpuConstrained()) return { raymarchSteps: 1, washSteps: 0 };
  return classifyDeviceTier() === 'tier1'
    ? { raymarchSteps: 16, washSteps: 4 }
    : { raymarchSteps: 26, washSteps: 6 };
}

export function syncTextureFilter(tex: THREE.Data3DTexture | null, linear: boolean): void {
  if (!tex) return;
  const nextFilter = linear ? THREE.LinearFilter : THREE.NearestFilter;
  if (tex.minFilter !== nextFilter || tex.magFilter !== nextFilter) {
    tex.minFilter = nextFilter;
    tex.magFilter = nextFilter;
    tex.needsUpdate = true;
  }
}

export function applyVolumetricStepBudget(mat: THREE.ShaderMaterial): void {
  const { raymarchSteps, washSteps } = resolveVolumetricStepBudget();
  mat.uniforms.uRaymarchSteps.value = raymarchSteps;
  mat.uniforms.uWashRaymarchSteps.value = washSteps;
}

export function applyVolumetricBounds(
  mesh: THREE.Mesh,
  bounds: GalaxyFieldBounds,
  focusVec?: THREE.Vector3,
  apertureRadiusPc?: number,
): void {
  const r =
    focusVec && apertureRadiusPc && isRegisteredGpuConstrained()
      ? apertureRadiusPc * CONSTRAINED_VOLUMETRIC_APERTURE_SCALE
      : 0;
  const xMin = r > 0 && focusVec ? Math.max(bounds.xMin, focusVec.x - r) : bounds.xMin;
  const xMax = r > 0 && focusVec ? Math.min(bounds.xMax, focusVec.x + r) : bounds.xMax;
  const yMin = r > 0 && focusVec ? Math.max(bounds.yMin, focusVec.y - r) : bounds.yMin;
  const yMax = r > 0 && focusVec ? Math.min(bounds.yMax, focusVec.y + r) : bounds.yMax;
  const zMin = r > 0 ? Math.max(bounds.zMin, -CONSTRAINED_VOLUMETRIC_HALF_Z_PC) : bounds.zMin;
  const zMax = r > 0 ? Math.min(bounds.zMax, CONSTRAINED_VOLUMETRIC_HALF_Z_PC) : bounds.zMax;
  mesh.position.set((xMin + xMax) * 0.5, (yMin + yMax) * 0.5, (zMin + zMax) * 0.5);
  mesh.scale.set(
    Math.max(MIN_POSITIVE_METRIC, xMax - xMin),
    Math.max(MIN_POSITIVE_METRIC, yMax - yMin),
    Math.max(MIN_POSITIVE_METRIC, zMax - zMin) * VOLUMETRIC_LOCKED_Z_EXAG,
  );
}

export function applyVolumetricColors(mat: THREE.ShaderMaterial, colors: VolumetricTokenColors): void {
  const uniforms = mat.uniforms;
  (uniforms.uGridPrimaryColor.value as THREE.Color).set(colors.gridPrimaryColor);
  (uniforms.uGridSecondaryColor.value as THREE.Color).set(colors.gridSecondaryColor);
  (uniforms.uBearingCoreColor.value as THREE.Color).set(colors.bearingCoreColor);
  (uniforms.uStateFocus.value as THREE.Color).set(colors.stateFocus);
  (uniforms.uCategoryPlanet.value as THREE.Color).set(colors.categoryPlanet);
  (uniforms.uCategoryOrbit.value as THREE.Color).set(colors.categoryOrbit);
}

export function applyVolumetricOpacity(mat: THREE.ShaderMaterial, opacity: number): void {
  const safeOpacity = Number.isFinite(opacity) ? Math.min(1, Math.max(0, opacity)) : 1;
  mat.uniforms.uOpacity.value = safeOpacity;
}

export function syncParentInvModelMatrix(
  mesh: THREE.Mesh | null,
  uniform: { value: THREE.Matrix4 },
): void {
  const parent = mesh?.parent;
  if (!parent) {
    uniform.value.identity();
    return;
  }
  parent.updateWorldMatrix(true, false);
  const det = parent.matrixWorld.determinant();
  if (Math.abs(det) <= 1e-18) {
    uniform.value.identity();
    return;
  }
  uniform.value.copy(parent.matrixWorld).invert();
}
