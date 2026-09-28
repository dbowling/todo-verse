import type { SVGProps } from 'react';

// `ember-svg-jar` (`{{svg-jar "inbox" class="c-icon c-icon--inbox c-icon--18"}}`) replacement: every
// icon under `src/assets/icons/*.svg` is inlined as an `<svg>` React component via `vite-plugin-svgr`,
// and `class`/props passed to `<Icon>` land on that `<svg>` root exactly like `svg-jar`'s `class=` did.
const modules = import.meta.glob<{ default: React.FC<SVGProps<SVGSVGElement>> }>(
  '../../assets/icons/*.svg',
  {
    query: '?react',
    eager: true
  }
);

const icons = Object.fromEntries(
  Object.entries(modules).map(([path, mod]) => {
    const name = path.replace('../../assets/icons/', '').replace('.svg', '');
    return [name, mod.default];
  })
) as Record<IconName, React.FC<SVGProps<SVGSVGElement>>>;

export type IconName =
  | 'anytime'
  | 'cancel'
  | 'caution'
  | 'checkbox-mark'
  | 'completed-project'
  | 'delete'
  | 'delete2'
  | 'flag'
  | 'handle'
  | 'has-notes'
  | 'has-subtasks'
  | 'inbox'
  | 'keyboard'
  | 'logbook'
  | 'mark-as-canceled'
  | 'mark-as-completed'
  | 'mark-as-uncompleted'
  | 'more'
  | 'move'
  | 'no'
  | 'note'
  | 'plus'
  | 'redo'
  | 'settings'
  | 'someday'
  | 'subtask-checkbox'
  | 'subtask-delete'
  | 'tag'
  | 'today'
  | 'trash'
  | 'uncompleted-project'
  | 'upcoming'
  | 'view-board'
  | 'view-list'
  | 'view-matrix';

export interface IconProps extends SVGProps<SVGSVGElement> {
  name: IconName;
}

export function Icon({ name, ...props }: IconProps) {
  const SvgIcon = icons[name];

  if (!SvgIcon) {
    throw new Error(`Unknown icon: "${name}"`);
  }

  return <SvgIcon {...props} />;
}

export default Icon;
