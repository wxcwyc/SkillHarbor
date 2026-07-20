import { normalizeVideoAsset, type VideoAsset } from "./types";
import { existsSync } from "node:fs";
import {
  readJsonRecordFile,
  removeJsonRecordFile,
  videoOpsStorePath,
  writeJsonRecordFile,
} from "./persistence";

const assets = new Map<string, VideoAsset>();
const STORE_PATH = videoOpsStorePath("assets.json");
let loaded = false;

type VideoAssetUpdate = Partial<Omit<VideoAsset, "id" | "createdAt">>;

function cloneAsset(asset: VideoAsset) {
  return {
    ...asset,
    capabilities: asset.capabilities ? { ...asset.capabilities } : undefined,
    warnings: asset.warnings ? [...asset.warnings] : undefined,
    tags: asset.tags ? [...asset.tags] : undefined,
    platformMetadata: asset.platformMetadata ? { ...asset.platformMetadata } : undefined,
  };
}

function nowIso() {
  return new Date().toISOString();
}

function nextUpdatedAt(previous: string) {
  const timestamp = nowIso();
  if (timestamp !== previous) return timestamp;
  return new Date(new Date(previous).getTime() + 1).toISOString();
}

function makeId() {
  return `video_asset_${Math.random().toString(36).slice(2, 10)}`;
}

function ensureLoaded() {
  if (loaded) return;
  loaded = true;
  const records = readJsonRecordFile<VideoAsset>(STORE_PATH);
  let normalizedAny = false;
  for (const asset of Object.values(records)) {
    let normalized = normalizeVideoAsset(asset);
    if (normalized.storagePath && !existsSync(normalized.storagePath)) {
      const warning = "media_missing";
      normalized = normalizeVideoAsset({
        ...normalized,
        mediaStatus: "failed",
        ingestStatus: "failed",
        lastError: warning,
        warnings: [...new Set([...(normalized.warnings ?? []), warning])],
      });
    }
    assets.set(normalized.id, normalized);
    if (normalized !== asset) {
      normalizedAny = true;
    }
  }

  if (normalizedAny) {
    persist();
  }
}

function persist() {
  writeJsonRecordFile(STORE_PATH, Object.fromEntries(assets.entries()));
}

function buildUpdatedAsset(existing: VideoAsset, update: VideoAssetUpdate) {
  const mergedUpdate = { ...update };
  if (update.capabilities) {
    if (update.metadataStatus === undefined) {
      mergedUpdate.metadataStatus = update.capabilities.metadata;
    }
    if (update.transcriptStatus === undefined) {
      mergedUpdate.transcriptStatus = update.capabilities.transcript;
    }
    if (update.mediaStatus === undefined) {
      mergedUpdate.mediaStatus = update.capabilities.media;
    }
  }

  return normalizeVideoAsset({
    ...existing,
    ...mergedUpdate,
    id: existing.id,
    createdAt: existing.createdAt,
    updatedAt: nextUpdatedAt(existing.updatedAt),
  });
}

export function createVideoAsset(input: Omit<VideoAsset, "id" | "createdAt" | "updatedAt">) {
  ensureLoaded();
  const timestamp = nowIso();
  const asset = normalizeVideoAsset({
    id: makeId(),
    ...input,
    createdAt: timestamp,
    updatedAt: timestamp,
  });
  assets.set(asset.id, asset);
  persist();
  return cloneAsset(asset);
}

export function getVideoAsset(id: string) {
  ensureLoaded();
  const asset = assets.get(id);
  return asset ? cloneAsset(asset) : null;
}

export function findVideoAssetBySourceAndPlatformVideoId(
  source: VideoAsset["source"],
  platformVideoId: string,
) {
  ensureLoaded();
  for (const asset of assets.values()) {
    if (asset.source === source && asset.platformVideoId === platformVideoId) {
      return cloneAsset(asset);
    }
  }

  return null;
}

export function listVideoAssets(filter: { domainKey?: string; contentType?: string } = {}) {
  ensureLoaded();
  return [...assets.values()]
    .filter((asset) => !filter.domainKey || asset.domainKey === filter.domainKey)
    .filter((asset) => !filter.contentType || asset.contentType === filter.contentType)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .map(cloneAsset);
}

export function updateVideoAsset(
  id: string,
  update: VideoAssetUpdate
) {
  ensureLoaded();
  const existing = assets.get(id);
  if (!existing) return null;

  const updated = buildUpdatedAsset(existing, update);
  assets.set(id, updated);
  persist();
  return cloneAsset(updated);
}

export function compareAndSetVideoAsset(
  id: string,
  predicate: (asset: VideoAsset) => boolean,
  update: VideoAssetUpdate,
) {
  ensureLoaded();
  const existing = assets.get(id);
  if (!existing || !predicate(existing)) {
    return null;
  }

  const updated = buildUpdatedAsset(existing, update);
  assets.set(id, updated);
  persist();
  return {
    previous: cloneAsset(existing),
    current: cloneAsset(updated),
  };
}

export function replaceVideoAsset(id: string, asset: VideoAsset) {
  ensureLoaded();
  const restored = cloneAsset(asset);
  assets.set(id, restored);
  persist();
  return cloneAsset(restored);
}

export function __clearVideoAssetMemoryForTests() {
  assets.clear();
  loaded = false;
}

export function __resetVideoAssetStoreForTests() {
  assets.clear();
  loaded = true;
  removeJsonRecordFile(STORE_PATH);
}
