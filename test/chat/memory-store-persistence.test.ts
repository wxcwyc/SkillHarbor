import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { afterEach, describe, expect, test } from "vitest";

import { createSqliteDatabase } from "../../src/db/client";
import { createPersistentPreferenceStore } from "../../src/chat/memory-store";

const tempDirs: string[] = [];

function makeTempDbPath() {
  const dir = mkdtempSync(join(tmpdir(), "skillharbor-pref-"));
  tempDirs.push(dir);
  return join(dir, "skillharbor.sqlite");
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe("persistent preference store", () => {
  test("persists learned lifestyle preferences across sqlite database instances", () => {
    const dbPath = makeTempDbPath();
    const firstDb = createSqliteDatabase(dbPath);
    const firstStore = createPersistentPreferenceStore(firstDb);

    firstStore.observeFromMessage("在上海推荐个川菜馆，预算100以内");
    firstStore.observeFromMessage("还是在上海，想吃川菜，预算100以内");

    const secondDb = createSqliteDatabase(dbPath);
    const secondStore = createPersistentPreferenceStore(secondDb);
    const snapshot = secondStore.recall();

    expect(snapshot.city).toBe("上海");
    expect(snapshot.cuisine).toBe("川菜");
    expect(snapshot.budget).toBe("100以内");
  });
});
