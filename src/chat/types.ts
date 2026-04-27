import type { IntentDiagnostics, PendingTaskState } from "./intent-schema";
import type { SeedAnalysisResult } from "../browser/crawl-types";
import type { RecommendationDomain } from "./adapters/recommendation-adapter";
import type { FileCandidate } from "./adapters/file-adapter";
import type { MailDraft } from "./adapters/mail-adapter";
import type { ChatRuntimeRunSummary } from "./runtime/types";

export type ChatArtifact = {
  kind: "report";
  title: string;
  format: "markdown" | "json";
  content: string;
} | {
  kind: "list";
  title: string;
  items: Array<{
    title: string;
    source: string;
    href: string;
    summary: string;
  }>;
} | {
  kind: "table";
  title: string;
  columns: string[];
  rows: Array<Record<string, string>>;
};

export type ProjectSkillLayer = "system" | "business";

export type ProjectSkillRiskLevel = "low" | "high";

export type ProjectSkillExecutionMode = "prompt" | "handler" | "script";

export type SkillCommandSlot =
  | "message"
  | "question"
  | "query"
  | "url"
  | "notebook_url"
  | "notebook_id"
  | "file_path"
  | "cwd"
  | "previous_output";

export type SkillCommandArgumentToken =
  | {
      kind: "literal";
      value: string;
    }
  | {
      kind: "slot";
      name: SkillCommandSlot;
    };

export type SkillCommandTemplate = {
  raw: string;
  command: SkillCommandArgumentToken;
  args: SkillCommandArgumentToken[];
  slots: SkillCommandSlot[];
};

export type ProjectSkill = {
  id: string;
  name: string;
  description: string;
  layer: ProjectSkillLayer;
  triggers: string[];
  requiresTools: string[];
  riskLevel: ProjectSkillRiskLevel;
  path: string;
  directory: string;
  resources: string[];
  metadata: Record<string, string | string[]>;
  entry?: string;
  entryPath?: string;
  executionMode?: ProjectSkillExecutionMode;
  commandTemplates?: SkillCommandTemplate[];
};

export type LoadedProjectSkill = ProjectSkill & {
  instructions: string;
};

export type RuntimeSkillOverview = Pick<ProjectSkillSummary, "id" | "name" | "description"> & {
  layer?: ProjectSkillLayer;
};

export type RuntimeAgentOverview = {
  id: string;
  name: string;
  description: string;
};

export type ChatRuntimeOverview = {
  mainAgent: RuntimeAgentOverview;
  childAgents: RuntimeAgentOverview[];
  decisionPolicySkill?: RuntimeSkillOverview;
  availableSkills: RuntimeSkillOverview[];
};

export type ProjectSkillSummary = {
  id: string;
  name: string;
  description: string;
  triggers: string[];
  layer: ProjectSkillLayer;
  riskLevel: ProjectSkillRiskLevel;
  requiresTools: string[];
  path?: string;
};

export type ProjectSkillRegistry = {
  list: () => Promise<ProjectSkill[]>;
  match: (message: string) => Promise<ProjectSkill | undefined>;
  getById: (id: string) => Promise<LoadedProjectSkill | undefined>;
};

export type ChatTurnRequest = {
  message: string;
  confirm?: boolean;
  context?: ChatTurnContext;
};

export type RecommendationPlan = {
  domain: "food" | "travel" | "shopping";
  options: Array<{
    label: string;
    rationale: string;
    nextAction:
      | "refine_food_options"
      | "refine_travel_options"
      | "refine_shopping_options"
      | "search_food_options"
      | "search_travel_options"
      | "search_shopping_options";
  }>;
  followUpQuestion: string;
  preferenceSignals: string[];
};

export type PendingChoice = {
  kind?: "generic" | "public_lookup";
  baseQuery?: string;
  sourceReply: string;
  options: Array<{
    label: string;
    detail: string;
  }>;
};

export type ChatTurnContext = {
  sessionId?: string;
  recentReference?: {
    lastUrl?: string;
    lastGithubRepoUrl?: string;
  };
  openedPage?: {
    title: string;
    url: string;
    summary: string;
    content: string;
  };
  pendingTask?: PendingTaskState;
  pendingChoice?: PendingChoice;
  pendingRecommendation?: RecommendationPlan;
  pendingAction?:
    | {
        kind: "file_open";
        fileQuery: string;
        selected: FileCandidate;
        candidates: FileCandidate[];
      }
    | {
        kind: "send_mail";
        draft: MailDraft;
      }
    | {
        kind: "list_item_selection";
        domain?: RecommendationDomain;
        title: string;
        items: Extract<ChatArtifact, { kind: "list" }>["items"];
      }
    | {
        kind: "skill_execution_plan";
        skillId: string;
        originalMessage: string;
        templateRaws: string[];
        nextStep: number;
        totalSteps: number;
        lastCompletedStep?: number;
        lastCompletedCommand?: string;
        lastOutputSummary?: string;
      };
  browserCrawl?: {
    seedUrl: string;
    analysis: SeedAnalysisResult;
  };
};

export type ChatTurnResult = {
  mode: "chat" | "action";
  action?:
    | "write_report"
    | "hot_videos"
    | "skill"
    | "browser_extract"
    | "browser_crawl"
    | "open_file"
    | "send_mail"
    | "recommendation_search"
    | "public_lookup";
  riskLevel: "low" | "high";
  requiresConfirmation: boolean;
  plan: string[];
  reply: string;
  runId?: string;
  runtime?: ChatRuntimeRunSummary;
  recommendation?: RecommendationPlan;
  artifact?: ChatArtifact;
  nextContext?: ChatTurnContext | null;
  skill?: {
    id: string;
    name: string;
    layer: ProjectSkillLayer;
  };
  debug?: {
    routing?: {
      mainAgent: string;
      childAgent: string;
      decisionType?: string;
      decisionPolicySkill?: string;
    };
    intentDiagnostics?: IntentDiagnostics;
  };
};
