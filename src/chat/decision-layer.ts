import type { ChatAgentType, IntentAnalysis } from "./intent-schema";
import type { PreparedMessagePacket } from "./preflight";

export type RoutingDecision =
  | {
      type: "stay_in_chat";
    }
  | {
      type: "ask";
      questions: string[];
    }
  | {
      type: "confirm";
      questions: string[];
    }
  | {
      type: "execute";
      agent: Exclude<ChatAgentType, "chat">;
    }
  | {
      type: "handoff";
      agent: Exclude<ChatAgentType, "chat">;
    };

const LOW_CONFIDENCE_THRESHOLD = 0.6;

function defaultAskQuestions(intent: IntentAnalysis) {
  return intent.clarifyingQuestions.length > 0
    ? intent.clarifyingQuestions
    : ["我还需要更多信息才能继续，请补充你的目标、入口页或输出要求。"];
}

export function decideNextStep(params: {
  packet: PreparedMessagePacket;
  intent: IntentAnalysis;
}): RoutingDecision {
  const { packet, intent } = params;

  if ((intent.riskLevel === "high" || packet.hints.riskLevel === "high") && intent.agent !== "chat") {
    return {
      type: "confirm",
      questions: intent.clarifyingQuestions
    };
  }

  if (
    intent.missingSlots.length > 0 ||
    intent.needsClarification ||
    intent.suggestedAction === "ask"
  ) {
    return {
      type: "ask",
      questions: defaultAskQuestions(intent)
    };
  }

  if (packet.hints.discussionFocus || intent.suggestedAction === "stay_in_chat") {
    return {
      type: "stay_in_chat"
    };
  }

  if (intent.agent === "chat") {
    if (intent.confidence < LOW_CONFIDENCE_THRESHOLD && packet.hints.looksLikeExecution) {
      return {
        type: "ask",
        questions: defaultAskQuestions(intent)
      };
    }

    return {
      type: "stay_in_chat"
    };
  }

  if (intent.confidence < LOW_CONFIDENCE_THRESHOLD) {
    return {
      type: packet.hints.looksLikeExecution ? "ask" : "stay_in_chat",
      ...(packet.hints.looksLikeExecution ? { questions: defaultAskQuestions(intent) } : {})
    } as RoutingDecision;
  }

  if (intent.suggestedAction === "execute") {
    return {
      type: "execute",
      agent: intent.agent
    };
  }

  return {
    type: "handoff",
    agent: intent.agent
  };
}
