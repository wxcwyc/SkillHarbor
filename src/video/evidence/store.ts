import {
  readJsonRecordFile,
  removeJsonRecordFile,
  videoOpsStorePath,
  writeJsonRecordFile,
} from "../persistence";
import { applyEvidenceSourcePolicy } from "./source-policy";
import type {
  CreateEvidenceRecordInput,
  EvidenceRecord,
  EvidenceSourceKind,
  UpdateEvidenceRecordInput,
} from "./types";
import {
  EVIDENCE_ADOPTION_STATES,
  EVIDENCE_FACT_KINDS,
  EVIDENCE_SOURCE_KINDS,
} from "./types";

const evidenceRecords = new Map<string, EvidenceRecord>();
const STORE_PATH = videoOpsStorePath("evidence-records.json");
let loaded = false;

function nowIso() {
  return new Date().toISOString();
}

function nextUpdatedAt(previous: string) {
  const timestamp = nowIso();
  if (timestamp !== previous) return timestamp;
  return new Date(new Date(previous).getTime() + 1).toISOString();
}

function makeId() {
  return `evidence_${Math.random().toString(36).slice(2, 10)}`;
}

function cloneEvidenceRecord(record: EvidenceRecord): EvidenceRecord {
  return structuredClone(record);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function normalizeOptionalString(value: unknown) {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function normalizeRequiredString(value: unknown, field: string) {
  const normalized = normalizeOptionalString(value);
  if (!normalized) {
    throw new Error(`${field} is required`);
  }
  return normalized;
}

function normalizeOptionalNumber(value: unknown, field: string) {
  if (value === undefined) return undefined;
  if (!isFiniteNumber(value)) {
    throw new Error(`${field} must be a finite number`);
  }
  return value;
}

function isEvidenceSourceKind(value: unknown): value is EvidenceSourceKind {
  return typeof value === "string" && EVIDENCE_SOURCE_KINDS.includes(value as EvidenceSourceKind);
}

function isAdoptionState(value: unknown): value is EvidenceRecord["adoptionState"] {
  return typeof value === "string" && EVIDENCE_ADOPTION_STATES.includes(value as EvidenceRecord["adoptionState"]);
}

function isFactKind(value: unknown): value is EvidenceRecord["factKind"] {
  return typeof value === "string" && EVIDENCE_FACT_KINDS.includes(value as EvidenceRecord["factKind"]);
}

function normalizeEvidenceRecordData(
  input: CreateEvidenceRecordInput,
  metadata: Pick<EvidenceRecord, "id" | "createdAt" | "updatedAt" | "isActive" | "deactivatedAt">,
): EvidenceRecord {
  if (!isEvidenceSourceKind(input.kind)) {
    throw new Error("kind is required");
  }

  const startMs = normalizeOptionalNumber(input.startMs, "startMs");
  const endMs = normalizeOptionalNumber(input.endMs, "endMs");
  if ((startMs !== undefined && startMs < 0) || (endMs !== undefined && endMs < 0)) {
    throw new Error("evidence timestamps cannot be negative");
  }
  if (startMs !== undefined && endMs !== undefined && endMs < startMs) {
    throw new Error("endMs must be greater than or equal to startMs");
  }

  const adoptionState = input.adoptionState ?? "pending";
  if (!isAdoptionState(adoptionState)) {
    throw new Error("adoptionState is invalid");
  }

  if (!isFactKind(input.factKind)) {
    throw new Error("factKind is invalid");
  }

  const normalized: EvidenceRecord = {
    id: metadata.id,
    jobId: normalizeOptionalString(input.jobId),
    assetId: normalizeOptionalString(input.assetId),
    analysisBundleId: normalizeOptionalString(input.analysisBundleId),
    kind: input.kind,
    sourceUrl: normalizeOptionalString(input.sourceUrl),
    sourceTitle: normalizeOptionalString(input.sourceTitle),
    entityName: normalizeOptionalString(input.entityName),
    text: normalizeRequiredString(input.text, "text"),
    startMs,
    endMs,
    capturedAt: normalizeRequiredString(input.capturedAt, "capturedAt"),
    trustLevel: "primary",
    factKind: input.factKind,
    adoptionState,
    confirmedAsFactAt: normalizeOptionalString(input.confirmedAsFactAt),
    isActive: metadata.isActive,
    deactivatedAt: normalizeOptionalString(metadata.deactivatedAt),
    createdAt: metadata.createdAt,
    updatedAt: metadata.updatedAt,
  };

  const sourcePolicy = applyEvidenceSourcePolicy({
    kind: normalized.kind,
    sourceUrl: normalized.sourceUrl,
    adoptionState: normalized.adoptionState,
    confirmedAsFactAt: normalized.confirmedAsFactAt,
  });

  return {
    ...normalized,
    trustLevel: sourcePolicy.trustLevel,
  };
}

function normalizeStoredEvidenceRecord(value: unknown) {
  if (!isRecord(value) || typeof value.id !== "string" || typeof value.createdAt !== "string") {
    return null;
  }

  const updatedAt =
    typeof value.updatedAt === "string" && value.updatedAt.trim().length > 0 ? value.updatedAt : value.createdAt;
  const isActive = typeof value.isActive === "boolean" ? value.isActive : true;

  try {
    return normalizeEvidenceRecordData(
      {
        jobId: value.jobId as string | undefined,
        assetId: value.assetId as string | undefined,
        analysisBundleId: value.analysisBundleId as string | undefined,
        kind: value.kind as EvidenceSourceKind,
        sourceUrl: value.sourceUrl as string | undefined,
        sourceTitle: value.sourceTitle as string | undefined,
        entityName: value.entityName as string | undefined,
        text: value.text as string,
        startMs: value.startMs as number | undefined,
        endMs: value.endMs as number | undefined,
        capturedAt: value.capturedAt as string,
        factKind: value.factKind as EvidenceRecord["factKind"],
        adoptionState: value.adoptionState as EvidenceRecord["adoptionState"] | undefined,
        confirmedAsFactAt: value.confirmedAsFactAt as string | undefined,
      },
      {
        id: value.id,
        createdAt: value.createdAt,
        updatedAt,
        isActive,
        deactivatedAt: value.deactivatedAt as string | undefined,
      },
    );
  } catch {
    return null;
  }
}

function ensureLoaded() {
  if (loaded) return;
  loaded = true;
  const records = readJsonRecordFile<unknown>(STORE_PATH);
  for (const record of Object.values(records)) {
    const normalized = normalizeStoredEvidenceRecord(record);
    if (!normalized) continue;
    evidenceRecords.set(normalized.id, normalized);
  }
}

function persist() {
  writeJsonRecordFile(
    STORE_PATH,
    Object.fromEntries([...evidenceRecords.entries()].map(([id, record]) => [id, cloneEvidenceRecord(record)])),
  );
}

function buildUpdatedRecord(existing: EvidenceRecord, update: UpdateEvidenceRecordInput) {
  return normalizeEvidenceRecordData(
    {
      jobId: update.jobId ?? existing.jobId,
      assetId: update.assetId ?? existing.assetId,
      analysisBundleId: update.analysisBundleId ?? existing.analysisBundleId,
      kind: update.kind ?? existing.kind,
      sourceUrl: update.sourceUrl ?? existing.sourceUrl,
      sourceTitle: update.sourceTitle ?? existing.sourceTitle,
      entityName: update.entityName ?? existing.entityName,
      text: update.text ?? existing.text,
      startMs: update.startMs ?? existing.startMs,
      endMs: update.endMs ?? existing.endMs,
      capturedAt: update.capturedAt ?? existing.capturedAt,
      factKind: update.factKind ?? existing.factKind,
      adoptionState: update.adoptionState ?? existing.adoptionState,
      confirmedAsFactAt: update.confirmedAsFactAt ?? existing.confirmedAsFactAt,
    },
    {
      id: existing.id,
      createdAt: existing.createdAt,
      updatedAt: nextUpdatedAt(existing.updatedAt),
      isActive: existing.isActive,
      deactivatedAt: existing.deactivatedAt,
    },
  );
}

export function createEvidenceRecord(input: CreateEvidenceRecordInput) {
  ensureLoaded();
  const timestamp = nowIso();
  const record = normalizeEvidenceRecordData(input, {
    id: makeId(),
    createdAt: timestamp,
    updatedAt: timestamp,
    isActive: true,
    deactivatedAt: undefined,
  });
  evidenceRecords.set(record.id, record);
  persist();
  return cloneEvidenceRecord(record);
}

export function getEvidenceRecord(id: string) {
  ensureLoaded();
  const record = evidenceRecords.get(id);
  return record ? cloneEvidenceRecord(record) : null;
}

export function deleteEvidenceRecord(id: string) {
  ensureLoaded();
  if (!evidenceRecords.delete(id)) return false;
  persist();
  return true;
}

export function listEvidenceRecords(
  filter: {
    jobId?: string;
    assetId?: string;
    analysisBundleId?: string;
    kind?: EvidenceSourceKind;
    includeInactive?: boolean;
  } = {},
) {
  ensureLoaded();
  return [...evidenceRecords.values()]
    .filter((record) => filter.includeInactive || record.isActive)
    .filter((record) => !filter.jobId || record.jobId === filter.jobId)
    .filter((record) => !filter.assetId || record.assetId === filter.assetId)
    .filter((record) => !filter.analysisBundleId || record.analysisBundleId === filter.analysisBundleId)
    .filter((record) => !filter.kind || record.kind === filter.kind)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .map(cloneEvidenceRecord);
}

export function updateEvidenceRecord(id: string, update: UpdateEvidenceRecordInput) {
  ensureLoaded();
  const existing = evidenceRecords.get(id);
  if (!existing) return null;

  const updated = buildUpdatedRecord(existing, update);
  evidenceRecords.set(id, updated);
  persist();
  return cloneEvidenceRecord(updated);
}

export function deactivateEvidenceRecord(id: string) {
  ensureLoaded();
  const existing = evidenceRecords.get(id);
  if (!existing) return null;
  if (!existing.isActive) {
    return cloneEvidenceRecord(existing);
  }

  const updated: EvidenceRecord = {
    ...existing,
    isActive: false,
    deactivatedAt: nowIso(),
    updatedAt: nextUpdatedAt(existing.updatedAt),
  };
  evidenceRecords.set(id, updated);
  persist();
  return cloneEvidenceRecord(updated);
}

export function reactivateEvidenceRecord(id: string) {
  ensureLoaded();
  const existing = evidenceRecords.get(id);
  if (!existing) return null;
  if (existing.isActive) {
    return cloneEvidenceRecord(existing);
  }

  const updated: EvidenceRecord = {
    ...existing,
    isActive: true,
    deactivatedAt: undefined,
    updatedAt: nextUpdatedAt(existing.updatedAt),
  };
  evidenceRecords.set(id, updated);
  persist();
  return cloneEvidenceRecord(updated);
}

export function __clearEvidenceMemoryForTests() {
  evidenceRecords.clear();
  loaded = false;
}

export function __resetEvidenceStoreForTests() {
  evidenceRecords.clear();
  loaded = true;
  removeJsonRecordFile(STORE_PATH);
}
