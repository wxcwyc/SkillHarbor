import type { VideoContentType } from "./types";
import type { EntityProfileType } from "./entities/types";

export type ContentPortraitProfile = {
  structureHints: string[];
  entityTypes: EntityProfileType[];
  terminologyHints: Array<{ canonical: string; aliases: string[]; category: "entity" | "event" | "concept" | "product" | "risk"; negativeSignals?: string[] }>;
  timelineUnitRoles: string[];
  valueDimensions: string[];
  integrityConstraints: string[];
  riskRules: string[];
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
};

function portrait(
  entityTypes: EntityProfileType[],
  structureHints: string[],
  timelineUnitRoles: string[],
  valueDimensions: string[],
  integrityConstraints: string[],
  riskRules: string[],
  terminologyHints: ContentPortraitProfile["terminologyHints"] = [],
): ContentPortraitProfile {
  return { entityTypes, structureHints, terminologyHints, timelineUnitRoles, valueDimensions, integrityConstraints, riskRules };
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
    portrait: portrait(["game"], ["setup", "conflict", "turning_point", "payoff"], ["setup", "action", "turning_point", "payoff"], ["skill", "emotion", "novelty"], ["保留关键操作发生前的必要上下文"], ["辱骂、版权音乐和误导性战绩"], [{ canonical: "反杀", aliases: ["clutch"], category: "event" }]),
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
  },
];

export function resolveContentProfile(contentType: VideoContentType) {
  return DEFAULT_CONTENT_PROFILES.find((profile) => profile.contentType === contentType) ?? null;
}
