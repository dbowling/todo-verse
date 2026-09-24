import type { ThingsData } from '../models/types';
import { CURRENT_SCHEMA_VERSION } from './migrations';
import type { Snapshot, SnapshotStore } from './types';

const SAVE_DELAY_MS = 250;

export interface SnapshotSaver {
  /** Queues `data` to be written, coalescing with any write already pending. */
  save(data: ThingsData): void;
  /** Writes the pending `data` (if any) immediately and cancels the pending timer. */
  flush(): void;
  /** `save` + an immediate `flush`, for call sites (dev-menu reset/import) that bypass `onLocalChange`
   * and need the write to happen right away rather than debounced. */
  saveNow(data: ThingsData): void;
  /** Wires `flush` to `pagehide`/`visibilitychange` so the last edit isn't lost if the tab closes or is
   * backgrounded before the debounce timer fires. Returns a cleanup function. */
  attachFlushListeners(): () => void;
}

/** Wraps a `SnapshotStore` with light debouncing so a burst of local changes (e.g. dragging to reorder,
 * or typing in a text field) doesn't write to storage on every single change. */
export function createSnapshotSaver(store: SnapshotStore): SnapshotSaver {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pending: ThingsData | null = null;

  function clearTimer() {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  }

  function flush() {
    clearTimer();
    if (pending === null) return;
    const snapshot: Snapshot = {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      savedAt: new Date().toISOString(),
      data: pending
    };
    pending = null;
    store.save(snapshot);
  }

  function save(data: ThingsData) {
    pending = data;
    clearTimer();
    timer = setTimeout(flush, SAVE_DELAY_MS);
  }

  function saveNow(data: ThingsData) {
    save(data);
    flush();
  }

  function attachFlushListeners() {
    if (typeof window === 'undefined') return () => {};
    const handleFlush = () => flush();
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    window.addEventListener('pagehide', handleFlush);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.removeEventListener('pagehide', handleFlush);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }

  return { save, flush, saveNow, attachFlushListeners };
}
