import React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const navigation = vi.hoisted(() => ({ pathname: "/clip" }));

vi.mock("next/navigation", () => ({
  usePathname: () => navigation.pathname,
}));

import { AppNav } from "../../src/ui/app-nav";

afterEach(cleanup);

describe("AppNav", () => {
  it.each([
    ["/clip/publications", "发布运营"],
    ["/clip/insights", "发布运营"],
    ["/clip/video_asset_1", "剪辑"],
  ])("activates only the owning workspace for %s", (pathname, activeLabel) => {
    navigation.pathname = pathname;
    render(<AppNav />);

    expect(screen.getByRole("link", { name: activeLabel })).toHaveClass("active");
    const inactiveLabel = activeLabel === "发布运营" ? "剪辑" : "发布运营";
    expect(screen.getByRole("link", { name: inactiveLabel })).not.toHaveClass(
      "active",
    );
  });
});
