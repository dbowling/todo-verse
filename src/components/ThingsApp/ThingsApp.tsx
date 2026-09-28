import { AppContainer } from '../AppContainer';
import { ViewOutlet } from '../Views';

// The fully working app: `<AppContainer><ViewOutlet/></AppContainer>`, replacing
// `../app/templates/application.hbs`'s `{{#app-container}}{{outlet}}{{/app-container}}`. Usable
// standalone — wrap it in a `<ThingsProvider>` (see `src/state/ThingsProvider.tsx`) to run it.
export function ThingsApp() {
  return (
    <AppContainer>
      <ViewOutlet />
    </AppContainer>
  );
}

export default ThingsApp;
