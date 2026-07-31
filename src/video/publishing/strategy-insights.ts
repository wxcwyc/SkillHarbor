import { randomUUID } from "node:crypto";

import { requestProviderStructuredJson } from "../../llm/provider";
import type { PublishingDatabase } from "./database";
import type {
  Publication,
  StrategyEvaluation,
  StrategyInsight,
  StrategyInsightStatus,
  StrategyInsightVariable,
  StrategyInsightVariableChange,
} from "./types";

const VARIABLE_ALLOWLIST = new Set<StrategyInsightVariable>([
  "duration",
  "clip_structure",
  "narration",
  "cta",
  "title_angle",
  "description",
  "tags",
  "publish_time",
  "format",
]);
const CAUSAL_LANGUAGE =
  /导致|造成|证明了|确定是|必然(?:带来|提升|降低)|直接(?:带来|提升|降低)|\bcaused?\b|\bproves?\b|\bguarantees?\b/i;
const OLD_VIDEO_CHANGE =
  /重新生成|重新发布|再次发布|重发|修改(?:这条|当前|已评测|旧)视频|regenerat|republish|re-publish|modify (?:this|the evaluated|the old) video/i;
const NEXT_VIDEO_REFERENCE =
  /下一条|后续新视频|新的?视频|未来视频|next video|new video|future video/i;
const FROZEN_SCOPE_CHANGES: Array<{ dimension: string; pattern: RegExp }> = [
  {
    dimension: "运营目标",
    pattern:
      /(?:运营目标|内容目标).{0,12}(?:改为|改成|切换|更换|调整为)|(?:改为|改成|切换到|更换为).{0,12}(?:涨粉|引流|转化|成交|种草|传播|完播)/i,
  },
  {
    dimension: "内容类型",
    pattern:
      /(?:内容类型|题材|内容品类).{0,12}(?:改为|改成|切换|更换|调整为)|(?:改做|改成|改为|切换到|更换为).{0,12}(?:产品测评|游戏内容|知识内容|短剧|本地生活|教程)/i,
  },
  {
    dimension: "目标受众",
    pattern:
      /(?:目标受众|受众|目标人群).{0,12}(?:改为|改成|切换|更换|调整为)|(?:改为|改成|切换到|更换为).{0,6}面向/i,
  },
  {
    dimension: "实体",
    pattern:
      /(?:实体|作品|产品|游戏|系列|主题).{0,12}(?:改为|改成|切换|更换|调整为)|(?:改成分析|改为分析|切换到|更换为|换成).{0,20}《[^》]+》/i,
  },
];
const GENERIC_AUDIENCE_TERMS =
  /目标|核心|现有|当前|原有|同类|受众|人群|用户|玩家|买家|观众/g;
const CONTENT_TYPE_SCOPE_TERMS: Array<{
  contentType: string;
  pattern: RegExp;
}> = [
  { contentType: "game", pattern: /游戏(?:实机|攻略|教程|解说)/ },
  { contentType: "short_drama", pattern: /短剧|剧情短片/ },
  { contentType: "seeding", pattern: /种草(?:推荐|内容)/ },
  { contentType: "local_life", pattern: /本地生活|探店/ },
  { contentType: "knowledge", pattern: /知识(?:科普|讲解|教程)/ },
  { contentType: "product_review", pattern: /产品测评|商品测评/ },
];
const OBJECTIVE_SCOPE_TERMS: Array<{
  objective: string;
  pattern: RegExp;
}> = [
  { objective: "growth", pattern: /涨粉引流/ },
  { objective: "conversion", pattern: /转化成交|成交转化/ },
  { objective: "seeding", pattern: /种草推荐/ },
  { objective: "education", pattern: /知识传递/ },
  { objective: "entertainment", pattern: /娱乐传播/ },
  { objective: "brand", pattern: /品牌认知/ },
];
const METRIC_REFERENCES: Array<{
  metric: string;
  pattern: RegExp;
  label: string;
}> = [
  { metric: "views", pattern: /播放量|观看次数|\bviews?\b/i, label: "播放量" },
  {
    metric: "engagedViews",
    pattern: /互动观看次数|有效观看次数|\bengaged views?\b/i,
    label: "有效观看次数",
  },
  {
    metric: "averageViewDuration",
    pattern: /平均观看时长|\baverage view duration\b/i,
    label: "平均观看时长",
  },
  {
    metric: "normalizedAverageViewDuration",
    pattern: /归一化观看时长|\bnormalized average view duration\b/i,
    label: "归一化观看时长",
  },
  {
    metric: "averageViewPercentage",
    pattern: /平均观看百分比|平均观看比例|\baverage view percentage\b/i,
    label: "平均观看百分比",
  },
  {
    metric: "estimatedMinutesWatched",
    pattern: /预计观看分钟数|总观看时长|\bestimated minutes watched\b/i,
    label: "预计观看分钟数",
  },
  { metric: "likeRate", pattern: /点赞率|\blike rate\b/i, label: "点赞率" },
  {
    metric: "commentRate",
    pattern: /评论率|\bcomment rate\b/i,
    label: "评论率",
  },
  {
    metric: "shareRate",
    pattern: /分享率|\bshare rate\b/i,
    label: "分享率",
  },
  {
    metric: "engagementRate",
    pattern: /互动率|\bengagement rate\b/i,
    label: "互动率",
  },
  {
    metric: "engagedViewRate",
    pattern: /有效观看率|\bengaged view rate\b/i,
    label: "有效观看率",
  },
  {
    metric: "netSubscriberRate",
    pattern: /净订阅率|订阅转化率|\bnet subscriber rate\b/i,
    label: "净订阅率",
  },
  {
    metric: "externalConversionRate",
    pattern: /外部转化率|成交转化率|\bexternal conversion rate\b/i,
    label: "外部转化率",
  },
  {
    metric: "clickThroughRate",
    pattern: /点击率|\bclick[- ]through rate\b|\bctr\b/i,
    label: "点击率",
  },
];
const PLATFORM_REFERENCES = [
  { platform: "youtube", pattern: /\byoutube\b|油管/i, label: "YouTube" },
  { platform: "douyin", pattern: /抖音|\bdouyin\b/i, label: "抖音" },
  {
    platform: "xiaohongshu",
    pattern: /小红书|\bxiaohongshu\b|\brednote\b/i,
    label: "小红书",
  },
  { platform: "bilibili", pattern: /哔哩哔哩|B站|\bbilibili\b/i, label: "B站" },
  { platform: "tiktok", pattern: /\btiktok\b/i, label: "TikTok" },
  { platform: "wechat_channels", pattern: /视频号/i, label: "视频号" },
];

export interface StrategyInsightWriterOutput {
  finding: string;
  recommendation: string;
  variablesToChange: StrategyInsightVariableChange[];
  confidenceExplanation: string;
}

export interface StrategyInsightWriterInput {
  strategyVariables: {
    objective: string;
    strategy: string;
    targetAudience: string;
    contentType: string;
    entityId: string | null;
    entityName: string | null;
    segmentStructure: unknown;
    clipStructure: string[];
    narration: string;
    cta: string;
    titleAngle: string;
    title: string;
    description: string;
    tags: string[];
    coverText: string;
    pinnedComment: string;
    format: string;
    durationMs: number | null;
    scheduledAt: string | null;
    publishedAt: string | null;
  };
  metricDeltas: Record<string, number | null>;
  baselineScope: Record<string, unknown>;
  baselineSampleSize: number;
  limitations: string[];
  evaluationStatus: "low_confidence" | "evaluable";
  correctionReasons: string[];
}

export type StrategyInsightWriter = (
  input: StrategyInsightWriterInput,
) => Promise<unknown>;

export interface StrategyInsightFilters {
  status?: StrategyInsightStatus;
  connectionId?: string;
  objective?: string;
  contentType?: string;
  entityName?: string;
  format?: string;
}

export type InsightTransitionResult =
  | { kind: "updated" | "unchanged"; insight: StrategyInsight }
  | { kind: "conflict"; insight: StrategyInsight }
  | { kind: "not_found" };

export interface StrategyInsightRepository {
  getEvaluation(id: string): StrategyEvaluation | null;
  getPublication(id: string): Publication | null;
  getByEvaluation(evaluationId: string): StrategyInsight | null;
  insertInsight(value: StrategyInsight): StrategyInsight;
  insertOrGetInsight(value: StrategyInsight): {
    insight: StrategyInsight;
    created: boolean;
  };
  getInsight(id: string): StrategyInsight | null;
  listInsights(filters: StrategyInsightFilters): StrategyInsight[];
  transitionInsight(
    id: string,
    expected: "proposed",
    target: "accepted" | "rejected",
    transitionedAt: string,
  ): InsightTransitionResult;
}

export class StrategyInsightError extends Error {
  readonly name = "StrategyInsightError";

  constructor(
    readonly code: string,
    readonly status: number,
    message: string,
    readonly reasons: string[] = [],
  ) {
    super(message);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function nonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function normalizedScopeValue(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^\p{Letter}\p{Number}]+/gu, "");
}

function significantAudienceTerms(value: string): Set<string> {
  const normalized = normalizedScopeValue(
    value.replace(GENERIC_AUDIENCE_TERMS, ""),
  );
  const terms = new Set<string>();
  for (let index = 0; index < normalized.length - 1; index += 1) {
    terms.add(normalized.slice(index, index + 2));
  }
  return terms;
}

function audienceMatchesFrozen(
  candidate: string,
  audience: string | null,
): boolean {
  const normalizedCandidate = normalizedScopeValue(candidate);
  if (
    /^(?:目标|核心|现有|当前|原有|同类)*(?:受众|人群|用户|玩家|观众)$/.test(
      normalizedCandidate,
    )
  ) {
    return true;
  }
  if (!audience) return false;
  const normalizedAudience = normalizedScopeValue(audience);
  if (
    normalizedAudience.includes(normalizedCandidate) ||
    normalizedCandidate.includes(normalizedAudience)
  ) {
    return true;
  }
  const frozenTerms = significantAudienceTerms(audience);
  return [...significantAudienceTerms(candidate)].some((term) =>
    frozenTerms.has(term),
  );
}

function controlledScopeChangeReasons(
  recommendation: string,
  scope: StrategyInsight["scope"],
): string[] {
  const reasons: string[] = [];
  const frozenEntity = scope.entityName
    ? normalizedScopeValue(scope.entityName)
    : null;
  for (const match of recommendation.matchAll(
    /(?:做|制作|分析|讲解|围绕|聚焦|主打|改成|改为|切换到|更换为|换成).{0,8}《([^》]+)》/g,
  )) {
    if (
      !frozenEntity ||
      normalizedScopeValue(match[1] ?? "") !== frozenEntity
    ) {
      reasons.push("洞察不得引入冻结范围之外的实体。");
    }
  }
  for (const match of recommendation.matchAll(
    /(?:面向|针对)([^，。；,;\n]{2,30})/g,
  )) {
    const candidate = match[1] ?? "";
    if (
      /受众|人群|用户|玩家|买家|观众/.test(candidate) &&
      !audienceMatchesFrozen(candidate, scope.audience)
    ) {
      reasons.push("洞察不得引入冻结范围之外的目标受众。");
    }
  }
  for (const term of CONTENT_TYPE_SCOPE_TERMS) {
    if (
      term.contentType !== scope.contentType &&
      /(?:下一条|后续新视频|新的?视频|未来视频)/.test(recommendation) &&
      term.pattern.test(recommendation)
    ) {
      reasons.push("洞察不得引入冻结范围之外的内容类型。");
    }
  }
  for (const term of OBJECTIVE_SCOPE_TERMS) {
    if (
      term.objective !== scope.objective &&
      /(?:目标|重点|主打|转向|用于)/.test(recommendation) &&
      term.pattern.test(recommendation)
    ) {
      reasons.push("洞察不得引入冻结范围之外的运营目标。");
    }
  }
  return [...new Set(reasons)];
}

function approximatelyEqual(left: number, right: number): boolean {
  return Math.abs(left - right) <=
    Math.max(1e-9, Math.abs(right) * 1e-6);
}

function unsupportedNumericClaims(
  narrative: string,
  evaluation: Pick<
    StrategyEvaluation,
    "baselineSampleSize" | "deltas"
  >,
): string[] {
  const deltas = Object.values(evaluation.deltas).filter(
    (value): value is number =>
      value !== null && Number.isFinite(value),
  );
  const unsupported: string[] = [];
  const evidenceClauses = narrative
    .split(/[。！？!?；;\n]+/)
    .filter(
      (clause) =>
        /基线.{0,12}(?:样本|条)|(?:样本|条).{0,12}基线/.test(clause) ||
        METRIC_REFERENCES.some((reference) =>
          reference.pattern.test(clause),
        ),
    );
  for (const clause of evidenceClauses) {
    const tokens =
      clause.match(
        /[-+]?\d+(?:\.\d+)?(?:\s*%|\s*个百分点)?/g,
      ) ?? [];
    for (const token of tokens) {
      const numeric = Number.parseFloat(token);
      const isPercent = /%|百分点/.test(token);
      const supported = isPercent
        ? deltas.some(
            (delta) =>
              approximatelyEqual(numeric, delta * 100) ||
              (Math.abs(delta) > 1 &&
                approximatelyEqual(numeric, delta)),
          )
        : approximatelyEqual(numeric, evaluation.baselineSampleSize) ||
          deltas.some((delta) => approximatelyEqual(numeric, delta));
      if (!supported) {
        unsupported.push(token.trim());
      }
    }
  }
  return [...new Set(unsupported)];
}

function validateWriterOutput(
  value: unknown,
  scope: StrategyInsight["scope"],
  evaluation: Pick<
    StrategyEvaluation,
    "baselineSampleSize" | "deltas"
  >,
): { output: StrategyInsightWriterOutput | null; reasons: string[] } {
  if (!isRecord(value)) {
    return { output: null, reasons: ["输出必须是对象。"] };
  }
  const allowedKeys = new Set([
    "finding",
    "recommendation",
    "variablesToChange",
    "confidenceExplanation",
  ]);
  const extraKeys = Object.keys(value).filter((key) => !allowedKeys.has(key));
  const reasons: string[] = [];
  if (extraKeys.length > 0) {
    reasons.push(
      `输出不得改写指标、基线或作用域：${extraKeys.join("、")}。`,
    );
  }
  if (
    !nonEmptyString(value.finding) ||
    !nonEmptyString(value.recommendation) ||
    !nonEmptyString(value.confidenceExplanation)
  ) {
    reasons.push("finding、recommendation 和 confidenceExplanation 不能为空。");
  }
  if (!Array.isArray(value.variablesToChange)) {
    reasons.push("variablesToChange 必须是数组。");
  } else {
    if (value.variablesToChange.length > 2) {
      reasons.push("variablesToChange 最多包含 2 项。");
    }
    const seen = new Set<string>();
    for (const item of value.variablesToChange) {
      if (!isRecord(item)) {
        reasons.push("variablesToChange 项必须是对象。");
        continue;
      }
      const itemExtraKeys = Object.keys(item).filter(
        (key) =>
          !["variable", "currentObservation", "nextVideoChange"].includes(
            key,
          ),
      );
      if (itemExtraKeys.length > 0) {
        reasons.push(
          `variablesToChange 不得包含额外字段：${itemExtraKeys.join("、")}。`,
        );
      }
      if (
        !nonEmptyString(item.variable) ||
        !VARIABLE_ALLOWLIST.has(item.variable as StrategyInsightVariable)
      ) {
        reasons.push(`不支持的策略变量：${String(item.variable)}。`);
      } else if (seen.has(item.variable)) {
        reasons.push(`策略变量不得重复：${item.variable}。`);
      } else {
        seen.add(item.variable);
      }
      if (
        !nonEmptyString(item.currentObservation) ||
        !nonEmptyString(item.nextVideoChange)
      ) {
        reasons.push("每项变量必须包含当前观察和下一条新视频的改动。");
      } else if (!NEXT_VIDEO_REFERENCE.test(item.nextVideoChange)) {
        reasons.push("变量建议必须明确只作用于下一条或未来的新视频。");
      }
    }
  }
  const narrative = [
    value.finding,
    value.recommendation,
    value.confidenceExplanation,
    ...(Array.isArray(value.variablesToChange)
      ? value.variablesToChange.flatMap((item) =>
          isRecord(item)
            ? [item.currentObservation, item.nextVideoChange]
            : [],
        )
      : []),
  ]
    .filter(nonEmptyString)
    .join("\n");
  const proposedChanges = [
    value.recommendation,
    ...(Array.isArray(value.variablesToChange)
      ? value.variablesToChange.flatMap((item) =>
          isRecord(item) ? [item.nextVideoChange] : [],
        )
      : []),
  ]
    .filter(nonEmptyString)
    .join("\n");
  if (CAUSAL_LANGUAGE.test(narrative)) {
    reasons.push("洞察包含数据无法支持的因果结论。");
  }
  if (OLD_VIDEO_CHANGE.test(narrative)) {
    reasons.push("洞察不得要求重新生成、修改或重新发布已评测旧视频。");
  }
  for (const frozen of FROZEN_SCOPE_CHANGES) {
    if (frozen.pattern.test(narrative)) {
      reasons.push(`洞察不得改变冻结的${frozen.dimension}范围。`);
    }
  }
  reasons.push(...controlledScopeChangeReasons(proposedChanges, scope));
  const unsupportedNumbers = unsupportedNumericClaims(
    narrative,
    evaluation,
  );
  if (unsupportedNumbers.length > 0) {
    reasons.push(
      `洞察包含评测证据不支持的数字：${unsupportedNumbers.join("、")}。`,
    );
  }
  const supportedMetrics = new Set(
    Object.entries(evaluation.deltas)
      .filter(([, metricValue]) =>
        metricValue !== null && Number.isFinite(metricValue),
      )
      .map(([metric]) => metric),
  );
  for (const reference of METRIC_REFERENCES) {
    if (
      reference.pattern.test(narrative) &&
      !supportedMetrics.has(reference.metric)
    ) {
      reasons.push(`洞察引用了本次评测不可用的指标：${reference.label}。`);
    }
  }
  for (const reference of PLATFORM_REFERENCES) {
    if (
      reference.platform !== scope.platform &&
      reference.pattern.test(narrative)
    ) {
      reasons.push(`洞察越过了冻结的平台范围：${reference.label}。`);
    }
  }
  if (
    nonEmptyString(value.recommendation) &&
    !NEXT_VIDEO_REFERENCE.test(value.recommendation)
  ) {
    reasons.push("recommendation 必须明确面向下一条或未来的新视频。");
  }
  if (reasons.length > 0) {
    return { output: null, reasons: [...new Set(reasons)] };
  }
  return {
    output: {
      finding: (value.finding as string).trim(),
      recommendation: (value.recommendation as string).trim(),
      variablesToChange: (
        value.variablesToChange as StrategyInsightVariableChange[]
      ).map((item) => ({
        variable: item.variable,
        currentObservation: item.currentObservation.trim(),
        nextVideoChange: item.nextVideoChange.trim(),
      })),
      confidenceExplanation: (
        value.confidenceExplanation as string
      ).trim(),
    },
    reasons: [],
  };
}

function insightScope(publication: Publication): StrategyInsight["scope"] {
  return {
    connectionId: publication.connectionId,
    platform: publication.platform,
    objective: publication.strategySnapshot.objective,
    contentType: publication.strategySnapshot.contentType,
    entityId: publication.strategySnapshot.entityId,
    entityName: publication.strategySnapshot.entityName,
    format: publication.strategySnapshot.format,
    audience: publication.strategySnapshot.targetAudience || null,
  };
}

function writerInput(
  evaluation: StrategyEvaluation,
  publication: Publication,
  correctionReasons: string[],
): StrategyInsightWriterInput {
  const snapshot = publication.strategySnapshot;
  return {
    strategyVariables: {
      objective: snapshot.objective,
      strategy: snapshot.strategy,
      targetAudience: snapshot.targetAudience,
      contentType: snapshot.contentType,
      entityId: snapshot.entityId,
      entityName: snapshot.entityName,
      segmentStructure: structuredClone(snapshot.segmentStructure),
      clipStructure: structuredClone(snapshot.enabledClipRoles ?? []),
      narration: snapshot.narration,
      cta: snapshot.cta ?? "",
      titleAngle: snapshot.titleAngle ?? "",
      title: publication.metadataSnapshot.title,
      description: publication.metadataSnapshot.description,
      tags: structuredClone(publication.metadataSnapshot.tags),
      coverText: publication.metadataSnapshot.coverText,
      pinnedComment: publication.metadataSnapshot.pinnedComment,
      format: snapshot.format,
      durationMs: snapshot.durationMs ?? null,
      scheduledAt: publication.scheduledAt,
      publishedAt: publication.publishedAt,
    },
    metricDeltas: structuredClone(evaluation.deltas),
    baselineScope: structuredClone(evaluation.baselineScope),
    baselineSampleSize: evaluation.baselineSampleSize,
    limitations: [...evaluation.limitations],
    evaluationStatus: evaluation.status as "low_confidence" | "evaluable",
    correctionReasons: [...correctionReasons],
  };
}

function supportingPublicationIds(
  evaluation: StrategyEvaluation,
): string[] {
  const baselineIds = Array.isArray(
    evaluation.baselineScope.publicationIds,
  )
    ? evaluation.baselineScope.publicationIds.filter(
        (value): value is string => typeof value === "string",
      )
    : [];
  return [...new Set([evaluation.publicationId, ...baselineIds])];
}

export function createProviderStrategyInsightWriter(): StrategyInsightWriter {
  return async (input) => {
    const result =
      await requestProviderStructuredJson<StrategyInsightWriterOutput>(
        input,
        {
          systemPrompt: [
            "你是视频运营策略评测编辑，只能根据输入中的冻结策略变量、原始指标差值、基线范围、样本量和限制生成洞察。",
            "只输出 JSON：{finding,recommendation,variablesToChange,confidenceExplanation}。",
            `variablesToChange 最多 2 项，variable 只能是：${[...VARIABLE_ALLOWLIST].join(", ")}。`,
            "finding 只能描述相关性或相对差异，不得声称因果。",
            "recommendation 和 nextVideoChange 只能描述下一条或未来新视频的测试，不得修改、重新生成或重新发布已评测视频。",
            "connectionId、发布平台、运营目标、内容类型、实体、目标受众和当前格式是冻结作用域，不得改写或建议切换；format 变量仅可描述下一条新视频的格式实验。",
            "不得输出或改写指标、基线、样本范围、OAuth 数据或上传会话。",
            input.correctionReasons.length > 0
              ? `上一次输出未通过：${input.correctionReasons.join("；")}`
              : "",
          ]
            .filter(Boolean)
            .join("\n"),
          usageSource: "llm.video_strategy_insight",
        },
      );
    if (!result.ok || !result.data) {
      throw new StrategyInsightError(
        "INSIGHT_PROVIDER_FAILED",
        502,
        result.error ?? "Strategy insight provider failed",
      );
    }
    return result.data;
  };
}

export function createStrategyInsightService(options: {
  repository: StrategyInsightRepository;
  writer: StrategyInsightWriter;
  now?: () => Date;
  generateId?: () => string;
  maxAttempts?: number;
}) {
  const now = options.now ?? (() => new Date());
  const generateId =
    options.generateId ??
    (() => `insight_${randomUUID().replaceAll("-", "").slice(0, 16)}`);
  const maxAttempts = Math.max(1, Math.min(3, options.maxAttempts ?? 2));
  const generationInFlight = new Map<
    string,
    Promise<StrategyInsight | null>
  >();

  async function transition(
    id: string,
    target: "accepted" | "rejected",
  ): Promise<StrategyInsight> {
    const result = options.repository.transitionInsight(
      id,
      "proposed",
      target,
      now().toISOString(),
    );
    if (result.kind === "not_found") {
      throw new StrategyInsightError(
        "INSIGHT_NOT_FOUND",
        404,
        "Strategy insight not found",
      );
    }
    if (result.kind === "conflict") {
      throw new StrategyInsightError(
        "INSIGHT_STATUS_CONFLICT",
        409,
        `Strategy insight is already ${result.insight.status}`,
      );
    }
    return result.insight;
  }

  async function generateNew(
    evaluationId: string,
  ): Promise<StrategyInsight | null> {
    const evaluation = options.repository.getEvaluation(evaluationId);
    if (!evaluation) {
      throw new StrategyInsightError(
        "EVALUATION_NOT_FOUND",
        404,
        "Strategy evaluation not found",
      );
    }
    if (evaluation.status === "descriptive") {
      return null;
    }
    const publication = options.repository.getPublication(
      evaluation.publicationId,
    );
    if (!publication) {
      throw new StrategyInsightError(
        "PUBLICATION_NOT_FOUND",
        404,
        "Publication not found",
      );
    }
    let correctionReasons: string[] = [];
    const scope = insightScope(publication);
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      const raw = await options.writer(
        writerInput(evaluation, publication, correctionReasons),
      );
      const validated = validateWriterOutput(raw, scope, evaluation);
      if (validated.output) {
        const timestamp = now().toISOString();
        return options.repository.insertOrGetInsight({
          id: generateId(),
          evaluationId: evaluation.id,
          scope,
          finding: validated.output.finding,
          recommendation: validated.output.recommendation,
          variablesToChange: validated.output.variablesToChange,
          supportingPublicationIds: supportingPublicationIds(evaluation),
          confidence:
            evaluation.status === "low_confidence" ? 0.55 : 0.8,
          confidenceExplanation: validated.output.confidenceExplanation,
          limitations: [...evaluation.limitations],
          status: "proposed",
          acceptedAt: null,
          createdAt: timestamp,
          updatedAt: timestamp,
        }).insight;
      }
      correctionReasons = validated.reasons;
    }
    throw new StrategyInsightError(
      "INSIGHT_OUTPUT_INVALID",
      422,
      "Strategy insight output failed validation",
      correctionReasons,
    );
  }

  return {
    generate(evaluationId: string): Promise<StrategyInsight | null> {
      const evaluation = options.repository.getEvaluation(evaluationId);
      if (evaluation?.status === "descriptive") {
        return Promise.resolve(null);
      }
      const existing = options.repository.getByEvaluation(evaluationId);
      if (existing) {
        return Promise.resolve(existing);
      }
      const active = generationInFlight.get(evaluationId);
      if (active) {
        return active;
      }
      const pending = generateNew(evaluationId).finally(() => {
        generationInFlight.delete(evaluationId);
      });
      generationInFlight.set(evaluationId, pending);
      return pending;
    },
    list(filters: StrategyInsightFilters = {}): StrategyInsight[] {
      return options.repository.listInsights(filters);
    },
    accept(id: string): Promise<StrategyInsight> {
      return transition(id, "accepted");
    },
    reject(id: string): Promise<StrategyInsight> {
      return transition(id, "rejected");
    },
  };
}

export type StrategyInsightService = ReturnType<
  typeof createStrategyInsightService
>;

export function createPublishingStrategyInsightRepository(
  database: PublishingDatabase,
): StrategyInsightRepository {
  return {
    getEvaluation: (id) => database.evaluations.get(id),
    getPublication: (id) => database.publications.get(id),
    getByEvaluation: (evaluationId) =>
      database.insights.getByEvaluation(evaluationId),
    insertInsight: (value) => database.insights.insert(value),
    insertOrGetInsight: (value) =>
      database.insights.insertOrGet(value),
    getInsight: (id) => database.insights.get(id),
    listInsights: (filters) => database.insights.list(filters),
    transitionInsight: (id, expected, target, transitionedAt) =>
      database.insights.transitionExpected(
        id,
        expected,
        target,
        transitionedAt,
      ),
  };
}

export function getStrategyInsightApiService(options: {
  database: PublishingDatabase;
  writer?: StrategyInsightWriter;
}): StrategyInsightService {
  return createStrategyInsightService({
    repository: createPublishingStrategyInsightRepository(options.database),
    writer: options.writer ?? createProviderStrategyInsightWriter(),
  });
}

export function strategyInsightErrorResponse(error: unknown): {
  status: number;
  body: { code: string; error: string; reasons?: string[] };
} {
  if (error instanceof StrategyInsightError) {
    return {
      status: error.status,
      body: {
        code: error.code,
        error: error.message,
        ...(error.reasons.length > 0 ? { reasons: error.reasons } : {}),
      },
    };
  }
  return {
    status: 500,
    body: {
      code: "STRATEGY_INSIGHT_ERROR",
      error: "Strategy insight request failed",
    },
  };
}
