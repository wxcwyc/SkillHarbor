import {
  readJsonRecordFile,
  removeJsonRecordFile,
  videoOpsStorePath,
  writeJsonRecordFile,
} from "../persistence";
import type {
  ConfirmAnalysisEntityInput,
  EntityProfile,
  VideoAnalysisConfirmationRecord,
} from "./types";

const ENTITY_PROFILE_STORE_PATH = videoOpsStorePath("entity-profiles.json");
const ANALYSIS_CONFIRMATION_STORE_PATH = videoOpsStorePath("analysis-confirmations.json");

const entityProfiles = new Map<string, EntityProfile>();
const confirmations = new Map<string, VideoAnalysisConfirmationRecord>();
let loaded = false;

function nowIso() {
  return new Date().toISOString();
}

function makeEntityId() {
  return `entity_profile_${Math.random().toString(36).slice(2, 10)}`;
}

function cloneProfile(profile: EntityProfile): EntityProfile {
  return structuredClone(profile);
}

function cloneConfirmation(record: VideoAnalysisConfirmationRecord): VideoAnalysisConfirmationRecord {
  return structuredClone(record);
}

function normalizeKey(value: string) {
  return value
    .trim()
    .toLowerCase()
    .replace(/['"]/g, "")
    .replace(/[^a-z0-9\u4e00-\u9fff]+/g, " ")
    .trim();
}

function uniqueStrings(values: string[]) {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}

function isEntityProfile(value: unknown): value is EntityProfile {
  return typeof value === "object" &&
    value !== null &&
    typeof (value as EntityProfile).id === "string" &&
    typeof (value as EntityProfile).type === "string" &&
    typeof (value as EntityProfile).canonicalName === "string" &&
    Array.isArray((value as EntityProfile).aliases) &&
    Array.isArray((value as EntityProfile).officialSourceUrls) &&
    typeof (value as EntityProfile).status === "string" &&
    typeof (value as EntityProfile).confidence === "number" &&
    ((value as EntityProfile).reuseScope === "asset" || (value as EntityProfile).reuseScope === "entity") &&
    typeof (value as EntityProfile).confirmedAt === "string" &&
    typeof (value as EntityProfile).domainKey === "string" &&
    typeof (value as EntityProfile).createdAt === "string" &&
    typeof (value as EntityProfile).updatedAt === "string";
}

function isConfirmationRecord(value: unknown): value is VideoAnalysisConfirmationRecord {
  return typeof value === "object" &&
    value !== null &&
    typeof (value as VideoAnalysisConfirmationRecord).analysisId === "string" &&
    typeof (value as VideoAnalysisConfirmationRecord).assetId === "string" &&
    typeof (value as VideoAnalysisConfirmationRecord).entityProfileId === "string" &&
    typeof (value as VideoAnalysisConfirmationRecord).domainKey === "string" &&
    typeof (value as VideoAnalysisConfirmationRecord).confirmedAt === "string" &&
    typeof (value as VideoAnalysisConfirmationRecord).createdAt === "string" &&
    typeof (value as VideoAnalysisConfirmationRecord).updatedAt === "string";
}

function ensureLoaded() {
  if (loaded) {
    return;
  }
  loaded = true;

  for (const record of Object.values(readJsonRecordFile<unknown>(ENTITY_PROFILE_STORE_PATH))) {
    if (isEntityProfile(record)) {
      entityProfiles.set(record.id, cloneProfile(record));
    }
  }

  for (const record of Object.values(readJsonRecordFile<unknown>(ANALYSIS_CONFIRMATION_STORE_PATH))) {
    if (isConfirmationRecord(record)) {
      confirmations.set(record.analysisId, cloneConfirmation(record));
    }
  }
}

function persistProfiles() {
  writeJsonRecordFile(
    ENTITY_PROFILE_STORE_PATH,
    Object.fromEntries([...entityProfiles.entries()].map(([id, profile]) => [id, cloneProfile(profile)])),
  );
}

function persistConfirmations() {
  writeJsonRecordFile(
    ANALYSIS_CONFIRMATION_STORE_PATH,
    Object.fromEntries([...confirmations.entries()].map(([id, confirmation]) => [id, cloneConfirmation(confirmation)])),
  );
}

function findMatchingProfile(type: EntityProfile["type"], label: string) {
  const normalized = normalizeKey(label);
  for (const profile of entityProfiles.values()) {
    if (profile.type !== type) {
      continue;
    }
    if (normalizeKey(profile.canonicalName) === normalized) {
      return profile;
    }
    if (profile.aliases.some((alias) => normalizeKey(alias) === normalized)) {
      return profile;
    }
  }
  return null;
}

export function confirmAnalysisEntity(input: ConfirmAnalysisEntityInput) {
  ensureLoaded();

  const timestamp = nowIso();
  const existing = findMatchingProfile(input.entity.entityType, input.entity.label);
  const aliases = uniqueStrings([input.entity.label, ...(input.entity.aliases ?? [])]);
  const officialSourceUrls = uniqueStrings(input.entity.officialSourceUrls ?? []);
  const confidence = input.entity.confidence ?? 0.9;
  const reuseScope = confidence >= 0.75 ? "entity" : "asset";

  const entityProfile: EntityProfile = existing ? {
    ...existing,
    canonicalName: input.entity.label,
    aliases: uniqueStrings([...existing.aliases, ...aliases]),
    officialSourceUrls: uniqueStrings([...existing.officialSourceUrls, ...officialSourceUrls]),
    confidence: Math.max(existing.confidence, confidence),
    reuseScope: existing.reuseScope === "entity" || reuseScope === "entity" ? "entity" : "asset",
    confirmedBy: input.confirmedBy ?? existing.confirmedBy,
    confirmedAt: timestamp,
    updatedAt: timestamp,
  } : (() => {
    const id = makeEntityId();
    return {
      id,
      type: input.entity.entityType,
      canonicalName: input.entity.label,
      aliases,
      officialSourceUrls,
      status: "confirmed",
      confidence,
      reuseScope,
      confirmedBy: input.confirmedBy,
      confirmedAt: timestamp,
      domainKey: `entity:${id}`,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
  })();

  entityProfiles.set(entityProfile.id, entityProfile);
  persistProfiles();

  const previousConfirmation = confirmations.get(input.analysisId);
  const confirmation: VideoAnalysisConfirmationRecord = {
    analysisId: input.analysisId,
    assetId: input.assetId,
    classification: structuredClone(input.classification),
    entityProfileId: entityProfile.id,
    domainKey: entityProfile.domainKey,
    reuseScope,
    entity: {
      label: input.entity.label,
      type: input.entity.entityType,
      candidateId: input.entity.candidateId,
    },
    confirmedBy: input.confirmedBy,
    confirmedAt: timestamp,
    createdAt: previousConfirmation?.createdAt ?? timestamp,
    updatedAt: timestamp,
  };
  confirmations.set(input.analysisId, confirmation);
  persistConfirmations();

  return {
    entityProfile: cloneProfile(entityProfile),
    confirmation: cloneConfirmation(confirmation),
  };
}

export function getEntityProfile(id: string) {
  ensureLoaded();
  const profile = entityProfiles.get(id);
  return profile ? cloneProfile(profile) : null;
}

export function getVideoAnalysisConfirmation(analysisId: string) {
  ensureLoaded();
  const confirmation = confirmations.get(analysisId);
  return confirmation ? cloneConfirmation(confirmation) : null;
}

export function __resetEntityProfileStoreForTests() {
  entityProfiles.clear();
  loaded = true;
  removeJsonRecordFile(ENTITY_PROFILE_STORE_PATH);
}

export function __resetVideoAnalysisConfirmationStoreForTests() {
  confirmations.clear();
  loaded = true;
  removeJsonRecordFile(ANALYSIS_CONFIRMATION_STORE_PATH);
}
