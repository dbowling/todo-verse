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
  | 'project'
  /** K1 (VIEWS_SPEC.md §1.6): the Kanban board's header reuses this component's `folder` prop for its
   * icon/title (`AppMain.tsx`) even though `BoardView` never actually shows the placeholder (its
   * `hasContent` is always `true`). */
  | 'board';

export interface ListPlaceholderProps {
  folder: PlaceholderFolder;
}

/** `'board'` has no `board.svg` of its own — it reuses the existing `view-board` icon. Exported so
 * `AppMain.tsx` can use the same mapping for the folder header's icon. */
export function folderIconName(folder: Exclude<PlaceholderFolder, 'project'>): IconName {
  return folder === 'board' ? 'view-board' : folder;
}

export function ListPlaceholder({ folder }: ListPlaceholderProps) {
  const showTips = folder !== 'upcoming' && folder !== 'logbook' && folder !== 'trash';

  return (
    <div className="c-placeholder" data-test-folder-placeholder>
      {folder !== 'project' && (
        <Icon name={folderIconName(folder)} className="c-placeholder__icon" />
      )}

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
