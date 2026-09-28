import clsx from 'clsx';

// No Ember original, new for the sidebar/tag drop targets. The body of a confirmation dialog
// (dropping onto Logbook or Trash) — rendered inside `ModalDialog`/`Sheet` via `useModal().openModal`,
// the same way `SyncPanel`/`ShortcutsDialog` etc. are: this component owns only the message + two
// buttons, not the dialog chrome itself.

export interface ConfirmPromptProps {
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  /** A third choice between Cancel and the primary button (EM15's "Remove deadline"). Both props or
   * neither. */
  secondaryLabel?: string;
  onSecondary?: () => void;
  tone?: 'default' | 'danger';
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmPrompt({
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  secondaryLabel,
  onSecondary,
  tone = 'default',
  onConfirm,
  onCancel
}: ConfirmPromptProps) {
  return (
    <div className="c-confirm">
      <div className="c-confirm__message">{message}</div>

      <div className="c-confirm__actions">
        <button type="button" className="c-confirm__button" onClick={onCancel}>
          {cancelLabel}
        </button>
        {secondaryLabel && onSecondary && (
          <button type="button" className="c-confirm__button" onClick={onSecondary}>
            {secondaryLabel}
          </button>
        )}
        <button
          type="button"
          className={clsx(
            'c-confirm__button',
            `c-confirm__button--${tone === 'danger' ? 'danger' : 'primary'}`
          )}
          autoFocus
          onClick={onConfirm}
        >
          {confirmLabel}
        </button>
      </div>
    </div>
  );
}

export default ConfirmPrompt;
