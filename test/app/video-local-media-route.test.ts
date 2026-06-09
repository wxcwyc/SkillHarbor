import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { beforeEach, describe, expect, test } from "vitest";

import {
  __resetLocalIngestForTests,
  ingestLocalVideo,
} from "../../src/youtube/local-ingest";

beforeEach(() => __resetLocalIngestForTests());

describe("video local media api route", () => {
  test("streams a stored local upload", async () => {
    const dir = join(tmpdir(), "skillharbor-test-media");
    await mkdir(dir, { recursive: true });
    const storagePath = join(dir, "preview.mp4");
    await writeFile(storagePath, Buffer.from("fake-video"));
    const { videoId } = await ingestLocalVideo({
      originalFilename: "preview.mp4",
      mimeType: "video/mp4",
      sizeBytes: 10,
      storagePath,
    });
    const { GET } = await import("../../app/api/video/local-media/route");

    const response = await GET(
      new Request(`http://localhost/api/video/local-media?videoId=${encodeURIComponent(videoId)}`)
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("video/mp4");
    expect(Buffer.from(await response.arrayBuffer()).toString()).toBe("fake-video");
  });

  test("returns 404 for a missing local upload", async () => {
    const { GET } = await import("../../app/api/video/local-media/route");

    const response = await GET(
      new Request("http://localhost/api/video/local-media?videoId=local%3Amissing")
    );

    expect(response.status).toBe(404);
  });

  test("returns 416 for an unsatisfiable range request", async () => {
    const dir = join(tmpdir(), "skillharbor-test-media");
    await mkdir(dir, { recursive: true });
    const storagePath = join(dir, "range.mp4");
    await writeFile(storagePath, Buffer.from("12345"));
    const { videoId } = await ingestLocalVideo({
      originalFilename: "range.mp4",
      mimeType: "video/mp4",
      sizeBytes: 5,
      storagePath,
    });
    const { GET } = await import("../../app/api/video/local-media/route");

    const response = await GET(
      new Request(`http://localhost/api/video/local-media?videoId=${encodeURIComponent(videoId)}`, {
        headers: { range: "bytes=99-" },
      })
    );

    expect(response.status).toBe(416);
    expect(response.headers.get("content-range")).toBe("bytes */5");
  });
});
