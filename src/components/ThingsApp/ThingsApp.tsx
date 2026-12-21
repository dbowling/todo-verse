import { DeviceStateProvider, FocusProvider, type DeviceStateValue } from '../../focus';
import type { Focus } from '../../models/focus';
import { AppContainer } from '../AppContainer';
import { MatrixModeProvider } from '../EisenhowerMatrix';
import { ViewOutlet } from '../Views';

// The fully working app: `<AppContainer><ViewOutlet/></AppContainer>`, replacing
// `../app/templates/application.hbs`'s `{{#app-container}}{{outlet}}{{/app-container}}`. Usable
// standalone — wrap it in a `<ThingsProvider>` (see `src/state/ThingsProvider.tsx`) to run it.
//
// E2 (VIEWS_SPEC.md §2.6): the matrix's per-list List / Matrix choice (EM10) lives here, above both the
// header and the views, and is gone on reload. Importance is store data (E5), not app state.
export interface ThingsAppProps {
  /** AF2: pins the starting focus (stories, and AF3's persisted value). */
  initialFocus?: Focus;
  onFocusChange?(focus: Focus): void;
  /** AF3: per-device storage (Focus now, area-group collapse in AF4), injected by the app shells. Absent in
   * Storybook and tests, where nothing is kept across reloads. */
  deviceState?: DeviceStateValue;
}

export function ThingsApp({ initialFocus, onFocusChange, deviceState }: ThingsAppProps = {}) {
  return (
    <DeviceStateProvider value={deviceState}>
      <FocusProvider initialFocus={initialFocus} onFocusChange={onFocusChange}>
        <MatrixModeProvider>
          <AppContainer>
            <ViewOutlet />
          </AppContainer>
        </MatrixModeProvider>
      </FocusProvider>
    </DeviceStateProvider>
  );
}

export default ThingsApp;
