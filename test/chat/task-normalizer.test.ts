import { describe, expect, test } from "vitest";

import { normalizeAssistantTask } from "../../src/chat/task-normalizer";
import { prepareMessagePacket } from "../../src/chat/preflight";

describe("normalizeAssistantTask", () => {
  test("normalizes file-open prompts into a generic file task", () => {
    const packet = prepareMessagePacket({
      message: "帮我打开电脑里的季度复盘.pdf"
    });

    const task = normalizeAssistantTask(packet);

    expect(task.intentKind).toBe("open");
    expect(task.targetKind).toBe("file");
    expect(task.actionMode).toBe("confirm");
    expect(task.params.fileQuery).toBe("季度复盘.pdf");
  });

  test("normalizes mail-reply prompts into a generic email task", () => {
    const packet = prepareMessagePacket({
      message: "帮我回复这封邮件，语气礼貌一点"
    });

    const task = normalizeAssistantTask(packet);

    expect(task.intentKind).toBe("reply");
    expect(task.targetKind).toBe("email");
    expect(task.actionMode).toBe("draft");
  });

  test("normalizes media download prompts into a generic content download task", () => {
    const packet = prepareMessagePacket({
      message: "帮我下载海贼王动画片"
    });

    const task = normalizeAssistantTask(packet);

    expect(task.intentKind).toBe("download");
    expect(task.targetKind).toBe("content");
    expect(task.actionMode).toBe("confirm");
  });

  test("keeps comparison requests in discuss mode", () => {
    const packet = prepareMessagePacket({
      message: "回复邮件和直接发微信哪个更合适？帮我分析一下"
    });

    const task = normalizeAssistantTask(packet);

    expect(task.intentKind).toBe("ask");
    expect(task.actionMode).toBe("discuss");
    expect(task.targetKind).toBe("tool");
  });

  test("normalizes public ranking lookups into autonomous website finding tasks", () => {
    const packet = prepareMessagePacket({
      message: "Steam 商店热销榜"
    });

    const task = normalizeAssistantTask(packet);

    expect(task.intentKind).toBe("find");
    expect(task.targetKind).toBe("website");
    expect(task.actionMode).toBe("execute");
    expect(task.params.publicLookup).toBe(true);
  });

  test("normalizes steam sales-ranking phrasing into public lookup instead of generic chat", () => {
    const packet = prepareMessagePacket({
      message: "steam游戏销量排名"
    });

    const task = normalizeAssistantTask(packet);

    expect(task.intentKind).toBe("find");
    expect(task.targetKind).toBe("website");
    expect(task.actionMode).toBe("execute");
    expect(task.params.publicLookup).toBe(true);
  });
});
