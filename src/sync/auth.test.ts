import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  devAutoLogin,
  handleUnauthorized,
  REFRESH_WITHIN_MS,
  refreshIfDue,
  startAuthRefreshSchedule,
  tokenExpiresWithin,
  type Clock
} from './auth';

// A minimal JWT with only the `exp` claim we care about — `getTokenPayload` (pocketbase SDK) just
// base64url-decodes the middle segment as JSON, so the header/signature segments can be anything.
function fakeToken(expSeconds: number | undefined): string {
  const payload = expSeconds === undefined ? {} : { exp: expSeconds };
  const base64url = (obj: object) =>
    Buffer.from(JSON.stringify(obj))
      .toString('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
  return `${base64url({ alg: 'HS256' })}.${base64url(payload)}.sig`;
}

function fixedClock(nowMs: number): Clock {
  return { now: () => nowMs };
}

interface FakeAuthStore {
  token: string;
  isValid: boolean;
  clear: ReturnType<typeof vi.fn>;
}

function fakePb(
  authStore: FakeAuthStore,
  authRefresh: () => Promise<unknown>,
  authWithPassword?: () => Promise<unknown>
) {
  return {
    authStore,
    collection: () => ({
      authRefresh,
      authWithPassword: authWithPassword ?? vi.fn()
    })
  } as unknown as import('pocketbase').default;
}

describe('tokenExpiresWithin', () => {
  const NOW = 1_000_000_000_000; // ms

  it('is false for an empty token', () => {
    expect(tokenExpiresWithin('', REFRESH_WITHIN_MS, fixedClock(NOW))).toBe(false);
  });

  it('is false for a token with no exp claim (never treated as expiring)', () => {
    expect(tokenExpiresWithin(fakeToken(undefined), REFRESH_WITHIN_MS, fixedClock(NOW))).toBe(
      false
    );
  });

  it('is false when exp is well beyond the window', () => {
    const exp = NOW / 1000 + 10 * 24 * 60 * 60; // 10 days out
    expect(tokenExpiresWithin(fakeToken(exp), REFRESH_WITHIN_MS, fixedClock(NOW))).toBe(false);
  });

  it('is true when exp falls within the window', () => {
    const exp = NOW / 1000 + 1 * 24 * 60 * 60; // 1 day out, window is 2 days
    expect(tokenExpiresWithin(fakeToken(exp), REFRESH_WITHIN_MS, fixedClock(NOW))).toBe(true);
  });

  it('is true when exp has already passed', () => {
    const exp = NOW / 1000 - 60;
    expect(tokenExpiresWithin(fakeToken(exp), REFRESH_WITHIN_MS, fixedClock(NOW))).toBe(true);
  });

  it('is false for an unparseable token (no exp to act on)', () => {
    expect(tokenExpiresWithin('not-a-jwt', REFRESH_WITHIN_MS, fixedClock(NOW))).toBe(false);
  });
});

describe('refreshIfDue', () => {
  const NOW = 1_000_000_000_000;

  it('skips when not signed in (no token)', async () => {
    const authRefresh = vi.fn();
    const pb = fakePb({ token: '', isValid: false, clear: vi.fn() }, authRefresh);
    expect(await refreshIfDue(pb, fixedClock(NOW))).toEqual({ type: 'skipped' });
    expect(authRefresh).not.toHaveBeenCalled();
  });

  it('skips when the token is not due for refresh', async () => {
    const farExp = NOW / 1000 + 10 * 24 * 60 * 60;
    const authRefresh = vi.fn();
    const pb = fakePb({ token: fakeToken(farExp), isValid: true, clear: vi.fn() }, authRefresh);
    expect(await refreshIfDue(pb, fixedClock(NOW))).toEqual({ type: 'skipped' });
    expect(authRefresh).not.toHaveBeenCalled();
  });

  it('refreshes when the token expires within the window', async () => {
    const soonExp = NOW / 1000 + 60 * 60; // 1 hour out
    const authRefresh = vi.fn().mockResolvedValue(undefined);
    const pb = fakePb({ token: fakeToken(soonExp), isValid: true, clear: vi.fn() }, authRefresh);
    expect(await refreshIfDue(pb, fixedClock(NOW))).toEqual({ type: 'refreshed' });
    expect(authRefresh).toHaveBeenCalledTimes(1);
  });

  it('clears the auth store and reports authRequired when authRefresh fails', async () => {
    const soonExp = NOW / 1000 + 60 * 60;
    const error = new Error('revoked');
    const authRefresh = vi.fn().mockRejectedValue(error);
    const clear = vi.fn();
    const pb = fakePb({ token: fakeToken(soonExp), isValid: true, clear }, authRefresh);
    expect(await refreshIfDue(pb, fixedClock(NOW))).toEqual({ type: 'authRequired', error });
    expect(clear).toHaveBeenCalledTimes(1);
  });
});

describe('handleUnauthorized', () => {
  it('resolves refreshed on success', async () => {
    const authRefresh = vi.fn().mockResolvedValue(undefined);
    const pb = fakePb({ token: 'x', isValid: true, clear: vi.fn() }, authRefresh);
    expect(await handleUnauthorized(pb)).toEqual({ type: 'refreshed' });
  });

  it('clears the store and resolves authRequired on failure (401 after refresh, §11/§13)', async () => {
    const error = new Error('expired');
    const authRefresh = vi.fn().mockRejectedValue(error);
    const clear = vi.fn();
    const pb = fakePb({ token: 'x', isValid: true, clear }, authRefresh);
    expect(await handleUnauthorized(pb)).toEqual({ type: 'authRequired', error });
    expect(clear).toHaveBeenCalledTimes(1);
  });
});

describe('devAutoLogin', () => {
  it('is a no-op when not enabled (production build)', async () => {
    const authWithPassword = vi.fn();
    const pb = fakePb({ token: '', isValid: false, clear: vi.fn() }, vi.fn(), authWithPassword);
    expect(await devAutoLogin(pb, { enabled: false, email: 'a@b.com', password: 'pw' })).toBe(
      false
    );
    expect(authWithPassword).not.toHaveBeenCalled();
  });

  it('is a no-op when already signed in with a valid token', async () => {
    const authWithPassword = vi.fn();
    const pb = fakePb({ token: 'x', isValid: true, clear: vi.fn() }, vi.fn(), authWithPassword);
    expect(await devAutoLogin(pb, { enabled: true, email: 'a@b.com', password: 'pw' })).toBe(true);
    expect(authWithPassword).not.toHaveBeenCalled();
  });

  it('is a no-op when credentials are missing', async () => {
    const authWithPassword = vi.fn();
    const pb = fakePb({ token: '', isValid: false, clear: vi.fn() }, vi.fn(), authWithPassword);
    expect(await devAutoLogin(pb, { enabled: true, email: undefined, password: undefined })).toBe(
      false
    );
    expect(authWithPassword).not.toHaveBeenCalled();
  });

  it('signs in with the dev credentials when enabled, signed out, and credentials are present', async () => {
    const authWithPassword = vi.fn().mockResolvedValue(undefined);
    const pb = fakePb({ token: '', isValid: false, clear: vi.fn() }, vi.fn(), authWithPassword);
    expect(
      await devAutoLogin(pb, { enabled: true, email: 'dev@toverse.test', password: 'pw' })
    ).toBe(true);
    expect(authWithPassword).toHaveBeenCalledWith('dev@toverse.test', 'pw');
  });
});

describe('startAuthRefreshSchedule', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  it('runs once on start, then again on every interval tick', async () => {
    const authRefresh = vi.fn().mockResolvedValue(undefined);
    const farExp = Date.now() / 1000 + 10 * 24 * 60 * 60; // never due — isolates the "did it run" count
    const pb = fakePb({ token: fakeToken(farExp), isValid: true, clear: vi.fn() }, authRefresh);
    const onEvent = vi.fn();

    const schedule = startAuthRefreshSchedule(pb, {
      onEvent,
      intervalMs: 1000,
      addResumeListener: () => () => {},
      addOnlineListener: () => () => {}
    });

    await vi.waitFor(() => expect(onEvent).toHaveBeenCalledTimes(1)); // on start
    expect(onEvent).toHaveBeenLastCalledWith({ type: 'skipped' });

    await vi.advanceTimersByTimeAsync(1000);
    expect(onEvent).toHaveBeenCalledTimes(2);

    schedule.stop();
    await vi.advanceTimersByTimeAsync(5000);
    expect(onEvent).toHaveBeenCalledTimes(2); // stopped — no more ticks
  });

  it('refreshNow runs the same check on demand', async () => {
    const authRefresh = vi.fn().mockResolvedValue(undefined);
    const farExp = Date.now() / 1000 + 10 * 24 * 60 * 60;
    const pb = fakePb({ token: fakeToken(farExp), isValid: true, clear: vi.fn() }, authRefresh);

    const schedule = startAuthRefreshSchedule(pb, {
      addResumeListener: () => () => {},
      addOnlineListener: () => () => {}
    });
    await vi.waitFor(() => expect(schedule).toBeDefined());

    const result = await schedule.refreshNow();
    expect(result).toEqual({ type: 'skipped' });
    schedule.stop();
  });

  it('registers and tears down the resume/online listeners it was given', () => {
    const authRefresh = vi.fn().mockResolvedValue(undefined);
    const pb = fakePb({ token: '', isValid: false, clear: vi.fn() }, authRefresh);
    const removeResume = vi.fn();
    const removeOnline = vi.fn();

    const schedule = startAuthRefreshSchedule(pb, {
      addResumeListener: () => removeResume,
      addOnlineListener: () => removeOnline
    });

    expect(removeResume).not.toHaveBeenCalled();
    expect(removeOnline).not.toHaveBeenCalled();
    schedule.stop();
    expect(removeResume).toHaveBeenCalledTimes(1);
    expect(removeOnline).toHaveBeenCalledTimes(1);
  });
});
