import { m } from 'motion/react';
import { useKeyboard } from '../../hooks/useKeyboard';
import { useFlag } from '../../flags/useFlag';
import { fade } from '../../motion';
import { areaTags } from '../../models/focus';
import { useThings } from '../../state';

// Ported from `../app/components/shortcuts-dialog.js` + `../app/templates/components/shortcuts-dialog.hbs`.
// Rendered inline by the caller (not via a portal), matching how `app-container.hbs` invokes it.
//
// Track M (M4): the plain CSS `fade-in` (which only ever animated the enter, never an exit) is
// replaced by `motion`'s `fade` preset; `AppContainer` owns the `AnimatePresence` since it's what
// conditionally mounts this component.

export interface ShortcutsDialogProps {
  /** `{{action @close}}` */
  close: () => void;
}

export function ShortcutsDialog({ close }: ShortcutsDialogProps) {
  useKeyboard({ Escape: () => close() });
  // K1 (VIEWS_SPEC.md §1.6, KB14): only listed while `view.kanban` is on — the shortcut itself
  // (`AppContainer.tsx`'s `useGuardedKeyboard`) is likewise never registered while it's off.
  const kanbanOn = useFlag('view.kanban');
  // E2 (VIEWS_SPEC.md §2.6, EM10): likewise for ⌘⌥M, the List / Matrix toggle.
  const eisenhowerOn = useFlag('view.eisenhower');
  // AF3 (AO28): ⌥0–⌥9 switch Focus; listed only while `area.focus` is on and there is an area to switch to.
  const focusOn = useFlag('area.focus');
  const { data } = useThings();
  const showFocusShortcuts = focusOn && areaTags(data).length > 0;

  return (
    <m.div
      className="c-fs-dialog"
      variants={fade}
      initial="initial"
      animate="animate"
      exit="exit"
      data-test-shortcuts
    >
      <div className="c-fs-dialog__inner">
        <div className="c-fs-dialog__body">
          <div className="c-fs-dialog__header">
            <div className="c-fs-dialog__buttons-wrap" />

            <div className="c-fs-dialog__title">Keyboard shortcuts</div>

            <div className="c-fs-dialog__buttons-wrap">
              <button className="c-fs-dialog__close" onClick={close}>
                Close
              </button>
            </div>
          </div>

          <div className="c-shortcuts">
            <div className="c-shortcuts__section">
              <div className="c-shortcuts__title">Global</div>

              <div className="c-shortcuts__list">
                <div className="c-shortcuts__column">
                  <div className="c-shortcuts__item">
                    <div className="c-shortcuts__info">Create a new to-do</div>
                    <div className="c-shortcuts__keys">
                      <kbd className="c-shortcuts__key">N</kbd>
                    </div>
                  </div>
                </div>
                <div className="c-shortcuts__column">
                  <div className="c-shortcuts__item">
                    <div className="c-shortcuts__info">Keyboard shortcuts</div>
                    <div className="c-shortcuts__keys">
                      <kbd className="c-shortcuts__key">?</kbd>
                    </div>
                  </div>

                  {kanbanOn && (
                    <div className="c-shortcuts__item">
                      <div className="c-shortcuts__info">Open the Board</div>
                      <div className="c-shortcuts__keys">
                        <kbd className="c-shortcuts__key">⌘</kbd>
                        <kbd className="c-shortcuts__key">⌥</kbd>
                        <kbd className="c-shortcuts__key">B</kbd>
                      </div>
                    </div>
                  )}

                  {eisenhowerOn && (
                    <div className="c-shortcuts__item">
                      <div className="c-shortcuts__info">Toggle List / Matrix</div>
                      <div className="c-shortcuts__keys">
                        <kbd className="c-shortcuts__key">⌘</kbd>
                        <kbd className="c-shortcuts__key">⌥</kbd>
                        <kbd className="c-shortcuts__key">M</kbd>
                      </div>
                    </div>
                  )}

                  {showFocusShortcuts && (
                    <>
                      <div className="c-shortcuts__item">
                        <div className="c-shortcuts__info">Focus on All</div>
                        <div className="c-shortcuts__keys">
                          <kbd className="c-shortcuts__key">⌥</kbd>
                          <kbd className="c-shortcuts__key">0</kbd>
                        </div>
                      </div>

                      <div className="c-shortcuts__item">
                        <div className="c-shortcuts__info">Focus on an area (1st to 9th)</div>
                        <div className="c-shortcuts__keys">
                          <kbd className="c-shortcuts__key">⌥</kbd>
                          <kbd className="c-shortcuts__key">1–9</kbd>
                        </div>
                      </div>
                    </>
                  )}
                </div>
              </div>
            </div>

            <div className="c-shortcuts__section">
              <div className="c-shortcuts__title">Items list</div>

              <div className="c-shortcuts__list">
                <div className="c-shortcuts__column">
                  <div className="c-shortcuts__item">
                    <div className="c-shortcuts__info">Edit selected item</div>
                    <div className="c-shortcuts__keys">
                      <kbd className="c-shortcuts__key">Enter</kbd>
                    </div>
                  </div>

                  <div className="c-shortcuts__item">
                    <div className="c-shortcuts__info">Delete selected items</div>
                    <div className="c-shortcuts__keys">
                      <kbd className="c-shortcuts__key">Delete</kbd>
                    </div>
                  </div>
                </div>

                <div className="c-shortcuts__column">
                  <div className="c-shortcuts__item">
                    <div className="c-shortcuts__info">Select item above</div>
                    <div className="c-shortcuts__keys">
                      <kbd className="c-shortcuts__key">▲</kbd>
                    </div>
                  </div>

                  <div className="c-shortcuts__item">
                    <div className="c-shortcuts__info">Select item below</div>
                    <div className="c-shortcuts__keys">
                      <kbd className="c-shortcuts__key">▼</kbd>
                    </div>
                  </div>

                  <div className="c-shortcuts__item">
                    <div className="c-shortcuts__info">Extend selection upwards</div>
                    <div className="c-shortcuts__keys">
                      <kbd className="c-shortcuts__key">⇧ Shift</kbd>
                      <kbd className="c-shortcuts__key">▲</kbd>
                    </div>
                  </div>

                  <div className="c-shortcuts__item">
                    <div className="c-shortcuts__info">Extend selection downwards</div>
                    <div className="c-shortcuts__keys">
                      <kbd className="c-shortcuts__key">⇧ Shift</kbd>
                      <kbd className="c-shortcuts__key">▼</kbd>
                    </div>
                  </div>
                </div>

                {/* KB17 (VIEWS_SPEC.md §1.10): moves the selection, in lists and on the board, the same
                    as dragging it there (`AppContainer.tsx`'s `MOVE_KEY_TARGETS`). */}
                <div className="c-shortcuts__column">
                  <div className="c-shortcuts__item">
                    <div className="c-shortcuts__info">Move to Inbox</div>
                    <div className="c-shortcuts__keys">
                      <kbd className="c-shortcuts__key">I</kbd>
                    </div>
                  </div>

                  <div className="c-shortcuts__item">
                    <div className="c-shortcuts__info">Move to Today</div>
                    <div className="c-shortcuts__keys">
                      <kbd className="c-shortcuts__key">T</kbd>
                    </div>
                  </div>

                  <div className="c-shortcuts__item">
                    <div className="c-shortcuts__info">Move to Upcoming</div>
                    <div className="c-shortcuts__keys">
                      <kbd className="c-shortcuts__key">U</kbd>
                    </div>
                  </div>

                  <div className="c-shortcuts__item">
                    <div className="c-shortcuts__info">Move to Anytime</div>
                    <div className="c-shortcuts__keys">
                      <kbd className="c-shortcuts__key">A</kbd>
                    </div>
                  </div>

                  <div className="c-shortcuts__item">
                    <div className="c-shortcuts__info">Move to Someday</div>
                    <div className="c-shortcuts__keys">
                      <kbd className="c-shortcuts__key">S</kbd>
                    </div>
                  </div>

                  <div className="c-shortcuts__item">
                    <div className="c-shortcuts__info">Move to Logbook (complete)</div>
                    <div className="c-shortcuts__keys">
                      <kbd className="c-shortcuts__key">D</kbd>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="c-shortcuts__section">
              <div className="c-shortcuts__title">Editing item</div>

              <div className="c-shortcuts__list">
                <div className="c-shortcuts__column">
                  <div className="c-shortcuts__item">
                    <div className="c-shortcuts__info">Save and close</div>
                    <div className="c-shortcuts__keys">
                      <kbd className="c-shortcuts__key">Esc</kbd>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </m.div>
  );
}

export default ShortcutsDialog;
