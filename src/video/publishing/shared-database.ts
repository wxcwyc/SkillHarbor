import { openPublishingDatabase, type PublishingDatabase } from "./database";

let sharedPublishingDatabase: PublishingDatabase | null = null;

export function getSharedPublishingDatabase(): PublishingDatabase {
  if (!sharedPublishingDatabase) {
    sharedPublishingDatabase = openPublishingDatabase();
  }
  return sharedPublishingDatabase;
}

export function closeSharedPublishingDatabase(): void {
  if (!sharedPublishingDatabase) {
    return;
  }
  sharedPublishingDatabase.close();
  sharedPublishingDatabase = null;
}

export function resetSharedPublishingDatabaseForTests(): void {
  closeSharedPublishingDatabase();
}
