export async function run(input) {
  const list = await input.helpers.collectHotVideos();

  return {
    mode: "action",
    action: "hot_videos",
    riskLevel: "low",
    requiresConfirmation: false,
    plan: ["识别为热视频查询", "调用热视频 skill", "整理成结果列表"],
    reply: `已为你整理一份“${list.title}”结果。`,
    artifact: {
      kind: "list",
      title: list.title,
      items: list.items
    }
  };
}
