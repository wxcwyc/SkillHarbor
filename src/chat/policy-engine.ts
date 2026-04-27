import type { AssistantPolicyResult, AssistantTask } from "./intent-schema";
import type { PreparedMessagePacket } from "./preflight";

const LIKELY_COPYRIGHT_MEDIA_PATTERN =
  /(动画|动漫|电影|电视剧|漫画|音乐|MV|演唱会|综艺|番剧|海贼王|one piece)/i;

export function evaluateAssistantPolicy(params: {
  packet: PreparedMessagePacket;
  task: AssistantTask;
}): AssistantPolicyResult {
  const { packet, task } = params;
  const message = packet.message;

  if (
    task.intentKind === "download" &&
    task.targetKind === "content" &&
    LIKELY_COPYRIGHT_MEDIA_PATTERN.test(message)
  ) {
    return {
      mode: "refuse_with_alternative",
      reason: "请求看起来是在获取可能受版权保护的媒体内容。",
      alternatives: [
        "帮你找正规可观看的平台",
        "帮你判断某个资源是否更像正版来源",
        "帮你整理该作品的观看顺序或官方信息"
      ]
    };
  }

  if (task.intentKind === "reply" && task.targetKind === "email") {
    return {
      mode: "draft_only",
      reason: "邮件回复默认先起草草稿，避免误发。"
    };
  }

  if (task.intentKind === "open" && task.targetKind === "file") {
    return {
      mode: "allow_with_confirm",
      reason: "本地文件操作需要先确认目标文件和动作。"
    };
  }

  if (task.intentKind === "find" && task.targetKind === "website" && task.params.publicLookup === true) {
    return {
      mode: "allow"
    };
  }

  if (task.intentKind === "find" && task.targetKind === "website") {
    return {
      mode: "allow_with_confirm",
      reason: "公开网页检索和整理默认先确认执行范围。"
    };
  }

  return {
    mode: "allow"
  };
}
