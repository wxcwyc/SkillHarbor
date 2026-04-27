import { describe, expect, test } from "vitest";

import {
  describeDiscoveryFailure,
  type DiscoveryResult,
  mapUpstreamStatus
} from "../../src/discovery/status";
import type { DiscoveryCard } from "../../src/discovery/types";

describe("discovery integration status", () => {
  test("represents successful result sets without errors", () => {
    const result: DiscoveryResult<DiscoveryCard> = {
      items: [],
      error: null
    };

    expect(result.error).toBeNull();
    expect(result.items).toEqual([]);
  });

  test("maps upstream 403 into a forbidden status", () => {
    expect(mapUpstreamStatus(403)).toBe("forbidden");
  });

  test("describes missing api key in user-facing language", () => {
    expect(describeDiscoveryFailure("youtube", "missing_api_key")).toContain("API key");
  });
});
