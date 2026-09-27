import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { PersistedApp } from './persistence';
import { MotionProvider } from './motion';
import { FeatureFlagsProvider } from './flags';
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
    {/* No sources passed: code defaults only (F2). F4 wires a real PocketBase source; F3 wires the dev
        panel's device-local override. This wrapping alone is enough for `useFlag`/`useFlags`/`<Flag>` to
        work anywhere under `<Root>`. */}
    <FeatureFlagsProvider>
      <MotionProvider>
        <Root />
      </MotionProvider>
    </FeatureFlagsProvider>
  </StrictMode>
);
