export const EVIDENCE_SOURCE_KINDS = [
  "video",
  "platform",
  "official",
  "trusted",
  "user",
  "inference",
] as const;

export type EvidenceSourceKind = (typeof EVIDENCE_SOURCE_KINDS)[number];

export const EVIDENCE_TRUST_LEVELS = [
  "primary",
  "trusted_secondary",
  "user_asserted",
  "inferred",
] as const;

export type EvidenceTrustLevel = (typeof EVIDENCE_TRUST_LEVELS)[number];

export const EVIDENCE_ADOPTION_STATES = ["pending", "adopted", "rejected"] as const;

export type EvidenceAdoptionState = (typeof EVIDENCE_ADOPTION_STATES)[number];

export const EVIDENCE_FACT_KINDS = ["fact", "claim", "correction", "context", "constraint"] as const;

export type EvidenceFactKind = (typeof EVIDENCE_FACT_KINDS)[number];

export type EvidenceRecord = {
  id: string;
  jobId?: string;
  assetId?: string;
  analysisBundleId?: string;
  kind: EvidenceSourceKind;
  sourceUrl?: string;
  sourceTitle?: string;
  entityName?: string;
  text: string;
  startMs?: number;
  endMs?: number;
  capturedAt: string;
  trustLevel: EvidenceTrustLevel;
  factKind: EvidenceFactKind;
  adoptionState: EvidenceAdoptionState;
  confirmedAsFactAt?: string;
  isActive: boolean;
  deactivatedAt?: string;
  createdAt: string;
  updatedAt: string;
};

export type CreateEvidenceRecordInput = {
  jobId?: string;
  assetId?: string;
  analysisBundleId?: string;
  kind: EvidenceSourceKind;
  sourceUrl?: string;
  sourceTitle?: string;
  entityName?: string;
  text: string;
  startMs?: number;
  endMs?: number;
  capturedAt: string;
  factKind: EvidenceFactKind;
  adoptionState?: EvidenceAdoptionState;
  confirmedAsFactAt?: string;
};

export type UpdateEvidenceRecordInput = Partial<CreateEvidenceRecordInput>;
