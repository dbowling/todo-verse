/// <reference types="vite/client" />
/// <reference types="vite-plugin-svgr/client" />

interface ImportMetaEnv {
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
