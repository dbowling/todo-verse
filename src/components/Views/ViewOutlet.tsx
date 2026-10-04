import type { ComponentType, ReactNode } from 'react';
import { m } from 'motion/react';
import { durations, easings } from '../../motion';
import type { ViewRegistryEntry } from '../../flags/guards';
import { useFlag } from '../../flags/useFlag';
import { useThings } from '../../state';
import { GuardedView } from './GuardedView';
import { InboxView } from './InboxView';
import { TodayView } from './TodayView';
import { UpcomingView } from './UpcomingView';
import { AnytimeView } from './AnytimeView';
import { SomedayView } from './SomedayView';
import { BoardView } from './BoardView';
import { MatrixView } from './MatrixView';
import { LogbookView } from './LogbookView';
import { TrashView } from './TrashView';
import { ProjectView } from './ProjectView';
import { AreaView } from './AreaView';

// F5 (FEATURE_FLAGS.md §4): "ViewOutlet's view registry accepts an optional flag and falls back to the
// list form when it's off." K1 rework: the Kanban board is no longer a per-list switcher (K0's original
// plan) — it's its own view/sidebar item (VIEWS_SPEC.md §1.6, KB3), so these five simple views always
// render their list; `GuardedView`'s guard machinery is reused instead for the `board` case below, where
// `List` (the fallback when `view.kanban` is off, KB10) is `TodayView` and `Alt` is `BoardView`.
const SIMPLE_VIEW_REGISTRY: Record<
  'inbox' | 'today' | 'upcoming' | 'anytime' | 'someday',
  ViewRegistryEntry<ComponentType>
> = {
  inbox: { List: InboxView },
  today: { List: TodayView },
  upcoming: { List: UpcomingView },
  anytime: { List: AnytimeView },
  someday: { List: SomedayView }
};

const BOARD_REGISTRY_ENTRY: ViewRegistryEntry<ComponentType> = {
  flag: 'view.kanban',
  List: TodayView,
  Alt: BoardView
};

// E2 (VIEWS_SPEC.md §2.6, EM11): the matrix view, gated the same way — `view.eisenhower` off falls back to
// `TodayView`.
const MATRIX_REGISTRY_ENTRY: ViewRegistryEntry<ComponentType> = {
  flag: 'view.eisenhower',
  List: TodayView,
  Alt: MatrixView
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
  const { view, data } = useThings();
  const areaViewShown = useFlag('area.focus');

  let content: ReactNode;
  if (typeof view === 'object') {
    // AF4: the area view, only while `area.focus` is on and the tag is an area; otherwise (flag off, or the
    // tag was deleted or demoted) it falls back to Today.
    content =
      'project' in view ? (
        <ProjectView projectId={view.project} />
      ) : areaViewShown && data.tags.some(tag => tag.id === view.area && tag.isArea) ? (
        <AreaView areaId={view.area} />
      ) : (
        <GuardedView {...SIMPLE_VIEW_REGISTRY.today} />
      );
  } else {
    switch (view) {
      case 'inbox':
      case 'today':
      case 'upcoming':
      case 'anytime':
      case 'someday':
        content = <GuardedView {...SIMPLE_VIEW_REGISTRY[view]} />;
        break;
      case 'board':
        content = <GuardedView {...BOARD_REGISTRY_ENTRY} />;
        break;
      case 'matrix':
        content = <GuardedView {...MATRIX_REGISTRY_ENTRY} />;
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

  const key =
    typeof view === 'object' ? ('project' in view ? view.project : `area:${view.area}`) : view;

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
