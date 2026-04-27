import {
  makeAgentRun,
  makeItem,
  makeQuery,
  type MemoryDatabase
} from "../db/client";
import type { DiscoveryAgentResult } from "../agents/types";

export function storeSearchRun(input: {
  db: MemoryDatabase;
  queryText: string;
  topic: string;
  agentResult: DiscoveryAgentResult;
}) {
  const query = makeQuery({
    text: input.queryText,
    topicKey: input.topic
  });
  input.db.insertQuery(query);

  const run = makeAgentRun({
    queryId: query.id,
    topicKey: input.topic,
    agentType: input.agentResult.agentType
  });
  run.status = "completed";
  input.db.insertAgentRun(run);

  const items = input.agentResult.items.map((item) => {
    const record = makeItem({
      sourceKey: item.source,
      topicKey: input.topic,
      title: item.title,
      url: item.link
    });
    input.db.insertItem(record);
    return record;
  });

  return {
    query,
    run,
    items
  };
}
