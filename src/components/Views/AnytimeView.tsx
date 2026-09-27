import {
  anytimeView,
  getProjectTasks,
  isTaskShownInAnytime,
  projectProgress
} from '../../models/selectors';
import { useThings } from '../../state';
import { useFilterByTags } from '../../utils/filterByTags';
import { useViewMode } from '../ViewSwitcher/ViewModeContext';
import { AppMain } from '../AppMain';
import { ItemsList } from '../ItemsList';
import { ProgressPie } from '../ProgressPie';
import { KanbanBoard, groupIntoColumns } from '../KanbanBoard';
import { ViewSwitcherSlot } from './ViewSwitcherSlot';
import { sortByOrder } from './viewHelpers';

// Ports `../app/templates/anytime.hbs` + `../app/controllers/anytime.js`.
//
// K1/K2 (VIEWS_SPEC.md §1.6): see `TodayView.tsx` for the List/Board mode switch.
export function AnytimeView() {
  const { data, setView, now } = useThings();
  const view = anytimeView(data, now);
  const [mode] = useViewMode();

  const noProjectTasks = useFilterByTags(view.noProjectTasks);
  const anytimeProjects = sortByOrder(view.anytimeProjects);

  return (
    <AppMain
      folder="anytime"
      hasContent={mode === 'board' || view.hasContent}
      switcherSlot={<ViewSwitcherSlot />}
    >
      {selectBetween =>
        mode === 'board' ? (
          <KanbanBoard
            columns={groupIntoColumns(data, now)}
            data={data}
            now={now}
            currentColumn="anytime"
          />
        ) : (
          <>
            <div className="c-folder__group">
              <ItemsList items={sortByOrder(noProjectTasks)} selectBetween={selectBetween} />
            </div>

            {anytimeProjects.map(project => {
              const tasks = getProjectTasks(data, project.id).filter(task =>
                isTaskShownInAnytime(task, data, now)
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

export default AnytimeView;
