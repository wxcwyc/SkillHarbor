import type { VideoContentType } from "./types";

export type ContentProfile = {
  id: string;
  contentType: VideoContentType;
  name: string;
  baseProfileIds: string[];
  clipRoles: string[];
  operatingStructure: string[];
  riskChecks: string[];
};

export const DEFAULT_CONTENT_PROFILES: ContentProfile[] = [
  {
    id: "content.game.default",
    contentType: "game",
    name: "游戏内容",
    baseProfileIds: ["genre.fps.default", "genre.moba.default", "genre.rpg.default"],
    clipRoles: ["hook", "skill", "turning_point", "payoff"],
    operatingStructure: ["peak action first", "context", "payoff", "follow for more"],
    riskChecks: ["copyrighted music", "toxic language"],
  },
  {
    id: "content.short_drama.default",
    contentType: "short_drama",
    name: "短剧/剧情",
    baseProfileIds: [],
    clipRoles: ["hook", "conflict", "reversal", "payoff"],
    operatingStructure: ["conflict", "misdirection", "reveal", "cliffhanger"],
    riskChecks: ["misleading claims", "sensitive themes"],
  },
  {
    id: "content.seeding.default",
    contentType: "seeding",
    name: "种草/带货",
    baseProfileIds: [],
    clipRoles: ["hook", "pain", "proof", "cta"],
    operatingStructure: ["pain point", "benefit", "proof", "compliant CTA"],
    riskChecks: ["false efficacy", "medical claims", "fake discount"],
  },
  {
    id: "content.knowledge.default",
    contentType: "knowledge",
    name: "知识科普",
    baseProfileIds: [],
    clipRoles: ["hook", "answer", "example", "summary"],
    operatingStructure: ["question", "answer", "example", "takeaway"],
    riskChecks: ["unsupported claims"],
  },
  {
    id: "content.local_life.default",
    contentType: "local_life",
    name: "探店/本地生活",
    baseProfileIds: [],
    clipRoles: ["hook", "environment", "experience", "recommendation"],
    operatingStructure: ["hook", "environment", "highlight", "avoidance tip", "recommendation"],
    riskChecks: ["undisclosed sponsorship", "absolute claims"],
  },
  {
    id: "content.tutorial.default",
    contentType: "tutorial",
    name: "教程",
    baseProfileIds: [],
    clipRoles: ["goal", "step", "result", "mistake"],
    operatingStructure: ["goal", "steps", "result", "common mistake"],
    riskChecks: ["unsafe instruction"],
  },
  {
    id: "content.product_review.default",
    contentType: "product_review",
    name: "产品评测",
    baseProfileIds: [],
    clipRoles: ["verdict", "test", "comparison", "fit"],
    operatingStructure: ["verdict first", "test", "pros and cons", "who it fits"],
    riskChecks: ["fake comparison", "undisclosed sponsorship"],
  },
  {
    id: "content.interview.default",
    contentType: "interview",
    name: "访谈",
    baseProfileIds: [],
    clipRoles: ["hook", "insight", "quote", "takeaway"],
    operatingStructure: ["strong quote", "context", "insight", "takeaway"],
    riskChecks: ["out of context quote"],
  },
  {
    id: "content.vlog.default",
    contentType: "vlog",
    name: "Vlog",
    baseProfileIds: [],
    clipRoles: ["hook", "moment", "emotion", "payoff"],
    operatingStructure: ["hook", "moment", "emotion", "payoff"],
    riskChecks: ["privacy exposure"],
  },
];

export function resolveContentProfile(contentType: VideoContentType) {
  return DEFAULT_CONTENT_PROFILES.find((profile) => profile.contentType === contentType) ?? null;
}
