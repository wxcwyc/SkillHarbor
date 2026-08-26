import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "vitest";

import { __resetRenderStoreForTests, createRenderArtifact, createRenderJob, getRenderJob, updateRenderJob } from "../../src/video/render/store";

const fixtureDir = join("/tmp", "skillharbor-render-route-test");

beforeEach(() => __resetRenderStoreForTests());
afterEach(() => rm(fixtureDir, { recursive: true, force: true }));

describe("video renders API", () => {
  test("returns render status without exposing the server path", async () => {
    await mkdir(fixtureDir, { recursive: true });
    const outputPath = join(fixtureDir, "output.mp4");
    const subtitlePath = join(fixtureDir, "subtitles.srt");
    await writeFile(outputPath, "video");
    await writeFile(subtitlePath, "subtitle");
    const job = createRenderJob({ outputPlanId: "output_api", outputPlanRevision: 3, jobId: "job_api", fingerprint: "fingerprint", aspectRatio: "9:16", subtitleMode: "burn_in", status: "completed", stage: "completed", progress: 1, retryable: false });
    const artifact = createRenderArtifact({ kind: "video", renderId: job.id, outputPlanId: "output_api", outputPlanRevision: 3, storagePath: outputPath, mimeType: "video/mp4", sizeBytes: 42, durationMs: 3_000, width: 1080, height: 1920 });
    const subtitle = createRenderArtifact({ kind: "subtitle", renderId: job.id, outputPlanId: "output_api", outputPlanRevision: 3, storagePath: subtitlePath, mimeType: "application/x-subrip", sizeBytes: 12, durationMs: 3_000, width: 0, height: 0 });
    updateRenderJob(job.id, { artifactId: artifact.id, artifactIds: [artifact.id, subtitle.id] });
    const route = await import("../../app/api/video/renders/[renderId]/route");
    const response = await route.GET(new Request("http://localhost"), { params: Promise.resolve({ renderId: job.id }) });
    const body = await response.json();
    expect(body).toMatchObject({ job: { id: job.id, status: "completed" }, artifact: { id: artifact.id, kind: "video", downloadUrl: `/api/video/artifacts/${artifact.id}` } });
    expect(body.artifacts).toEqual(expect.arrayContaining([expect.objectContaining({ id: subtitle.id, kind: "subtitle", downloadUrl: `/api/video/artifacts/${subtitle.id}` })]));
    expect(JSON.stringify(body)).not.toContain(outputPath);
  });

  test("serves artifact byte ranges", async () => {
    await mkdir(fixtureDir, { recursive: true });
    const path = join(fixtureDir, "output.mp4");
    await writeFile(path, Buffer.from("0123456789"));
    const job = createRenderJob({ outputPlanId: "output_api", outputPlanRevision: 1, jobId: "job_api", fingerprint: "range", aspectRatio: "16:9", subtitleMode: "sidecar", status: "completed", stage: "completed", progress: 1, retryable: false });
    const artifact = createRenderArtifact({ kind: "video", renderId: job.id, outputPlanId: "output_api", outputPlanRevision: 1, storagePath: path, mimeType: "video/mp4", sizeBytes: 10, durationMs: 1_000, width: 1920, height: 1080 });
    updateRenderJob(job.id, { artifactId: artifact.id, artifactIds: [artifact.id] });
    const route = await import("../../app/api/video/artifacts/[artifactId]/route");
    const response = await route.GET(new Request("http://localhost", { headers: { range: "bytes=2-5" } }), { params: Promise.resolve({ artifactId: artifact.id }) });
    expect(response.status).toBe(206);
    expect(response.headers.get("content-range")).toBe("bytes 2-5/10");
    expect(Buffer.from(await response.arrayBuffer()).toString()).toBe("2345");
  });

  test("marks a completed render retryable when its artifact file is missing", async () => {
    const job = createRenderJob({ outputPlanId: "output_missing", outputPlanRevision: 1, jobId: "job_api", fingerprint: "missing", aspectRatio: "16:9", subtitleMode: "burn_in", status: "completed", stage: "completed", progress: 1, retryable: false });
    const artifact = createRenderArtifact({ kind: "video", renderId: job.id, outputPlanId: "output_missing", outputPlanRevision: 1, storagePath: join(fixtureDir, "missing.mp4"), mimeType: "video/mp4", sizeBytes: 10, durationMs: 1_000, width: 1920, height: 1080 });
    updateRenderJob(job.id, { artifactId: artifact.id, artifactIds: [artifact.id] });
    const route = await import("../../app/api/video/artifacts/[artifactId]/route");

    const response = await route.GET(new Request("http://localhost"), { params: Promise.resolve({ artifactId: artifact.id }) });

    expect(response.status).toBe(410);
    expect(getRenderJob(job.id)).toMatchObject({ status: "failed", stage: "failed", retryable: true, error: "media_missing" });
  });

  test("does not advertise missing files as previewable render artifacts", async () => {
    const job = createRenderJob({ outputPlanId: "output_restore_missing", outputPlanRevision: 2, jobId: "job_api", fingerprint: "restore-missing", aspectRatio: "9:16", subtitleMode: "burn_in", status: "completed", stage: "completed", progress: 1, retryable: false });
    const artifact = createRenderArtifact({ kind: "video", renderId: job.id, outputPlanId: "output_restore_missing", outputPlanRevision: 2, storagePath: join(fixtureDir, "missing-preview.mp4"), mimeType: "video/mp4", sizeBytes: 10, durationMs: 1_000, width: 1080, height: 1920 });
    updateRenderJob(job.id, { artifactId: artifact.id, artifactIds: [artifact.id] });
    const route = await import("../../app/api/video/renders/[renderId]/route");

    const response = await route.GET(new Request("http://localhost"), {
      params: Promise.resolve({ renderId: job.id }),
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ artifact: null, artifacts: [] });
  });

  test("cancels a queued render through the status endpoint", async () => {
    const job = createRenderJob({ outputPlanId: "output_cancel", outputPlanRevision: 1, jobId: "job_api", fingerprint: "cancel", aspectRatio: "16:9", subtitleMode: "sidecar", status: "queued", stage: "queued", progress: 0, retryable: false });
    const route = await import("../../app/api/video/renders/[renderId]/route");
    const response = await route.PATCH(new Request("http://localhost", { method: "PATCH", body: JSON.stringify({ action: "cancel" }) }), { params: Promise.resolve({ renderId: job.id }) });
    expect(await response.json()).toMatchObject({ job: { status: "cancelled", stage: "cancelled" } });
  });
});
