import { useState } from 'react';
import type { ReactNode } from 'react';
import clsx from 'clsx';

// The Settings screen shell (roadmap F7; extended by Epic P — PREFERENCES.md's General/Matrix/Account
// sections, task P1). Reached from a gear at the bottom of the sidebar (`AppContainer`), rendered inside
// the app's existing `ModalDialog` (a centered dialog on desktop, a full-height `Sheet` on compact —
// `MOBILE_SPEC.md` §4's existing pattern, reused rather than building a new presentation for Settings).
//
// A left-hand section nav only appears once there's more than one section to switch between — F7 ships
// with just "Ways of working", so the nav stays hidden until P1 adds the rest.

export interface SettingsSection {
  id: string;
  label: string;
  content: ReactNode;
}

export interface SettingsScreenProps {
  sections: SettingsSection[];
  /** Defaults to the first section. */
  initialSectionId?: string;
}

export function SettingsScreen({ sections, initialSectionId }: SettingsScreenProps) {
  const [activeId, setActiveId] = useState(initialSectionId ?? sections[0]?.id);
  const active = sections.find(section => section.id === activeId) ?? sections[0];

  return (
    <div className="c-settings">
      {sections.length > 1 && (
        <nav className="c-settings__nav" aria-label="Settings sections">
          {sections.map(section => (
            <button
              key={section.id}
              type="button"
              className={clsx('c-settings__nav-item', {
                'is-active': section.id === active?.id
              })}
              onClick={() => setActiveId(section.id)}
            >
              {section.label}
            </button>
          ))}
        </nav>
      )}

      <div className="c-settings__content">{active?.content}</div>
    </div>
  );
}

export default SettingsScreen;
