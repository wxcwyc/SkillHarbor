import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

type KnownSiteSeedUrlConfig = {
  keywords: string[];
  url: string;
};

type DefaultTopicSeedUrlConfig = {
  topic: string;
  keywords: string[];
  url: string;
};

export type AssistantPreflightProfile = {
  highRiskEntityPattern: RegExp;
  highRiskActionPattern: RegExp;
  conversationPattern: RegExp;
  discussionFirstPattern: RegExp;
  executionPattern: RegExp;
  explicitExecutionRequestPattern: RegExp;
  autoSourceSelectionPattern: RegExp;
  knownSiteSeedUrls: Array<{
    patterns: RegExp[];
    url: string;
  }>;
  defaultTopicSeedUrls: Array<{
    topic: string;
    patterns: RegExp[];
    url: string;
  }>;
};

type AssistantPreflightProfileRaw = {
  highRiskEntityPattern: string;
  highRiskActionPattern: string;
  conversationPattern: string;
  discussionFirstPattern: string;
  executionPattern: string;
  explicitExecutionRequestPattern: string;
  autoSourceSelectionPattern: string;
  knownSiteSeedUrls: KnownSiteSeedUrlConfig[];
  defaultTopicSeedUrls: DefaultTopicSeedUrlConfig[];
};

const DEFAULT_PREFLIGHT_PROFILE_RAW: AssistantPreflightProfileRaw = {
  highRiskEntityPattern: "登录|验证码|账号|账户|密码|cookie|私密|隐私|billing|付费|订阅|信用卡|payment|purchase",
  highRiskActionPattern: "登录|读取|访问|抓取|爬取|提取|导出|查看|使用|支付|扣费|purchase|buy",
  conversationPattern: "解释|聊聊|讨论|怎么看|合理吗|为什么|取舍|区别|对比|比较|评估|建议|方案|怎么选|是否|适合什么场景",
  discussionFirstPattern:
    "适合什么场景|什么时候用|哪个更适合|怎么选|取舍|区别|对比|比较|合理吗|为什么|评估一下|分析一下.*取舍",
  executionPattern: "抓取|爬取|提取|抽取|读取网页|读取页面|导出|整理成|收集|生成|写一篇|写一份|写个|写报告|执行|运行|查最近|帮我查|帮我抓|帮我提取",
  explicitExecutionRequestPattern:
    "^(请|帮我|帮忙)?\\s*(抓取|爬取|提取|抽取|导出|整理成|收集|生成|写一篇|写一份|写个|执行|运行)|帮我抓|帮我提取",
  autoSourceSelectionPattern:
    "你自己获取|你自己找|你自己选|你来选|你决定|任选一个公开|先任选一个公开|允许你先任选|没有固定站点|没有固定网址|你自己获取聚合.*网站",
  knownSiteSeedUrls: [
    {
      keywords: ["淘宝"],
      url: "https://www.taobao.com"
    },
    {
      keywords: ["天猫"],
      url: "https://www.tmall.com"
    },
    {
      keywords: ["京东"],
      url: "https://www.jd.com"
    },
    {
      keywords: ["拼多多"],
      url: "https://www.pinduoduo.com"
    }
  ],
  defaultTopicSeedUrls: [
    {
      topic: "ai_news",
      keywords: ["ai新闻", "ai 资讯", "ai资讯", "人工智能新闻", "人工智能资讯", "最新ai新闻", "latest ai news"],
      url: "https://www.artificialintelligence-news.com/"
    }
  ]
};

function resolvePreflightConfigPath() {
  if (process.env.SKILLHARBOR_PREFLIGHT_PATH?.trim()) {
    return process.env.SKILLHARBOR_PREFLIGHT_PATH.trim();
  }

  return path.join(process.cwd(), "config", "assistant-preflight.json");
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function compilePattern(value: string | undefined, fallback: RegExp) {
  if (!value?.trim()) {
    return fallback;
  }

  try {
    return new RegExp(value, "i");
  } catch {
    return fallback;
  }
}

function compileKeywordPatterns(keywords: string[] | undefined) {
  if (!keywords || keywords.length === 0) {
    return [];
  }

  return keywords
    .map((keyword) => keyword.trim())
    .filter(Boolean)
    .map((keyword) => new RegExp(escapeRegExp(keyword), "i"));
}

function isKnownSiteSeedUrlConfig(input: unknown): input is KnownSiteSeedUrlConfig {
  return Boolean(
    input &&
      typeof input === "object" &&
      Array.isArray((input as { keywords?: unknown }).keywords) &&
      typeof (input as { url?: unknown }).url === "string"
  );
}

function isDefaultTopicSeedUrlConfig(input: unknown): input is DefaultTopicSeedUrlConfig {
  return Boolean(
    input &&
      typeof input === "object" &&
      typeof (input as { topic?: unknown }).topic === "string" &&
      Array.isArray((input as { keywords?: unknown }).keywords) &&
      typeof (input as { url?: unknown }).url === "string"
  );
}

function normalizeRawProfile(
  raw: Partial<AssistantPreflightProfileRaw> | undefined
): AssistantPreflightProfileRaw {
  if (!raw) {
    return DEFAULT_PREFLIGHT_PROFILE_RAW;
  }

  return {
    highRiskEntityPattern:
      typeof raw.highRiskEntityPattern === "string"
        ? raw.highRiskEntityPattern
        : DEFAULT_PREFLIGHT_PROFILE_RAW.highRiskEntityPattern,
    highRiskActionPattern:
      typeof raw.highRiskActionPattern === "string"
        ? raw.highRiskActionPattern
        : DEFAULT_PREFLIGHT_PROFILE_RAW.highRiskActionPattern,
    conversationPattern:
      typeof raw.conversationPattern === "string"
        ? raw.conversationPattern
        : DEFAULT_PREFLIGHT_PROFILE_RAW.conversationPattern,
    discussionFirstPattern:
      typeof raw.discussionFirstPattern === "string"
        ? raw.discussionFirstPattern
        : DEFAULT_PREFLIGHT_PROFILE_RAW.discussionFirstPattern,
    executionPattern:
      typeof raw.executionPattern === "string"
        ? raw.executionPattern
        : DEFAULT_PREFLIGHT_PROFILE_RAW.executionPattern,
    explicitExecutionRequestPattern:
      typeof raw.explicitExecutionRequestPattern === "string"
        ? raw.explicitExecutionRequestPattern
        : DEFAULT_PREFLIGHT_PROFILE_RAW.explicitExecutionRequestPattern,
    autoSourceSelectionPattern:
      typeof raw.autoSourceSelectionPattern === "string"
        ? raw.autoSourceSelectionPattern
        : DEFAULT_PREFLIGHT_PROFILE_RAW.autoSourceSelectionPattern,
    knownSiteSeedUrls: Array.isArray(raw.knownSiteSeedUrls)
      ? raw.knownSiteSeedUrls.filter(isKnownSiteSeedUrlConfig)
      : DEFAULT_PREFLIGHT_PROFILE_RAW.knownSiteSeedUrls,
    defaultTopicSeedUrls: Array.isArray(raw.defaultTopicSeedUrls)
      ? raw.defaultTopicSeedUrls.filter(isDefaultTopicSeedUrlConfig)
      : DEFAULT_PREFLIGHT_PROFILE_RAW.defaultTopicSeedUrls
  };
}

function compileProfile(raw: AssistantPreflightProfileRaw): AssistantPreflightProfile {
  return {
    highRiskEntityPattern: compilePattern(
      raw.highRiskEntityPattern,
      /登录|验证码|账号|账户|密码|cookie|私密|隐私|billing|付费|订阅|信用卡|payment|purchase/i
    ),
    highRiskActionPattern: compilePattern(
      raw.highRiskActionPattern,
      /登录|读取|访问|抓取|爬取|提取|导出|查看|使用|支付|扣费|purchase|buy/i
    ),
    conversationPattern: compilePattern(
      raw.conversationPattern,
      /解释|聊聊|讨论|怎么看|合理吗|为什么|取舍|区别|对比|比较|评估|建议|方案|怎么选|是否|适合什么场景/i
    ),
    discussionFirstPattern: compilePattern(
      raw.discussionFirstPattern,
      /适合什么场景|什么时候用|哪个更适合|怎么选|取舍|区别|对比|比较|合理吗|为什么|评估一下|分析一下.*取舍/i
    ),
    executionPattern: compilePattern(
      raw.executionPattern,
      /抓取|爬取|提取|抽取|读取网页|读取页面|导出|整理成|收集|生成|写一篇|写一份|写个|写报告|执行|运行|查最近|帮我查|帮我抓|帮我提取/i
    ),
    explicitExecutionRequestPattern: compilePattern(
      raw.explicitExecutionRequestPattern,
      /^(请|帮我|帮忙)?\s*(抓取|爬取|提取|抽取|导出|整理成|收集|生成|写一篇|写一份|写个|执行|运行)|帮我抓|帮我提取/i
    ),
    autoSourceSelectionPattern: compilePattern(
      raw.autoSourceSelectionPattern,
      /你自己获取|你自己找|你自己选|你来选|你决定|任选一个公开|先任选一个公开|允许你先任选|没有固定站点|没有固定网址|你自己获取聚合.*网站/i
    ),
    knownSiteSeedUrls: raw.knownSiteSeedUrls.map((entry) => ({
      patterns: compileKeywordPatterns(entry.keywords),
      url: entry.url
    })),
    defaultTopicSeedUrls: raw.defaultTopicSeedUrls.map((entry) => ({
      topic: entry.topic,
      patterns: compileKeywordPatterns(entry.keywords),
      url: entry.url
    }))
  };
}

export function loadAssistantPreflightProfile(): AssistantPreflightProfile {
  const configPath = resolvePreflightConfigPath();
  if (!existsSync(configPath)) {
    return compileProfile(DEFAULT_PREFLIGHT_PROFILE_RAW);
  }

  try {
    const parsed = JSON.parse(readFileSync(configPath, "utf8")) as Partial<AssistantPreflightProfileRaw>;
    return compileProfile(normalizeRawProfile(parsed));
  } catch {
    return compileProfile(DEFAULT_PREFLIGHT_PROFILE_RAW);
  }
}
