import { useState } from 'react';
import type { FormEvent } from 'react';
import clsx from 'clsx';

// No Ember original — new for Toverse's B6 (SYNC_DESIGN.md §13, ROADMAP.md's B6 row). A full-screen
// centered sign-in form: email + password only (no signup, no password reset — ROADMAP's "Signups: Only
// the owner" decision means accounts are created in the PocketBase admin UI). Rendered by `SyncedApp`
// full-screen when no user is known at all, or as a blocking overlay atop the still-mounted app when a
// signed-in session's token is refused (`SyncEngine`'s `authRequired` phase) — either way, this component
// itself doesn't know or care which; it only takes an `onSubmit` that resolves on success and rejects
// with an `Error` whose `message` is shown inline.

export interface LoginScreenProps {
  /** Calls `pb.collection('users').authWithPassword(email, password)` (or a test double). A rejection's
   * `Error.message` is shown as the inline error; anything else falls back to a generic message. */
  onSubmit(email: string, password: string): Promise<void>;
  /** `SyncedApp` passes `true` when this is shown as a blocking overlay atop the still-mounted app (an
   * `authRequired` session, §13) rather than as the only thing on the page (no session known at all). Adds
   * `--overlay` so it can be positioned `fixed` above everything else instead of filling the viewport in
   * place. Defaults to `false`. */
  overlay?: boolean;
}

export function LoginScreen({ onSubmit, overlay = false }: LoginScreenProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // A successful `onSubmit` normally causes the caller to unmount/replace this screen (a new user id, or
  // the overlay closing) before this function's `await` even resolves; there's nothing to reset in that
  // case. Only the rejection path needs to update state, since it means this screen is still showing.
  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await onSubmit(email, password);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Sign-in failed. Check your email and password.'
      );
      setBusy(false);
    }
  }

  return (
    <div
      className={clsx('c-login-screen', overlay && 'c-login-screen--overlay')}
      role={overlay ? 'dialog' : undefined}
      aria-modal={overlay || undefined}
    >
      <form className="c-login-screen__form" onSubmit={event => void handleSubmit(event)}>
        <h1 className="c-login-screen__title">Toverse</h1>
        <div className="c-login-screen__field">
          <label className="c-login-screen__label" htmlFor="login-screen-email">
            Email
          </label>
          <input
            id="login-screen-email"
            className="c-login-screen__input"
            type="email"
            name="email"
            autoComplete="username"
            autoFocus
            required
            disabled={busy}
            value={email}
            onChange={event => setEmail(event.target.value)}
          />
        </div>
        <div className="c-login-screen__field">
          <label className="c-login-screen__label" htmlFor="login-screen-password">
            Password
          </label>
          <input
            id="login-screen-password"
            className="c-login-screen__input"
            type="password"
            name="password"
            autoComplete="current-password"
            required
            disabled={busy}
            value={password}
            onChange={event => setPassword(event.target.value)}
          />
        </div>
        {error && (
          <p className="c-login-screen__error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="c-login-screen__submit" disabled={busy}>
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
    </div>
  );
}

export default LoginScreen;
