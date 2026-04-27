import React from "react";

import { createChatAgentRegistry } from "../../src/chat/agent-registry";
import { getProjectSkillRegistry } from "../../src/chat/skill-registry";
import { ChatView } from "../../src/ui/chat/chat-view";

export const runtime = "nodejs";

export default async function ChatPage() {
  const skillRegistry = getProjectSkillRegistry();
  const [skills, decisionPolicySkill] = await Promise.all([
    skillRegistry.list(),
    skillRegistry.getById("decision-policy")
  ]);
  const childAgents = createChatAgentRegistry().list();

  return (
    <ChatView
      runtimeOverview={{
        mainAgent: {
          id: "main-router",
          name: "Main Routing Agent",
          description: "统一负责意图分析、决策和 handoff。"
        },
        childAgents: childAgents.map((agent) => ({
          id: agent.type,
          name: agent.type,
          description: agent.description
        })),
        decisionPolicySkill: decisionPolicySkill
          ? {
              id: decisionPolicySkill.id,
              name: decisionPolicySkill.name,
              description: decisionPolicySkill.description,
              layer: decisionPolicySkill.layer
            }
          : undefined,
        availableSkills: skills.map((skill) => ({
          id: skill.id,
          name: skill.name,
          description: skill.description,
          layer: skill.layer
        }))
      }}
    />
  );
}
