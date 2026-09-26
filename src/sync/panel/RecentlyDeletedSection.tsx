import { useCallback, useEffect, useState } from 'react';
import { useSyncActions } from '../status';
import { formatWhen } from './format';
import type { Collection, RecentlyDeletedEntry } from '../types';

// SYNC_DESIGN.md §6.1/D14, B7.3 — no Ember original, new for Toverse. Tombstones never enter `ThingsData`
// (§6), so unlike every other section here, this one has nothing to read from the snapshot: it fetches its
// own list from the server (`useSyncActions().listRecentlyDeleted`) on mount and after each Undo/Refresh.

function keyOf(collection: Collection, id: string): string {
  return `${collection}/${id}`;
}

export function RecentlyDeletedSection() {
  const actions = useSyncActions();
  const [entries, setEntries] = useState<RecentlyDeletedEntry[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [undoing, setUndoing] = useState<ReadonlySet<string>>(new Set());
  const [undoErrors, setUndoErrors] = useState<Record<string, string>>({});

  const refresh = useCallback(() => {
    setEntries(null);
    setLoadError(null);
    actions.listRecentlyDeleted().then(
      result => setEntries(result),
      err => setLoadError(err instanceof Error ? err.message : 'Could not load.')
    );
    // `useSyncActions()` memoizes its returned object on `engine` alone (`status.ts`), so `actions` is
    // stable across renders as long as the engine doesn't change — safe to omit from the deps below
    // without refetching on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  async function handleUndo(entry: RecentlyDeletedEntry) {
    const key = keyOf(entry.collection, entry.id);
    setUndoing(prev => new Set(prev).add(key));
    setUndoErrors(prev => {
      if (!(key in prev)) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });

    try {
      await actions.undoDelete(entry.collection, entry.id);
      // The restored record arrives live through the normal inbound path; drop it from this list right
      // away rather than waiting for a Refresh. If the server ends up rejecting the write (e.g. a tag
      // name collision), that shows up as a quarantine entry elsewhere in the panel, not here.
      setEntries(prev => prev?.filter(e => keyOf(e.collection, e.id) !== key) ?? prev);
    } catch (err) {
      setUndoErrors(prev => ({
        ...prev,
        [key]: err instanceof Error ? err.message : 'Could not undo.'
      }));
    } finally {
      setUndoing(prev => {
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
    }
  }

  return (
    <section className="c-sync-panel__section" data-test-sync-panel-recently-deleted>
      <div className="c-sync-panel__section-header">
        <h3 className="c-sync-panel__title">
          Recently deleted{entries ? ` (${entries.length})` : ''}
        </h3>
        <button type="button" className="c-sync-panel__button" onClick={refresh}>
          Refresh
        </button>
      </div>

      {entries === null && loadError === null && <p className="c-sync-panel__empty">Loading…</p>}
      {loadError !== null && (
        <p className="c-sync-panel__empty">
          Couldn&rsquo;t load recently deleted items: {loadError}
        </p>
      )}
      {entries !== null && entries.length === 0 && (
        <p className="c-sync-panel__empty">Nothing deleted in the last 24 hours.</p>
      )}

      {entries !== null && entries.length > 0 && (
        <ul className="c-sync-panel__list">
          {entries.map(entry => {
            const key = keyOf(entry.collection, entry.id);
            const isUndoing = undoing.has(key);
            return (
              <li key={key} className="c-sync-panel__item">
                <div className="c-sync-panel__item-row">
                  <span className="c-sync-panel__item-title">{entry.name}</span>
                  <span className="c-sync-panel__item-meta">{formatWhen(entry.when).relative}</span>
                  {entry.collection === 'tasks' && entry.projectId && (
                    <span className="c-sync-panel__item-meta">purged with its project</span>
                  )}
                </div>
                {undoErrors[key] && (
                  <div className="c-sync-panel__item-detail">Could not undo: {undoErrors[key]}</div>
                )}
                <div className="c-sync-panel__item-actions">
                  <button
                    type="button"
                    className="c-sync-panel__button"
                    disabled={isUndoing}
                    onClick={() => void handleUndo(entry)}
                  >
                    {isUndoing ? 'Undoing…' : 'Undo'}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

export default RecentlyDeletedSection;
