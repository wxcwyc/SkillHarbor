import { fetchYoutubeHotVideosResult } from "../discovery/youtube";
import { getSharedDatabase } from "../db/shared";
import { generateChatReply } from "./llm";

export async function collectHotVideos() {
  const result = await fetchYoutubeHotVideosResult();

  if (result.items.length > 0) {
    return {
      title: "最近最火的视频",
      items: result.items.slice(0, 5).map((item) => ({
        title: item.title,
        source: item.source,
        href: item.url,
        summary: item.summary
      }))
    };
  }

  const fallbackReply = await generateChatReply(
    "用户想知道最近最火的视频有哪些，但当前公开视频数据源不可用。请用简洁中文给出降级说明和下一步建议。",
    {
      db: getSharedDatabase()
    }
  );

  return {
    title: "最近最火的视频",
    items: [
      {
        title: "当前视频热榜暂不可用",
        source: "system",
        href: "/admin/model",
        summary: result.error?.message ?? fallbackReply
      }
    ]
  };
}
