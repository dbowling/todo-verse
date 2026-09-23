import { useThings } from '../../state';
import { InboxView } from './InboxView';
import { TodayView } from './TodayView';
import { UpcomingView } from './UpcomingView';
import { AnytimeView } from './AnytimeView';
import { SomedayView } from './SomedayView';
import { LogbookView } from './LogbookView';
import { TrashView } from './TrashView';
import { ProjectView } from './ProjectView';

// Picks the current view (`useThings().view`, replacing the Ember router/`{{outlet}}`) and renders the
// matching view component.
export function ViewOutlet() {
  const { view } = useThings();

  if (typeof view === 'object') {
    return <ProjectView projectId={view.project} />;
  }

  switch (view) {
    case 'inbox':
      return <InboxView />;
    case 'today':
      return <TodayView />;
    case 'upcoming':
      return <UpcomingView />;
    case 'anytime':
      return <AnytimeView />;
    case 'someday':
      return <SomedayView />;
    case 'logbook':
      return <LogbookView />;
    case 'trash':
      return <TrashView />;
    default:
      return null;
  }
}

export default ViewOutlet;
