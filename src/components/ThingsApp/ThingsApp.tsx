import { AppContainer } from '../AppContainer';
import { MatrixModeProvider, MockImportanceProvider } from '../EisenhowerMatrix';
import { ViewOutlet } from '../Views';

// The fully working app: `<AppContainer><ViewOutlet/></AppContainer>`, replacing
// `../app/templates/application.hbs`'s `{{#app-container}}{{outlet}}{{/app-container}}`. Usable
// standalone — wrap it in a `<ThingsProvider>` (see `src/state/ThingsProvider.tsx`) to run it.
//
// E2 (VIEWS_SPEC.md §2.6): the matrix's per-list List / Matrix choice (EM10) and its mock importance
// (EM13) live here, above both the header and the views, and are gone on reload.
export function ThingsApp() {
  return (
    <MatrixModeProvider>
      <MockImportanceProvider>
        <AppContainer>
          <ViewOutlet />
        </AppContainer>
      </MockImportanceProvider>
    </MatrixModeProvider>
  );
}

export default ThingsApp;
