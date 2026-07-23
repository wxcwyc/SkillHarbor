import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { beforeEach, describe, expect, test } from "vitest";

import {
  __clearLocalIngestMemoryForTests,
  __resetLocalIngestForTests,
  ingestLocalVideo,
  LOCAL_VIDEO_UPLOAD_DIR,
} from "../../src/youtube/local-ingest";

beforeEach(() => __resetLocalIngestForTests());

function localVideoId(filename: string, sizeBytes: number) {
  return `local:${createHash("sha1").update(`${filename}:${sizeBytes}`).digest("hex").slice(0, 12)}`;
}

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

  test("streams a local upload after the in-memory index is cleared", async () => {
    const dir = join(tmpdir(), "skillharbor-test-media");
    await mkdir(dir, { recursive: true });
    const storagePath = join(dir, "persisted-preview.mp4");
    await writeFile(storagePath, Buffer.from("persisted-video"));
    const { videoId } = await ingestLocalVideo({
      originalFilename: "persisted-preview.mp4",
      mimeType: "video/mp4",
      sizeBytes: 15,
      storagePath,
    });
    __clearLocalIngestMemoryForTests();
    const { GET } = await import("../../app/api/video/local-media/route");

    const response = await GET(
      new Request(`http://localhost/api/video/local-media?videoId=${encodeURIComponent(videoId)}`)
    );

    expect(response.status).toBe(200);
    expect(Buffer.from(await response.arrayBuffer()).toString()).toBe("persisted-video");
  });

  test("streams a legacy local upload that only exists on disk", async () => {
    await mkdir(LOCAL_VIDEO_UPLOAD_DIR, { recursive: true });
    const body = Buffer.from("legacy-route-video");
    const storagePath = join(LOCAL_VIDEO_UPLOAD_DIR, "1780995139820-route-legacy.mp4");
    await writeFile(storagePath, body);
    const videoId = localVideoId("route-legacy.mp4", body.length);
    __clearLocalIngestMemoryForTests();
    const { GET } = await import("../../app/api/video/local-media/route");

    const response = await GET(
      new Request(`http://localhost/api/video/local-media?videoId=${encodeURIComponent(videoId)}`)
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("video/mp4");
    expect(Buffer.from(await response.arrayBuffer()).toString()).toBe("legacy-route-video");
  });

  test("allows a browser to cancel a partial range stream without a late controller write", async () => {
    const dir = join(tmpdir(), "skillharbor-test-media");
    await mkdir(dir, { recursive: true });
    const body = Buffer.alloc(512 * 1024, 7);
    const storagePath = join(dir, "cancel-range.mp4");
    await writeFile(storagePath, body);
    const { videoId } = await ingestLocalVideo({
      originalFilename: "cancel-range.mp4",
      mimeType: "video/mp4",
      sizeBytes: body.length,
      storagePath,
    });
    const { GET } = await import("../../app/api/video/local-media/route");
    const response = await GET(new Request(
      `http://localhost/api/video/local-media?videoId=${encodeURIComponent(videoId)}`,
      { headers: { range: `bytes=0-${body.length - 1}` } },
    ));

    expect(response.status).toBe(206);
    const reader = response.body!.getReader();
    expect((await reader.read()).value?.byteLength).toBeGreaterThan(0);
    await expect(reader.cancel("preview changed")).resolves.toBeUndefined();
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
});
