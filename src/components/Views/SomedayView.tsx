import { useState } from 'react';
import {
  getProjectTasks,
  isTaskShownInSomeday,
  projectProgress,
  somedayView
} from '../../models/selectors';
import { useFocus } from '../../focus';
import { scopeToFocus } from '../../models/focus';
import { useThings } from '../../state';
import { matrixListItems } from '../EisenhowerMatrix/matrixItems';
import { useFilterByTags } from '../../utils/filterByTags';
import { AppMain } from '../AppMain';
import { EisenhowerMatrix, useIsMatrixShown } from '../EisenhowerMatrix';
import { ItemsList } from '../ItemsList';
import { ProgressPie } from '../ProgressPie';
import { ViewSwitcherSlot } from './ViewSwitcherSlot';
import { sortByOrder } from './viewHelpers';

// Ports `../app/templates/someday.hbs` + `../app/controllers/someday.js`.
//
// K1 rework (VIEWS_SPEC.md §1.6, KB3): see `TodayView.tsx` — always renders the list now.
export function SomedayView() {
  const { data, setView, now } = useThings();
  const { focus } = useFocus();
  const view = somedayView(data, now, focus);
  const [isProjectListShown, setIsProjectListShown] = useState(false);

  const laterProjects = useFilterByTags(view.laterProjects);
  const noProjectTasks = useFilterByTags(view.noProjectTasks);
  const activeProjects = sortByOrder(view.activeProjects);
  const matrixShown = useIsMatrixShown('someday');
  const matrixItems = useFilterByTags(matrixListItems('someday', data, now, focus));

  return (
    <AppMain
      folder="someday"
      hasContent={view.hasContent || matrixShown}
      switcherSlot={<ViewSwitcherSlot />}
    >
      {selectBetween =>
        matrixShown ? (
          <EisenhowerMatrix items={matrixItems} data={data} now={now} />
        ) : (
          <>
            <div className="c-folder__group">
              <ItemsList items={sortByOrder(laterProjects)} selectBetween={selectBetween} />
              <ItemsList items={sortByOrder(noProjectTasks)} selectBetween={selectBetween} />
            </div>

            {view.hasActiveProjects && (
              <div className="c-folder__buttons">
                <button
                  className="c-folder__button"
                  onClick={() => setIsProjectListShown(shown => !shown)}
                >
                  {isProjectListShown ? 'Hide' : 'Show'} items from active projects
                </button>
              </div>
            )}

            {isProjectListShown &&
              activeProjects.map(project => {
                const tasks = scopeToFocus(
                  getProjectTasks(data, project.id).filter(task =>
                    isTaskShownInSomeday(task, data, now)
                  ),
                  focus,
                  data
                );

                return (
                  <div className="c-folder__group" key={project.id}>
                    <div
                      className="c-folder__group-title c-folder__project-link"
                      role="link"
                      tabIndex={0}
                      onClick={() => setView({ project: project.id })}
                    >
                      <div className="c-folder__group-title-inner">
                        <ProgressPie
                          className="c-folder__group-icon c-folder__group-icon--project"
                          progress={projectProgress(project, data)}
                        />

                        <div className="c-folder__group-text">{project.name}</div>
                      </div>
                    </div>

                    <ItemsListForTasks tasks={tasks} selectBetween={selectBetween} />
                  </div>
                );
              })}
          </>
        )
      }
    </AppMain>
  );
}

function ItemsListForTasks({
  tasks,
  selectBetween
}: {
  tasks: ReturnType<typeof getProjectTasks>;
  selectBetween(element: HTMLElement): void;
}) {
  const filtered = useFilterByTags(tasks);
  return <ItemsList items={sortByOrder(filtered)} selectBetween={selectBetween} />;
}

export default SomedayView;
