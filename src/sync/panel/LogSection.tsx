import { useState } from 'react';
import { formatWhen } from './format';
import type { SyncLogEntry } from '../engine';

// B7.4 (SYNC_DESIGN.md §14/§15's "Log _(planned, B7)_ | the last 200 engine events (in memory)") — no
// Ember original, new for Toverse. The engine already keeps this in `SyncSnapshot.log` (`engine.ts`'s
// `addLog`); this section just displays it, newest first, with a Copy button for pasting into a bug report.

export interface LogSectionProps {
  log: SyncLogEntry[];
}

function logText(log: SyncLogEntry[]): string {
  return log.map(entry => `${entry.at} ${entry.message}`).join('\n');
}

export function LogSection({ log }: LogSectionProps) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(logText(log));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard access denied or unavailable (an insecure context, a sandboxed iframe without the
      // permission) — nothing more useful to do than leave the button as it was.
    }
  }

  return (
    <section className="c-sync-panel__section" data-test-sync-panel-log>
      <div className="c-sync-panel__section-header">
        <h3 className="c-sync-panel__title">Log ({log.length})</h3>
        <button
          type="button"
          className="c-sync-panel__button"
          disabled={log.length === 0}
          onClick={() => void handleCopy()}
        >
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>

      {log.length === 0 ? (
        <p className="c-sync-panel__empty">Nothing logged yet.</p>
      ) : (
        <ul className="c-sync-panel__list">
          {[...log].reverse().map((entry, index) => (
            <li key={`${log.length - index}-${entry.at}`} className="c-sync-panel__item">
              <div className="c-sync-panel__item-row">
                <span className="c-sync-panel__item-meta">{formatWhen(entry.at).absolute}</span>
                <span className="c-sync-panel__item-title">{entry.message}</span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default LogSection;
