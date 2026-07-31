import { createPerformanceService } from "./performance-service";
import { getSharedPublishingDatabase } from "./shared-database";

export function getPerformanceRouteService() {
  return createPerformanceService({
    database: getSharedPublishingDatabase(),
    collect: () => {
      throw new Error("Provider requests are worker-only");
    },
  });
}
