import type { ComponentType, ReactNode } from 'react';
import { m } from 'motion/react';
import { durations, easings } from '../../motion';
import type { ViewRegistryEntry } from '../../flags/guards';
import { useThings } from '../../state';
import { GuardedView } from './GuardedView';
import { InboxView } from './InboxView';
import { TodayView } from './TodayView';
import { UpcomingView } from './UpcomingView';
import { AnytimeView } from './AnytimeView';
import { SomedayView } from './SomedayView';
import { LogbookView } from './LogbookView';
import { TrashView } from './TrashView';
import { ProjectView } from './ProjectView';

// F5 (FEATURE_FLAGS.md §4): "ViewOutlet's view registry accepts an optional flag and falls back to the
// list form when it's off." K0 scopes an eventual Kanban board to these five views (reachable from the
// switcher in each of their headers); `logbook`/`trash` have no alternate form and so no entry here at
// all — `GuardedView` behaves identically to a plain render when `flag`/`Alt` are both absent, so nothing
// changes today (`Alt` is `undefined` everywhere until K1 ships a board component to plug in).
const SIMPLE_VIEW_REGISTRY: Record<
  'inbox' | 'today' | 'upcoming' | 'anytime' | 'someday',
  ViewRegistryEntry<ComponentType>
> = {
  inbox: { flag: 'view.kanban', List: InboxView },
  today: { flag: 'view.kanban', List: TodayView },
  upcoming: { flag: 'view.kanban', List: UpcomingView },
  anytime: { flag: 'view.kanban', List: AnytimeView },
  someday: { flag: 'view.kanban', List: SomedayView }
};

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
      case 'today':
      case 'upcoming':
      case 'anytime':
      case 'someday':
        content = <GuardedView {...SIMPLE_VIEW_REGISTRY[view]} />;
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
