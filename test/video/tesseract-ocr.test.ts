import { describe, expect, test, vi } from "vitest";

import { createTesseractFrameOcr, parseTesseractTsv } from "../../src/video/analysis/tesseract-ocr";

describe("optional Tesseract frame OCR", () => {
  test("parses text, confidence, and normalized regions from TSV", () => {
    const result = parseTesseractTsv([
      "level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext",
      "5\t1\t1\t1\t1\t1\t10\t20\t40\t10\t90\tVictory",
      "5\t1\t1\t1\t1\t2\t55\t20\t20\t10\t80\t3",
    ].join("\n"), 2_000);

    expect(result).toMatchObject({ timestampMs: 2_000, text: "Victory 3", confidence: 0.85 });
    expect(result?.regions).toHaveLength(2);
    expect(result?.regions.every((region) => region.x >= 0 && region.x <= 1)).toBe(true);
  });

  test("does not invoke OCR when no executable path is configured", async () => {
    const execFile = vi.fn();
    const runOcr = createTesseractFrameOcr({ executablePath: undefined, execFile });

    expect(await runOcr([{ timestampMs: 0, image: new Blob(), perceptualHash: "a" }])).toEqual([]);
    expect(execFile).not.toHaveBeenCalled();
  });
});
