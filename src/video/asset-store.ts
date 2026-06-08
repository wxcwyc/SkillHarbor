import type { VideoAsset } from "./types";

const assets = new Map<string, VideoAsset>();

function cloneAsset(asset: VideoAsset) {
  return { ...asset };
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

export function createVideoAsset(input: Omit<VideoAsset, "id" | "createdAt" | "updatedAt">) {
  const timestamp = nowIso();
  const asset: VideoAsset = {
    id: makeId(),
    ...input,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
  assets.set(asset.id, asset);
  return cloneAsset(asset);
}

export function getVideoAsset(id: string) {
  const asset = assets.get(id);
  return asset ? cloneAsset(asset) : null;
}

export function updateVideoAsset(
  id: string,
  update: Partial<Omit<VideoAsset, "id" | "createdAt">>
) {
  const existing = assets.get(id);
  if (!existing) return null;

  const updated: VideoAsset = {
    ...existing,
    ...update,
    id: existing.id,
    createdAt: existing.createdAt,
    updatedAt: nextUpdatedAt(existing.updatedAt),
  };
  assets.set(id, updated);
  return cloneAsset(updated);
}

export function __resetVideoAssetStoreForTests() {
  assets.clear();
}
