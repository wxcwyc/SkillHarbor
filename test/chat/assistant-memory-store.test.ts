import { describe, expect, test } from "vitest";

import { createAssistantMemoryStore } from "../../src/chat/assistant-memory-store";
import { createMemoryDatabase } from "../../src/db/client";
import type { AssistantMemoryProfile } from "../../src/chat/memory-profile";

describe("assistant memory store", () => {
  test("writes explicit remember statements into long-term memory", () => {
    const db = createMemoryDatabase();
    const store = createAssistantMemoryStore(db);

    store.observeFromMessage("记住：我的常用仓库是 https://github.com/acme/rocket");
    const memories = store.recall(5);

    expect(memories.some((memory) => memory.content.includes("常用仓库"))).toBe(true);
  });

  test("updates profile memory from naming statements", () => {
    const db = createMemoryDatabase();
    const store = createAssistantMemoryStore(db);

    store.observeFromMessage("我叫小明");
    store.observeFromMessage("称呼我阿明");
    const memories = store.recall(10);

    expect(memories.find((memory) => memory.key === "profile:name")?.content).toContain("小明");
    expect(memories.find((memory) => memory.key === "profile:preferred_name")?.content).toContain("阿明");
  });

  test("recalls long-term memories with message relevance ranking", () => {
    const db = createMemoryDatabase();
    const store = createAssistantMemoryStore(db);

    store.observeFromMessage("记住：我的常用仓库是 https://github.com/acme/rocket");
    store.observeFromMessage("记住：我常用预算是 2000 元以内");

    const repoMemory = store.recall({
      limit: 1,
      query: "继续解析我常用仓库的 github 项目"
    });
    const budgetMemory = store.recall({
      limit: 1,
      query: "这次预算控制在多少合适"
    });

    expect(repoMemory[0]?.content).toContain("常用仓库");
    expect(budgetMemory[0]?.content).toContain("预算");
  });

  test("supports forgetting one memory or clearing all memories by explicit commands", () => {
    const db = createMemoryDatabase();
    const store = createAssistantMemoryStore(db);

    store.observeFromMessage("记住：我的常用仓库是 https://github.com/acme/rocket");
    store.observeFromMessage("记住：我的常用预算是 2000 元以内");
    store.observeFromMessage("忘记：常用仓库");

    const afterForget = store.recall(10);
    expect(afterForget.some((memory) => memory.content.includes("常用仓库"))).toBe(false);
    expect(afterForget.some((memory) => memory.content.includes("常用预算"))).toBe(true);

    store.observeFromMessage("清空记忆");
    expect(store.recall(10)).toEqual([]);
  });

  test("respects skill and agent allowlists when writing memories", () => {
    const db = createMemoryDatabase();
    const guardedProfile: AssistantMemoryProfile = {
      id: "guarded-memory",
      explicitRememberPattern: /^(?:请)?记住[:：]?\s*(.+)$/i,
      clearMemoryPattern: /^(?:请)?(?:清空|重置|删除)(?:我的)?(?:全部|所有)?记忆(?:库)?[。!！]?$/i,
      forgetPattern: /^(?:请)?(?:忘记|删除记忆|删除)\s*[:：]?\s*(.+)$/i,
      forgetAllPattern: /^(?:全部|所有|all)$/i,
      namePattern: /(?:我叫|我的名字是)\s*([\u4e00-\u9fa5A-Za-z0-9_-]{2,40})/i,
      preferredNamePattern: /(?:叫我|称呼我)\s*([\u4e00-\u9fa5A-Za-z0-9_-]{2,40})/i,
      recallDefaultLimit: 8,
      recallScanMultiplier: 4,
      recallMinScan: 40,
      forgetScanLimit: 200,
      explicitAllowedSkillIds: ["write-report"],
      explicitAllowedAgentTypes: ["skill_task"],
      profileAllowedSkillIds: [],
      profileAllowedAgentTypes: []
    };
    const store = createAssistantMemoryStore(db, {
      profile: guardedProfile
    });

    store.observeFromMessage("记住：我的常用仓库是 https://github.com/acme/rocket");
    expect(store.recall(10)).toEqual([]);

    store.observeFromMessage("记住：我的常用仓库是 https://github.com/acme/rocket", {
      matchedSkillId: "write-report",
      agentType: "skill_task"
    });
    const memories = store.recall(10);
    expect(memories.some((memory) => memory.content.includes("常用仓库"))).toBe(true);
  });
});
