// The adapter for the browser build and unsupported platforms (REMINDERS_SYNC.md §6.1, §9.1 step 1): its
// status is always `unavailable`, with a reason the Settings card can show, and every command that would
// need EventKit rejects with a clear error. Subscriptions are accepted and never fire, so callers don't
// need a special case.

import type { AuthorizationStatus, RemindersAdapter, Unsubscribe } from '../types';

export const DEFAULT_UNAVAILABLE_REASON = 'Available in the Mac app on macOS 14 or later';

export class UnavailableRemindersAdapter implements RemindersAdapter {
  readonly unavailableReason: string;

  constructor(reason: string = DEFAULT_UNAVAILABLE_REASON) {
    this.unavailableReason = reason;
  }

  async authorizationStatus(): Promise<AuthorizationStatus> {
    return 'unavailable';
  }

  async requestAccess(): Promise<AuthorizationStatus> {
    return 'unavailable';
  }

  lists(): Promise<never> {
    return this.reject('lists');
  }

  fetch(): Promise<never> {
    return this.reject('fetch');
  }

  save(): Promise<never> {
    return this.reject('save');
  }

  remove(): Promise<never> {
    return this.reject('remove');
  }

  open(): Promise<never> {
    return this.reject('open');
  }

  openPrivacySettings(): Promise<never> {
    return this.reject('openPrivacySettings');
  }

  onChanged(): Unsubscribe {
    return () => {};
  }

  onAuthorizationChanged(): Unsubscribe {
    return () => {};
  }

  private reject(operation: string): Promise<never> {
    return Promise.reject(
      new Error(`Apple Reminders is unavailable (${this.unavailableReason}): cannot ${operation}`)
    );
  }
}
