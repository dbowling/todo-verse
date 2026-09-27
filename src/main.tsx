import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { PersistedApp } from './persistence';
import { MotionProvider } from './motion';
import { FlagsRoot } from './flags/FlagsRoot';
import { SyncedApp } from './sync/SyncedApp';
import './styles/index.css';
import './styles/app-root.css';

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('#root element not found');
}

// SYNC_DESIGN.md §5: `VITE_SYNC` picks the root. `.env.development` sets `pocketbase` (the normal dev
// loop, since `mise run dev` always runs a PocketBase); `'local'` is the W1 localStorage-only fallback.
const Root = import.meta.env.VITE_SYNC === 'local' ? PersistedApp : SyncedApp;

createRoot(rootElement).render(
  <StrictMode>
    {/* `FlagsRoot` owns the dev override (F3) and PocketBase (F4) tiers as state and feeds them into a
        `FeatureFlagsProvider` it wraps internally — `SyncedApp`/`DevMenu`, both deep inside `<Root>`, reach
        back up to it via `useFlagsControl()`. In local mode (`PersistedApp`) nothing ever calls
        `setPbFlags`, so only code defaults + dev overrides apply, per FEATURE_FLAGS.md §3. */}
    <FlagsRoot>
      <MotionProvider>
        <Root />
      </MotionProvider>
    </FlagsRoot>
  </StrictMode>
);
