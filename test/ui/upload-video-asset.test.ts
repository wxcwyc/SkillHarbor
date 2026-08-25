import { afterEach, describe, expect, test, vi } from "vitest";

import { uploadVideoAsset } from "../../src/ui/clip/upload-video-asset";

const OriginalXMLHttpRequest = global.XMLHttpRequest;

afterEach(() => {
  global.XMLHttpRequest = OriginalXMLHttpRequest;
});

describe("uploadVideoAsset", () => {
  test("posts the video form and reports computable upload progress", async () => {
    class MockXMLHttpRequest {
      static latest: MockXMLHttpRequest | null = null;
      upload = { onprogress: null as ((event: ProgressEvent) => void) | null };
      status = 0;
      response: unknown = null;
      responseType = "";
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      onabort: (() => void) | null = null;
      body: Document | XMLHttpRequestBodyInit | null = null;
      constructor() { MockXMLHttpRequest.latest = this; }
      open(method: string, url: string) {
        expect(method).toBe("POST");
        expect(url).toBe("/api/video/assets/upload");
      }
      send(body: Document | XMLHttpRequestBodyInit | null) { this.body = body; }
      abort() { this.onabort?.(); }
    }
    global.XMLHttpRequest = MockXMLHttpRequest as unknown as typeof XMLHttpRequest;
    const onProgress = vi.fn();

    const upload = uploadVideoAsset(
      new File(["video"], "demo.mp4", { type: "video/mp4" }),
      { pendingAssetId: "video_asset_pending", onProgress },
    );
    const request = MockXMLHttpRequest.latest!;
    request.upload.onprogress?.({ lengthComputable: true, loaded: 5, total: 10 } as ProgressEvent);
    expect(onProgress).toHaveBeenCalledWith({ loaded: 5, total: 10, percent: 50 });
    expect((request.body as FormData).get("pendingAssetId")).toBe("video_asset_pending");

    request.status = 200;
    request.response = { assetId: "video_asset_1" };
    request.onload?.();
    await expect(upload.promise).resolves.toEqual({ assetId: "video_asset_1" });
  });

  test("sends the online asset id when replacing its source with an uploaded file", async () => {
    class MockXMLHttpRequest {
      static latest: MockXMLHttpRequest | null = null;
      upload = { onprogress: null as ((event: ProgressEvent) => void) | null };
      status = 0;
      response: unknown = null;
      responseType = "";
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      onabort: (() => void) | null = null;
      body: Document | XMLHttpRequestBodyInit | null = null;
      constructor() { MockXMLHttpRequest.latest = this; }
      open() {}
      send(body: Document | XMLHttpRequestBodyInit | null) { this.body = body; }
      abort() { this.onabort?.(); }
    }
    global.XMLHttpRequest = MockXMLHttpRequest as unknown as typeof XMLHttpRequest;

    const upload = uploadVideoAsset(
      new File(["video"], "source.mp4", { type: "video/mp4" }),
      { replacementAssetId: "video_asset_online" },
    );
    const request = MockXMLHttpRequest.latest!;
    expect((request.body as FormData).get("replacementAssetId")).toBe("video_asset_online");
    request.status = 200;
    request.response = { assetId: "video_asset_online" };
    request.onload?.();
    await expect(upload.promise).resolves.toEqual({ assetId: "video_asset_online" });
  });
});
