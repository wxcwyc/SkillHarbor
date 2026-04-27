import type { MemoryDatabase } from "../db/client";
import { makeSource } from "../db/client";
import { getAllDefaultSources } from "../sources/default-sources";

export function refreshDefaultSources(db: MemoryDatabase) {
  for (const source of getAllDefaultSources()) {
    const exists = db.listSources().some((entry) => entry.key === source.key);
    if (exists) {
      continue;
    }

    db.insertSource(
      makeSource({
        key: source.key,
        name: source.name,
        type: source.topic,
        url: source.config.url
      })
    );
  }
}
