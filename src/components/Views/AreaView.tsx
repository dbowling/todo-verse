import { areaView } from '../../models/areas';
import { useThings } from '../../state';
import { AppMain } from '../AppMain';
import { ItemsList } from '../ItemsList';
import { ProgressPie } from '../ProgressPie';
import { useCommitments } from '../Commitments';
import { projectProgress } from '../../models/selectors';
import type { Item } from '../../models/types';
import { sortByOrder } from './viewHelpers';

// AF4 (AREAS_AND_OKRS.md §3.1, §3.2, AO25): the area view, `{ area: id }`. Loose to-dos (no project, with the
// area, active, not in the Inbox), then each active project with the area and its to-dos, using the same
// folder groups and project headings as Anytime. Objectives wait for Epic O.
//
// Committed first (AO25, with `item.commitments` on): committed loose to-dos before the other loose to-dos,
// committed projects before the other projects, and committed to-dos first inside each project, every group
// otherwise in its normal order (to-dos by `order`, projects by `areaOrder[area]`, which `areaView` already
// gives). A display sort only: no order key is written for it. Drags stay inside their group (`groupOf`), so
// a reorder changes one `order` key. The project headings are not sortable here (as in Anytime), so
// projects are reordered in the sidebar group.
//
// Not scoped by Focus (AE3: opened directly it shows everything in the area) and not tag-filtered: the
// header has no tag chips, so a filter picked in another list must not hide anything here.
export interface AreaViewProps {
  areaId: string;
}

export function AreaView({ areaId }: AreaViewProps) {
  const { data, setView, now } = useThings();
  const commitments = useCommitments();
  const view = areaView(data, areaId, now);

  if (!view.area) {
    return null;
  }

  const ordered = <T extends Item>(items: T[]) =>
    commitments.sortCommittedFirst(sortByOrder(items));
  const looseTasks = ordered(view.looseTasks);
  // `areaView` returns the projects in `areaOrder` order; committed ones move to the front, stably.
  const projects = commitments
    .sortCommittedFirst(view.projects.map(entry => entry.project))
    .map(project => view.projects.find(entry => entry.project.id === project.id)!);

  return (
    <AppMain folder="area" title={view.area.name || 'Untitled area'} hasContent={view.hasContent}>
      {selectBetween => (
        <>
          {looseTasks.length > 0 && (
            <div className="c-folder__group" data-testid="area-loose-tasks">
              <ItemsList
                items={looseTasks}
                groupOf={commitments.isCommitted}
                selectBetween={selectBetween}
              />
            </div>
          )}

          {projects.map(({ project, view: projectView }) => (
            <div className="c-folder__group" key={project.id} data-testid="area-project-group">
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

              <ItemsList
                items={ordered(projectView.anytimeTasks)}
                groupOf={commitments.isCommitted}
                selectBetween={selectBetween}
              />
            </div>
          ))}
        </>
      )}
    </AppMain>
  );
}

export default AreaView;
