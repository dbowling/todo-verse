import type { ThingsData } from '../models/types';
import { buildSnapshotJson } from './transfer';

/** Downloads the current data as `toverse-snapshot-<date>.json`. The one export function: the dev menu's
 * Export JSON and Settings → Account's Export my data (PREFERENCES.md PR4) both call it, in either sync
 * mode. */
export function downloadSnapshot(data: ThingsData): void {
  const json = buildSnapshotJson(data);
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `toverse-snapshot-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  URL.revokeObjectURL(url);
}
