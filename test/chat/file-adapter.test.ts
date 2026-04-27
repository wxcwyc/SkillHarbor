import { describe, expect, test, vi } from "vitest";

import { executeFileOpen, prepareFileOpenProposal } from "../../src/chat/adapters/file-adapter";

describe("file adapter", () => {
  test("resolves candidate files before any open action", async () => {
    const adapter = {
      findFiles: vi.fn(async (query: string) => [
        {
          path: `/workspace/${query}`,
          name: query
        },
        {
          path: "/workspace/archive/季度复盘-old.pdf",
          name: "季度复盘-old.pdf"
        }
      ]),
      openFile: vi.fn(async (path: string) => ({
        path
      }))
    };

    const result = await prepareFileOpenProposal({
      fileQuery: "季度复盘.pdf",
      adapter
    });

    expect(adapter.findFiles).toHaveBeenCalledWith("季度复盘.pdf");
    expect(result.matches).toHaveLength(2);
    expect(result.selected?.path).toBe("/workspace/季度复盘.pdf");
    expect(adapter.openFile).not.toHaveBeenCalled();
  });

  test("opens a resolved file only when execution is confirmed", async () => {
    const adapter = {
      findFiles: vi.fn(async () => []),
      openFile: vi.fn(async (path: string) => ({
        path
      }))
    };

    const result = await executeFileOpen({
      path: "/workspace/季度复盘.pdf",
      adapter
    });

    expect(adapter.openFile).toHaveBeenCalledWith("/workspace/季度复盘.pdf");
    expect(result.path).toBe("/workspace/季度复盘.pdf");
  });
});
