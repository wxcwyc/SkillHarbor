import type { AssistantTask } from "./intent-schema";
import type { PreparedMessagePacket } from "./preflight";

const FILE_EXTENSION_PATTERN = /\b[^\s/\\]+\.(pdf|docx?|xlsx?|pptx?|txt|md|csv|json|png|jpg|jpeg)\b/i;
const FILE_OPEN_PATTERN = /(打开|open)/i;
const EMAIL_REPLY_PATTERN = /(回复.*邮件|回.*邮件|reply.*mail|reply.*email)/i;
const DOWNLOAD_PATTERN = /(下载|download)/i;
const SEARCH_PATTERN = /(查|搜索|找|抓取|整理|收集|看看|research|search)/i;
const TOOL_PATTERN = /(工具|软件|应用|app|tool)/i;
const WEBSITE_PATTERN = /(网站|网页|页面|新闻|资讯|站点|链接)/i;
const DISCUSSION_MESSAGE_PATTERN = /(哪个更合适|哪个更适合|哪个好|怎么选|区别|取舍|分析一下|对比)/i;
const PUBLIC_LOOKUP_PATTERN =
  /(热销榜|热门榜|榜单|排行|排名|销量排名|销量榜|销售排行|前\d+|top\s*\d+|trending|热搜|最新.*新闻|最新.*资讯|当前.*热门|热门.*前\d+|steam商店热销榜|github trending|youtube.*热门)/i;
const AUTONOMOUS_LOOKUP_PATTERN =
  /(你自己找|自己去网络上找|自己去网上找|自己去找|公开来源|没有固定链接|没有固定网址|不需要我给链接|你来找)/i;

function inferPreferredPublicSourceUrl(message: string) {
  if (/(ai新闻|ai资讯|人工智能新闻|人工智能资讯|latest ai news)/i.test(message)) {
    return "https://www.artificialintelligence-news.com/";
  }

  return undefined;
}

function extractFileQuery(message: string) {
  const exact = message.match(FILE_EXTENSION_PATTERN)?.[0];
  if (exact) {
    return exact;
  }

  const normalized = message
    .replace(/^帮我/, "")
    .replace(/^请/, "")
    .replace(/打开/, "")
    .replace(/电脑里(的)?/, "")
    .replace(/文件/, "")
    .trim();

  return normalized || undefined;
}

export function normalizeAssistantTask(packet: PreparedMessagePacket): AssistantTask {
  const message = packet.message;

  if (
    packet.hints.discussionFocus ||
    packet.hints.directiveKind === "conversation" ||
    DISCUSSION_MESSAGE_PATTERN.test(message)
  ) {
    return {
      intentKind: "ask",
      targetKind: TOOL_PATTERN.test(message) || /邮件|微信|邮箱|app|应用/.test(message) ? "tool" : "content",
      actionMode: "discuss",
      summary: "讨论或比较不同做法",
      params: {},
      missingParams: []
    };
  }

  if (EMAIL_REPLY_PATTERN.test(message)) {
    return {
      intentKind: "reply",
      targetKind: "email",
      actionMode: "draft",
      summary: "起草邮件回复",
      params: {
        tone: /正式|礼貌/.test(message) ? "formal" : undefined
      },
      missingParams: []
    };
  }

  if (FILE_OPEN_PATTERN.test(message) && (FILE_EXTENSION_PATTERN.test(message) || /文件|电脑里/.test(message))) {
    return {
      intentKind: "open",
      targetKind: "file",
      actionMode: "confirm",
      summary: "打开本地文件",
      params: {
        fileQuery: extractFileQuery(message)
      },
      missingParams: []
    };
  }

  if (DOWNLOAD_PATTERN.test(message)) {
    return {
      intentKind: "download",
      targetKind: /动画|动漫|电影|电视剧|漫画|音乐|视频|片/.test(message) ? "content" : "website",
      actionMode: "confirm",
      summary: "下载目标资源",
      params: {},
      missingParams: []
    };
  }

  if (
    !/(抓取|爬取|提取|抽取|导出)/i.test(message) &&
    (
      PUBLIC_LOOKUP_PATTERN.test(message) ||
    (AUTONOMOUS_LOOKUP_PATTERN.test(message) && /新闻|资讯|榜|排行|排名|热门|趋势|top|trending/i.test(message))
    )
  ) {
    return {
      intentKind: "find",
      targetKind: "website",
      actionMode: "execute",
      summary: "主动查找并整理公开信息",
      params: {
        query: message,
        publicLookup: true,
        preferredSourceUrl: inferPreferredPublicSourceUrl(message)
      },
      missingParams: []
    };
  }

  if (SEARCH_PATTERN.test(message) || packet.hints.seedUrlCandidate) {
    return {
      intentKind: "find",
      targetKind: WEBSITE_PATTERN.test(message) || packet.hints.seedUrlCandidate ? "website" : "tool",
      actionMode: "confirm",
      summary: "查找并整理公开信息",
      params: {
        seedUrl: packet.hints.seedUrlCandidate
      },
      missingParams: []
    };
  }

  return {
    intentKind: "ask",
    targetKind: TOOL_PATTERN.test(message) ? "tool" : "content",
    actionMode: packet.hints.looksLikeExecution ? "confirm" : "discuss",
    summary: packet.hints.looksLikeExecution ? "理解执行目标" : "普通咨询",
    params: {},
    missingParams: []
  };
}
