import { createHash } from "crypto";
import type { LocalVideoRecord } from "./types";

export type IngestInput = {
  originalFilename: string;
  mimeType: string;
  sizeBytes: number;
  storagePath: string;
  durationMs?: number;
};

export type IngestResult = {
  videoId: string;
  record: LocalVideoRecord;
};

export type IngestLocalVideoFn = (input: IngestInput) => Promise<IngestResult>;

const store = new Map<string, LocalVideoRecord>();

function computeLocalId(filename: string, sizeBytes: number): string {
  const hash = createHash("sha1").update(`${filename}:${sizeBytes}`).digest("hex").slice(0, 12);
  return `local:${hash}`;
}

function titleFromFilename(filename: string): string {
  return filename.replace(/\.[^.]+$/, "");
}

export async function ingestLocalVideo(input: IngestInput): Promise<IngestResult> {
  const { originalFilename, mimeType, sizeBytes, storagePath, durationMs } = input;
  const id = computeLocalId(originalFilename, sizeBytes);
  const now = new Date().toISOString();
  const existing = store.get(id);

  const record: LocalVideoRecord = {
    id,
    source: "local",
    originalFilename,
    mimeType,
    sizeBytes,
    durationMs,
    title: titleFromFilename(originalFilename),
    storagePath,
    transcriptStatus: "missing",
    version: existing ? existing.version + 1 : 1,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now
  };

  store.set(id, record);
  return { videoId: id, record };
}

export function getLocalVideoRecord(videoId: string): LocalVideoRecord | null {
  return store.get(videoId) ?? null;
}

export function __resetLocalIngestForTests(): void {
  store.clear();
}
