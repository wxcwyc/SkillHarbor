export type ChatAgentType =
  | "chat"
  | "browser_extract"
  | "browser_crawl"
  | "report"
  | "skill_task";

export type IntentRiskLevel = "low" | "high";

export type IntentSlots = Record<string, unknown>;

export type AssistantIntentKind =
  | "ask"
  | "find"
  | "open"
  | "reply"
  | "send"
  | "download"
  | "summarize"
  | "operate_tool";

export type AssistantTargetKind =
  | "file"
  | "email"
  | "app"
  | "website"
  | "content"
  | "tool"
  | "contact";

export type AssistantActionMode = "discuss" | "draft" | "confirm" | "execute" | "refuse";

export type IntentSuggestedAction =
  | "execute"
  | "ask"
  | "confirm"
  | "handoff"
  | "stay_in_chat";

export type AssistantTask = {
  intentKind: AssistantIntentKind;
  targetKind: AssistantTargetKind;
  actionMode: AssistantActionMode;
  summary: string;
  params: Record<string, unknown>;
  missingParams: string[];
};

export type AssistantPolicyResult =
  | {
      mode: "allow";
    }
  | {
      mode: "allow_with_confirm";
      reason: string;
    }
  | {
      mode: "draft_only";
      reason: string;
    }
  | {
      mode: "refuse_with_alternative";
      reason: string;
      alternatives: string[];
    };

export type IntentDiagnostics = {
  source: "llm" | "fallback";
  chosenBy: string;
  reasoningSummary: string;
  rejectedCandidates: string[];
  candidateAgents: string[];
  candidateSkills: string[];
};

export type IntentAnalysis = {
  agent: ChatAgentType;
  taskType: string;
  confidence: number;
  riskLevel: IntentRiskLevel;
  summary: string;
  slots: IntentSlots;
  missingSlots: string[];
  needsClarification: boolean;
  clarifyingQuestions: string[];
  suggestedAction?: IntentSuggestedAction;
  matchedSkillId?: string;
  diagnostics?: IntentDiagnostics;
};

export type PendingTaskState = IntentAnalysis & {
  status: "collecting" | "ready";
};
