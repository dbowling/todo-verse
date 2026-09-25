# UX improvements: motion (Track M)

Conservative motion polish for Toverse using [`motion`](https://motion.dev) (formerly Framer Motion). Approved
2026-09-25. Read `CLAUDE.md` first; this plan follows its conventions (definition of done, one commit per task, model
delegation).

## Overview

### Why

The port deliberately dropped every `ember-animated` transition ([CONVERSION_SPEC.md](CONVERSION_SPEC.md) maps
`ember-animated` to "plain CSS transitions / no animation"), and [MOBILE_SPEC.md §9](MOBILE_SPEC.md#9-non-goals-v1)
listed animation polish as a v1 non-goal. The result is an app where things only ever _appear_ with a CSS
`fade-in` and _vanish_ instantly:

- Checking a to-do removes it from Today/Inbox/Anytime on the same frame (`isActive` filters processed items out),
  so the list jumps and the user can't see what happened.
- `Sheet`, `Drawer` and `ActionsBar` unmount with no exit; the drawer fades in rather than sliding from its edge.
- Desktop popovers (`ResponsivePopover`'s `c-popover` / `c-dropdown__content`) don't animate at all: the
  `ember-basic-dropdown--transitioning-*` rules in `dropdown.css` are dead, because nothing applies those classes.
- `ModalDialog` hand-rolls its exit with `waitForAnimations` + `is-transitioning-*` classes.
- Opening a to-do into `TaskForm` jumps in height while the CSS shadow/padding transition runs.

CSS can animate things in, but not out of a React tree. That's the gap `motion`'s `AnimatePresence` fills.

### Principles (what "conservative" means here)

1. **Mostly exits, plus the enters that CSS can't do well.** Every animation should explain a state change (where
   did it go, what opened). No decorative motion, no bouncing, no springs, no staggered list entrances.
2. **Short and quiet.** 120–250 ms tweens, ease-out on enter, ease-in on exit. Opacity plus a small height, `y` or
   scale change. Nothing moves more than ~24px.
3. **Respect reduced motion.** `MotionConfig reducedMotion="user"` app-wide (motion then drops transform/height
   animations and keeps opacity), plus a `prefers-reduced-motion` block for the remaining CSS keyframes.
4. **Never fight dnd-kit or floating-ui.** Both own `transform` on their elements. Motion never animates
   `transform`/`x`/`y`/`scale` on a `useSortable` node or a floating-ui floating element, and **never uses the
   `layout` prop** anywhere in sortable lists. Motion animates an inner element instead.
5. **Keep DOM/class parity.** CONVERSION_SPEC's class names and nesting stay. Where motion needs an element, it
   either becomes the existing element (`m.div` in place of a `div`, same classes) or is an extra wrapper _inside_
   a styled element. The adjacent-sibling rule `.is-selected + .is-selected .c-item` in `item.css` means **no new
   wrapper may be added between `ItemsList`'s `SortableItem`s**.
6. **Small bundle.** `LazyMotion` + `domAnimation` + the `m` component (strict mode), not the full `motion`
   component. `domAnimation` covers `animate`/`exit`/variants/`height: 'auto'`; nothing here needs `domMax`.
7. **Deterministic tests.** Animations are skipped in the Vitest storybook project, so story play functions and
   unit tests see the final state (see M0).

### Prioritized tasks

| Pri | Id  | Improvement                                                                                             | Value  | Risk   | Model  | Depends on |
| --- | --- | ------------------------------------------------------------------------------------------------------- | ------ | ------ | ------ | ---------- |
| —   | M0  | Foundation: install `motion`, provider, tokens, test config, reduced-motion CSS, doc updates            | —      | Low    | Sonnet | —          |
| 1   | M1  | List rows animate out (completed, moved, deleted, rescheduled, filtered) and new to-dos animate in      | High   | Medium | Sonnet | M0         |
| 2   | M3  | Overlay exits: `Sheet`, `Drawer` (slides from the left), desktop `ResponsivePopover`                    | High   | Low    | Sonnet | M0         |
| 3   | M2  | `ActionsBar` slides up/down with the selection; the floating + button crossfades with it on compact     | Medium | Low    | Sonnet | M0         |
| 4   | M5  | Task editor: height animates when a row opens into `TaskForm` and when it closes                        | High   | Medium | Sonnet | M1         |
| 5   | M9  | Completion linger: a checked to-do stays visible and checked for ~500 ms, then animates out (as Things) | High   | Medium | Sonnet | M1, M5     |
| 6   | M4  | `ModalDialog` exit via `AnimatePresence`, replacing `waitForAnimations`                                 | Low    | Low    | Sonnet | M2, M3     |
| 7   | M6  | Subtasks fade/expand in and out                                                                         | Medium | Low    | Sonnet | M0         |
| 8   | M7  | Project "Show later items" / "Show logged items" sections expand and collapse                           | Medium | Low    | Sonnet | M0         |
| 9   | M8  | Crossfade between the list and `ListPlaceholder`                                                        | Low    | Low    | Sonnet | M1         |
| 10  | M10 | ~120 ms opacity fade-in of the main content on sidebar view change                                      | Low    | Low    | Sonnet | M1         |
| —   | M11 | Opus review of the whole track, then merge into `main`                                                  | —      | —      | Opus   | all        |

Priority is value ÷ risk: M1 and M3 fix the most jarring gaps (things vanishing) with contained changes; M9 is
the most Things-like improvement but changes timing behavior, so it waits for M1/M5 to settle.

### Out of scope

`layout`/FLIP animations on sortable lists (dnd-kit already animates reordering), shared-element transitions, swipe
gestures and drag-to-dismiss sheets (still MOBILE_SPEC §9 non-goals), spring physics, checkbox/progress-pie
changes (CSS already handles them), floating-ui tooltips (already use `useTransitionStyles`), and haptics.

---

## Task specs

Every task: done means `mise run check` passes, the component's stories still pass, and the behavior was checked
visually in Storybook (the `ThingsApp` story is the full app on in-memory data), at both regular and compact width
(the `mobile` viewport preset), and once with reduced motion emulated. Remove any CSS `animation:` a task
replaces so nothing animates twice. Update the component's port comment where it says the `ember-animated`
transition was dropped.

### M0: Foundation

- `npm install motion` (dependency, not dev).
- `src/motion/` with an `index.ts` barrel:
  - `tokens.ts`: durations (`fast` 0.12 s, `base` 0.18 s, `slow` 0.25 s) and easings (`easeOut` `[0.2, 0, 0, 1]`,
    `easeIn` `[0.4, 0, 1, 1]`).
  - `presets.ts`: shared variants/transition objects every later task reuses:
    `collapse` (`height: 0, opacity: 0` ↔ `height: 'auto', opacity: 1`, with `overflow: hidden` **only while
    animating**, because `.c-item` uses negative margins and the editing box-shadow would otherwise be clipped),
    `fade`, `slideUp` (`y: 16`), `slideFromLeft` (`x: '-100%'`), `pop` (`opacity` + `scale: 0.97`).
  - `MotionProvider.tsx`: `<LazyMotion features={domAnimation} strict><MotionConfig reducedMotion="user"
transition={base}>`.
- Wrap the app in `MotionProvider` in `src/main.tsx`, and add it as a global decorator in `.storybook/preview.tsx`
  so stories render the same way (`m` components don't animate without a `LazyMotion` ancestor).
- Tests: set `MotionGlobalConfig.skipAnimations = true` in a setup file used **only by the `storybook` Vitest
  project** (`vite.config.ts` → `test.projects`), not in `preview.tsx`, so interactive Storybook still animates.
  Exits still unmount a frame later, so later tasks' play functions should use `waitFor`/`findBy*` for removals.
- `src/styles/base/animation.css`: a `@media (prefers-reduced-motion: reduce)` block that shortens the remaining
  CSS keyframe animations/transitions to near zero.
- Docs (**Haiku**, same commit): CONVERSION_SPEC's `ember-animated` row → "`motion` (see UX_IMPROVEMENTS.md)";
  MOBILE_SPEC §9 "Animation polish" → point at Track M; ROADMAP.md: add Track M to the Status table and a short
  "Track M: Motion" section linking here; CLAUDE.md docs list: add `UX_IMPROVEMENTS.md`; README if it lists deps.
- Done: provider in place, no visible change yet, `mise run check` green.

### M1: List row enter/exit (`ItemsList`)

- Wrap the `items.map` in `<AnimatePresence initial={false}>` so switching views never animates existing rows.
- Inside `SortableItem` (which stays the direct, sibling-adjacent element, see principle 5), render an `m.div`
  using the `collapse` preset around `children`. `SortableItem` keeps dnd-kit's `transform`; the `m.div`
  animates only `height`/`opacity`.
- An exiting row must not be interactive or navigable: via `useIsPresent()`, drop `js-item` from the row (or add
  `data-exiting` and exclude it in `AppMain`'s `getAllItemElements`) and set `pointer-events: none`. Arrow-key
  selection must skip exiting rows.
- Exits also fire for tag-filter changes and multi-select actions; that's intended.
- Check: completing, deleting, scheduling (When), moving (Move), and pressing N all animate; drag reorder is
  unchanged; `.is-selected + .is-selected` joined highlight still renders; switching views doesn't animate.
- Stories: add one to `ItemsList.stories.tsx` whose play function completes a task and asserts the row is gone
  (`waitFor`).

### M2: Actions bar and floating button (`AppContainer`)

- `<AnimatePresence>` around `{isActionsBarShown && <ActionsBar/>}`; animate `ActionsBar`'s root (or an inner
  wrapper, if the root is positioned with a transform) with `slideUp` + fade.
- Compact: the floating button currently switches to `display: none` via `.is-hidden`. Replace that with an
  opacity/scale crossfade (`pop`) keyed on `isActionsBarShown`, keeping the tooltip's floating-ui reference intact.
- Check: select/deselect on regular and compact; the FAB tooltip still positions correctly.

### M3: Overlay exits (`Sheet`, `Drawer`, `ResponsivePopover`)

- The rule: **the component that owns `open` owns the `AnimatePresence`**; the overlay's own elements are `m.div`s
  with `exit`.
  - `Sheet`: root scrim `m.div` (`fade`), `.c-sheet__inner` `m.div` (`y: '100%'` → 0). Remove `sheet.css`'s
    `animation:` lines.
  - `Drawer`: move the `if (!open) return null` into `<AnimatePresence>{open && …}</AnimatePresence>` inside the
    portal; scrim fades, panel uses `slideFromLeft`. Keep the body-overflow effect keyed on `open`. Remove
    `drawer.css`'s `animation:` lines.
  - `ResponsivePopover`: `<AnimatePresence>{open && …}</AnimatePresence>`. Compact → the `Sheet` above.
    Regular → keep the floating element as a plain `div` (floating-ui owns its `transform`) and animate a new inner
    `m.div` with `pop`. The inner wrapper must not break `c-popover`/`c-dropdown__content` styling; if it does,
    put the classes on the inner element and keep the outer one unstyled. Delete the dead
    `ember-basic-dropdown--transitioning-*` rules from `dropdown.css`.
  - `ProjectForm.tsx:404` renders a `Sheet` directly under a condition; wrap that condition in `AnimatePresence`.
- Check: every popover in `TaskForm`, `ProjectForm`, `ProjectCheckbox`, `ActionsBar` and `TrashView` opens and
  closes, still positions correctly, and `useDismiss` outside-click still works during the exit animation.
  Focus trapping in `Sheet` is unchanged.

### M4: `ModalDialog` on motion

- Remove `waitForAnimations`, `isTransitioningIn/Out` and the `is-transitioning-*` rules in `dialog.css`. The
  `c-dialog` root becomes an `m.div` (`fade`); `.c-dialog__inner` becomes an `m.div` (`y: -20` → 0, matching the
  old `drop-fade-below`).
- `closeDialog()` just calls `close()`; `AppContainer` wraps `{modal && <ModalDialog/>}` in `AnimatePresence`
  (and `ShortcutsDialog` too, if it renders through `ModalDialog` or `fs-dialog`). The compact branch renders
  `Sheet`, which already exits after M3.
- Check: Move/When/Deadline dialogs open, Escape/scrim/Cancel close with an exit animation, and the chosen action
  still applies exactly once.

### M5: Task editor expand/collapse (`ItemsTask`)

- The swap between `TaskInfo` and `TaskForm` animates height: an inner `m.div` with `animate={{ height: 'auto' }}`
  that re-measures when `editing` changes (`AnimatePresence mode="popLayout"` between the two children, or a
  measured-height approach). No `layout` prop (dnd-kit).
- `.c-item`'s existing `transition: all 150ms` handles padding/margin/shadow. Align durations so they finish
  together (use `base` for both, or narrow the CSS `transition` to the properties motion doesn't touch).
- Don't clip the `is-editing` box-shadow: `overflow: hidden` only while animating (the `collapse` preset rule).
- Check: double-click/Enter to open, click outside/Escape to close, tap to open on compact; the popovers inside
  `TaskForm` still anchor correctly after the animation ends; `TaskForm`'s autosizing notes still grow.

### M6: Subtask add/remove (`SubtasksList`)

- Same pattern as M1 (`AnimatePresence initial={false}`, inner `m.div` with `collapse`, no `layout`). Adding with
  Enter, adding below, deleting with Backspace on an empty item, and checking all keep focus behavior unchanged.

### M7: Project disclosures (`ProjectView`)

- `areLaterItemsShown` / `areLoggedItemsShown` sections: `<AnimatePresence initial={false}>` + `collapse`. Nested
  `ItemsList` rows must not also animate on reveal (M1's `initial={false}` covers this; verify).

### M8: Empty-state crossfade (`AppMain`)

- `<AnimatePresence mode="wait" initial={false}>` keyed on `hasContent`, `fade` at `fast`. Remove
  `placeholder.css`'s `animation: fade-in 300ms` if it doubles up. The last row's M1 exit should finish before the
  placeholder fades in; `mode="wait"` gives that for free.

### M9: Completion linger (`ItemsTask`, `TaskInfo`)

- Only the checkbox click in `ItemsTask.toggleCheckbox` lingers, when marking a to-do **complete** (not
  un-completing, not ActionsBar/keyboard batch actions, not projects).
- Local state `pendingComplete`: on click, show the checkbox checked immediately (`TaskInfo` gets an optional
  `checked` override prop), start a ~500 ms timer, then call `actions.markItemsAs([id], 'completed')`; the M1
  exit follows.
- A second click during the linger cancels it (unchecked, no write). Unmount during the linger (view switch,
  edit) **commits immediately** in the cleanup effect, so a completion is never lost. No store/reducer or
  data-model change: nothing touches `types.ts`, migrations or sync.
- Stories: a play function that clicks, asserts the row is still present and checked, then `waitFor`s removal;
  one for cancel-by-second-click. (Linger is timer-based, not animation-based, so `skipAnimations` doesn't hide it;
  keep the delay in `src/motion/tokens.ts` so tests can import it.)

### M10: View fade-in

- Wrap `ViewOutlet`'s output (or the element that hosts it in `AppContainer`) in an `m.div` keyed on the view
  (`typeof view === 'object' ? view.project : view`), `initial={{ opacity: 0 }} animate={{ opacity: 1 }}` at
  `fast`. **Enter only**, no `AnimatePresence` exit, so navigation never waits. Verify the M1 rows inside don't
  also animate.

---

## Running the track: Opus coordinating Sonnet and Haiku

Roles follow CLAUDE.md "Model delegation":

- **Opus (coordinator, one session):** owns the integration branch, dispatches tasks, reviews every diff against
  this spec and the principles, runs visual checks, resolves merge conflicts, does M11. Opus doesn't write the
  bulk of the implementation.
- **Sonnet (implementers):** one subagent per task (`Agent` with `model: "sonnet"`, `isolation: "worktree"`),
  given the task's spec section verbatim plus the Principles section.
- **Haiku:** mechanical edits: M0's doc updates, dead-CSS removal, ROADMAP status ticks
  (`Agent` with `model: "haiku"`).

### Branching

1. Coordinator creates the integration branch `track-m-motion` from local `main`.
2. Each implementer works in its own worktree branched from the **current tip of `track-m-motion`**, and makes one
   commit: `<summary> (M<n>)` with the repo's `Co-Authored-By` trailer.
3. The coordinator reviews, runs `mise run check` on the integration branch after each merge, then merges the next
   one. Rebase or fix conflicts in the coordinator session, not in the subagent.
4. At the end (M11), merge `track-m-motion` into `main` with `--no-ff`, and delete the task branches and worktrees.
   Don't push unless asked.

### Waves (tasks in a wave touch disjoint files and can run in parallel)

| Wave | Tasks          | Files that force the ordering                                                                  |
| ---- | -------------- | ---------------------------------------------------------------------------------------------- |
| 1    | M0             | everything depends on the provider and tokens                                                  |
| 2    | M1, M3, M6, M7 | `ItemsList`+`AppMain` / overlays+`ProjectForm` / `SubtasksList` / `ProjectView`                |
| 3    | M2, M5, M8     | `AppContainer` / `ItemsTask` (after M1) / `AppMain` (after M1)                                 |
| 4    | M4, M9, M10    | `AppContainer`+`ModalDialog` (after M2, M3) / `ItemsTask`+`TaskInfo` (after M5) / `ViewOutlet` |
| 5    | M11            | review and merge                                                                               |

Merge a wave's branches one at a time, running `mise run check` after each; start the next wave from the updated
integration tip.

### Implementer brief (the coordinator sends this plus the task section)

> You are implementing task M<n> of `UX_IMPROVEMENTS.md` in this repo. Read `CLAUDE.md`, the Overview →
> Principles section and your task section of `UX_IMPROVEMENTS.md`, and the files it names. Use the shared
> `src/motion` tokens/presets; don't add new durations inline. Keep the DOM/class parity rules in
> `CONVERSION_SPEC.md`. Never use `layout`, and never animate transforms on dnd-kit or floating-ui elements. Verify
> visually in Storybook through `.claude/launch.json` (`storybook`, 6006) at regular and `mobile` widths and with
> reduced motion emulated. Done means `mise run check` passes. Make exactly one commit, `<summary> (M<n>)`, with
> the `Co-Authored-By` trailer from `git log`. Report what changed, anything in the spec you deviated from and
> why, and anything you couldn't verify.

### Coordinator review checklist (per task)

- Diff matches the task section; no drive-by refactors; no new `layout` prop; no transform animation on
  sortable/floating nodes; no wrapper between sibling `SortableItem`s.
- Durations/easings come from `src/motion`; CSS animations it replaced were removed.
- Exiting elements are non-interactive and invisible to keyboard selection (M1, M6).
- Reduced motion: opacity-only.
- `mise run check` green on the integration branch after the merge.
- Screenshot or a short description of the visual check.

### M11: final review (Opus)

On `track-m-motion` with everything merged: run the full app through the `ThingsApp` story and `mise run dev`,
covering complete/uncomplete, linger cancel, multi-select complete, schedule, move, delete/restore from Trash, tag
filtering, project disclosures, every popover and dialog, drawer on compact, and rapid repeated toggles (open/close
spam must not leave stuck overlays). Check the bundle size delta (`npm run build`, compare `dist/assets` against
`main`). Then tick Track M in ROADMAP.md (Haiku), merge into `main` with `--no-ff`, and clean up worktrees/branches.
