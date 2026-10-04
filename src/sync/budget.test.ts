import { describe, expect, it } from 'vitest';
import { backoffDelay, RateBudget, TokenBucket } from './budget';
import type { BatchPlan } from './batch';

function clock(start = 0) {
  let t = start;
  return { now: () => t, advance: (ms: number) => (t += ms) };
}

describe('TokenBucket', () => {
  it('starts full and lets tryTake succeed up to capacity', () => {
    const c = clock();
    const bucket = new TokenBucket({ capacity: 3, refillPerMs: 0, now: c.now });
    expect(bucket.tryTake()).toBe(true);
    expect(bucket.tryTake()).toBe(true);
    expect(bucket.tryTake()).toBe(true);
    expect(bucket.tryTake()).toBe(false);
  });

  it('refills over time', () => {
    const c = clock();
    const bucket = new TokenBucket({ capacity: 2, refillPerMs: 1 / 1000, now: c.now }); // 1 token/sec
    bucket.tryTake(2);
    expect(bucket.tryTake()).toBe(false);
    c.advance(1000);
    expect(bucket.available()).toBeCloseTo(1, 5);
    expect(bucket.tryTake()).toBe(true);
  });

  it('never exceeds capacity', () => {
    const c = clock();
    const bucket = new TokenBucket({ capacity: 2, refillPerMs: 1, now: c.now });
    c.advance(1000);
    expect(bucket.available()).toBe(2);
  });

  it('msUntil reports time needed for n tokens', () => {
    const c = clock();
    const bucket = new TokenBucket({ capacity: 1, refillPerMs: 1 / 1000, now: c.now });
    bucket.tryTake(1);
    expect(bucket.msUntil(1)).toBe(1000);
  });

  it('clampAvailable never raises tokens, only lowers them, and refill still works afterward', () => {
    const c = clock();
    const bucket = new TokenBucket({ capacity: 10, refillPerMs: 1 / 1000, now: c.now });
    // Starts full (10): clamping to a higher number is a no-op, not a boost.
    bucket.clampAvailable(20);
    expect(bucket.available()).toBe(10);
    // Clamping down sticks...
    bucket.clampAvailable(2);
    expect(bucket.available()).toBe(2);
    // ...but refill keeps accumulating from there rather than being frozen.
    c.advance(1000);
    expect(bucket.available()).toBeCloseTo(3, 5);
  });

  it('clampAvailable floors negative input at 0', () => {
    const c = clock();
    const bucket = new TokenBucket({ capacity: 5, refillPerMs: 0, now: c.now });
    bucket.clampAvailable(-3);
    expect(bucket.available()).toBe(0);
  });
});

function plan(requests: BatchPlan['requests']): BatchPlan {
  return { requests, covers: [] };
}

describe('RateBudget', () => {
  it('creates budget feeds planBatch and decreases after consume', () => {
    const c = clock();
    const budget = new RateBudget(c.now);
    expect(budget.createsRemaining().tasks).toBe(40);
    budget.consume(plan([{ collection: 'tasks', op: 'create', id: 't1', fields: {} }]));
    expect(budget.createsRemaining().tasks).toBe(39);
  });

  it('canSend is false before the 2s batch cadence has elapsed', () => {
    const c = clock();
    const budget = new RateBudget(c.now);
    const p = plan([{ collection: 'tasks', op: 'update', id: 't1', fields: {} }]);
    budget.consume(p);
    expect(budget.canSend(p)).toBe(false);
    c.advance(2000);
    expect(budget.canSend(p)).toBe(true);
  });

  it('canSend is false once a bucket is exhausted', () => {
    const c = clock();
    const budget = new RateBudget(c.now);
    // Drain the whole 40/min tasks-create bucket in one plan (satisfies the 2s batch cadence trivially
    // since it's a single send), then advance just long enough to refill a few tokens but not enough for
    // a 10-create plan.
    const bigPlan = plan(
      Array.from({ length: 40 }, (_, i) => ({
        collection: 'tasks' as const,
        op: 'create' as const,
        id: `t${i}`,
        fields: {}
      }))
    );
    expect(budget.canSend(bigPlan)).toBe(true);
    budget.consume(bigPlan);
    expect(budget.createsRemaining().tasks).toBe(0);

    c.advance(2000); // satisfies batch cadence; refills ~1.3 tasks-create tokens, not 10
    const overBudget = plan([
      ...Array.from({ length: 10 }, (_, i) => ({
        collection: 'tasks' as const,
        op: 'create' as const,
        id: `over${i}`,
        fields: {}
      }))
    ]);
    expect(budget.canSend(overBudget)).toBe(false);
  });

  it('msUntilSendable is 0 when sendable, positive otherwise', () => {
    const c = clock();
    const budget = new RateBudget(c.now);
    const p = plan([{ collection: 'tasks', op: 'update', id: 't1', fields: {} }]);
    expect(budget.msUntilSendable(p)).toBe(0);
    budget.consume(p);
    expect(budget.msUntilSendable(p)).toBeGreaterThan(0);
  });

  it('never exceeds the budget across a simulated run: total sends stay within capacity + refill', () => {
    const c = clock();
    const budget = new RateBudget(c.now);
    let sent = 0;
    const durationMs = 10 * 60_000; // 10 simulated minutes
    const intervalMs = 2000; // as fast as the batch cadence allows
    const attempts = durationMs / intervalMs;

    for (let i = 0; i < attempts; i++) {
      const p = plan([{ collection: 'tasks', op: 'update', id: `t${i}`, fields: {} }]);
      if (budget.canSend(p)) {
        budget.consume(p);
        sent++;
      }
      c.advance(intervalMs);
    }

    // The batches bucket (capacity 20, refills 20/min) can never emit more than its starting capacity
    // plus what refills over the run — this is the hard invariant a token bucket guarantees by
    // construction; this test exists to catch a refill-accounting regression, not to pin an exact count.
    const minutes = durationMs / 60_000;
    const maxPossible = 20 + 20 * minutes;
    expect(sent).toBeLessThanOrEqual(maxPossible);
    expect(sent).toBeGreaterThan(0);
  });

  it('recordRateLimited clamps the right bucket (creates vs. others) for the right collection', () => {
    const c = clock();
    const budget = new RateBudget(c.now);
    budget.recordRateLimited('create', 'tasks', 3);
    expect(budget.createsRemaining()).toEqual({ tasks: 3, projects: 40, tags: 40 });

    // Doesn't touch the "others" bucket, and a later, larger observation can't raise it back up.
    budget.recordRateLimited('create', 'tasks', 10);
    expect(budget.createsRemaining().tasks).toBe(3);
  });

  it('user_settings has no create budget (a client never creates it) but draws on its other-requests bucket', () => {
    const c = clock();
    const budget = new RateBudget(c.now);
    expect(budget.createsRemaining()).not.toHaveProperty('user_settings');

    const plan = {
      requests: [
        { collection: 'user_settings' as const, op: 'update' as const, id: 'u1', fields: {} }
      ],
      covers: [{ seq: 1 }]
    };
    expect(budget.canSend(plan)).toBe(true);
    budget.consume(plan);
    expect(budget.msUntilSendable(plan)).toBeGreaterThan(0); // the 2 s batch cadence
  });

  it('after recordRateLimited clamps a bucket to 0, planBatch eventually fits again once it refills', () => {
    const c = clock();
    const budget = new RateBudget(c.now);
    budget.recordRateLimited('create', 'tasks', 0);
    expect(budget.createsRemaining().tasks).toBe(0);
    // 40/min refill: a minute later, back to (approximately) full.
    c.advance(60_000);
    expect(budget.createsRemaining().tasks).toBeGreaterThanOrEqual(39);
  });
});

describe('backoffDelay', () => {
  it('transient: full jitter within [0, min(60s, 1s*2^attempt)]', () => {
    expect(backoffDelay('transient', 0, () => 0)).toBe(0);
    expect(backoffDelay('transient', 0, () => 1)).toBe(1000);
    expect(backoffDelay('transient', 3, () => 1)).toBe(8000);
    expect(backoffDelay('transient', 10, () => 1)).toBe(60_000); // capped
  });

  it('rateLimited: follows the fixed 10/20/40/60s schedule', () => {
    expect(backoffDelay('rateLimited', 0, () => 1)).toBe(10_000);
    expect(backoffDelay('rateLimited', 1, () => 1)).toBe(20_000);
    expect(backoffDelay('rateLimited', 2, () => 1)).toBe(40_000);
    expect(backoffDelay('rateLimited', 3, () => 1)).toBe(60_000);
    expect(backoffDelay('rateLimited', 99, () => 1)).toBe(60_000); // capped
  });

  it('random() = 0.5 halves the base', () => {
    expect(backoffDelay('transient', 2, () => 0.5)).toBe(2000);
    expect(backoffDelay('rateLimited', 1, () => 0.5)).toBe(10_000);
  });
});
