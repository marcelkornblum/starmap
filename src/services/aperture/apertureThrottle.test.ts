import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApertureThrottleController, areOrderedIdsEqual } from './apertureThrottle';

describe('apertureThrottle', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('compares ordered ID arrays strictly', () => {
    expect(areOrderedIdsEqual(['a', 'b'], ['a', 'b'])).toBe(true);
    expect(areOrderedIdsEqual(['a', 'b'], ['b', 'a'])).toBe(false);
    expect(areOrderedIdsEqual(['a'], ['a', 'b'])).toBe(false);
  });

  it('commits on leading edge and flushes latest pending snapshot on trailing edge', () => {
    vi.useFakeTimers();
    let nowMs = 0;
    const commits: string[][] = [];
    const controller = new ApertureThrottleController<{ orderedIds: string[] }>(
      (snap) => {
        commits.push([...snap.orderedIds]);
      },
      100,
      () => nowMs,
    );

    expect(controller.submit({ orderedIds: ['a'] })).toBe(true);
    nowMs = 20;
    expect(controller.submit({ orderedIds: ['a', 'b'] })).toBe(false);
    nowMs = 40;
    expect(controller.submit({ orderedIds: ['a', 'b', 'c'] })).toBe(false);
    expect(commits).toEqual([['a']]);

    nowMs = 100;
    vi.advanceTimersByTime(100);
    expect(commits).toEqual([['a'], ['a', 'b', 'c']]);

    controller.dispose();
  });

  it('commitImmediate commits synchronously without blocking a subsequent submit within intervalMs', () => {
    let nowMs = 0;
    const commits: string[][] = [];
    const controller = new ApertureThrottleController<{ orderedIds: string[] }>(
      (snap) => {
        commits.push([...snap.orderedIds]);
      },
      100,
      () => nowMs,
    );

    controller.commitImmediate({ orderedIds: ['seed'] });
    expect(commits).toEqual([['seed']]);

    nowMs = 10;
    expect(controller.submit({ orderedIds: ['seed', 'hydrated'] })).toBe(true);
    expect(commits).toEqual([['seed'], ['seed', 'hydrated']]);
    controller.dispose();
  });
});
