import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDb } from "../../src/server/storage/db.ts";
import { Store } from "../../src/server/storage/store.ts";
import { legacyCard } from "../helpers.ts";

/**
 * CHG-026: screens that show data only sessions from before can hold (Suspected pains and Solution
 * in mind cards, retired) run their server on a database file, so the test can add that old data
 * through a second connection, as a pre-CHG-026 session would have left it.
 */
export function legacyDb() {
  const dir = mkdtempSync(join(tmpdir(), "dc-legacy-"));
  const path = join(dir, "data.db");
  return {
    path,
    addCard(sessionId: string, step: 7 | 8, asked: string, answer: string) {
      const store = new Store(openDb(path));
      try {
        legacyCard(store, sessionId, step, asked, answer);
      } finally {
        store.db.close();
      }
    },
    cleanup() {
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
