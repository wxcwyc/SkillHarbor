function buildTopicFromMessage(message) {
  return message
    .replace(/请|帮我|帮忙|写一篇|写个|写一份|关于|的分析报告|研究报告|分析报告|报告/gi, "")
    .trim();
}

export async function run(input) {
  const topic = buildTopicFromMessage(input.message) || "主题";
  const report = await input.helpers.writeReport(topic);

  return {
    mode: "action",
    action: "write_report",
    riskLevel: "low",
    requiresConfirmation: false,
    plan: ["提炼报告主题", "组织论点与结构", "输出 Markdown 报告"],
    reply: `已为你生成一份关于“${topic}”的报告草稿。`,
    artifact: {
      kind: "report",
      title: report.title,
      format: "markdown",
      content: report.content
    }
  };
}
