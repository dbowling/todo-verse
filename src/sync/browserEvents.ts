// The browser event sources `SyncEngine` takes as injected options (SYNC_DESIGN.md §8.4, §10.1): `online`/
// `offline`, the page becoming visible again, and `pagehide`. Kept out of `engine.ts` so the engine stays
// testable with fakes; `SyncedApp` passes these in the real app.

function listen(target: EventTarget, type: string, fn: () => void): () => void {
  target.addEventListener(type, fn);
  return () => target.removeEventListener(type, fn);
}

export const browserEvents = {
  isOnline: () => navigator.onLine,
  addOnlineListener: (fn: () => void) => listen(window, 'online', fn),
  addOfflineListener: (fn: () => void) => listen(window, 'offline', fn),
  addVisibilityListener: (fn: () => void) =>
    listen(document, 'visibilitychange', () => {
      if (document.visibilityState === 'visible') fn();
    }),
  addPagehideListener: (fn: () => void) => listen(window, 'pagehide', fn)
};
