import type { ReactNode } from 'react';
import { m } from 'motion/react';
import { durations, easings } from '../../motion';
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
//
// Track M (M10): the view fades in on navigation (`initial`/`animate` only — no `AnimatePresence`/exit,
// so switching views never waits on an outgoing animation). Keyed on the view identity (the project id
// for project views) so React remounts this wrapper — and replays the fade — on every navigation, even
// between two project views. The wrapper mirrors `AppMain`'s M8 crossfade wrapper (`display: flex;
// flex-direction: column; flex: 1`): `.l-container__main` is a flex column and each view's `AppMain` root
// (`.l-container__content`) relies on `flex: 1 1` to fill it, so this plain wrapper div must pass that
// through rather than becoming an unsized flex item.
export function ViewOutlet() {
  const { view } = useThings();

  let content: ReactNode;
  if (typeof view === 'object') {
    content = <ProjectView projectId={view.project} />;
  } else {
    switch (view) {
      case 'inbox':
        content = <InboxView />;
        break;
      case 'today':
        content = <TodayView />;
        break;
      case 'upcoming':
        content = <UpcomingView />;
        break;
      case 'anytime':
        content = <AnytimeView />;
        break;
      case 'someday':
        content = <SomedayView />;
        break;
      case 'logbook':
        content = <LogbookView />;
        break;
      case 'trash':
        content = <TrashView />;
        break;
      default:
        content = null;
    }
  }

  const key = typeof view === 'object' ? view.project : view;

  return (
    <m.div
      key={key}
      style={{ display: 'flex', flexDirection: 'column', flex: 1 }}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: durations.fast, ease: easings.easeOut }}
    >
      {content}
    </m.div>
  );
}

export default ViewOutlet;
