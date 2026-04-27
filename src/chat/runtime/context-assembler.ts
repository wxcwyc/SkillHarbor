import type { ChildAgentContractSummary } from "../agent-contracts";
import type { AssistantMemorySnapshot } from "../assistant-memory-store";
import type { CapabilitySnapshot } from "../capability-snapshot";
import type { PreferenceSnapshot } from "../memory-store";
import type { PreparedMessagePacket } from "../preflight";
import type { SessionConversationTurn } from "../session-memory-store";
import type { AssistantRoutingProfile } from "../routing-profile";
import type { AssistantSoulProfile } from "../soul-profile";
import type { LoadedProjectSkill, ProjectSkillSummary, ChatTurnContext } from "../types";

export type ChatRuntimeContext = {
  message: string;
  packet: PreparedMessagePacket;
  preferences: PreferenceSnapshot;
  conversationSummary?: string;
  conversationHistory: SessionConversationTurn[];
  longTermMemories: AssistantMemorySnapshot[];
  soul: AssistantSoulProfile;
  routingProfile: AssistantRoutingProfile;
  capabilities: CapabilitySnapshot;
  availableSkills: ProjectSkillSummary[];
  availableAgentContracts: ChildAgentContractSummary[];
  matchedSkill?: {
    id: string;
    name: string;
    description: string;
  };
  decisionPolicy?: {
    id: string;
    name: string;
    description: string;
    instructions: string;
  };
  conversationState: {
    sessionId?: string;
    recentReferenceUrl?: string;
    recentGithubRepoUrl?: string;
    openedPage?: ChatTurnContext["openedPage"];
    pendingActionKind?: "file_open" | "send_mail" | "list_item_selection" | "skill_execution_plan";
    pendingRecommendationDomain?: "food" | "travel" | "shopping";
    pendingTaskAgent?: string;
  };
};

export function assembleChatRuntimeContext(input: {
  message: string;
  packet: PreparedMessagePacket;
  preferences: PreferenceSnapshot;
  conversationSummary?: string;
  conversationHistory?: SessionConversationTurn[];
  longTermMemories?: AssistantMemorySnapshot[];
  soul: AssistantSoulProfile;
  routingProfile: AssistantRoutingProfile;
  capabilities: CapabilitySnapshot;
  availableSkills: ProjectSkillSummary[];
  availableAgentContracts: ChildAgentContractSummary[];
  matchedSkill?: LoadedProjectSkill;
  decisionPolicy?: LoadedProjectSkill;
}): ChatRuntimeContext {
  return {
    message: input.message,
    packet: input.packet,
    preferences: input.preferences,
    conversationSummary: input.conversationSummary,
    conversationHistory: input.conversationHistory ?? [],
    longTermMemories: input.longTermMemories ?? [],
    soul: input.soul,
    routingProfile: input.routingProfile,
    capabilities: input.capabilities,
    availableSkills: input.availableSkills,
    availableAgentContracts: input.availableAgentContracts,
    matchedSkill: input.matchedSkill
      ? {
          id: input.matchedSkill.id,
          name: input.matchedSkill.name,
          description: input.matchedSkill.description
        }
      : undefined,
    decisionPolicy: input.decisionPolicy
      ? {
          id: input.decisionPolicy.id,
          name: input.decisionPolicy.name,
          description: input.decisionPolicy.description,
          instructions: input.decisionPolicy.instructions
        }
      : undefined,
    conversationState: {
      sessionId: input.packet.context?.sessionId,
      recentReferenceUrl: input.packet.context?.recentReference?.lastUrl,
      recentGithubRepoUrl: input.packet.context?.recentReference?.lastGithubRepoUrl,
      openedPage: input.packet.context?.openedPage,
      pendingActionKind: input.packet.context?.pendingAction?.kind,
      pendingRecommendationDomain: input.packet.context?.pendingRecommendation?.domain,
      pendingTaskAgent: input.packet.context?.pendingTask?.agent
    }
  };
}
