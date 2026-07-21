import { describe, expect, test } from "vitest";

import { viewport } from "../../app/layout";

describe("root layout", () => {
  test("uses the physical device width on mobile browsers", () => {
    expect(viewport).toMatchObject({ width: "device-width", initialScale: 1 });
  });
});
