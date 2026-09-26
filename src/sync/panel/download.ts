// Shared "download a JSON file" helper (SYNC_DESIGN.md §14's Export JSON actions, §13/D8's export of an
// unsent outbox/quarantine before "Log out and erase"). Pulled out of `SyncPanel.tsx` so `EraseWarningDialog`
// (B6) can use the same one-liner instead of re-implementing the blob/anchor dance.

export function downloadJson(filename: string, value: unknown): void {
  const json = JSON.stringify(value, null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
