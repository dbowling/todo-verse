import { useContext } from 'react';
import { resolvePreferences, type Preferences } from '../models/preferences';
import type { UserSettings } from '../models/types';
import {
  ItemSelectorContext,
  ModalContext,
  TagsFilterContext,
  TaskEditorContext,
  ThingsContext,
  ToastContext,
  type ItemSelectorContextValue,
  type ModalContextValue,
  type TagsFilterContextValue,
  type TaskEditorContextValue,
  type ThingsContextValue,
  type ToastContextValue
} from './ThingsProvider';

function useRequiredContext<T>(context: React.Context<T | null>, name: string): T {
  const value = useContext(context);
  if (!value) {
    throw new Error(`${name} must be used within a <ThingsProvider>`);
  }
  return value;
}

/** `../app/routes/application.js` model + actions, plus the `view` concept replacing the router. */
export function useThings(): ThingsContextValue {
  return useRequiredContext(ThingsContext, 'useThings');
}

/** `../app/services/item-selector.js` */
export function useItemSelector(): ItemSelectorContextValue {
  return useRequiredContext(ItemSelectorContext, 'useItemSelector');
}

/** `../app/services/task-editor.js` */
export function useTaskEditor(): TaskEditorContextValue {
  return useRequiredContext(TaskEditorContext, 'useTaskEditor');
}

/** `../app/services/tags-filter.js` */
export function useTagsFilter(): TagsFilterContextValue {
  return useRequiredContext(TagsFilterContext, 'useTagsFilter');
}

/** `ember-elsewhere` (`to-elsewhere name="modal"`) + `modal-dialog.js` */
export function useModal(): ModalContextValue {
  return useRequiredContext(ModalContext, 'useModal');
}

/** No Ember original, new for the sidebar/tag drop targets — a single transient toast
 * notification, replacing whatever's currently shown. */
export function useToast(): ToastContextValue {
  return useRequiredContext(ToastContext, 'useToast');
}

/** `../app/services/clock.js` — current `Date`, refreshed every 30s. Backed by `useThings().now` so
 * every consumer (including the selectors that derive the today/upcoming bucket) shares one clock. */
export function useClock(): Date {
  return useThings().now;
}

export interface PreferencesValue extends Preferences {
  /** One local action; `null` puts a preference back to its default (PREFERENCES.md PE2). */
  setPreferences(patch: Partial<UserSettings>): void;
}

/** PREFERENCES.md §5.1: the user's resolved preferences (defaults applied) plus the setter. Components that
 * need a preference read it here, never `data.settings` directly. */
export function usePreferences(): PreferencesValue {
  const { data, actions } = useThings();
  return { ...resolvePreferences(data.settings), setPreferences: actions.setPreferences };
}
