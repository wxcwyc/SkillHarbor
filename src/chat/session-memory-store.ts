import {
  getSharedDatabase
} from "../db/shared";
import {
  makeChatSessionTurn,
  type Database
} from "../db/client";

export type SessionConversationTurn = {
  role: "user" | "assistant" | "system";
  content: string;
  createdAt: string;
};

export type SessionMemoryStore = {
  appendTurn: (input: {
    sessionId: string;
    role: SessionConversationTurn["role"];
    content: string;
  }) => void;
  listRecentTurns: (input: {
    sessionId: string;
    limit?: number;
  }) => SessionConversationTurn[];
  summarizeSession?: (input: {
    sessionId: string;
    recentWindow?: number;
    scanLimit?: number;
  }) => string | undefined;
  clearSession?: (sessionId: string) => number;
};

function buildSessionSummary(params: {
  turns: SessionConversationTurn[];
  recentWindow: number;
}) {
  const { turns, recentWindow } = params;
  if (turns.length <= recentWindow) {
    return undefined;
  }

  const olderTurns = turns.slice(0, turns.length - recentWindow);
  const recentUserIntents = olderTurns
    .filter((turn) => turn.role === "user")
    .slice(-4)
    .map((turn) => turn.content.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .slice(-3);

  const urlMatches = olderTurns
    .flatMap((turn) => Array.from(turn.content.matchAll(/https?:\/\/[^\s)]+/gi)).map((match) => match[0]))
    .map((url) => url.replace(/[),.;:!?]+$/g, ""));
  const uniqueUrls = Array.from(new Set(urlMatches)).slice(-4);

  const lines: string[] = [];
  lines.push(`该会话较早阶段共有 ${olderTurns.length} 条消息，已压缩如下：`);

  if (recentUserIntents.length > 0) {
    lines.push(`用户较早阶段的关键诉求：${recentUserIntents.join("；")}`);
  }

  if (uniqueUrls.length > 0) {
    lines.push(`较早阶段出现过的关键链接：${uniqueUrls.join("，")}`);
  }

  return lines.join("\n");
}

export function createSessionMemoryStore(db: Database): SessionMemoryStore {
  return {
    appendTurn(input) {
      const content = input.content.trim();
      if (!content) {
        return;
      }
      db.insertChatSessionTurn(
        makeChatSessionTurn({
          sessionId: input.sessionId,
          role: input.role,
          content
        })
      );
    },
    listRecentTurns(input) {
      return db.listChatSessionTurns(input.sessionId, input.limit ?? 12).map((turn) => ({
        role: turn.role,
        content: turn.content,
        createdAt: turn.createdAt
      }));
    },
    summarizeSession(input) {
      const recentWindow = Math.max(6, input.recentWindow ?? 12);
      const scanLimit = Math.max(recentWindow + 6, input.scanLimit ?? 80);
      const turns = db.listChatSessionTurns(input.sessionId, scanLimit).map((turn) => ({
        role: turn.role,
        content: turn.content,
        createdAt: turn.createdAt
      }));
      return buildSessionSummary({
        turns,
        recentWindow
      });
    },
    clearSession(sessionId) {
      return db.deleteChatSessionTurns(sessionId);
    }
  };
}

let sharedSessionMemoryStore: SessionMemoryStore | undefined;

export function getSharedSessionMemoryStore() {
  if (!sharedSessionMemoryStore) {
    sharedSessionMemoryStore = createSessionMemoryStore(getSharedDatabase());
  }

  return sharedSessionMemoryStore;
}

export function clearSharedSessionMemoryStoreForTests() {
  sharedSessionMemoryStore = undefined;
}
