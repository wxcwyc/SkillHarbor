import type { Database } from "../../db/client";
import { refreshPreferredConnectionIfNeeded } from "./refresh-preferred-connection";
import {
  isSupportedModelConnectionAuthType,
  listConnectionsForUi,
  type SafeConnection
} from "./store";

export async function listConnectionsOverview(db: Database): Promise<SafeConnection[]> {
  await refreshPreferredConnectionIfNeeded(db);

  return listConnectionsForUi(db).filter((connection) =>
    isSupportedModelConnectionAuthType(connection.authType)
  );
}
