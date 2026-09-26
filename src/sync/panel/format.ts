// Small display helpers shared by `SyncIssueDialog` (per-record, `src/components/SyncIssueDialog`) and
// `SyncPanel` (`src/sync/panel/SyncPanel.tsx`) — SYNC_DESIGN.md §14.1/§15. Pure formatting only, no React.

import { format, formatDistanceToNow } from 'date-fns';
import type { WireChange } from '../types';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}([ T]\d{2}:\d{2}:\d{2}(\.\d+)?Z?)?$/;

/** A queued/created timestamp, both ways §14.1 asks for: relative ("3 minutes ago") for scanning, exact
 * for when it matters. */
export function formatWhen(iso: string): { relative: string; absolute: string } {
  const date = new Date(iso);
  return {
    relative: formatDistanceToNow(date, { addSuffix: true, includeSeconds: true }),
    absolute: format(date, 'MMM d, yyyy HH:mm:ss')
  };
}

/** One field value from a `WireChange.fields` (already-mapped PocketBase field values — SYNC_DESIGN §5.3):
 * an ISO date/day string reads as a real date instead of a raw string, arrays join with commas, and
 * `null`/`undefined` reads as an em dash rather than the literal word. */
export function formatFieldValue(value: unknown): string {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'string' && ISO_DATE_RE.test(value)) {
    const date = new Date(value);
    if (!Number.isNaN(date.getTime())) return format(date, 'MMM d, yyyy HH:mm');
  }
  if (Array.isArray(value)) {
    return value.length === 0 ? '—' : value.map(formatFieldValue).join(', ');
  }
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  return String(value);
}

/** The changes within a unit that actually touch `collection`/`id` — a unit can bundle edits to more than
 * one record (e.g. a reorder), and the dialog/panel only show the fields relevant to the record whose
 * issue the reader is looking at. */
export function changesFor(changes: WireChange[], collection: string, id: string): WireChange[] {
  return changes.filter(change => change.collection === collection && change.id === id);
}
