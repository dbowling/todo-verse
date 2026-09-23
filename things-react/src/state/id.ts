let counter = 0;

/** Lightweight id generator (no backend, so we don't need real UUIDs — just uniqueness). */
export function generateId(prefix = 'id'): string {
  counter += 1;
  return `${prefix}_${Date.now().toString(36)}_${counter.toString(36)}`;
}
