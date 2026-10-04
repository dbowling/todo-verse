# Ember → React conversion spec

> **Note:** The Ember source this spec was converted from has been removed from this repository. All paths
> below like `../app/...`, `../public/...`, `../ember-cli-build.js` refer to the Ember app as it existed at
> commit `bea97b7` (the last commit before the removal). To view a file from it, run e.g.
> `git show bea97b7:app/components/task-form.js`. This spec is kept as a historical record of the conversion.

Source: Ember 3.3 app that lived in the parent repo (`../app`) before removal. Target was `things-react/`, a
**self-contained** package meant to work when copied out and used as the root of a new repository; it has
since become the root of this repository directly. Nothing in it may import, reference, or symlink anything
outside it.

## Stack (all deps live in `package.json`)

| Ember dependency                                                                                  | React replacement                                                                                                                                                   |
| ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ember components / templates                                                                      | React 19 function components, TypeScript (`.tsx`)                                                                                                                   |
| ember-data models + `mixins/item-model`                                                           | plain TS types in `src/models/types.ts` + pure derived functions in `src/models/selectors.ts`                                                                       |
| services (data, item-selector, task-editor, tags-filter, clock) + `routes/application.js` actions | React context store in `src/state/` (`ThingsProvider` + hooks)                                                                                                      |
| router / `link-to` / `currentRouteName`                                                           | `view` state in the store (`useThings().view`, `setView`) — no router dependency                                                                                    |
| ember-svg-jar                                                                                     | `src/components/Icon` using `vite-plugin-svgr` (`import.meta.glob('../../assets/icons/*.svg', { query: '?react', eager: true })`)                                   |
| moment / ember-moment                                                                             | `date-fns`                                                                                                                                                          |
| ember-power-calendar                                                                              | custom `src/components/Calendar` built with date-fns that **emits the same `ember-power-calendar-*` class names** that `src/styles/components/calendar.css` targets |
| ember-basic-dropdown, ember-attacher (popovers/tooltips)                                          | `@floating-ui/react` — reuse existing CSS classes (`c-dropdown*`, `c-popover*`, `c-tooltip*`)                                                                       |
| ember-sortable                                                                                    | `@dnd-kit/core` + `@dnd-kit/sortable` + `@dnd-kit/utilities`                                                                                                        |
| ember-animated                                                                                    | `motion` (see [UX_IMPROVEMENTS.md](UX_IMPROVEMENTS.md))                                                                                                             |
| ember-autoresize                                                                                  | `react-textarea-autosize`                                                                                                                                           |
| ember-keyboard                                                                                    | `src/hooks/useKeyboard.ts` (small custom hook on `keydown`)                                                                                                         |
| ember-elsewhere (`to-elsewhere name="modal"`)                                                     | store `modal` state (`openModal({ title, body })`, `closeModal()`), rendered by `AppContainer` via `ModalDialog` + `createPortal`                                   |
| ember-concurrency / run loop                                                                      | `useEffect` / `setTimeout` / `setInterval`                                                                                                                          |
| `mixins/outside-click`                                                                            | `src/hooks/useOutsideClick.ts`                                                                                                                                      |
| helpers `format-date`, `filter-by-tags`, `is-selected`                                            | `src/utils/formatDate.ts`, `src/utils/filterByTags.ts`, `itemSelector.isSelected`                                                                                   |
| ember-truth-helpers / composable-helpers (`sort-by`, `filter-by`, `toggle`)                       | plain JS                                                                                                                                                            |
| class names                                                                                       | `clsx`                                                                                                                                                              |
| PostCSS (narwin-pack + `rem()` function)                                                          | `postcss.config.cjs` with `postcss-import`, `postcss-nested`, `postcss-functions` (same `rem`/`em` functions as `../ember-cli-build.js`)                            |
| Storybook                                                                                         | `storybook` + `@storybook/react-vite` (latest v10), `fn()` from `storybook/test`                                                                                    |

## Layout

```
. (repository root)
  package.json  tsconfig.json  vite.config.ts  postcss.config.cjs  .gitignore  README.md
  .storybook/main.ts  .storybook/preview.tsx  .storybook/preview-head.html (Google Fonts)
  src/
    index.ts                      # re-exports every component, the store, types
    styles/                       # copied VERBATIM from ../app/styles (index.css = app.css)
    assets/icons/*.svg            # copied from ../public/images/icons
    models/types.ts  models/selectors.ts
    state/ThingsProvider.tsx  state/hooks.ts  state/actions.ts (reducer)
    hooks/useOutsideClick.ts  hooks/useKeyboard.ts
    utils/formatDate.ts  utils/filterByTags.ts
    fixtures/sampleData.ts        # realistic tasks/projects/tags covering every view
    components/<PascalName>/<PascalName>.tsx
    components/<PascalName>/<PascalName>.stories.tsx
    components/<PascalName>/index.ts
```

## Data model (`src/models/types.ts`)

```ts
export type When = 'today' | 'upcoming' | 'anytime' | 'someday';
export type Status = 'new' | 'completed' | 'canceled';
export interface Subtask {
  id: string;
  name: string;
  isCompleted: boolean;
} // match shape used in ../app/components/subtasks-*.js
export interface Tag {
  id: string;
  name: string;
}
interface ItemBase {
  id: string;
  name: string;
  notes: string;
  order: string;
  status: Status;
  when: When;
  isDeleted: boolean;
  deadline: Date | null;
  upcomingAt: Date | null;
  processedAt: Date | null;
  deletedAt: Date | null;
  createdAt: Date;
  tagIds: string[];
}
// `order` is a fractional-indexing string key (`src/models/order.ts`), not a number — see DATA_MODEL.md §3.3.
export interface Task extends ItemBase {
  kind: 'task';
  subtasks: Subtask[];
  isInbox: boolean;
  projectId: string | null;
}
export interface Project extends ItemBase {
  kind: 'project';
}
export type Item = Task | Project;
export interface ThingsData {
  tasks: Task[];
  projects: Project[];
  tags: Tag[];
}
export type View =
  | 'inbox'
  | 'today'
  | 'upcoming'
  | 'anytime'
  | 'someday'
  | 'logbook'
  | 'trash'
  | { project: string };
```

`selectors.ts` ports every computed property from `../app/models/*.js` and `../app/mixins/item-model.js` as
pure functions taking `(item, data)` (e.g. `isShownInToday(task, data)`, `projectProgress(project, data)`,
`upcomingGroup(item)`, `logbookGroup(item)`), plus per-view list selectors mirroring `../app/controllers/*.js`.

## Store (`src/state/`)

`ThingsProvider({ initialData?, initialView?, onLocalChange?, syncRef?, children })` exposes via hooks:

- `useThings()` → `{ data, view, setView, actions, now, sync }` where `actions` mirrors every action in
  `../app/routes/application.js` (`markItemsAs`, `reorderItems`, `setItemsWhen`, `setItemsDeadline`,
  `moveTasksToInbox`, `moveTasksToProject`, `createTask`, `createProject`, `deleteItems`, `undeleteItems`,
  plus `updateTask(id, patch)`, `updateProject(id, patch)`, `createTag`, `setItemTags` as needed).
  Items passed to actions are ids or item objects — pick one (ids) and use it everywhere.
  `now` is the same clock value `useClock()` returns; `sync` is `{ applyRemoteUpsert, applyRemoteDelete,
replaceAll, mergeTag }` for applying changes from another device (see DATA_MODEL.md § Sync strategy).
- `useItemSelector()` → `{ items, isSelected, select, toggle, selectOnly, deselect, clear, hasItems, hasProjects }`
- `useTaskEditor()` → `{ task (draft copy | null), isEditing(id), edit(task), update(patch), changes(), clear() }`.
  `changes()` deep-diffs the draft against the snapshot taken by `edit()` and returns only the fields that
  changed, so a commit doesn't overwrite fields another device changed concurrently.
- `useTagsFilter()` → `{ items, isNoTagMode, isAllTagsMode, isSelected, select, toggle, selectOnly, deselect, clear, enableNoTagMode }`
- `useClock()` → current `Date`, refreshed every 30s.
- `useModal()` → `{ modal, openModal, closeModal }`.
- `useToast()` → `{ toast: {id, message, tone: 'warning' | 'info'} | null, showToast(message, {tone?}), dismissToast(id?) }`.
  No Ember original. One toast at a time — a new `showToast` call replaces whatever's showing. Rendered by
  `AppContainer` via `Toast` (`src/components/Toast`), portaled like `ModalDialog`.

`onLocalChange({ action, changes, prev, next })` (a `ThingsProvider` prop) fires once per local action with a
field-level diff (`diffThingsData`); `syncRef` is an imperative handle mirroring `useThings().sync` for non-React
adapter code. Together these are the outbound/inbound halves of the sync adapter contract — see DATA_MODEL.md
§ Sync strategy for the full contract and an adapter sketch. **Superseded:** the old "upcoming → today" timer
(`services/data.js`) that used to run inside the provider has been removed; that bucket is now derived at read
time from `now` (`isToday`/`isUpcoming`/`effectiveWhen` in `models/selectors.ts`) instead.

Persistence is out of scope (in-memory only), but keep the reducer pure so a persistence layer can be added.

## Component rules

1. One folder per Ember component, PascalCase: `app-container`→`AppContainer`, `items-task`→`ItemsTask`, etc.
   Template-only components (`actions-bar`, `list-placeholder`, `project-checkbox`, `task-info`) are components too.
2. Render **the same DOM structure and CSS class names** as the `.hbs` template so the copied CSS works unchanged.
   `classNames`/`classNameBindings` on the Ember component become classes on the root element
   (`isEditing` binding → `is-editing`, etc.). Only add CSS (in a new file under `src/styles/components/`,
   imported from `_all.css`) where a replaced library needs it.
3. Props: Ember `@args` / attrs become typed props. Callbacks passed with `(action ...)` become `onX`/verb props
   exactly as named in the Ember source (e.g. `stopEditing`, `toggleCheckbox`). Components that inject services
   use the store hooks instead.
4. Behavior parity: port event handlers (mouseDown, doubleClick, keyboard shortcuts, outside click) faithfully.
5. Each component has `index.ts` (`export * from './X'; export { default } from './X'`) and is re-exported from `src/index.ts`.
6. Stories: CSF3, `title: 'Components/<PascalName>'`, `tags: ['autodocs']`, at least a Default story plus one per
   meaningful state (e.g. completed/canceled/selected/editing/with deadline/empty). Use `fixtures/sampleData.ts`.
   Callback args use `fn()` from `storybook/test`. The global decorator in `.storybook/preview.tsx` wraps every
   story in `ThingsProvider`; stories may override via `parameters.things = { initialData, initialView }`.
   Play functions must `await` every assertion that follows an interaction (`waitFor`/`findBy*`), and wait for
   a component's effects (e.g. a listener it attaches) before interacting. `npm test` runs development React,
   which happens to flush synchronously; `storybook build` (and Chromatic) run production React, which doesn't.
   `npm run test:storybook-build` (in `mise run check:full`, the slow tier) renders every story from the built
   Storybook to catch this: run it whenever you add or change a play function.
7. No `any` unless unavoidable. Must pass `npm run typecheck` (`tsc --noEmit`).
8. Do not modify anything outside this package (originally `things-react/`, now the repository root).
