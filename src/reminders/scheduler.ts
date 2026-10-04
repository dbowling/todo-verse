// When the Apple Reminders bridge reconciles (REMINDERS_SYNC.md §8.6). The scheduler decides nothing about
// *what* a run does; it owns the timing rules and nothing else, so they can be tested with fake timers:
//
//  - `changed` (a Reminders change event) and `data` (a Toverse change) are **debounced**: a burst of them
//    produces one run, `debounceMs` after the last. `launch` and `manual` run **immediately**, and so do
//    `focus`, `interval` and `hold-released`, which are cheap insurance and need no debounce.
//  - **Single-flight.** A trigger that arrives while a run is in flight marks the scheduler dirty and the run
//    repeats once at the end. A debounce timer that fires during a run counts as a trigger at that moment, so
//    the rerun waits out the debounce instead of racing the run's own store writes.
//  - **Hold.** While the sync engine is applying a `replaceAll` (a full resync or rollback recovery, SYNC_DESIGN
//    §10) the bridge holds the scheduler: nothing starts, triggers are remembered, and `release()` runs once
//    (`hold-released`) if any arrived. A run already in flight is not interrupted.
//  - **Interval.** `start()` arms the every-15-minutes tick; `stop()` clears every timer and ignores later
//    triggers until the next `start()`.

export type RunReason =
  'changed' | 'data' | 'launch' | 'focus' | 'interval' | 'manual' | 'hold-released';

export interface SchedulerOptions {
  /** One reconcile run. The scheduler never overlaps two calls; a rejection is reported to `onError` and the
   * scheduler carries on. */
  run(reason: RunReason): Promise<void>;
  /** Default 500 ms (§8.6). */
  debounceMs?: number;
  /** Default 15 minutes (§8.6). */
  intervalMs?: number;
  onError?(error: unknown): void;
}

export interface Scheduler {
  /** Asks for a run: debounced for `changed` and `data`, immediate otherwise. Ignored while stopped. */
  trigger(reason: RunReason): void;
  /** Arms the interval tick. Idempotent. Does not trigger a run by itself (the bridge triggers `launch`). */
  start(): void;
  /** Cancels the debounce and the interval; an in-flight run finishes but is not repeated. */
  stop(): void;
  /** Pauses starting runs (the sync engine is replacing the store's data). */
  hold(): void;
  /** Lifts the hold; runs once if a trigger arrived while it was on. */
  release(): void;
  readonly isRunning: boolean;
  readonly isHeld: boolean;
}

const DEFAULT_DEBOUNCE_MS = 500;
const DEFAULT_INTERVAL_MS = 15 * 60_000;

const DEBOUNCED: ReadonlySet<RunReason> = new Set<RunReason>(['changed', 'data']);

export function createScheduler(options: SchedulerOptions): Scheduler {
  const debounceMs = options.debounceMs ?? DEFAULT_DEBOUNCE_MS;
  const intervalMs = options.intervalMs ?? DEFAULT_INTERVAL_MS;

  let started = false;
  let held = false;
  let running = false;
  /** A trigger arrived during a run: repeat once at the end, with the reason that asked. */
  let dirty: RunReason | null = null;
  /** A trigger arrived during a hold: run once on release. */
  let pendingWhileHeld = false;
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;
  let debounceReason: RunReason = 'data';
  let intervalTimer: ReturnType<typeof setInterval> | null = null;

  function clearDebounce(): void {
    if (debounceTimer !== null) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
  }

  /** A trigger whose wait is over: starts a run, or is remembered if one can't start now. */
  function fire(reason: RunReason): void {
    if (!started) return;
    if (held) {
      pendingWhileHeld = true;
      return;
    }
    if (running) {
      dirty = reason;
      return;
    }
    void execute(reason);
  }

  async function execute(reason: RunReason): Promise<void> {
    running = true;
    try {
      await options.run(reason);
    } catch (error) {
      options.onError?.(error);
    } finally {
      running = false;
    }
    if (dirty !== null) {
      const next = dirty;
      dirty = null;
      // `fire` re-checks stopped/held: a hold that began during the run keeps the repeat for `release()`.
      fire(next);
    }
  }

  return {
    trigger(reason) {
      if (!started) return;
      if (DEBOUNCED.has(reason)) {
        clearDebounce();
        debounceReason = reason;
        debounceTimer = setTimeout(() => {
          debounceTimer = null;
          fire(debounceReason);
        }, debounceMs);
        return;
      }
      // An immediate run covers whatever was waiting on the debounce.
      clearDebounce();
      fire(reason);
    },

    start() {
      if (started) return;
      started = true;
      intervalTimer = setInterval(() => fire('interval'), intervalMs);
    },

    stop() {
      started = false;
      clearDebounce();
      if (intervalTimer !== null) {
        clearInterval(intervalTimer);
        intervalTimer = null;
      }
      dirty = null;
      pendingWhileHeld = false;
    },

    hold() {
      held = true;
    },

    release() {
      if (!held) return;
      held = false;
      if (pendingWhileHeld) {
        pendingWhileHeld = false;
        fire('hold-released');
      }
    },

    get isRunning() {
      return running;
    },

    get isHeld() {
      return held;
    }
  };
}
