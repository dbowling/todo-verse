// Rate pacing for the flusher (SYNC_DESIGN.md §8.4): token buckets for batches and per-collection
// creates/other sub-requests, plus the backoff schedule for transient and rate-limited errors (§11). This
// only paces — the server's 429 is always the backstop, never something this module is meant to prevent
// outright.

import type { Collection } from './types';
import type { BatchPlan } from './batch';

export interface TokenBucketOptions {
  /** Maximum tokens the bucket can hold. */
  capacity: number;
  /** Tokens added per millisecond. */
  refillPerMs: number;
  /** Injectable clock, so tests don't need real timers. */
  now: () => number;
}

/** A classic token bucket: capacity tokens refill continuously at `refillPerMs`, `tryTake` succeeds only
 * if enough are currently available. */
export class TokenBucket {
  private tokens: number;
  private lastRefill: number;

  constructor(private readonly options: TokenBucketOptions) {
    this.tokens = options.capacity;
    this.lastRefill = options.now();
  }

  private refill(): void {
    const now = this.options.now();
    const elapsed = Math.max(0, now - this.lastRefill);
    this.tokens = Math.min(this.options.capacity, this.tokens + elapsed * this.options.refillPerMs);
    this.lastRefill = now;
  }

  available(): number {
    this.refill();
    return this.tokens;
  }

  tryTake(n = 1): boolean {
    this.refill();
    if (this.tokens < n) return false;
    this.tokens -= n;
    return true;
  }

  /** Milliseconds until `n` tokens will be available (0 if already available). */
  msUntil(n = 1): number {
    this.refill();
    if (this.tokens >= n) return 0;
    const deficit = n - this.tokens;
    return Math.ceil(deficit / this.options.refillPerMs);
  }

  /** Clamps the currently available tokens down to `n` — never up. For when a real response just told us
   * authoritatively how many requests actually got through before hitting a limit (§11's `subRequestIndex`
   * on a rate-limited batch), which can be less than what this bucket's own optimistic pacing (§8.4's
   * client-side guess at the production budget) believed was available. Never touches capacity/refill
   * rate, so it self-corrects back up over the following seconds rather than latching low forever. */
  clampAvailable(n: number): void {
    this.refill();
    this.tokens = Math.min(this.tokens, Math.max(0, n));
  }
}

const MINUTE_MS = 60_000;

const COLLECTIONS: Collection[] = ['tasks', 'projects', 'tags'];

/**
 * Bundles §8.4's three buckets: batches (≤ 20/min, ≥ 2 s apart — modeled as capacity 20, refilling one
 * token every 3 s, which satisfies both "≤20/min" and a floor on how bursty consecutive batches can be
 * once the bucket is drained), creates (≤ 40/min per collection), other sub-requests (≤ 200/min per
 * collection).
 */
export class RateBudget {
  private readonly batches: TokenBucket;
  private readonly creates: Record<Collection, TokenBucket>;
  private readonly others: Record<Collection, TokenBucket>;
  private lastBatchAt = -Infinity;

  constructor(private readonly now: () => number) {
    this.batches = new TokenBucket({ capacity: 20, refillPerMs: 20 / MINUTE_MS, now });
    this.creates = Object.fromEntries(
      COLLECTIONS.map(c => [c, new TokenBucket({ capacity: 40, refillPerMs: 40 / MINUTE_MS, now })])
    ) as Record<Collection, TokenBucket>;
    this.others = Object.fromEntries(
      COLLECTIONS.map(c => [
        c,
        new TokenBucket({ capacity: 200, refillPerMs: 200 / MINUTE_MS, now })
      ])
    ) as Record<Collection, TokenBucket>;
  }

  /** Feeds `batch.ts`'s `planBatch`: how many more creates each collection can still take this cycle. */
  createsRemaining(): Record<Collection, number> {
    return Object.fromEntries(
      COLLECTIONS.map(c => [c, Math.floor(this.creates[c].available())])
    ) as Record<Collection, number>;
  }

  /** §11's rate-limited retry: a nested 429 on a sub-request tells us exactly how many requests of its
   * kind actually made it through before the real server-side limit (which may be lower than this
   * bucket's own optimistic §8.4 pacing — an admin can lower it, and tests do) kicked in. Clamping to that
   * count keeps the next `planBatch` call from immediately rebuilding the same too-large batch and
   * looping on 429 forever; the bucket still refills normally afterward; see `clampAvailable`. */
  recordRateLimited(kind: 'create' | 'other', collection: Collection, actuallySent: number): void {
    (kind === 'create' ? this.creates : this.others)[collection].clampAvailable(actuallySent);
  }

  private planCounts(plan: BatchPlan): {
    creates: Record<Collection, number>;
    others: Record<Collection, number>;
  } {
    const creates: Record<Collection, number> = { tasks: 0, projects: 0, tags: 0 };
    const others: Record<Collection, number> = { tasks: 0, projects: 0, tags: 0 };
    for (const req of plan.requests) {
      if (req.op === 'create') {
        creates[req.collection]++;
      } else {
        others[req.collection]++;
      }
    }
    return { creates, others };
  }

  /** Whether `plan` could be sent right now, given the batch cadence (≥ 2 s since the last batch) and
   * every bucket it would draw from. Doesn't consume anything. */
  canSend(plan: BatchPlan): boolean {
    if (this.now() - this.lastBatchAt < 2000) return false;
    if (this.batches.available() < 1) return false;
    const { creates, others } = this.planCounts(plan);
    return COLLECTIONS.every(
      c => this.creates[c].available() >= creates[c] && this.others[c].available() >= others[c]
    );
  }

  /** Draws down every bucket `plan` uses, and records the batch cadence timer. Call only once `canSend`
   * is true (or right before sending, accepting the small race an engine would otherwise resolve with a
   * lock). */
  consume(plan: BatchPlan): void {
    this.batches.tryTake(1);
    this.lastBatchAt = this.now();
    const { creates, others } = this.planCounts(plan);
    for (const c of COLLECTIONS) {
      if (creates[c] > 0) this.creates[c].tryTake(creates[c]);
      if (others[c] > 0) this.others[c].tryTake(others[c]);
    }
  }

  /** Milliseconds until `plan` could be sent — the max of the batch cadence and every bucket it draws
   * from — 0 if it could be sent now. */
  msUntilSendable(plan: BatchPlan): number {
    const cadence = Math.max(0, 2000 - (this.now() - this.lastBatchAt));
    const { creates, others } = this.planCounts(plan);
    const waits = [cadence, this.batches.msUntil(1)];
    for (const c of COLLECTIONS) {
      if (creates[c] > 0) waits.push(this.creates[c].msUntil(creates[c]));
      if (others[c] > 0) waits.push(this.others[c].msUntil(others[c]));
    }
    return Math.max(...waits);
  }
}

/**
 * Full-jitter backoff (§8.4/§11): `random() * base`, where `base` is `1s · 2^attempt` capped at 60 s for
 * a transient error (network/server), or the fixed 10/20/40/60 s schedule for a rate-limited one (no
 * `Retry-After` header exists to follow — `backend/CLAUDE.md`).
 */
export function backoffDelay(
  kind: 'transient' | 'rateLimited',
  attempt: number,
  random: () => number = Math.random
): number {
  const base =
    kind === 'transient'
      ? Math.min(60_000, 1000 * 2 ** attempt)
      : [10_000, 20_000, 40_000, 60_000][Math.min(attempt, 3)];
  return random() * base;
}
