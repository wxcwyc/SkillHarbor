import { beforeEach, describe, expect, test, vi } from "vitest";

const uploadVideoFromFormDataMock = vi.hoisted(() => vi.fn());

vi.mock("../../src/video/upload", async () => {
  const actual = await vi.importActual<typeof import("../../src/video/upload")>(
    "../../src/video/upload",
  );
  return {
    ...actual,
    uploadVideoFromFormData: uploadVideoFromFormDataMock,
  };
});

function makeFormData(filename: string, type: string, sizeBytes = 32): FormData {
  const blob = new Blob(["x".repeat(sizeBytes)], { type });
  const formData = new FormData();
  formData.append("file", blob, filename);
  return formData;
}

beforeEach(() => {
  uploadVideoFromFormDataMock.mockReset();
});

describe("video asset upload api route", () => {
  test("accepts multipart form data and returns the shared upload payload", async () => {
    const { POST } = await import("../../app/api/video/assets/upload/route");
    const formData = makeFormData("route-upload.mp4", "video/mp4", 48);
    uploadVideoFromFormDataMock.mockResolvedValue({
      videoId: "local:route123",
      assetId: "video_asset_route123",
      asset: {
        id: "video_asset_route123",
        source: "local",
        inputType: "upload",
        ingestStatus: "ready",
        needsUpload: false,
      },
    });

    const response = await POST({
      formData: async () => formData,
    } as Request);
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(uploadVideoFromFormDataMock).toHaveBeenCalledWith(formData);
    expect(payload).toMatchObject({
      videoId: "local:route123",
      assetId: "video_asset_route123",
      asset: {
        id: "video_asset_route123",
        source: "local",
        inputType: "upload",
      },
    });
  });

  test("maps upload service contract errors to the response status", async () => {
    const { POST } = await import("../../app/api/video/assets/upload/route");
    const { UploadVideoError } = await import("../../src/video/upload");
    uploadVideoFromFormDataMock.mockRejectedValue(
      new UploadVideoError(409, "Pending upload asset is not waiting for upload: video_asset_ready123"),
    );

    const response = await POST({
      formData: async () => makeFormData("ready.mp4", "video/mp4"),
    } as Request);

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toEqual({
      error: "Pending upload asset is not waiting for upload: video_asset_ready123",
    });
  });
});
