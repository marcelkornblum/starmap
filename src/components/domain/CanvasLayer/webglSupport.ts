import {
  ensureBrowserWebGLCapabilityProbe,
  resetDeviceTierRuntimeState,
} from '../../../services/deviceTierService';

export const canMountWebGLCanvas = (): boolean => ensureBrowserWebGLCapabilityProbe().supported;

/** @internal Test-only reset hook; import via webglSupport.testing.ts */
export const resetWebGLSupportedCacheInternal = (): void => {
  resetDeviceTierRuntimeState();
};
