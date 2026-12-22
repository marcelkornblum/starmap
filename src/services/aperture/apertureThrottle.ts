export const THROTTLE_INTERVAL_MS = 100;

/** Compares two ordered entity ID arrays element-by-element without allocating sets. */
export function areOrderedIdsEqual(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

/** Leading plus trailing-edge throttle controller capping aperture store commits at <= 10 Hz. */
export class ApertureThrottleController<
  T extends { readonly orderedIds: readonly string[] },
> {
  private readonly onCommit: (snapshot: T) => void;
  private readonly intervalMs: number;
  private readonly now: () => number;
  private lastCommitTimeMs: number | null = null;
  private lastCommittedIds: readonly string[] | null = null;
  private pendingCandidate: T | null = null;
  private pendingForce = false;
  private trailingTimer: ReturnType<typeof setTimeout> | null = null;
  private disposed = false;

  constructor(
    onCommit: (snapshot: T) => void,
    intervalMs = THROTTLE_INTERVAL_MS,
    now: () => number = () => Date.now(),
  ) {
    this.onCommit = onCommit;
    this.intervalMs = Number.isFinite(intervalMs) && intervalMs > 0 ? intervalMs : THROTTLE_INTERVAL_MS;
    this.now = now;
  }

  /** Commits immediately on mount seed without consuming the throttle leading edge. */
  commitImmediate(snapshot: T): void {
    if (this.disposed) return;
    if (this.trailingTimer !== null) {
      clearTimeout(this.trailingTimer);
      this.trailingTimer = null;
    }
    this.pendingCandidate = null;
    this.pendingForce = false;
    this.lastCommittedIds = snapshot.orderedIds;
    this.lastCommitTimeMs = null;
    this.onCommit(snapshot);
  }

  /** Submits an evaluation snapshot, committing immediately on leading edge or scheduling trailing flush. */
  submit(snapshot: T, force = false): boolean {
    if (this.disposed) return false;
    const currentTimeMs = this.now();
    const canCommitLeading =
      this.lastCommitTimeMs === null || currentTimeMs - this.lastCommitTimeMs >= this.intervalMs;

    if (canCommitLeading) {
      if (this.trailingTimer !== null) {
        clearTimeout(this.trailingTimer);
        this.trailingTimer = null;
      }
      this.pendingCandidate = null;
      this.pendingForce = false;
      if (!force && this.lastCommittedIds !== null && areOrderedIdsEqual(this.lastCommittedIds, snapshot.orderedIds)) {
        return false;
      }
      this.lastCommitTimeMs = currentTimeMs;
      this.lastCommittedIds = snapshot.orderedIds;
      this.onCommit(snapshot);
      return true;
    }

    this.pendingCandidate = snapshot;
    this.pendingForce = this.pendingForce || force;
    if (this.trailingTimer === null) {
      const elapsedMs = currentTimeMs - (this.lastCommitTimeMs ?? currentTimeMs);
      this.trailingTimer = setTimeout(() => {
        this.flushTrailing();
      }, Math.max(0, this.intervalMs - elapsedMs));
    }
    return false;
  }

  private flushTrailing(): void {
    this.trailingTimer = null;
    if (this.disposed || this.pendingCandidate === null) return;
    const next = this.pendingCandidate;
    const force = this.pendingForce;
    this.pendingCandidate = null;
    this.pendingForce = false;
    if (!force && this.lastCommittedIds !== null && areOrderedIdsEqual(this.lastCommittedIds, next.orderedIds)) {
      return;
    }
    this.lastCommitTimeMs = this.now();
    this.lastCommittedIds = next.orderedIds;
    this.onCommit(next);
  }

  getLastCommittedIds(): readonly string[] | null {
    return this.lastCommittedIds;
  }

  /** Cancels any queued trailing-edge commit without disposing the throttle controller. */
  cancelPending(): void {
    if (this.trailingTimer !== null) {
      clearTimeout(this.trailingTimer);
      this.trailingTimer = null;
    }
    this.pendingCandidate = null;
    this.pendingForce = false;
  }

  dispose(): void {
    this.disposed = true;
    this.cancelPending();
  }
}
