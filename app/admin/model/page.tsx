import React from "react";

import { getSharedDatabase } from "../../../src/db/shared";
import { listConnectionsOverview } from "../../../src/llm/auth/connection-overview";
import { ModelConnectionView } from "../../../src/ui/model-connection/model-connection-view";

export default async function AdminModelPage() {
  return (
    <ModelConnectionView connections={await listConnectionsOverview(getSharedDatabase())} />
  );
}
