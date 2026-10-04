import { FocusProvider } from '../../focus';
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
}

export function ThingsApp({ initialFocus, onFocusChange }: ThingsAppProps = {}) {
  return (
    <FocusProvider initialFocus={initialFocus} onFocusChange={onFocusChange}>
      <MatrixModeProvider>
        <AppContainer>
          <ViewOutlet />
        </AppContainer>
      </MatrixModeProvider>
    </FocusProvider>
  );
}

export default ThingsApp;
