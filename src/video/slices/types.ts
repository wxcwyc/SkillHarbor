export type PortraitSlice = {
  id: string;
  jobId: string;
  videoPortraitId: string;
  videoPortraitVersion: number;
  sourceAssetId: string;
  portraitTimelineUnitIds: string[];
  sourceOpportunityId?: string;
  startMs: number;
  endMs: number;
  role: string;
  semanticSummary: string;
  evidenceIds: string[];
  valueDimensions: string[];
  valueScores: Array<{ dimension: string; score: number; evidenceIds: string[] }>;
  suggestedUses: Array<"hook" | "context" | "proof" | "payoff" | "transition">;
  enabled: boolean;
  qualityScore: number;
  integrityRisk: {
    constraints: string[];
    riskFlags: string[];
    avoidReasons: string[];
  };
  createdAt: string;
};

export type SavePortraitSliceInput = Omit<PortraitSlice, "id" | "createdAt">;
