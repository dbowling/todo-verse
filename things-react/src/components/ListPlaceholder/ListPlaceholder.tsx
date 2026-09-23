import { Icon, type IconName } from '../Icon';

// Ported from `../app/templates/components/list-placeholder.hbs` (template-only component).

export type PlaceholderFolder =
  | 'inbox'
  | 'today'
  | 'anytime'
  | 'someday'
  | 'upcoming'
  | 'logbook'
  | 'trash'
  | 'project';

export interface ListPlaceholderProps {
  folder: PlaceholderFolder;
}

export function ListPlaceholder({ folder }: ListPlaceholderProps) {
  const showTips = folder !== 'upcoming' && folder !== 'logbook' && folder !== 'trash';

  return (
    <div className="c-placeholder" data-test-folder-placeholder>
      {folder !== 'project' && <Icon name={folder as IconName} className="c-placeholder__icon" />}

      {showTips && (
        <div className="c-placeholder__tips">
          <div className="c-placeholder__tips-item">
            <div className="c-placeholder__tips-text">Show all shortcuts</div>
            <div className="c-placeholder__tips-key">?</div>
          </div>

          <div className="c-placeholder__tips-item">
            <div className="c-placeholder__tips-text">Create a new to-do</div>
            <div className="c-placeholder__tips-key">N</div>
          </div>
        </div>
      )}
    </div>
  );
}

export default ListPlaceholder;
