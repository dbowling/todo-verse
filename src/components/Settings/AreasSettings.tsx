import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { closestCenter, DndContext, type DragEndEvent } from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  useSortable,
  verticalListSortingStrategy
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import clsx from 'clsx';
import {
  offset,
  flip,
  shift,
  useClick,
  useDismiss,
  useFloating,
  useInteractions
} from '@floating-ui/react';
import { areaTags } from '../../models/focus';
import type { Tag } from '../../models/types';
import { useSortableSensors } from '../../hooks/useSortableSensors';
import { Icon } from '../Icon';
import { NewAreaPrompt } from '../NewAreaPrompt';
import { ResponsivePopover } from '../ResponsivePopover';

// The "Areas" Settings section (AREAS_AND_OKRS.md §3.5, roadmap AF5), second after General (PREFERENCES PR6).
// Lists the areas in sidebar order. Each row renames inline (`onRename`), reorders by its handle
// (`onReorder`, one tag record per drag) and can stop being an area (`onDemote`). Below the list, **New Area**
// asks for a name (the same `NewAreaPrompt` the sidebar uses, shown inline here because Settings is itself the
// open dialog) and **Add an existing tag** picks a plain tag to promote. Pure and props-driven like
// `GeneralSettings`; `AreasSettingsLive` feeds it the store. Only shown while `area.focus` is on.

export interface AreasSettingsProps {
  /** Every tag; the areas and the plain tags are derived from it. */
  tags: Tag[];
  onRename(id: string, name: string): void;
  /** The area ids in their new displayed order. */
  onReorder(ids: string[]): void;
  onDemote(id: string): void;
  onPromote(id: string): void;
  onCreate(name: string): void;
}

interface AreaRowProps {
  tag: Tag;
  error: string | null;
  /** False when the rename was refused, and the field goes back to the old name. */
  onRename(name: string): boolean;
  onClearError(): void;
  onDemote(): void;
}

function AreaRow({ tag, error, onRename, onClearError, onDemote }: AreaRowProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: tag.id
  });
  const [draft, setDraft] = useState(tag.name);

  // A rename that arrives from elsewhere (or a refused one reverting) shows up in the field.
  useEffect(() => setDraft(tag.name), [tag.name]);

  // Set by Escape so the blur it causes does not commit the abandoned text.
  const cancelledRef = useRef(false);

  function commit() {
    if (cancelledRef.current) {
      cancelledRef.current = false;
      return;
    }
    const trimmed = draft.trim();
    if (trimmed === '' || trimmed === tag.name || !onRename(trimmed)) {
      setDraft(tag.name);
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) {
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      event.currentTarget.blur();
    } else if (event.key === 'Escape') {
      // Reverts the edit; the dialog stays open (its own Escape handling is a document listener).
      event.stopPropagation();
      cancelledRef.current = true;
      setDraft(tag.name);
      onClearError();
      event.currentTarget.blur();
    }
  }

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={clsx('c-areas-settings__row', { 'is-dragging': isDragging })}
      data-testid={`area-row-${tag.id}`}
    >
      <div
        className="c-areas-settings__handle js-handle"
        aria-label="Reorder"
        {...attributes}
        {...listeners}
      >
        <Icon name="handle" />
      </div>

      <input
        className="c-areas-settings__name"
        type="text"
        value={draft}
        aria-label={`Area name, ${tag.name}`}
        aria-invalid={error !== null}
        onChange={event => {
          setDraft(event.target.value);
          if (error !== null) {
            onClearError();
          }
        }}
        onBlur={commit}
        onKeyDown={handleKeyDown}
      />

      <button
        type="button"
        className="c-settings__button c-areas-settings__demote"
        onClick={onDemote}
      >
        Stop Using as Area
      </button>

      {error !== null && (
        <p className="c-areas-settings__error" role="alert">
          {error}
        </p>
      )}
    </li>
  );
}

export function AreasSettings({
  tags,
  onRename,
  onReorder,
  onDemote,
  onPromote,
  onCreate
}: AreasSettingsProps) {
  const areas = areaTags({ tags });
  const otherTags = tags.filter(tag => !tag.isArea).sort((a, b) => a.name.localeCompare(b.name));

  const [creating, setCreating] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [error, setError] = useState<{ id: string; message: string } | null>(null);
  const sensors = useSortableSensors();

  const { refs, floatingStyles, context } = useFloating({
    open: pickerOpen,
    onOpenChange: setPickerOpen,
    placement: 'bottom-start',
    middleware: [offset(4), flip(), shift({ padding: 8 })]
  });
  const click = useClick(context);
  const dismiss = useDismiss(context, { outsidePressEvent: 'mousedown' });
  const { getReferenceProps, getFloatingProps } = useInteractions([click, dismiss]);

  // Tag names are unique, compared trimmed and case-insensitively as `createTag`/`createArea` do, so a rename
  // onto another tag's name is refused here and the field goes back to the old name.
  function rename(tag: Tag, name: string): boolean {
    const wanted = name.toLowerCase();
    const clash = tags.some(
      other => other.id !== tag.id && other.name.trim().toLowerCase() === wanted
    );
    if (clash) {
      setError({ id: tag.id, message: `A tag named “${name}” already exists.` });
      return false;
    }
    setError(null);
    onRename(tag.id, name);
    return true;
  }

  function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over || active.id === over.id) {
      return;
    }
    const ids = areas.map(area => area.id);
    const from = ids.indexOf(String(active.id));
    const to = ids.indexOf(String(over.id));
    if (from === -1 || to === -1) {
      return;
    }
    onReorder(arrayMove(ids, from, to));
  }

  function promote(tag: Tag) {
    setPickerOpen(false);
    onPromote(tag.id);
  }

  return (
    <section className="c-areas-settings">
      {areas.length === 0 ? (
        <p className="c-settings__hint c-areas-settings__empty">
          Areas are tags that group your projects in the sidebar and power Focus.
        </p>
      ) : (
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
          <SortableContext
            items={areas.map(area => area.id)}
            strategy={verticalListSortingStrategy}
          >
            <ul className="c-areas-settings__list" aria-label="Areas">
              {areas.map(area => (
                <AreaRow
                  key={area.id}
                  tag={area}
                  error={error?.id === area.id ? error.message : null}
                  onRename={name => rename(area, name)}
                  onClearError={() => setError(null)}
                  onDemote={() => onDemote(area.id)}
                />
              ))}
            </ul>
          </SortableContext>
        </DndContext>
      )}

      {creating ? (
        <div
          className="c-areas-settings__new"
          onKeyDown={event => event.key === 'Escape' && event.stopPropagation()}
        >
          <NewAreaPrompt
            onCreate={name => {
              onCreate(name);
              setCreating(false);
            }}
            onCancel={() => setCreating(false)}
          />
        </div>
      ) : (
        <div className="c-areas-settings__actions">
          <button type="button" className="c-settings__button" onClick={() => setCreating(true)}>
            New Area
          </button>

          <button
            ref={refs.setReference}
            type="button"
            className="c-settings__button"
            disabled={otherTags.length === 0}
            aria-haspopup="menu"
            aria-expanded={pickerOpen}
            {...getReferenceProps()}
          >
            Add an existing tag
          </button>
        </div>
      )}

      <ResponsivePopover
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        anchor={{ refs, floatingStyles, getFloatingProps }}
        title="Add an existing tag"
        className="c-dropdown__content"
      >
        <div className="c-dropdown__content-inner">
          <div className="c-options c-areas-settings__picker" role="menu" aria-label="Tags">
            {otherTags.map(tag => (
              <div
                key={tag.id}
                role="menuitem"
                tabIndex={0}
                className="c-options__item"
                onClick={() => promote(tag)}
                onKeyDown={event => event.key === 'Enter' && promote(tag)}
              >
                <Icon name="tag" className="c-icon c-options__icon" />

                <div className="c-options__text">{tag.name}</div>
              </div>
            ))}
          </div>
        </div>
      </ResponsivePopover>
    </section>
  );
}

export default AreasSettings;
