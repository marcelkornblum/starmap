import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, waitFor, act, cleanup } from '@testing-library/react';
import type { IsmStructureRecord, IsmStructuresOverlay } from '../types/ismOverlay';
import * as ismOverlayRepository from '../data/ismOverlayRepository';
import { useIsmStructuresOverlay } from './useIsmStructuresOverlay';

function makeStructure(overrides: Partial<IsmStructureRecord>): IsmStructureRecord {
  return {
    id: 'ism-1',
    slug: 'ism-1',
    name: 'ISM 1',
    kind: 'cloud',
    type: 'InterstellarMedium',
    positionPc: [1, 2, 3],
    radiusPc: 10,
    semiAxesPc: [10, 10, 10],
    yawDeg: 0,
    confidence: 'confirmed',
    ...overrides,
  };
}

describe('useIsmStructuresOverlay', () => {
  beforeEach(() => {
    ismOverlayRepository.clearIsmOverlayRepositoryCache();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    ismOverlayRepository.clearIsmOverlayRepositoryCache();
  });

  it('returns explicit structures directly without invoking repository fetch', () => {
    const loadSpy = vi.spyOn(ismOverlayRepository, 'loadIsmStructuresOverlay');
    const explicit = [makeStructure({ id: 'explicit-cloud' })];

    const { result } = renderHook(() => useIsmStructuresOverlay(explicit));

    expect(result.current).toBe(explicit);
    expect(loadSpy).not.toHaveBeenCalled();
  });

  it('lazily loads ISM structures when omitted and re-fetches on clearIsmOverlayRepositoryCache()', async () => {
    const firstOverlay: IsmStructuresOverlay = {
      v: 1,
      structures: [makeStructure({ id: 'first-cloud' })],
    };
    const secondOverlay: IsmStructuresOverlay = {
      v: 1,
      structures: [makeStructure({ id: 'second-bubble', kind: 'bubble' })],
    };

    const loadSpy = vi
      .spyOn(ismOverlayRepository, 'loadIsmStructuresOverlay')
      .mockResolvedValueOnce(firstOverlay)
      .mockResolvedValueOnce(secondOverlay);

    const { result } = renderHook(() => useIsmStructuresOverlay());

    await waitFor(() => {
      expect(result.current).toEqual(firstOverlay.structures);
    });
    expect(loadSpy).toHaveBeenCalledTimes(1);

    act(() => {
      ismOverlayRepository.clearIsmOverlayRepositoryCache();
    });

    await waitFor(() => {
      expect(result.current).toEqual(secondOverlay.structures);
    });
    expect(loadSpy).toHaveBeenCalledTimes(2);
  });

  it('warns via console.warn on non-abort error and ignores DOMException AbortError', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const loadSpy = vi.spyOn(ismOverlayRepository, 'loadIsmStructuresOverlay');

    const networkErr = new Error('Network failure');
    loadSpy.mockRejectedValueOnce(networkErr);

    const { unmount } = renderHook(() => useIsmStructuresOverlay());

    await waitFor(() => {
      expect(warnSpy).toHaveBeenCalledWith(
        '[useIsmStructuresOverlay] Failed to load ISM structures overlay:',
        networkErr,
      );
    });
    unmount();

    warnSpy.mockClear();
    const abortErr = new DOMException('The operation was aborted.', 'AbortError');
    loadSpy.mockRejectedValueOnce(abortErr);

    const second = renderHook(() => useIsmStructuresOverlay());
    await act(async () => {
      await Promise.resolve();
    });

    expect(warnSpy).not.toHaveBeenCalled();
    second.unmount();
  });
});
