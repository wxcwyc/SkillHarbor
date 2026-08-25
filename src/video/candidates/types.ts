export type CampaignCandidate = {
  id: string;
  jobId: string;
  videoPortraitId: string;
  videoPortraitVersion: number;
  creativeBriefId: string;
  creativeBriefVersion: number;
  portraitSliceId: string;
  materializedSegmentId?: string;
  sourceAssetId: string;
  portraitTimelineUnitIds: string[];
  sourceOpportunityId?: string;
  startMs: number;
  endMs: number;
  role: string;
  title: string;
  reason: string;
  evidenceIds: string[];
  valueScores: Array<{ dimension: string; score: number; evidenceIds: string[] }>;
  objectiveScore: number;
  riskFlags: string[];
  riskScore: number;
  integrityConstraints: string[];
  status: "active" | "stale";
  staleReason?: string;
  createdAt: string;
};

export type SaveCampaignCandidateInput = Omit<CampaignCandidate, "id" | "status" | "staleReason" | "createdAt">;
