import { AppContainer } from '../AppContainer';
import { ViewOutlet } from '../Views';
import { ViewModeProvider } from '../ViewSwitcher/ViewModeContext';

// The fully working app: `<AppContainer><ViewOutlet/></AppContainer>`, replacing
// `../app/templates/application.hbs`'s `{{#app-container}}{{outlet}}{{/app-container}}`. Usable
// standalone — wrap it in a `<ThingsProvider>` (see `src/state/ThingsProvider.tsx`) to run it.
//
// K1 (VIEWS_SPEC.md §1.6): `ViewModeProvider` holds the List/Board switcher's client-only state
// (DATA_MODEL.md §4) for every view; it's mounted once here (and, for stories that render a view or
// slot on its own, in the global Storybook decorator) rather than per-view, so `AppMain`'s title-section
// switcher and `AppContainer`'s compact header switcher always agree.
export function ThingsApp() {
  return (
    <ViewModeProvider>
      <AppContainer>
        <ViewOutlet />
      </AppContainer>
    </ViewModeProvider>
  );
}

export default ThingsApp;
