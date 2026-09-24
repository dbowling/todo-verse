import { isActive, projectProgress } from '../../models/selectors';
import { compareOrder } from '../../models/order';
import { useThings } from '../../state/hooks';
import { Icon } from '../Icon';
import { ProgressPie } from '../ProgressPie';

// Ports `../app/components/move-options.js` + `../app/templates/components/move-options.hbs`.

export interface MoveOptionsProps {
  moveToInbox(): void;
  moveToProject(projectId: string | null): void;
}

export function MoveOptions({ moveToInbox, moveToProject }: MoveOptionsProps) {
  const { data, now } = useThings();
  const activeProjects = data.projects
    .filter(project => isActive(project, now))
    .slice()
    .sort(compareOrder);

  return (
    <div className="c-options">
      <div className="c-options__section">
        <div className="c-options__item u-capitalize" onClick={() => moveToInbox()}>
          <Icon name="inbox" className="c-icon c-icon--inbox c-icon--18" />

          <div className="c-options__text">Inbox</div>
        </div>
      </div>

      <div className="c-options__section">
        <div className="c-options__item" onClick={() => moveToProject(null)}>
          <Icon name="no" className="c-icon c-icon--no c-icon--18" />

          <div className="c-options__text">No project</div>
        </div>

        {activeProjects.map(project => (
          <div
            key={project.id}
            className="c-options__item"
            onClick={() => moveToProject(project.id)}
          >
            <ProgressPie
              progress={projectProgress(project, data)}
              className="c-icon c-icon--project c-icon--18"
            />

            <div className="c-options__text">{project.name || 'New project'}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

export default MoveOptions;
