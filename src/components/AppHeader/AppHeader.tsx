import type { ReactNode } from 'react';

// New in batch a (`MOBILE_SPEC.md` §3, "Shared building blocks" and §4, "Layout (compact)"). Compact
// only: a top bar with a menu button (opens the drawer), the view title, and a right-side slot for the
// Select/Done button (§5.2, wired by batch b). Height 44pt + `env(safe-area-inset-top)`.

export interface AppHeaderProps {
  /** The current view's title, e.g. "Today" or a project's name. */
  title: ReactNode;
  /** Opens the drawer. */
  onMenuClick: () => void;
  /** Rendered on the right. Batch b fills this with the Select/Done button; left empty until then. */
  rightSlot?: ReactNode;
}

export function AppHeader({ title, onMenuClick, rightSlot }: AppHeaderProps) {
  return (
    <div className="c-app-header">
      <div className="c-app-header__side c-app-header__side--left">
        <button className="c-app-header__menu-button" aria-label="Menu" onClick={onMenuClick}>
          <span className="c-app-header__menu-icon" aria-hidden="true">
            <span />
            <span />
            <span />
          </span>
        </button>
      </div>

      <div className="c-app-header__title">{title}</div>

      <div className="c-app-header__side c-app-header__side--right">{rightSlot}</div>
    </div>
  );
}

export default AppHeader;
