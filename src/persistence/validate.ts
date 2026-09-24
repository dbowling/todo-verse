// Structural check that a value parsed from storage (or an imported file) looks like a `Snapshot`,
// *before* we trust its `schemaVersion` or hand its `data` to migrations/deserialization. Deliberately
// shallow — it doesn't check individual task/project/tag fields, just that the top-level shape is sane
// enough to proceed. Anything that fails this is treated as corrupt (see `load.ts`).

export interface RawSnapshotShape {
  schemaVersion: number;
  savedAt: string;
  data: {
    tasks: unknown[];
    projects: unknown[];
    tags: unknown[];
  };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isSnapshotShape(value: unknown): value is RawSnapshotShape {
  if (!isPlainObject(value)) return false;
  if (typeof value.schemaVersion !== 'number' || typeof value.savedAt !== 'string') return false;
  if (!isPlainObject(value.data)) return false;
  const { tasks, projects, tags } = value.data;
  return Array.isArray(tasks) && Array.isArray(projects) && Array.isArray(tags);
}
