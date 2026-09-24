// PocketBase-compatible id generator: 15 characters from `[a-z0-9]`, matching PocketBase's own record
// id format so a client-generated id can be used to create the record directly (no id remapping needed
// once a backend is wired up). See DATA_MODEL.md §6 ("Load"/"Persist").

const ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';
const ID_LENGTH = 15;

/** The `prefix` parameter is accepted (and ignored) for backward source-compatibility with existing
 * call sites (`generateId('task')`, etc.) — PocketBase ids carry no prefix. */
export function generateId(_prefix?: string): string {
  const bytes = new Uint8Array(ID_LENGTH);
  crypto.getRandomValues(bytes);

  let id = '';
  for (let i = 0; i < ID_LENGTH; i++) {
    id += ALPHABET[bytes[i] % ALPHABET.length];
  }
  return id;
}
