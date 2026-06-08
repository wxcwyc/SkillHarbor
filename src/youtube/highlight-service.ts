import {
  getYoutubeHighlightRecord,
  getYoutubeTranscript,
  getYoutubeVideoRecord,
  upsertYoutubeHighlightRecord
} from "./store";
import { getSharedDatabase } from "../db/shared";
import { createYoutubeInferenceRuntime } from "./inference";
import { getLocalVideoRecord } from "./local-ingest";
import { recordYoutubeMetric } from "./metrics";
import { runHighlightEngine } from "./highlights/engine";
import { classifyHighlightProfile } from "./highlights/classifier";
import { DEFAULT_HIGHLIGHT_PROFILES } from "./highlights/default-profiles";
import type { HighlightProfile } from "./highlights/profile-types";
import type { HighlightSignal } from "./highlights/signals/types";
import type {
  YoutubeHighlightItem,
  YoutubeHighlightRecord,
  LocalVideoRecord,
  YoutubeTranscriptRecord,
  YoutubeVideoRecord
} from "./types";

export const YOUTUBE_HIGHLIGHT_PROMPT_VERSION = "youtube-highlight-v1";

export type YoutubeHighlightStore = {
  getYoutubeVideoRecord(videoId: string): Promise<YoutubeVideoRecord | null>;
  getYoutubeTranscript(videoId: string, lang: string, version: string): Promise<YoutubeTranscriptRecord | null>;
  getYoutubeHighlightRecord(
    videoId: string,
    sourceLang: string,
    transcriptVersion: string,
    promptVersion: string,
    model: string,
    keywords?: string
  ): Promise<YoutubeHighlightRecord | null>;
  upsertYoutubeHighlightRecord(record: YoutubeHighlightRecord): Promise<YoutubeHighlightRecord>;
};

export type YoutubeHighlightChunk = {
  chunkIndex: number;
  startMs: number;
  endMs: number;
  segments: YoutubeTranscriptRecord["segments"];
};

export type YoutubeHighlightCandidateGenerator = (input: {
  videoId: string;
  sourceLang: string;
  transcriptVersion: string;
  chunk: YoutubeHighlightChunk;
  maxCandidates: number;
  keywordPattern?: RegExp | null;
  keywords?: string;
}) => Promise<YoutubeHighlightItem[]>;

export type YoutubeHighlightServiceInput = {
  store?: YoutubeHighlightStore;
  getLocalVideoRecord?: (videoId: string) => LocalVideoRecord | null | Promise<LocalVideoRecord | null>;
  generateCandidates?: YoutubeHighlightCandidateGenerator;
  now?: () => Date;
  promptVersion?: string;
  model?: string;
  windowMs?: number;
  overlapMs?: number;
  maxCandidatesPerChunk?: number;
  maxHighlights?: number;
  profile?: HighlightProfile | null;
  signals?: HighlightSignal[];
  keywords?: string;
};

function buildHighlightRecordId(
  videoId: string,
  sourceLang: string,
  transcriptVersion: string,
  promptVersion: string,
  model: string,
  keywords?: string
) {
  const base = `youtube:${videoId}:${sourceLang}:${transcriptVersion}:${promptVersion}:${model}`;
  return keywords?.trim() ? `${base}:kw:${keywords.trim()}` : base;
}

function chunkTranscriptSegments(
  segments: YoutubeTranscriptRecord["segments"],
  windowMs: number,
  overlapMs: number
) {
  if (segments.length === 0) {
    return [] as YoutubeHighlightChunk[];
  }

  const firstStart = segments[0]?.startMs ?? 0;
  const lastEnd = segments[segments.length - 1]?.endMs ?? firstStart;
  const stepMs = Math.max(1, windowMs - overlapMs);
  const chunks: YoutubeHighlightChunk[] = [];

  for (let startMs = firstStart, chunkIndex = 0; startMs <= lastEnd; startMs += stepMs, chunkIndex += 1) {
    const endMs = startMs + windowMs;
    const chunkSegments = segments.filter((segment) => segment.endMs > startMs && segment.startMs < endMs);

    if (chunkSegments.length > 0) {
      chunks.push({
        chunkIndex,
        startMs,
        endMs,
        segments: chunkSegments
      });
    }

    if (endMs >= lastEnd) {
      break;
    }
  }

  return chunks;
}


function hasOverlap(a: YoutubeHighlightItem, b: YoutubeHighlightItem, toleranceMs = 2_000) {
  return Math.min(a.endMs, b.endMs) - Math.max(a.startMs, b.startMs) > toleranceMs;
}

function dedupeHighlightItems(items: YoutubeHighlightItem[], maxHighlights: number) {
  // NMS: sort by confidence desc, keep an item only if it has no overlap with already-selected items.
  // 2-second tolerance avoids rejecting clips that merely share a boundary frame.
  const sorted = [...items].sort(
    (left, right) =>
      (right.confidence ?? 0) - (left.confidence ?? 0) || left.startMs - right.startMs
  );
  const deduped: YoutubeHighlightItem[] = [];

  for (const item of sorted) {
    if (deduped.some((existing) => hasOverlap(existing, item))) {
      continue;
    }
    deduped.push(item);
    if (deduped.length >= maxHighlights) {
      break;
    }
  }

  return deduped.sort((left, right) => left.startMs - right.startMs);
}

// Generic highlight signals (educational/analysis) + gaming action signals
const HIGHLIGHT_SIGNAL_PATTERN =
  /\b(problem|build|built|demo|show|result|strategy|decision|important|key|finally|exactly|mistake|risk|opportunity|kill|killed|boss|raid|attack|defend|siege|survive|tame|tamed|craft|died|dead|escape|danger|critical|clutch|epic|insane|crazy|huge)\b|问题|结果|策略|关键|重点|结论|风险|机会|实战|案例|驯服|突袭|攻城|守卫|Boss|击杀|爆头|危机|绝境|反杀|暴雪|过冬|饥饿|崩溃|完成|胜利|失败|死亡|逃脱|招募|建村/i;
const LOW_VALUE_PATTERN = /\b(thanks for watching|subscribe|like and subscribe|intro|welcome back|today we|in this video|guys welcome)\b|订阅|点赞|关注|欢迎回来|今天我们|本期视频|大家好/i;

function buildKeywordPattern(keywords: string): RegExp | null {
  const terms = keywords.split(/[，,、\s]+/).map((t) => t.trim()).filter((t) => t.length > 0);
  if (terms.length === 0) return null;
  const escaped = terms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return new RegExp(escaped.join("|"), "i");
}

function getSegmentScore(
  segment: YoutubeTranscriptRecord["segments"][number],
  keywordPattern?: RegExp | null
) {
  const text = segment.text.trim();
  const length = text.length;
  const densityScore = Math.min(0.3, length / 360);
  const signalScore = HIGHLIGHT_SIGNAL_PATTERN.test(text) ? 0.32 : 0;
  const keywordScore = keywordPattern?.test(text) ? 0.48 : 0;
  const punctuationScore = /[.!?。！？:：]/.test(text) ? 0.12 : 0;
  const durationMs = Math.max(0, segment.endMs - segment.startMs);
  const durationScore = durationMs >= 4_000 && durationMs <= 90_000 ? 0.12 : 0.04;
  const lowValuePenalty = LOW_VALUE_PATTERN.test(text) ? 0.28 : 0;

  return Math.max(0.05, 0.32 + densityScore + signalScore + keywordScore + punctuationScore + durationScore - lowValuePenalty);
}

// Builds time windows centred on keyword-matching anchor segments.
// Falls back to all segments if no anchor is found (keyword might be semantic, not literal).
function buildKeywordChunks(
  segments: YoutubeTranscriptRecord["segments"],
  keywords: string,
  windowMs: number
): YoutubeHighlightChunk[] {
  const pattern = buildKeywordPattern(keywords);
  if (!pattern) return [];

  const anchors: number[] = [];
  for (let i = 0; i < segments.length; i++) {
    if (pattern.test(segments[i]!.text)) anchors.push(i);
  }

  if (anchors.length === 0) return [];

  const halfMs = windowMs / 2;
  const raw: YoutubeHighlightChunk[] = anchors.map((anchorIdx, chunkIndex) => {
    const anchor = segments[anchorIdx]!;
    const from = anchor.startMs - halfMs;
    const to = anchor.endMs + halfMs;
    const segs = segments.filter((s) => s.endMs > from && s.startMs < to);
    return { chunkIndex, startMs: segs[0]?.startMs ?? anchor.startMs, endMs: segs[segs.length - 1]?.endMs ?? anchor.endMs, segments: segs };
  });

  // Merge overlapping windows
  const merged: YoutubeHighlightChunk[] = [];
  for (const chunk of raw.sort((a, b) => a.startMs - b.startMs)) {
    const prev = merged[merged.length - 1];
    if (prev && chunk.startMs <= prev.endMs) {
      const segs = [...new Map([...prev.segments, ...chunk.segments].map((s) => [s.index, s])).values()];
      prev.endMs = Math.max(prev.endMs, chunk.endMs);
      prev.segments = segs.sort((a, b) => a.startMs - b.startMs);
    } else {
      merged.push({ ...chunk, chunkIndex: merged.length });
    }
  }

  return merged;
}

function buildContextQuote(
  segments: YoutubeTranscriptRecord["segments"],
  anchorIndex: number
) {
  const anchor = segments[anchorIndex];
  if (!anchor) {
    return null;
  }

  const context = [anchor];
  const previous = segments[anchorIndex - 1];
  const next = segments[anchorIndex + 1];

  if (previous && anchor.startMs - previous.endMs <= 12_000) {
    context.unshift(previous);
  }

  if (next && next.startMs - anchor.endMs <= 12_000) {
    context.push(next);
  }

  let selected = context;
  while (selected.map((segment) => segment.text.trim()).join(" ").length > 420 && selected.length > 1) {
    selected = selected.filter((segment) => segment.index === anchor.index);
  }

  return {
    quote: selected.map((segment) => segment.text.trim()).filter(Boolean).join(" "),
    startMs: selected[0]?.startMs ?? anchor.startMs,
    endMs: selected[selected.length - 1]?.endMs ?? anchor.endMs
  };
}

function buildLocalHighlightTitle(text: string, fallbackIndex: number) {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (!normalized) {
    return `关键片段 ${fallbackIndex + 1}`;
  }

  return normalized.length > 56 ? `${normalized.slice(0, 56).trim()}...` : normalized;
}

function generateLocalHighlightCandidates(input: {
  chunk: YoutubeHighlightChunk;
  maxCandidates: number;
  keywordPattern?: RegExp | null;
  keywords?: string;
}) {
  return input.chunk.segments
    .map((segment, segmentIndex) => {
      const context = buildContextQuote(input.chunk.segments, segmentIndex);
      if (!context?.quote) {
        return null;
      }

      const score = getSegmentScore(segment, input.keywordPattern);
      // In keyword mode, use keyword-derived Chinese title instead of raw (possibly English) transcript text
      const title = input.keywords?.trim()
        ? `${input.keywords.trim()} 相关片段 ${segmentIndex + 1}`
        : buildLocalHighlightTitle(segment.text, segmentIndex);
      return {
        segment,
        score,
        item: {
          id: `highlight-${input.chunk.chunkIndex}-${segment.index}`,
          title,
          quote: context.quote,
          startMs: context.startMs,
          endMs: context.endMs,
          confidence: Number(Math.min(0.92, score).toFixed(2))
        } satisfies YoutubeHighlightItem
      };
    })
    .filter((candidate): candidate is NonNullable<typeof candidate> => candidate !== null)
    .sort((left, right) => right.score - left.score || left.segment.startMs - right.segment.startMs)
    .slice(0, input.maxCandidates)
    .map((candidate) => candidate.item);
}

const youtubeInferenceRuntime = createYoutubeInferenceRuntime({ db: getSharedDatabase() });

function buildEvenHighlights(videoId: string, durationSec: number, count: number): YoutubeHighlightItem[] {
  if (!durationSec || count <= 0) return [];
  const segMs = Math.floor((durationSec * 1000) / (count + 1));
  return Array.from({ length: count }, (_, i) => {
    const startMs = segMs * (i + 1) - 15_000;
    const endMs = startMs + 30_000;
    return {
      id: `highlight-even-${videoId}-${i}`,
      title: `片段 ${i + 1}`,
      quote: "",
      startMs: Math.max(0, startMs),
      endMs: Math.min(durationSec * 1000, endMs),
      confidence: 0.3
    };
  });
}

function candidatesToHighlightItems(
  candidates: ReturnType<typeof runHighlightEngine>
): YoutubeHighlightItem[] {
  return candidates.map((c) => ({
    id: c.id,
    title: c.title,
    quote: c.reasons[0] ?? c.title,
    startMs: c.startMs,
    endMs: c.endMs,
    confidence: Number(Math.min(0.99, c.confidence).toFixed(2))
  }));
}

export function createYoutubeHighlightService(input: YoutubeHighlightServiceInput = {}) {
  const store = input.store ?? {
    getYoutubeVideoRecord,
    getYoutubeTranscript,
    getYoutubeHighlightRecord,
    upsertYoutubeHighlightRecord
  };
  const generateCandidates =
    input.generateCandidates ??
    (async ({ chunk, maxCandidates, keywordPattern, keywords: kw }) => generateLocalHighlightCandidates({ chunk, maxCandidates, keywordPattern, keywords: kw }));
  const now = input.now ?? (() => new Date());
  const promptVersion = input.promptVersion ?? YOUTUBE_HIGHLIGHT_PROMPT_VERSION;
  const model = input.model ?? process.env.SKILLHARBOR_YOUTUBE_HIGHLIGHT_MODEL ?? "gpt-5.4";
  const windowMs = input.windowMs ?? 90_000;
  const overlapMs = input.overlapMs ?? 15_000;
  const maxCandidatesPerChunk = input.maxCandidatesPerChunk ?? 2;
  const maxHighlights = input.maxHighlights ?? 5;
  const profile = input.profile ?? null;
  const signals = input.signals ?? [];
  const serviceKeywords = input.keywords;
  const getLocalRecord = input.getLocalVideoRecord ?? getLocalVideoRecord;

  return {
    async generateHighlights(params: { videoId: string; force?: boolean; keywords?: string }) {
      const keywords = params.keywords?.trim() || serviceKeywords?.trim() || undefined;
      console.log(`[高光生成] 开始 videoId=${params.videoId}`);
      const videoRecord = await store.getYoutubeVideoRecord(params.videoId);
      const localRecord = params.videoId.startsWith("local:")
        ? await getLocalRecord(params.videoId)
        : null;
      console.log(`[高光生成] 视频记录: ${videoRecord ? `transcriptStatus=${videoRecord.transcriptStatus}` : "未建档"}`);

      // No transcript — fall back to LLM metadata analysis + thumbnail frames
      if (!videoRecord?.sourceLang || !videoRecord.transcriptVersion) {
        console.log(`[高光生成] 无字幕 — 尝试视频帧视觉分析`);
        const fallbackTitle = videoRecord?.title ?? localRecord?.title;
        const fallbackDurationSec =
          videoRecord?.durationSec ?? (localRecord?.durationMs ? Math.round(localRecord.durationMs / 1000) : undefined);
        const metaItems = fallbackTitle
          ? await youtubeInferenceRuntime
              .generateHighlightsFromMetadata({
                videoId: params.videoId,
                title: fallbackTitle,
                channelTitle: videoRecord?.channelTitle,
                durationSec: fallbackDurationSec,
                maxHighlights,
                keywords
              })
              .catch((err: unknown) => {
                console.log(`[高光生成] 视觉分析失败: ${err instanceof Error ? err.message : String(err)}`);
                return null;
              })
          : null;

        const timestamp = now().toISOString();
        const items: YoutubeHighlightItem[] = metaItems?.items ?? buildEvenHighlights(params.videoId, fallbackDurationSec ?? 0, maxHighlights);
        console.log(`[高光生成] 无字幕路径完成 — 来源=${metaItems ? "LLM视觉" : "均匀切段"} 片段数=${items.length}`);
        const noTranscriptBase = `youtube:${params.videoId}:no-transcript:${promptVersion}`;
        const noTranscriptId = keywords ? `${noTranscriptBase}:kw:${keywords}` : noTranscriptBase;
        const record: YoutubeHighlightRecord = {
          id: noTranscriptId,
          videoId: params.videoId,
          sourceLang: "und",
          transcriptVersion: "metadata",
          promptVersion,
          model: metaItems?.model ?? "none",
          generationSource: metaItems ? "llm" : "local-fallback",
          items,
          ...(keywords ? { keywords } : {}),
          createdAt: timestamp,
          updatedAt: timestamp
        };
        await store.upsertYoutubeHighlightRecord(record).catch(() => {});
        return record;
      }

      const cached = await store.getYoutubeHighlightRecord(
        params.videoId,
        videoRecord.sourceLang,
        videoRecord.transcriptVersion,
        promptVersion,
        model,
        keywords
      );
      if (cached && !params.force) {
        console.log(`[高光生成] 命中缓存 videoId=${params.videoId} lang=${videoRecord.sourceLang}`);
        recordYoutubeMetric("highlight_hit", {
          videoId: params.videoId,
          lang: videoRecord.sourceLang,
          model
        });
        return cached;
      }

      console.log(`[高光生成] 有字幕 lang=${videoRecord.sourceLang} — 开始字幕分析`);
      const transcript = await store.getYoutubeTranscript(
        params.videoId,
        videoRecord.sourceLang,
        videoRecord.transcriptVersion
      );
      if (!transcript) {
        console.log(`[高光生成] 字幕记录不存在 transcriptVersion=${videoRecord.transcriptVersion}`);
        throw new Error(
          `Missing transcript for ${params.videoId}:${videoRecord.sourceLang}:${videoRecord.transcriptVersion}`
        );
      }
      console.log(`[高光生成] 字幕加载成功 segments=${transcript.segments.length}`);

      // Profile-engine path: use the rule-first engine when a profile and signals are provided.
      if (profile && signals.length > 0) {
        const engineCandidates = runHighlightEngine(profile, signals);
        if (engineCandidates.length > 0) {
          const engineItems = candidatesToHighlightItems(engineCandidates);
          const timestamp = now().toISOString();
          const engineRecord: YoutubeHighlightRecord = {
            id: buildHighlightRecordId(
              params.videoId,
              videoRecord.sourceLang,
              videoRecord.transcriptVersion,
              promptVersion,
              model,
              keywords
            ),
            videoId: params.videoId,
            sourceLang: videoRecord.sourceLang,
            transcriptVersion: videoRecord.transcriptVersion,
            promptVersion,
            model,
            generationSource: "local-fallback",
            items: engineItems,
            ...(keywords ? { keywords } : {}),
            createdAt: timestamp,
            updatedAt: timestamp
          };
          await store.upsertYoutubeHighlightRecord(engineRecord);
          recordYoutubeMetric("highlight_miss", {
            videoId: params.videoId,
            lang: videoRecord.sourceLang,
            model
          });
          return engineRecord;
        }
      }

      // When keywords are present, build keyword-centred windows so the LLM only sees
      // relevant segments and the local fallback scores by keyword match.
      const keywordPattern = keywords ? buildKeywordPattern(keywords) : null;
      const keywordChunks = keywords ? buildKeywordChunks(transcript.segments, keywords, windowMs) : [];
      const keywordLiteralHits = keywordChunks.length;
      const inferenceSegments = keywordChunks.length > 0
        ? keywordChunks.flatMap((c) => c.segments).filter((s, i, arr) => arr.findIndex((x) => x.index === s.index) === i)
        : transcript.segments;

      if (keywords) {
        console.log(`[高光生成] keywords="${keywords}" 字面命中窗口=${keywordLiteralHits} 推理片段=${inferenceSegments.length}/${transcript.segments.length}${keywordLiteralHits === 0 ? " (关键词未命中字面匹配，使用全文)" : ""}`);
      }

      // Auto-classify video type to pick a content-aware highlight definition.
      const classificationResult = classifyHighlightProfile({
        profiles: DEFAULT_HIGHLIGHT_PROFILES,
        title: videoRecord.title,
        description: videoRecord.channelTitle,
        transcriptSnippets: transcript.segments.slice(0, 12).map((s) => s.text)
      });
      const selectedProfile = DEFAULT_HIGHLIGHT_PROFILES.find((p) => p.id === classificationResult.recommendedProfileId);
      const highlightDefinition = selectedProfile?.highlightDefinition;
      console.log(`[高光生成] 内容分类=${classificationResult.recommendedProfileId} 置信度=${classificationResult.confidence} definition=${highlightDefinition ? "已注入" : "无"}`);

      const inferred = await youtubeInferenceRuntime.generateHighlights({
        videoId: params.videoId,
        sourceLang: videoRecord.sourceLang,
        transcriptVersion: videoRecord.transcriptVersion,
        segments: inferenceSegments,
        maxHighlights,
        keywords,
        highlightDefinition
      });

      // Local fallback: use keyword chunks when available, otherwise full sliding windows.
      const fallbackChunks = keywordChunks.length > 0
        ? keywordChunks
        : chunkTranscriptSegments(transcript.segments, windowMs, overlapMs);

      const rawItems = inferred?.items
        ? inferred.items
        : (
            await Promise.all(
              fallbackChunks.map(async (chunk) =>
                (await generateCandidates({
                  videoId: params.videoId,
                  sourceLang: videoRecord.sourceLang!,
                  transcriptVersion: videoRecord.transcriptVersion!,
                  chunk,
                  maxCandidates: maxCandidatesPerChunk,
                  keywordPattern,
                  keywords
                })).slice(0, maxCandidatesPerChunk)
              )
            )
          ).flat();

      // Always apply NMS — LLM can return overlapping timestamps too.
      const items = dedupeHighlightItems(rawItems, maxHighlights);
      const recordModel = inferred?.model ?? model;
      const generationSource = inferred?.items ? "llm" : "local-fallback";
      const timestamp = now().toISOString();
      const record: YoutubeHighlightRecord = {
        id: buildHighlightRecordId(
          params.videoId,
          videoRecord.sourceLang,
          videoRecord.transcriptVersion,
          promptVersion,
          recordModel,
          keywords
        ),
        videoId: params.videoId,
        sourceLang: videoRecord.sourceLang,
        transcriptVersion: videoRecord.transcriptVersion,
        promptVersion,
        model: recordModel,
        generationSource,
        items,
        ...(keywords ? { keywords } : {}),
        createdAt: timestamp,
        updatedAt: timestamp
      };

      await store.upsertYoutubeHighlightRecord(record);
      console.log(`[高光生成] 字幕分析完成 — 来源=${generationSource} 片段数=${items.length} model=${recordModel}`);
      recordYoutubeMetric("highlight_miss", {
        videoId: params.videoId,
        lang: videoRecord.sourceLang,
        model: recordModel
      });
      return record;
    }
  };
}
