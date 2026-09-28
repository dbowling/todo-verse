# Mobile & Touch Spec (A3)

How Toverse adapts to iPhone-sized screens and touch input. This spec drives roadmap task **A4**. Desktop behavior
must not change: every rule below applies only on a compact layout, to touch input, or both.

Read with: [`CONVERSION_SPEC.md`](CONVERSION_SPEC.md) (component conventions), [`CLAUDE.md`](CLAUDE.md) (commands).

---

## 1. Principles

1. **Two independent axes.**
   - **Layout** depends on viewport width (compact vs regular).
   - **Behavior** depends on the input used for each event (`PointerEvent.pointerType`).

   An iPad with a trackpad or a Mac window resized narrow must behave correctly, so never infer "touch" from
   screen size.

2. **Things for iOS is the reference.** On touch devices:
   - tapping an item opens it
   - multi-select is an explicit mode
   - long-press starts a drag
   - menus are bottom sheets
3. **Desktop unchanged.** Mouse and keyboard keep the current behavior: click selects, double-click edits,
   cmd/shift-click extend the selection, and the shortcuts and hover tooltips still work.
4. **No new visual language.** Reuse the existing BEM classes and add modifiers (`--compact`, `.is-touch`, and
   so on). New CSS lives next to the component's existing rules in `src/styles/components/`.

## 2. Definitions

| Term                | Definition                                                                                                   | How to detect                                                                                         |
| ------------------- | ------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------- |
| **Compact**         | Viewport width < 768 px. Covers an iPhone in any orientation up to Pro Max portrait, and a narrow Mac window | CSS `@media (max-width: 767px)`. JS `useLayout().compact` (new hook, `matchMedia`, updates on change) |
| **Regular**         | Width ≥ 768 px                                                                                               | The complement of compact                                                                             |
| **Touch event**     | `pointerType === 'touch'` or `'pen'`                                                                         | Per event. Never cached globally                                                                      |
| **No-hover device** | The primary pointer cannot hover                                                                             | CSS `@media (hover: none)`. Used only to reveal hover-only affordances                                |
| **Touch target**    | At least 44 × 44 pt (Apple HIG)                                                                              | CSS custom property `--touch-target: 44px` in `settings.css`                                          |

## 3. Shared building blocks (batch a)

| Piece                  | Location                            | Contract                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ---------------------- | ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `useLayout()`          | `src/hooks/useLayout.ts`            | `{ compact: boolean }`, from `matchMedia('(max-width: 767px)')`. SSR-safe default `false`                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `useSortableSensors()` | `src/hooks/useSortableSensors.ts`   | Returns dnd-kit sensors: `MouseSensor` (distance 2, the current feel) and `TouchSensor` (delay 250 ms, tolerance 8 px) **instead of** `PointerSensor`, which conflicts with touch scrolling. Replaces the three `PointerSensor` uses (ItemsList, SidebarNav, SubtasksList)                                                                                                                                                                                                                                                    |
| `Sheet`                | `src/components/Sheet/`             | Bottom sheet rendered in a portal: <br>• scrim, and an optional title row with a "Done"/"Cancel" text button, or (`closeIcon`, opt-in) an icon (X) close button — `ModalDialog` uses the icon so its confirmation dialogs don't show two "Cancel" buttons; `ResponsivePopover` keeps the text button <br>• pinned to the bottom, full width, `max-height: 85dvh`, rounded top corners <br>• `padding-bottom: env(safe-area-inset-bottom)` <br>• closes on scrim tap or Escape, and traps focus <br>• no drag-to-dismiss in v1 |
| `ResponsivePopover`    | `src/components/ResponsivePopover/` | One API over both presentations: the anchored floating-ui popover on regular layouts, a `Sheet` on compact. Props: `open`, `onOpenChange`, `anchor` (reference props from floating-ui), `title`, `children`                                                                                                                                                                                                                                                                                                                   |
| `AppHeader`            | `src/components/AppHeader/`         | Compact only: a top bar with a menu button (opens the drawer), the view title, and the Select/Done button (§5.2) on the right. Height 44 pt plus `env(safe-area-inset-top)`                                                                                                                                                                                                                                                                                                                                                   |
| `Drawer`               | `src/components/Drawer/`            | Compact only: the sidebar as an off-canvas panel from the left. Width `min(85vw, 320px)`, scrim, closes on scrim tap, on navigation (`setView`) and on Escape. Safe-area padding on the top, bottom and left                                                                                                                                                                                                                                                                                                                  |

## 4. Layout (compact)

| Area                                                        | Regular (unchanged)                        | Compact                                                                                                                                                            |
| ----------------------------------------------------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| App shell (`.l-container`)                                  | Sidebar 208 px + main                      | Main only. `AppHeader` on top, and the sidebar content (`SidebarNav` + New Project) rendered inside `Drawer`                                                       |
| Height                                                      | `100vh`                                    | `100dvh`, so the on-screen keyboard and toolbars don't cause overflow                                                                                              |
| Folder padding (`.c-folder`)                                | 60 px / 80 px                              | `16px` horizontal, `12px` top, plus safe areas. The big view title stays below the header                                                                          |
| Tags filter                                                 | Wrapping row                               | One horizontally scrollable row (`overflow-x: auto`, `flex-wrap: nowrap`, hidden scrollbar)                                                                        |
| Actions bar (selection)                                     | Floating centered pill                     | Full-width bottom toolbar (`padding-bottom: env(safe-area-inset-bottom)`) with 44 pt buttons showing an icon and a label. The "more" menu uses `ResponsivePopover` |
| New-task button                                             | Bottom-right                               | Bottom-right, offset by `env(safe-area-inset-right/bottom)`. Hidden while the actions bar is visible                                                               |
| Dialogs (`ModalDialog`, `.c-dialog` 300 px, `.c-fs-dialog`) | Centered                                   | Rendered as a `Sheet` (title row with an icon close button + content)                                                                                              |
| Shortcuts dialog                                            | Opened with `?` and from the keyboard icon | The entry point is hidden on no-hover devices (a hardware keyboard on iPad still opens it with `?`)                                                                |

Global CSS (compact or touch, in `base/elements.css`):

- `body { touch-action: manipulation; -webkit-tap-highlight-color: transparent; }`. This removes the
  double-tap-zoom delay without disabling pinch zoom.
- **Inputs:** `input, textarea { font-size: max(16px, 1em) }` on compact. iOS WKWebView auto-zooms into any field
  whose font is under 16 px.
- **Scrolling:** `.l-container__content { overscroll-behavior: contain; }`.
- **Callouts:** `-webkit-touch-callout: none` on list items and handles, so long-press doesn't open the iOS
  callout.

## 5. Interactions

### 5.1 Items (ItemsTask, ItemsProject)

Replace `onMouseDown` + `onDoubleClick` with pointer-aware handlers:

| Input                                                                                                             | Normal mode                                                                         | Selection mode (§5.2)        |
| ----------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- | ---------------------------- |
| Mouse down                                                                                                        | Current behavior (select; shift = range; cmd = toggle)                              | Same                         |
| Mouse double-click                                                                                                | Current (edit task / open project)                                                  | Same                         |
| **Touch tap** (pointerup with no drag or scroll; use `click` with `pointerType` from the preceding `pointerdown`) | **Task: start editing** (inline form, as desktop). **Project: open it** (`setView`) | Toggle this item's selection |
| Touch long-press (≥ 250 ms, < 8 px movement)                                                                      | Start a drag (dnd-kit `TouchSensor`)                                                | Start a drag                 |
| Tap on the checkbox (`.js-checkbox`)                                                                              | Toggle complete (unchanged), and never opens the item                               | Toggle complete              |

Rules:

- A touch must **never select on pointerdown**, because selecting would fire whenever a scroll starts.
- The checkbox hit area grows to `--touch-target` on no-hover devices, using a transparent `::before` with
  negative inset. The visual size stays the same.

### 5.2 Selection mode (replaces cmd/shift-click on touch)

- **State:** `selectionMode: boolean` added to the item-selector context (`useItemSelector().selectionMode`,
  `enterSelectionMode()`, `exitSelectionMode()`).
  - Exiting also runs `clear()`.
  - Changing view exits selection mode.
- **Entry:** the "Select" button in `AppHeader` (compact) enters the mode. On regular layouts the mode is never
  entered by default, because mouse users already have cmd/shift.
- **While active:**
  - Items show a leading selection indicator (reuse `is-selected` styling).
  - Taps toggle selection.
  - The actions bar shows when at least one item is selected.
  - The header shows "Done" (exits) and "Select All" (selects every item in the current view list).
- The actions bar's actions behave exactly as today (Move, When, Delete, and so on) and exit selection mode when
  they finish.

### 5.3 Editing (TaskForm, ProjectForm)

- **Keeping it on screen:** on compact, the form expands inline like on desktop and scrolls into view when the
  keyboard opens. Use `element.scrollIntoView({ block: 'nearest' })` on focus, plus the `visualViewport` resize
  event.
- **Closing on touch:** add a **"Done"** button to the form footer, shown on no-hover devices only. It calls the
  same `stopEditing` path. Tapping outside still closes the form (`useOutsideClick` uses capture-phase pointer
  events and works for touch). `useOutsideClick` must ignore taps inside a `Sheet` opened from the form.
- **Menus in the form:** the When, Deadline and Move menus and the "more" menu in ProjectForm use
  `ResponsivePopover`.
- **Hover-revealed controls:** the reset "×" in `.c-item-form__value-reset` is at `opacity: 0` until hover. On
  `(hover: none)` make it always visible (`opacity: 0.8`) with a 44 pt hit area.
- **TagsField autocomplete:** stays an anchored dropdown on every layout, since it's attached to a focused input
  with the keyboard up. Add floating-ui `size()` and `flip()` so it fits above the keyboard (`visualViewport`
  height).

### 5.4 Drag and drop

- All sortable lists use `useSortableSensors()`: projects in `SidebarNav` (inside the drawer on compact),
  `ItemsList` and `SubtasksList`.
- During a touch drag, the list container gets `touch-action: none` so the page doesn't scroll. Restore it
  afterwards.
- Subtask drag handles (`.c-subtasks__action--handle`) get the 44 pt hit area on no-hover devices. They are already
  visible while editing (`.is-editing > &`).

### 5.5 Hover-only affordances

| Affordance                                                                        | Touch/no-hover behavior                                                                     |
| --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Tooltips (`ActionsBar`, floating new-task button; `useHover` with a 700 ms delay) | Pass `mouseOnly: true` to floating-ui `useHover`, so tooltips never open from touch         |
| Hover backgrounds (`:hover` rules across the CSS)                                 | Leave them. A sticky hover after a tap is acceptable in v1; fix one only if it looks broken |
| `.c-item-form__value-reset`                                                       | Always visible (§5.3)                                                                       |

### 5.6 Keyboard shortcuts

Keep all of them. They're harmless on touch and useful with an iPad hardware keyboard. No new touch gestures
replace them in v1.

### 5.7 Popovers → sheets on compact

Every `useFloating` menu or popover moves to `ResponsivePopover`:

| Component       | Popover                                                    | Compact presentation                                                                               |
| --------------- | ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| TaskForm        | When / Deadline / Move menus                               | Sheet titled "When", "Deadline", "Move". The Calendar is inside the sheet                          |
| ProjectForm     | "More" menu with nested When and Deadline                  | Sheet with a list. Nested menus replace the sheet content (with a back button) instead of stacking |
| ProjectCheckbox | "Mark as completed/canceled" confirmation                  | Sheet with two full-width buttons                                                                  |
| ActionsBar      | "More" menu                                                | Sheet                                                                                              |
| TrashView       | "Empty Trash" confirmation                                 | Sheet with a destructive button                                                                    |
| AppContainer    | New-task tooltip                                           | Not shown on touch (§5.5)                                                                          |
| TagsField       | Autocomplete                                               | Stays anchored (§5.3)                                                                              |
| ModalDialog     | Move / When / Deadline dialogs opened from the actions bar | Sheet                                                                                              |

On compact, the **Calendar** day cells are at least 40 × 40 px and the grid fills the sheet width.

## 6. Storybook

- **Viewports:** use the Storybook 10 viewport options in `.storybook/preview.tsx` with `iphoneSE` (375×667),
  `iphone16` (393×852), `iphone16ProMax` (430×932) and `ipadPortrait` (820×1180).
- **Mobile stories:** every component whose layout or behavior changes gets a `Compact` story
  (`globals: { viewport: { value: 'iphone16' } }`). Those components are: AppContainer, AppMain, the
  Views, ActionsBar, TaskForm, ProjectForm, WhenOptions, DeadlineOptions, MoveOptions, Calendar,
  ProjectCheckbox, TagsFilter, SidebarNav (inside Drawer) and ModalDialog. The new components (Sheet,
  ResponsivePopover, AppHeader, Drawer) each get a Default story and a Compact story.
- **ThingsApp:** gets `Mobile*` variants for Today, Anytime, Project and Upcoming.
- **Touch interaction tests** (play functions, run headless in `mise run check`): dispatch `pointerdown`/
  `pointerup`/`click` with `pointerType: 'touch'` and assert that:
  1. Tapping a task opens the TaskForm. Tapping a project changes the view.
  2. Select → tap two items → the actions bar shows "2 selected" → Done clears the selection.
  3. The menu button opens the drawer, and tapping a view closes it and navigates.
  4. On compact, the When menu opens as a `Sheet` (a `role="dialog"` at the bottom). On regular it opens as an
     anchored popover.
  5. The checkbox hit area is at least 44 px on the no-hover story (measure `getBoundingClientRect` of the
     pseudo-element proxy, or assert the computed style).
  6. **Desktop regression:** existing mouse behavior. Mouse down selects, double-click edits, cmd/shift extend.

## 7. Implementation batches (A4)

Batch **a** runs first. **b**, **c** and **d** can then run in parallel on Sonnet, because each owns distinct files.

| Batch                     | Scope                                                                                                                                                                                                                                                                                                                                            | Owns files                                                                                                                                                                                                                                                    |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **a** Foundation & layout | `useLayout`, `useSortableSensors` (hook only), `Sheet`, `ResponsivePopover`, `AppHeader`, `Drawer`; compact shell in AppContainer; dvh/safe areas/folder padding; global touch CSS; input font size; Storybook viewports; `ModalDialog` as a sheet; `ThingsApp` Mobile stories; new-task button position and tooltip `mouseOnly` in AppContainer | `src/hooks/*` (new), the new components, AppContainer, AppMain, ModalDialog, ThingsApp, `.storybook/preview.tsx`, `styles/layout.css`, `styles/base/*`, `styles/settings.css`, `styles/components/{dialog,fs-dialog,folder,floating-button}.css`              |
| **b** Selection & editing | Pointer-aware ItemsTask/ItemsProject, selection mode (item-selector context + AppHeader buttons), ActionsBar compact toolbar + tooltips `mouseOnly` + "more" via ResponsivePopover, TaskForm/ProjectForm Done button + scroll-into-view, checkbox hit area, value-reset visibility, TagsFilterItem touch tap                                     | ItemsTask, ItemsProject, ActionsBar, TagsFilter(Item), TaskForm _(footer/scroll only)_, ProjectForm _(footer/scroll only)_, `src/state/ThingsProvider.tsx` _(selection mode only)_, `styles/components/{item,actions-bar,item-form,checkbox,tags-filter}.css` |
| **c** Drag & subtasks     | Wire `useSortableSensors` into ItemsList, SidebarNav, SubtasksList. Touch-drag `touch-action` handling, subtask handle hit area, SidebarNav inside Drawer story                                                                                                                                                                                  | ItemsList, SidebarNav, SubtasksList, SubtasksItem, `styles/components/{subtasks,sortable-item,sidebar-nav}.css`                                                                                                                                               |
| **d** Popovers → sheets   | Move every popover in §5.7 (except ActionsBar and ModalDialog) to `ResponsivePopover`. Covers the Calendar compact sizing, the TagsField `size()`/`flip()`, the TrashView confirmation and the ProjectCheckbox confirmation                                                                                                                      | TaskForm _(menus only)_, ProjectForm _(menus only)_, ProjectCheckbox, TrashView, WhenOptions, DeadlineOptions, MoveOptions, Calendar, TagsField, `styles/components/{popover,dropdown,options,calendar,tags-field}.css`                                       |

TaskForm and ProjectForm are shared between **b** (footer and scroll behavior) and **d** (menus). Run d after b,
or give d a one-line instruction to rebase onto b's changes to those two files.

## 8. Acceptance (A4 done when)

- [x] `mise run check` passes, including every new Compact story and the touch interaction tests in §6.
- [x] All existing (desktop) stories and tests pass **unchanged**, and the desktop regression test passes.
- [x] **Manual check:** in the browser pane with the `mobile` preset (375×812, touch emulation) against
      `npm run dev`, walk through:
  - the drawer
  - tap-to-edit and Done
  - selection mode with Move / When / Delete
  - long-press drag (a list item, a sidebar project, a subtask)
  - every §5.7 sheet
  - the keyboard not covering the focused field (moved to A2: the browser pane has no software keyboard)
- [ ] **Deferred to A2:** the iPhone simulator and device check. The simulator has real safe areas and a real
      keyboard, so that check happens once A2 is picked up.

## 9. Non-goals (v1)

- Swipe gestures (swipe to complete or schedule, swipe to open the drawer)
- Haptics (`tauri-plugin-haptics`)
- Drag-to-dismiss sheets
- Landscape-specific layouts
- iPad split view tuning beyond the regular layout
- Animation polish (now Track M, see [UX_IMPROVEMENTS.md](UX_IMPROVEMENTS.md))
- A full accessibility pass. Many clickable `div`s should become `button`s; track that separately

These are candidates for a later round.
