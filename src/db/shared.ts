import { join } from "node:path";

import { createSqliteDatabase, type Database } from "./client";

export const DEFAULT_SHARED_DB_PATH = join(
  process.cwd(),
  ".data",
  "skillharbor.sqlite"
);

let sharedDatabase: Database | null = null;

function resolveSharedDbPath() {
  if (process.env.SKILLHARBOR_DB_PATH) {
    return process.env.SKILLHARBOR_DB_PATH;
  }

  const vitestWorkerId = process.env.VITEST_WORKER_ID ?? process.env.VITEST_POOL_ID;
  if (vitestWorkerId) {
    return join(process.cwd(), ".data", `skillharbor.vitest-${vitestWorkerId}.sqlite`);
  }

  return DEFAULT_SHARED_DB_PATH;
}

export function getSharedDatabase() {
  if (!sharedDatabase) {
    sharedDatabase = createSqliteDatabase(resolveSharedDbPath());
  }

  return sharedDatabase;
}

export function clearSharedDatabaseForTests() {
  sharedDatabase = null;
}
