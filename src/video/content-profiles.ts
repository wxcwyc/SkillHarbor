import type { VideoContentType, VideoObjective, VideoSource } from "./types";
import type { EntityProfileType } from "./entities/types";
import type { HighlightProfile } from "../youtube/highlights/profile-types";

export type ContentPortraitProfile = {
  structureHints: string[];
  entityTypes: EntityProfileType[];
  terminologyHints: Array<{ canonical: string; aliases: string[]; category: "entity" | "event" | "concept" | "product" | "risk"; negativeSignals?: string[] }>;
  timelineUnitRoles: string[];
  valueDimensions: string[];
  integrityConstraints: string[];
  riskRules: string[];
  recommendedRecognition: string[];
  disabledRecognition: string[];
  uiSignals: string[];
  misclassificationBoundaries: string[];
};

export type ContentProfile = {
  id: string;
  contentType: VideoContentType;
  name: string;
  baseProfileIds: string[];
  clipRoles: string[];
  operatingStructure: string[];
  riskChecks: string[];
  portrait: ContentPortraitProfile;
  slicing: ContentSlicingProfile;
};

export type ContentSlicingProfile = {
  genre: VideoContentType;
  roles: string[];
  signalWeights: HighlightProfile["signals"];
  eventSignalWeights: EventSignalWeights;
  boundary: HighlightProfile["output"];
  objectiveWeights: Record<VideoObjective, Record<string, number>>;
  riskRules: string[];
  platformConstraints: Partial<Record<VideoSource, { aspectRatio: "16:9" | "9:16" | "1:1"; minDurationMs: number; maxDurationMs: number }>>;
};

export type EventSignalWeights = {
  scene: number;
  motion: number;
  ocr: number;
  audio: number;
  asrKeyword: number;
  quality: number;
};

function portrait(
  entityTypes: EntityProfileType[],
  structureHints: string[],
  timelineUnitRoles: string[],
  valueDimensions: string[],
  integrityConstraints: string[],
  riskRules: string[],
  terminologyHints: ContentPortraitProfile["terminologyHints"] = [],
  recognition: Partial<Pick<ContentPortraitProfile, "recommendedRecognition" | "disabledRecognition" | "uiSignals" | "misclassificationBoundaries">> = {},
): ContentPortraitProfile {
  return {
    entityTypes,
    structureHints,
    terminologyHints,
    timelineUnitRoles,
    valueDimensions,
    integrityConstraints,
    riskRules,
    recommendedRecognition: recognition.recommendedRecognition ?? terminologyHints.map((term) => term.canonical),
    disabledRecognition: recognition.disabledRecognition ?? [],
    uiSignals: recognition.uiSignals ?? [],
    misclassificationBoundaries: recognition.misclassificationBoundaries ?? riskRules,
  };
}

export const DEFAULT_SLICING_SIGNAL_WEIGHTS: HighlightProfile["signals"] = {
  transcript: 0.28,
  metadata: 0.12,
  audioPeak: 0.24,
  silenceBreak: 0.18,
  subtitleDensity: 0.12,
  emotion: 0.18,
  sceneChange: 0.18,
  frameOcr: 0.24,
  hud: 0.08,
  commentsHeat: 0.08,
  manualMarkers: 1,
};

export const DEFAULT_SLICING_BOUNDARY: HighlightProfile["output"] = {
  targetCount: 5,
  minClipMs: 8_000,
  maxClipMs: 45_000,
  paddingBeforeMs: 3_500,
  paddingAfterMs: 5_000,
  mergeGapMs: 6_000,
};

export const DEFAULT_EVENT_SIGNAL_WEIGHTS: EventSignalWeights = {
  scene: 0.16,
  motion: 0.2,
  ocr: 0.2,
  audio: 0.16,
  asrKeyword: 0.18,
  quality: 0.1,
};

function slicing(
  genre: VideoContentType,
  roles: string[],
  riskRules: string[],
  signalWeights: Partial<HighlightProfile["signals"]>,
  boundary: Partial<HighlightProfile["output"]> = {},
  eventSignalWeights: Partial<EventSignalWeights> = {},
): ContentSlicingProfile {
  return {
    genre,
    roles,
    signalWeights: { ...DEFAULT_SLICING_SIGNAL_WEIGHTS, ...signalWeights },
    eventSignalWeights: { ...DEFAULT_EVENT_SIGNAL_WEIGHTS, ...eventSignalWeights },
    boundary: {
      ...DEFAULT_SLICING_BOUNDARY,
      ...boundary,
    },
    objectiveWeights: {
      growth: { hook: 1, novelty: 0.9, emotion: 0.85 },
      conversion: { proof: 1, utility: 0.9, trust: 0.85 },
      seeding: { desire: 1, proof: 0.9, utility: 0.8 },
      education: { clarity: 1, utility: 0.9, proof: 0.75 },
      entertainment: { emotion: 1, novelty: 0.9, payoff: 0.85 },
      brand: { trust: 1, authority: 0.9, authenticity: 0.8 },
    },
    riskRules,
    platformConstraints: {
      douyin: { aspectRatio: "9:16", minDurationMs: 8_000, maxDurationMs: 180_000 },
      tiktok: { aspectRatio: "9:16", minDurationMs: 8_000, maxDurationMs: 180_000 },
      xiaohongshu: { aspectRatio: "9:16", minDurationMs: 8_000, maxDurationMs: 180_000 },
      youtube: { aspectRatio: "16:9", minDurationMs: 8_000, maxDurationMs: 720_000 },
      bilibili: { aspectRatio: "16:9", minDurationMs: 8_000, maxDurationMs: 720_000 },
    },
  };
}

export const DEFAULT_CONTENT_PROFILES: ContentProfile[] = [
  {
    id: "content.game.default",
    contentType: "game",
    name: "游戏内容",
    baseProfileIds: ["genre.fps.default", "genre.moba.default", "genre.rpg.default"],
    clipRoles: ["hook", "skill", "turning_point", "payoff"],
    operatingStructure: ["peak action first", "context", "payoff", "follow for more"],
    riskChecks: ["copyrighted music", "toxic language"],
    portrait: portrait(["game"], ["setup", "conflict", "turning_point", "payoff"], ["setup", "action", "turning_point", "payoff"], ["skill", "emotion", "novelty"], ["保留关键操作发生前的必要上下文"], ["辱骂、版权音乐和误导性战绩"], [{ canonical: "反杀", aliases: ["clutch"], category: "event" }], {
      recommendedRecognition: ["战斗冲突", "受击危机", "反杀", "多人混战", "据点攻防", "带兵推进", "敌人倒地", "胜负结果"],
      disabledRecognition: ["纯风景空镜", "长时间菜单", "无结果操作", "加载页", "低变化采集", "普通建造"],
      uiSignals: ["damage_numbers", "boss_health_bar", "quest_text", "loot_popup", "scan_progress", "research_progress"],
      misclassificationBoundaries: ["不适合用作开头", "不适合紧张战斗场景", "无结果反馈不能作为高潮"],
    }),
    slicing: slicing("game", ["hook", "skill", "turning_point", "payoff"], ["辱骂、版权音乐和误导性战绩"], { audioPeak: 0.32, sceneChange: 0.26, hud: 0.3 }, { minClipMs: 6_000, maxClipMs: 35_000 }, { scene: 0.12, motion: 0.3, ocr: 0.24, audio: 0.22, asrKeyword: 0.08, quality: 0.04 }),
  },
  {
    id: "content.short_drama.default",
    contentType: "short_drama",
    name: "短剧/剧情",
    baseProfileIds: [],
    clipRoles: ["hook", "conflict", "reversal", "payoff"],
    operatingStructure: ["conflict", "misdirection", "reveal", "cliffhanger"],
    riskChecks: ["misleading claims", "sensitive themes"],
    portrait: portrait(["series", "person"], ["setup", "conflict", "reversal", "cliffhanger"], ["setup", "conflict", "reversal", "payoff"], ["conflict", "emotion", "curiosity"], ["不得剪掉导致人物动机反转的必要情节"], ["断章取义和敏感情节"], [{ canonical: "反转", aliases: ["逆转"], category: "event" }]),
    slicing: slicing("short_drama", ["hook", "conflict", "reversal", "payoff"], ["断章取义和敏感情节"], { transcript: 0.34, emotion: 0.32, sceneChange: 0.26 }),
  },
  {
    id: "content.seeding.default",
    contentType: "seeding",
    name: "种草/带货",
    baseProfileIds: [],
    clipRoles: ["hook", "pain", "proof", "cta"],
    operatingStructure: ["pain point", "benefit", "proof", "compliant CTA"],
    riskChecks: ["false efficacy", "medical claims", "fake discount"],
    portrait: portrait(["product", "brand"], ["pain", "demonstration", "proof", "result"], ["pain", "demo", "proof", "result"], ["utility", "proof", "desire"], ["效果结论必须保留测试条件"], ["功效承诺、虚假折扣和未披露推广"], [{ canonical: "实测", aliases: ["测试"], category: "concept" }]),
    slicing: slicing("seeding", ["hook", "pain", "proof", "cta"], ["功效承诺、虚假折扣和未披露推广"], { transcript: 0.34, frameOcr: 0.3, metadata: 0.18 }, {}, { scene: 0.1, motion: 0.12, ocr: 0.28, audio: 0.08, asrKeyword: 0.12, quality: 0.3 }),
  },
  {
    id: "content.knowledge.default",
    contentType: "knowledge",
    name: "知识科普",
    baseProfileIds: [],
    clipRoles: ["hook", "answer", "example", "summary"],
    operatingStructure: ["question", "answer", "example", "takeaway"],
    riskChecks: ["unsupported claims"],
    portrait: portrait(["topic", "person"], ["question", "explanation", "example", "takeaway"], ["question", "insight", "example", "takeaway"], ["clarity", "novelty", "utility"], ["结论不得脱离论据和适用边界"], ["无来源主张和过度简化"], [{ canonical: "结论", aliases: ["答案"], category: "concept" }]),
    slicing: slicing("knowledge", ["hook", "answer", "example", "summary"], ["无来源主张和过度简化"], { transcript: 0.45, subtitleDensity: 0.25, audioPeak: 0.12 }),
  },
  {
    id: "content.local_life.default",
    contentType: "local_life",
    name: "探店/本地生活",
    baseProfileIds: [],
    clipRoles: ["hook", "environment", "experience", "recommendation"],
    operatingStructure: ["hook", "environment", "highlight", "avoidance tip", "recommendation"],
    riskChecks: ["undisclosed sponsorship", "absolute claims"],
    portrait: portrait(["place", "product", "brand"], ["arrival", "environment", "experience", "verdict"], ["environment", "experience", "highlight", "tip"], ["experience", "utility", "desire"], ["价格和体验描述需保留时间与条件"], ["隐性推广、绝对化评价和隐私"], [{ canonical: "避坑", aliases: ["注意"], category: "risk" }]),
    slicing: slicing("local_life", ["hook", "environment", "experience", "recommendation"], ["隐性推广、绝对化评价和隐私"], { sceneChange: 0.32, frameOcr: 0.28, transcript: 0.3 }),
  },
  {
    id: "content.tutorial.default",
    contentType: "tutorial",
    name: "教程",
    baseProfileIds: [],
    clipRoles: ["goal", "step", "result", "mistake"],
    operatingStructure: ["goal", "steps", "result", "common mistake"],
    riskChecks: ["unsafe instruction"],
    portrait: portrait(["topic", "product"], ["goal", "prerequisite", "steps", "result"], ["goal", "step", "result", "mistake"], ["clarity", "utility", "proof"], ["步骤顺序、前置条件和安全警告不可丢失"], ["危险操作和关键步骤缺失"], [{ canonical: "步骤", aliases: ["step"], category: "concept" }]),
    slicing: slicing("tutorial", ["goal", "step", "result", "mistake"], ["危险操作和关键步骤缺失"], { transcript: 0.4, sceneChange: 0.25, frameOcr: 0.26 }, { maxClipMs: 60_000 }),
  },
  {
    id: "content.product_review.default",
    contentType: "product_review",
    name: "产品评测",
    baseProfileIds: [],
    clipRoles: ["verdict", "test", "comparison", "fit"],
    operatingStructure: ["verdict first", "test", "pros and cons", "who it fits"],
    riskChecks: ["fake comparison", "undisclosed sponsorship"],
    portrait: portrait(["product", "brand"], ["verdict", "test", "comparison", "fit"], ["verdict", "test", "comparison", "fit"], ["proof", "utility", "trust"], ["评价必须保留测试方法与比较基准"], ["虚假对比和未披露推广"], [{ canonical: "对比", aliases: ["comparison"], category: "concept" }]),
    slicing: slicing("product_review", ["verdict", "test", "comparison", "fit"], ["虚假对比和未披露推广"], { transcript: 0.36, frameOcr: 0.3, metadata: 0.2 }),
  },
  {
    id: "content.interview.default",
    contentType: "interview",
    name: "访谈",
    baseProfileIds: [],
    clipRoles: ["hook", "insight", "quote", "takeaway"],
    operatingStructure: ["strong quote", "context", "insight", "takeaway"],
    riskChecks: ["out of context quote"],
    portrait: portrait(["person", "topic"], ["question", "context", "insight", "takeaway"], ["question", "quote", "insight", "takeaway"], ["insight", "authority", "emotion"], ["引用必须保留问题和必要上下文"], ["断章取义和身份误认"], [{ canonical: "观点", aliases: ["insight"], category: "concept" }]),
    slicing: slicing("interview", ["hook", "insight", "quote", "takeaway"], ["断章取义和身份误认"], { transcript: 0.48, emotion: 0.24, silenceBreak: 0.24 }, { maxClipMs: 60_000 }),
  },
  {
    id: "content.vlog.default",
    contentType: "vlog",
    name: "Vlog",
    baseProfileIds: [],
    clipRoles: ["hook", "moment", "emotion", "payoff"],
    operatingStructure: ["hook", "moment", "emotion", "payoff"],
    riskChecks: ["privacy exposure"],
    portrait: portrait(["person", "place", "topic"], ["setup", "moment", "emotion", "reflection"], ["setup", "moment", "emotion", "payoff"], ["emotion", "authenticity", "curiosity"], ["情绪转折必须保留触发事件"], ["隐私暴露和位置泄露"], [{ canonical: "关键时刻", aliases: ["moment"], category: "event" }]),
    slicing: slicing("vlog", ["hook", "moment", "emotion", "payoff"], ["隐私暴露和位置泄露"], { sceneChange: 0.34, emotion: 0.32, audioPeak: 0.24 }),
  },
];

export function resolveContentProfile(contentType: VideoContentType) {
  return DEFAULT_CONTENT_PROFILES.find((profile) => profile.contentType === contentType) ?? null;
}
