import { useContext, useEffect, useState } from 'react';
import {
  ItemSelectorContext,
  ModalContext,
  TagsFilterContext,
  TaskEditorContext,
  ThingsContext,
  type ItemSelectorContextValue,
  type ModalContextValue,
  type TagsFilterContextValue,
  type TaskEditorContextValue,
  type ThingsContextValue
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

/** `../app/services/clock.js` — current `Date`, refreshed every 30s. */
export function useClock(): Date {
  const [date, setDate] = useState(() => new Date());

  useEffect(() => {
    const interval = setInterval(() => setDate(new Date()), 30000);
    return () => clearInterval(interval);
  }, []);

  return date;
}
