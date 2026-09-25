/// <reference types="vite/client" />
/// <reference types="vite-plugin-svgr/client" />

interface ImportMetaEnv {
  /** Picks `main.tsx`'s root component (SYNC_DESIGN.md §5): `'local'` renders `PersistedApp` (W1,
   * localStorage only), `'pocketbase'` renders `SyncedApp` (B5b, real sync). `.env.development` sets
   * `pocketbase`; Storybook never reads this (it renders stories against `ThingsProvider` directly). */
  readonly VITE_SYNC?: 'local' | 'pocketbase';
  /** Base URL of the PocketBase server the frontend syncs against. See .env.development / .env.example. */
  readonly VITE_PB_URL: string;
  /** Dev-only auto-login credentials (SYNC_DESIGN.md §5, §13) — the same local-only user `mise run seed`
   * creates (`backend/CLAUDE.md`'s dev credentials table). Read only behind `import.meta.env.DEV`; never
   * set outside `.env.development` / `.env.local`, and never valid against anything but a local `pb_data`. */
  readonly VITE_DEV_EMAIL?: string;
  readonly VITE_DEV_PASSWORD?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
