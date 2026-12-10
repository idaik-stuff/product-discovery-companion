import type { Store } from "../storage/store.ts";

const API_KEY = "secret.api_key";

/**
 * The only module that reads or writes the API key (R7).
 * The key stays in the local database; outside this module only the masked form is used.
 */
export class KeyStore {
  constructor(private readonly store: Store) {}

  set(key: string | null): void {
    const value = key?.trim() ?? "";
    this.store.setSetting(API_KEY, value.length > 0 ? value : null);
  }

  /** Full key, for an API-key provider only. */
  reveal(): string | null {
    return this.store.getSetting(API_KEY);
  }

  masked(): string | null {
    const key = this.reveal();
    return key === null ? null : maskKey(key);
  }
}

/** Shows at most the last 4 characters, and none for short keys. */
export function maskKey(key: string): string {
  const tail = key.length >= 12 ? key.slice(-4) : "";
  return `••••••••${tail}`;
}
