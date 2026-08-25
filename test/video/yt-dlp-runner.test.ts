import { mkdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

import {
  buildYtDlpInspectCommand,
  buildYtDlpSectionCommand,
  checkYtDlpHealth,
  downloadSectionWithYtDlp,
  inspectWithYtDlp,
} from "../../src/video/materialization/yt-dlp-runner";

describe("yt-dlp runner", () => {
  it("inspects one URL with host configuration disabled", async () => {
    const run = vi.fn().mockResolvedValue({
      stdout: JSON.stringify({ duration: 60, formats: [] }),
      stderr: "",
    });

    await expect(inspectWithYtDlp("https://www.youtube.com/watch?v=owned", { run }))
      .resolves.toMatchObject({ duration: 60 });
    expect(run).toHaveBeenCalledWith("yt-dlp", [
      "--ignore-config",
      "--no-playlist",
      "--skip-download",
      "--dump-single-json",
      "--no-warnings",
      "https://www.youtube.com/watch?v=owned",
    ], expect.objectContaining({ timeout: 30_000 }));
  });

  it("builds a bounded section download without shell interpolation", () => {
    const command = buildYtDlpSectionCommand({
      sourceUrl: "https://www.youtube.com/watch?v=owned",
      outputTemplate: "/srv/materialized/tmp/segment.%(ext)s",
      startMs: 8_000,
      endMs: 22_000,
      quality: "720p",
      maxBytes: 512 * 1024 * 1024,
    });

    expect(command.file).toBe("yt-dlp");
    expect(command.args).toContain("--ignore-config");
    expect(command.args).toContain("--no-playlist");
    expect(command.args).toContain("*8-22");
    expect(command.args).toContain("bv*[height<=720]+ba/b[height<=720]");
    expect(command.args).toContain("536870912");
    expect(command.args.at(-1)).toBe("https://www.youtube.com/watch?v=owned");
  });

  it("returns only a generated file inside the allowed directory", async () => {
    const allowedOutputDir = join(process.cwd(), ".data", "yt-dlp-runner-test");
    const outputPath = join(allowedOutputDir, "segment.mp4");
    mkdirSync(allowedOutputDir, { recursive: true });
    const run = vi.fn().mockImplementation(async () => {
      writeFileSync(outputPath, "media");
      return { stdout: `${outputPath}\n`, stderr: "" };
    });

    await expect(downloadSectionWithYtDlp({
      sourceUrl: "https://www.youtube.com/watch?v=owned",
      outputTemplate: join(allowedOutputDir, "segment.%(ext)s"),
      allowedOutputDir,
      startMs: 8_000,
      endMs: 22_000,
      quality: "720p",
    }, { run })).resolves.toEqual({
      inputPath: outputPath,
      inputStartMs: 0,
      inputEndMs: 14_000,
    });
  });

  it("rejects output reported outside the allowed directory", async () => {
    await expect(downloadSectionWithYtDlp({
      sourceUrl: "https://www.youtube.com/watch?v=owned",
      outputTemplate: "/srv/materialized/tmp/segment.%(ext)s",
      allowedOutputDir: "/srv/materialized/tmp",
      startMs: 0,
      endMs: 10_000,
      quality: "720p",
    }, {
      run: vi.fn().mockResolvedValue({ stdout: "/tmp/escaped.mp4\n", stderr: "" }),
    })).rejects.toThrow("invalid_download_output_path");
  });

  it("removes partial files when the extractor fails", async () => {
    const allowedOutputDir = join(process.cwd(), ".data", "yt-dlp-runner-cleanup-test");
    const partialPath = join(allowedOutputDir, "segment.mp4.part");
    mkdirSync(allowedOutputDir, { recursive: true });

    await expect(downloadSectionWithYtDlp({
      sourceUrl: "https://www.youtube.com/watch?v=owned",
      outputTemplate: join(allowedOutputDir, "segment.%(ext)s"),
      allowedOutputDir,
      startMs: 0,
      endMs: 10_000,
      quality: "720p",
    }, {
      run: vi.fn().mockImplementation(async () => {
        writeFileSync(partialPath, "partial");
        throw new Error("extractor failed");
      }),
    })).rejects.toThrow("extractor failed");
    expect(() => statSync(partialPath)).toThrow();
  });

  it("rejects unbounded or invalid ranges before execution", () => {
    expect(() => buildYtDlpSectionCommand({
      sourceUrl: "https://www.youtube.com/watch?v=owned",
      outputTemplate: "/srv/materialized/tmp/segment.%(ext)s",
      startMs: 0,
      endMs: 600_001,
      quality: "720p",
    })).toThrow("invalid_download_section_range");
  });

  it("exposes inspect command construction for health diagnostics", () => {
    expect(buildYtDlpInspectCommand({ sourceUrl: "https://youtu.be/owned", binaryPath: "/opt/yt-dlp" }))
      .toMatchObject({ file: "/opt/yt-dlp" });
  });

  it("reports the installed yt-dlp version without exposing other output", async () => {
    const run = vi.fn().mockResolvedValue({ stdout: "2026.08.01\n", stderr: "" });
    await expect(checkYtDlpHealth({ run })).resolves.toEqual({
      available: true,
      version: "2026.08.01",
    });
    expect(run).toHaveBeenCalledWith("yt-dlp", ["--ignore-config", "--version"],
      expect.objectContaining({ timeout: 10_000 }));
  });
});
