// The bridge's scheduling rules (REMINDERS_SYNC §8.6, §12): debounce, immediate runs, single-flight with one
// dirty re-run, the interval, and the hold while the sync engine replaces the store's data.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createScheduler, type RunReason } from './scheduler';

/** A `run` whose completion the test controls. */
function controlledRun() {
  const reasons: RunReason[] = [];
  const resolvers: Array<() => void> = [];
  const run = vi.fn((reason: RunReason) => {
    reasons.push(reason);
    return new Promise<void>(resolve => resolvers.push(resolve));
  });
  return {
    run,
    reasons,
    /** Finishes the oldest unfinished run. */
    finish: async () => {
      resolvers.shift()?.();
      await vi.advanceTimersByTimeAsync(0);
    }
  };
}

function instantRun() {
  const reasons: RunReason[] = [];
  const run = vi.fn(async (reason: RunReason) => {
    reasons.push(reason);
  });
  return { run, reasons };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('debounce', () => {
  it('runs once, 500 ms after the last of a burst of changed/data triggers', async () => {
    const { run, reasons } = instantRun();
    const scheduler = createScheduler({ run });
    scheduler.start();

    scheduler.trigger('changed');
    await vi.advanceTimersByTimeAsync(300);
    scheduler.trigger('data');
    await vi.advanceTimersByTimeAsync(300);
    scheduler.trigger('changed');
    await vi.advanceTimersByTimeAsync(499);
    expect(run).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    expect(reasons).toEqual(['changed']);
  });

  it('honours a custom debounce', async () => {
    const { run } = instantRun();
    const scheduler = createScheduler({ run, debounceMs: 50 });
    scheduler.start();

    scheduler.trigger('data');
    await vi.advanceTimersByTimeAsync(49);
    expect(run).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(run).toHaveBeenCalledTimes(1);
  });
});

describe('immediate reasons', () => {
  it.each<RunReason>(['launch', 'manual', 'focus', 'hold-released'])(
    '%s runs at once',
    async reason => {
      const { run, reasons } = instantRun();
      const scheduler = createScheduler({ run });
      scheduler.start();

      scheduler.trigger(reason);
      await vi.advanceTimersByTimeAsync(0);

      expect(reasons).toEqual([reason]);
    }
  );

  it('an immediate run swallows a pending debounce', async () => {
    const { run, reasons } = instantRun();
    const scheduler = createScheduler({ run });
    scheduler.start();

    scheduler.trigger('data');
    scheduler.trigger('manual');
    await vi.advanceTimersByTimeAsync(2000);

    expect(reasons).toEqual(['manual']);
  });
});

describe('single-flight', () => {
  it('never overlaps runs, and repeats once at the end however many triggers arrived', async () => {
    const { run, reasons, finish } = controlledRun();
    const scheduler = createScheduler({ run });
    scheduler.start();

    scheduler.trigger('launch');
    await vi.advanceTimersByTimeAsync(0);
    expect(scheduler.isRunning).toBe(true);

    scheduler.trigger('manual');
    scheduler.trigger('focus');
    scheduler.trigger('manual');
    await vi.advanceTimersByTimeAsync(10);
    expect(run).toHaveBeenCalledTimes(1);

    await finish();
    expect(run).toHaveBeenCalledTimes(2);
    expect(reasons[1]).toBe('manual');
    expect(scheduler.isRunning).toBe(true);

    await finish();
    expect(run).toHaveBeenCalledTimes(2);
    expect(scheduler.isRunning).toBe(false);
  });

  it('does not rerun when nothing arrived during the run', async () => {
    const { run, finish } = controlledRun();
    const scheduler = createScheduler({ run });
    scheduler.start();

    scheduler.trigger('launch');
    await vi.advanceTimersByTimeAsync(0);
    await finish();
    await vi.advanceTimersByTimeAsync(5000);

    expect(run).toHaveBeenCalledTimes(1);
  });

  it('a debounced trigger waits out its debounce, then marks the run dirty if one is in flight', async () => {
    const { run, reasons, finish } = controlledRun();
    const scheduler = createScheduler({ run });
    scheduler.start();

    scheduler.trigger('launch');
    await vi.advanceTimersByTimeAsync(0);
    scheduler.trigger('data');

    // The run ends before the debounce is up: the debounce, not the end of the run, starts the next one.
    await finish();
    expect(run).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(500);
    expect(reasons).toEqual(['launch', 'data']);
  });

  it('a debounce that fires mid-run reruns once when the run ends', async () => {
    const { run, reasons, finish } = controlledRun();
    const scheduler = createScheduler({ run });
    scheduler.start();

    scheduler.trigger('launch');
    await vi.advanceTimersByTimeAsync(0);
    scheduler.trigger('changed');
    await vi.advanceTimersByTimeAsync(600);
    expect(run).toHaveBeenCalledTimes(1);

    await finish();
    expect(reasons).toEqual(['launch', 'changed']);
  });

  it('survives a failing run: reports it and keeps scheduling', async () => {
    const onError = vi.fn();
    const run = vi
      .fn<(reason: RunReason) => Promise<void>>()
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValue(undefined);
    const scheduler = createScheduler({ run, onError });
    scheduler.start();

    scheduler.trigger('launch');
    await vi.advanceTimersByTimeAsync(0);
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: 'boom' }));
    expect(scheduler.isRunning).toBe(false);

    scheduler.trigger('manual');
    await vi.advanceTimersByTimeAsync(0);
    expect(run).toHaveBeenCalledTimes(2);
  });
});

describe('interval', () => {
  it('runs every 15 minutes while started', async () => {
    const { run, reasons } = instantRun();
    const scheduler = createScheduler({ run });
    scheduler.start();

    await vi.advanceTimersByTimeAsync(15 * 60_000 - 1);
    expect(run).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(reasons).toEqual(['interval']);
    await vi.advanceTimersByTimeAsync(15 * 60_000);
    expect(reasons).toEqual(['interval', 'interval']);
  });

  it('honours a custom interval and start() is idempotent', async () => {
    const { run } = instantRun();
    const scheduler = createScheduler({ run, intervalMs: 1000 });
    scheduler.start();
    scheduler.start();

    await vi.advanceTimersByTimeAsync(3000);
    expect(run).toHaveBeenCalledTimes(3);
  });
});

describe('stop', () => {
  it('cancels the debounce and the interval and ignores later triggers', async () => {
    const { run } = instantRun();
    const scheduler = createScheduler({ run, intervalMs: 1000 });
    scheduler.start();

    scheduler.trigger('data');
    scheduler.stop();
    scheduler.trigger('manual');
    scheduler.trigger('data');
    await vi.advanceTimersByTimeAsync(5000);

    expect(run).not.toHaveBeenCalled();
  });

  it('lets an in-flight run finish without repeating it', async () => {
    const { run, finish } = controlledRun();
    const scheduler = createScheduler({ run });
    scheduler.start();

    scheduler.trigger('launch');
    await vi.advanceTimersByTimeAsync(0);
    scheduler.trigger('manual');
    scheduler.stop();
    await finish();

    expect(run).toHaveBeenCalledTimes(1);
    expect(scheduler.isRunning).toBe(false);
  });

  it('can be started again', async () => {
    const { run } = instantRun();
    const scheduler = createScheduler({ run });
    scheduler.start();
    scheduler.stop();
    scheduler.start();

    scheduler.trigger('manual');
    await vi.advanceTimersByTimeAsync(0);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('ignores triggers before start()', async () => {
    const { run } = instantRun();
    const scheduler = createScheduler({ run });

    scheduler.trigger('launch');
    await vi.advanceTimersByTimeAsync(1000);

    expect(run).not.toHaveBeenCalled();
  });
});

describe('the replaceAll hold', () => {
  it('starts nothing while held, then runs once on release if anything was asked for', async () => {
    const { run, reasons } = instantRun();
    const scheduler = createScheduler({ run });
    scheduler.start();

    scheduler.hold();
    expect(scheduler.isHeld).toBe(true);
    scheduler.trigger('manual');
    scheduler.trigger('focus');
    scheduler.trigger('data');
    await vi.advanceTimersByTimeAsync(2000);
    expect(run).not.toHaveBeenCalled();

    scheduler.release();
    await vi.advanceTimersByTimeAsync(0);
    expect(reasons).toEqual(['hold-released']);
    expect(scheduler.isHeld).toBe(false);
  });

  it('a hold with nothing pending releases without a run', async () => {
    const { run } = instantRun();
    const scheduler = createScheduler({ run });
    scheduler.start();

    scheduler.hold();
    scheduler.release();
    await vi.advanceTimersByTimeAsync(2000);

    expect(run).not.toHaveBeenCalled();
  });

  it('the interval tick during a hold is remembered, not lost', async () => {
    const { run, reasons } = instantRun();
    const scheduler = createScheduler({ run, intervalMs: 1000 });
    scheduler.start();

    scheduler.hold();
    await vi.advanceTimersByTimeAsync(1000);
    expect(run).not.toHaveBeenCalled();

    scheduler.release();
    await vi.advanceTimersByTimeAsync(0);
    expect(reasons).toEqual(['hold-released']);
  });

  it('does not interrupt a run in flight, and holds the repeat for release', async () => {
    const { run, reasons, finish } = controlledRun();
    const scheduler = createScheduler({ run });
    scheduler.start();

    scheduler.trigger('launch');
    await vi.advanceTimersByTimeAsync(0);
    scheduler.trigger('manual');
    scheduler.hold();
    await finish();
    expect(run).toHaveBeenCalledTimes(1);

    scheduler.release();
    await vi.advanceTimersByTimeAsync(0);
    expect(reasons).toEqual(['launch', 'hold-released']);
  });

  it('a debounce that fires during the hold waits for release', async () => {
    const { run, reasons } = instantRun();
    const scheduler = createScheduler({ run });
    scheduler.start();

    scheduler.trigger('changed');
    scheduler.hold();
    await vi.advanceTimersByTimeAsync(600);
    expect(run).not.toHaveBeenCalled();

    scheduler.release();
    await vi.advanceTimersByTimeAsync(0);
    expect(reasons).toEqual(['hold-released']);
  });

  it('release without a hold is a no-op', async () => {
    const { run } = instantRun();
    const scheduler = createScheduler({ run });
    scheduler.start();

    scheduler.release();
    await vi.advanceTimersByTimeAsync(1000);

    expect(run).not.toHaveBeenCalled();
  });
});
