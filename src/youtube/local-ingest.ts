import { createHash } from "crypto";
import { mkdir, readFile, writeFile } from "fs/promises";
import { existsSync, readFileSync, readdirSync, statSync, unlinkSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { videoOpsStorePath } from "../video/persistence";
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
export type BeginLocalVideoIngestResult = {
  result: IngestResult;
  rollback: () => Promise<void>;
};
export type BeginLocalVideoIngestFn = (input: IngestInput) => Promise<BeginLocalVideoIngestResult>;

const store = new Map<string, LocalVideoRecord>();
export const LOCAL_VIDEO_UPLOAD_DIR = videoOpsStorePath(join("media", "uploads"));
const LEGACY_LOCAL_VIDEO_UPLOAD_DIR = join(tmpdir(), "skillharbor-uploads");
const LOCAL_VIDEO_INDEX_PATH = join(LOCAL_VIDEO_UPLOAD_DIR, "local-videos.json");
const LEGACY_LOCAL_VIDEO_INDEX_PATH = join(LEGACY_LOCAL_VIDEO_UPLOAD_DIR, "local-videos.json");

type LocalVideoIndex = Record<string, LocalVideoRecord>;

function cloneLocalVideoRecord(record: LocalVideoRecord): LocalVideoRecord {
  return {
    ...record,
  };
}

function computeLocalId(filename: string, sizeBytes: number): string {
  const hash = createHash("sha1").update(`${filename}:${sizeBytes}`).digest("hex").slice(0, 12);
  return `local:${hash}`;
}

function titleFromFilename(filename: string): string {
  return filename.replace(/\.[^.]+$/, "");
}

export async function beginLocalVideoIngest(input: IngestInput): Promise<BeginLocalVideoIngestResult> {
  const { originalFilename, mimeType, sizeBytes, storagePath, durationMs } = input;
  await loadPersistedLocalVideos();
  const id = computeLocalId(originalFilename, sizeBytes);
  const now = new Date().toISOString();
  const existing = store.get(id);
  const previousRecord = existing ? cloneLocalVideoRecord(existing) : null;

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
  await persistLocalVideos();
  return {
    result: { videoId: id, record },
    rollback: async () => {
      await loadPersistedLocalVideos();
      if (previousRecord) {
        store.set(id, cloneLocalVideoRecord(previousRecord));
      } else {
        store.delete(id);
      }
      await persistLocalVideos();
    },
  };
}

export async function ingestLocalVideo(input: IngestInput): Promise<IngestResult> {
  const started = await beginLocalVideoIngest(input);
  return started.result;
}

export function getLocalVideoRecord(videoId: string): LocalVideoRecord | null {
  if (!store.has(videoId)) {
    loadPersistedLocalVideosSync();
  }
  return store.get(videoId) ?? recoverLegacyUploadRecord(videoId);
}

async function loadPersistedLocalVideos() {
  for (const path of [LEGACY_LOCAL_VIDEO_INDEX_PATH, LOCAL_VIDEO_INDEX_PATH]) {
    try {
      const raw = await readFile(path, "utf8");
      const parsed = JSON.parse(raw) as LocalVideoIndex;
      for (const record of Object.values(parsed)) store.set(record.id, record);
    } catch {
      // Missing or corrupt indexes should not block fresh uploads.
    }
  }
}

function loadPersistedLocalVideosSync() {
  try {
    for (const path of [LEGACY_LOCAL_VIDEO_INDEX_PATH, LOCAL_VIDEO_INDEX_PATH]) {
      if (!existsSync(path)) continue;
      const parsed = JSON.parse(readFileSync(path, "utf8")) as LocalVideoIndex;
      for (const record of Object.values(parsed)) store.set(record.id, record);
    }
  } catch {
    // Missing or corrupt local index should behave like an empty store.
  }
}

function recoverLegacyUploadRecord(videoId: string): LocalVideoRecord | null {
  try {
    for (const directory of [LOCAL_VIDEO_UPLOAD_DIR, LEGACY_LOCAL_VIDEO_UPLOAD_DIR]) {
      if (!existsSync(directory)) continue;
      for (const filename of readdirSync(directory)) {
      if (filename === "local-videos.json") {
        continue;
      }

      const storagePath = join(directory, filename);
      const fileStat = statSync(storagePath);
      if (!fileStat.isFile()) {
        continue;
      }

      const originalFilename = inferLegacyOriginalFilename(filename);
      const id = computeLocalId(originalFilename, fileStat.size);
      if (id !== videoId) {
        continue;
      }

      const timestamp = new Date(fileStat.mtimeMs).toISOString();
      const record: LocalVideoRecord = {
        id,
        source: "local",
        originalFilename,
        mimeType: inferVideoMimeType(originalFilename),
        sizeBytes: fileStat.size,
        title: titleFromFilename(originalFilename),
        storagePath,
        transcriptStatus: "missing",
        version: 1,
        createdAt: timestamp,
        updatedAt: timestamp
      };
      store.set(id, record);
      void persistLocalVideos().catch(() => undefined);
      return record;
      }
    }
  } catch {
    // Legacy recovery is best-effort; callers already handle a missing record.
  }

  return null;
}

function inferLegacyOriginalFilename(storedFilename: string): string {
  return storedFilename.replace(/^\d+-/, "");
}

function inferVideoMimeType(filename: string): string {
  const lower = filename.toLowerCase();
  if (lower.endsWith(".webm")) return "video/webm";
  if (lower.endsWith(".mov")) return "video/quicktime";
  if (lower.endsWith(".mkv")) return "video/x-matroska";
  if (lower.endsWith(".avi")) return "video/x-msvideo";
  return "video/mp4";
}

async function persistLocalVideos() {
  await mkdir(LOCAL_VIDEO_UPLOAD_DIR, { recursive: true });
  const index = Object.fromEntries(store.entries());
  await writeFile(LOCAL_VIDEO_INDEX_PATH, JSON.stringify(index, null, 2), "utf8");
}

export function __clearLocalIngestMemoryForTests(): void {
  store.clear();
}

export function __resetLocalIngestForTests(): void {
  store.clear();
  try {
    unlinkSync(LOCAL_VIDEO_INDEX_PATH);
  } catch {
    // ignore missing test index
  }
}
