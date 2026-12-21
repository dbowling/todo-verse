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
  | 'board'
  /** E2 (VIEWS_SPEC.md §2.6, EM11): the matrix view's header, same idea as `'board'` above. */
  | 'matrix'
  /** AF4 (AREAS_AND_OKRS.md §3.2): an area view; the header shows the area's name (`AppMain`'s `title`). */
  | 'area';

export interface ListPlaceholderProps {
  folder: PlaceholderFolder;
}

/** `'board'`/`'matrix'`/`'area'` have no icon of their own by that name — they use `view-board`/`view-matrix`/`tag`. Exported so
 * `AppMain.tsx` can use the same mapping for the folder header's icon. */
export function folderIconName(folder: Exclude<PlaceholderFolder, 'project'>): IconName {
  if (folder === 'board') {
    return 'view-board';
  }
  if (folder === 'area') {
    return 'tag';
  }
  return folder === 'matrix' ? 'view-matrix' : folder;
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
