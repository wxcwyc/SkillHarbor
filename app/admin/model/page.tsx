import React from "react";

import { getSharedDatabase } from "../../../src/db/shared";
import { listConnectionsOverview } from "../../../src/llm/auth/connection-overview";
import { ModelConnectionView } from "../../../src/ui/model-connection/model-connection-view";
import { buildYoutubeAdminAiStatus } from "../../../src/youtube/admin-ai-status";

export default async function AdminModelPage() {
  const db = getSharedDatabase();

  return (
    <ModelConnectionView
      connections={await listConnectionsOverview(db)}
      youtubeAiStatus={await buildYoutubeAdminAiStatus({ db })}
    />
  );
}
