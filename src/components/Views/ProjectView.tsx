import { useState } from 'react';
import { AnimatePresence, m } from 'motion/react';
import { projectView } from '../../models/selectors';
import type { Item } from '../../models/types';
import { useThings } from '../../state';
import { useFilterByTags } from '../../utils/filterByTags';
import { collapse } from '../../motion';
import { AppMain } from '../AppMain';
import { ItemsList } from '../ItemsList';
import { useCommitments } from '../Commitments';
import { sortByOrder } from './viewHelpers';

// Ports `../app/templates/project.hbs` + `../app/controllers/project.js` + `../app/routes/project.js`.
// `ember-animated`'s expand/collapse transition on the "Show later items"/"Show logged items"
// disclosures is replaced by `AnimatePresence` + the shared `collapse` variants
// (UX_IMPROVEMENTS.md, M7); the nested `ItemsList`s keep `initial={false}` (M1) so their rows don't
// also animate in when a disclosure reveals them.
export interface ProjectViewProps {
  projectId: string;
}

export function ProjectView({ projectId }: ProjectViewProps) {
  const { data, now } = useThings();
  const [areLaterItemsShown, setAreLaterItemsShown] = useState(false);
  const [areLoggedItemsShown, setAreLoggedItemsShown] = useState(false);

  const commitments = useCommitments();
  // E1 (EM5): committed items first, then the usual order, in every group of the project's list.
  const ordered = <T extends Item>(items: T[]) =>
    commitments.sortCommittedFirst(sortByOrder(items));

  const project = data.projects.find(p => p.id === projectId);

  const pv = project ? projectView(project, data, now) : null;

  const anytimeTasks = useFilterByTags(pv?.anytimeTasks ?? []);
  const upcomingTasks = useFilterByTags(pv?.upcomingTasks ?? []);
  const somedayTasks = useFilterByTags(pv?.somedayTasks ?? []);
  const logbookTasks = useFilterByTags(pv?.logbookTasks ?? []);

  if (!project || !pv) {
    return null;
  }

  return (
    <AppMain folder="project" project={project} hasContent={pv.hasContent}>
      {selectBetween => (
        <>
          <div className="c-folder__group">
            <ItemsList
              items={ordered(anytimeTasks)}
              groupOf={commitments.isCommitted}
              selectBetween={selectBetween}
            />
          </div>

          {(pv.hasUpcoming || pv.hasSomeday) && (
            <div className="c-folder__buttons">
              <button
                className="c-folder__button"
                onClick={() => setAreLaterItemsShown(shown => !shown)}
              >
                {areLaterItemsShown ? 'Hide' : 'Show'} later items
              </button>
            </div>
          )}

          <AnimatePresence initial={false}>
            {areLaterItemsShown && (
              <m.div
                className="c-folder__group"
                variants={collapse}
                initial="initial"
                animate="animate"
                exit="exit"
              >
                <ItemsList
                  items={ordered(upcomingTasks)}
                  isSortable={false}
                  selectBetween={selectBetween}
                />
                <ItemsList
                  items={ordered(somedayTasks)}
                  groupOf={commitments.isCommitted}
                  selectBetween={selectBetween}
                />
              </m.div>
            )}
          </AnimatePresence>

          {pv.hasLogbook && (
            <div className="c-folder__buttons">
              <button
                className="c-folder__button"
                onClick={() => setAreLoggedItemsShown(shown => !shown)}
              >
                {areLoggedItemsShown ? 'Hide' : 'Show'} logged items
              </button>
            </div>
          )}

          <AnimatePresence initial={false}>
            {areLoggedItemsShown && (
              <m.div
                className="c-folder__group"
                variants={collapse}
                initial="initial"
                animate="animate"
                exit="exit"
              >
                <ItemsList
                  items={sortByOrder(logbookTasks)}
                  isSortable={false}
                  selectBetween={selectBetween}
                />
              </m.div>
            )}
          </AnimatePresence>
        </>
      )}
    </AppMain>
  );
}

export default ProjectView;
