import type { VideoContentType, VideoReuseScope } from "./types";

const CONTENT_PREFIX: Partial<Record<VideoContentType, string>> = {
  game: "game",
  short_drama: "drama",
  seeding: "product",
  product_review: "product",
  knowledge: "knowledge",
  local_life: "place",
  tutorial: "tutorial",
  interview: "interview",
  vlog: "vlog",
};

export function normalizeDomainSlug(value: string) {
  return value
    .trim()
    .toLowerCase()
    .replace(/['"]/g, "")
    .replace(/[^a-z0-9\u4e00-\u9fff]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function buildDomainKey(contentType: VideoContentType | undefined, domainLabel: string | undefined) {
  const slug = domainLabel ? normalizeDomainSlug(domainLabel) : "";
  if (!contentType || !slug) {
    return undefined;
  }
  return `${CONTENT_PREFIX[contentType] ?? contentType}:${slug}`;
}

export function parseTags(value: FormDataEntryValue | null | undefined) {
  if (typeof value !== "string") {
    return undefined;
  }
  const tags = value
    .split(/[，,、\n]/)
    .map((tag) => tag.trim())
    .filter(Boolean);
  return tags.length > 0 ? tags : undefined;
}

export function parseReuseScope(value: FormDataEntryValue | null | undefined): VideoReuseScope | undefined {
  return value === "asset" || value === "domain" || value === "global" ? value : undefined;
}
