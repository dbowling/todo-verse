import { useState } from 'react';
import { projectView } from '../../models/selectors';
import { useThings } from '../../state';
import { useFilterByTags } from '../../utils/filterByTags';
import { AppMain } from '../AppMain';
import { ItemsList } from '../ItemsList';
import { sortByOrder } from './viewHelpers';

// Ports `../app/templates/project.hbs` + `../app/controllers/project.js` + `../app/routes/project.js`.
export interface ProjectViewProps {
  projectId: string;
}

export function ProjectView({ projectId }: ProjectViewProps) {
  const { data, now } = useThings();
  const [areLaterItemsShown, setAreLaterItemsShown] = useState(false);
  const [areLoggedItemsShown, setAreLoggedItemsShown] = useState(false);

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
            <ItemsList items={sortByOrder(anytimeTasks)} selectBetween={selectBetween} />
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

          {areLaterItemsShown && (
            <div className="c-folder__group">
              <ItemsList
                items={sortByOrder(upcomingTasks)}
                isSortable={false}
                selectBetween={selectBetween}
              />
              <ItemsList items={sortByOrder(somedayTasks)} selectBetween={selectBetween} />
            </div>
          )}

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

          {areLoggedItemsShown && (
            <div className="c-folder__group">
              <ItemsList
                items={sortByOrder(logbookTasks)}
                isSortable={false}
                selectBetween={selectBetween}
              />
            </div>
          )}
        </>
      )}
    </AppMain>
  );
}

export default ProjectView;
