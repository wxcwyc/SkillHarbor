import type { VideoClassification } from "../types";

export const ENTITY_PROFILE_TYPES = [
  "game",
  "product",
  "person",
  "place",
  "series",
  "topic",
  "brand",
] as const;

export type EntityProfileType = (typeof ENTITY_PROFILE_TYPES)[number];

export const ENTITY_CANDIDATE_SOURCE_KINDS = [
  "title",
  "platform_metadata",
  "transcript",
  "ocr",
  "visual_summary",
  "supporting_context",
] as const;

export type EntityCandidateSourceKind = (typeof ENTITY_CANDIDATE_SOURCE_KINDS)[number];

export type EntityCandidateEvidence = {
  kind: EntityCandidateSourceKind;
  text: string;
  weight: number;
};

export type EntityCandidate = {
  candidateId: string;
  label: string;
  entityType: EntityProfileType;
  confidence: number;
  mentions: string[];
  sourceKinds: EntityCandidateSourceKind[];
  evidence: EntityCandidateEvidence[];
};

export type BuildEntityCandidatesInput = {
  analysisId: string;
  classification: Pick<VideoClassification, "contentType" | "confidence" | "reasons">;
  title?: string;
  platformMetadata?: Record<string, unknown>;
  transcriptText?: string;
  ocrText?: string[];
  visualSummary?: string;
  supportingSources?: Array<{
    entityName?: string;
    sourceTitle?: string;
    sourceUrl?: string;
  }>;
};

export type EntityProfile = {
  id: string;
  type: EntityProfileType;
  canonicalName: string;
  aliases: string[];
  officialSourceUrls: string[];
  status: "confirmed";
  confidence: number;
  confirmedBy?: string;
  confirmedAt: string;
  domainKey: string;
  reuseScope: "asset" | "entity";
  createdAt: string;
  updatedAt: string;
};

export type VideoAnalysisConfirmationRecord = {
  analysisId: string;
  assetId: string;
  classification: VideoClassification;
  entityProfileId: string;
  domainKey: string;
  reuseScope: "asset" | "entity";
  entity: {
    label: string;
    type: EntityProfileType;
    candidateId?: string;
  };
  confirmedBy?: string;
  confirmedAt: string;
  createdAt: string;
  updatedAt: string;
};

export type ConfirmAnalysisEntityInput = {
  analysisId: string;
  assetId: string;
  classification: VideoClassification;
  entity: {
    candidateId?: string;
    label: string;
    entityType: EntityProfileType;
    aliases?: string[];
    officialSourceUrls?: string[];
    confidence?: number;
  };
  confirmedBy?: string;
};
