import { videoOpsStorePath } from "../persistence";
import { getOutputPlan, updateOutputPlanVoiceovers } from "../output-plan/store";
import type { NarrationItem, NarrationVoiceoverStatus, OutputLanguage, OutputPlan } from "../output-plan/types";
import {
  configuredVoiceoverAdapter,
  createNarrationVoiceoverFingerprint,
  synthesizeNarrationVoiceover,
  type VoiceoverAdapter,
} from "./service";

type QueueRequest = {
  outputPlanId: string;
  expectedRevision: number;
  narrationIds?: string[];
};

type QueueResult = {
  outputPlan: OutputPlan;
  queuedNarrationIds: string[];
};

type QueueDependencies = {
  schedule?: (task: () => Promise<void> | void) => void;
  adapter?: VoiceoverAdapter;
};

type PendingTask = {
  outputPlanId: string;
  narrationId: string;
  language: OutputLanguage;
  fingerprint: string;
  generationId: string;
  adapter?: VoiceoverAdapter;
};

const pendingFingerprints = new Set<string>();
const SAFE_VOICEOVER_ID = /^[A-Za-z0-9_-]+$/;

function pendingKey(outputPlanId: string, narrationId: string, fingerprint: string) {
  return `${outputPlanId}\0${narrationId}\0${fingerprint}`;
}

function generationId() {
  return `voiceover_generation_${Math.random().toString(36).slice(2, 10)}`;
}

function voiceoverWorkDir(outputPlanId: string) {
  return videoOpsStorePath(`media/voiceovers/${outputPlanId}`);
}

function voiceoverOutputPath(outputPlanId: string, narrationId: string) {
  return videoOpsStorePath(`media/voiceovers/${outputPlanId}/${narrationId}.mp3`);
}

function validateVoiceoverIdentity(outputPlanId: string, narrationId: string) {
  if (!SAFE_VOICEOVER_ID.test(outputPlanId) || !SAFE_VOICEOVER_ID.test(narrationId)) {
    throw new Error("Voiceover identity is invalid");
  }
}

function isRetryableStatus(status: NarrationVoiceoverStatus) {
  return status === "queued" || status === "failed" || status === "degraded";
}

function normalizeNarrationIds(plan: OutputPlan, narrationIds?: string[]) {
  if (!narrationIds) return null;
  const ids = [...new Set(narrationIds.map((item) => item.trim()).filter(Boolean))];
  const existing = new Set(plan.timeline.narration.map((item) => item.id));
  for (const id of ids) {
    if (!existing.has(id)) throw new Error(`Narration id is outside the output plan boundary: ${id}`);
  }
  return ids;
}

function narrationVariant(plan: OutputPlan, language: OutputLanguage, narrationId: string) {
  const variant = plan.narrationVariants[language];
  const narration = variant?.narration.find((item) => item.id === narrationId);
  return variant && narration ? { variant, narration } : null;
}

async function runVoiceoverTask(task: PendingTask) {
  const key = pendingKey(task.outputPlanId, task.narrationId, task.fingerprint);
  try {
    const plan = getOutputPlan(task.outputPlanId);
    if (!plan || plan.status !== "active") return;

    const located = narrationVariant(plan, task.language, task.narrationId);
    if (!located) return;
    const { variant, narration } = located;
    const fingerprint = createNarrationVoiceoverFingerprint(narration, variant.voice);
    if (fingerprint !== task.fingerprint) return;

    const generating = updateOutputPlanVoiceovers(plan.id, {
      expectedRevision: plan.revision,
      updates: [{
        narrationId: narration.id,
        expectedFingerprint: task.fingerprint,
        voiceover: { status: "generating", generationId: task.generationId },
      }],
    });
    if (!generating) return;

    const latest = getOutputPlan(plan.id);
    const latestLocated = latest ? narrationVariant(latest, task.language, task.narrationId) : null;
    if (!latest || !latestLocated) return;

    const result = await synthesizeNarrationVoiceover({
      outputPlan: {
        ...latest,
        timeline: {
          ...latest.timeline,
          narration: latestLocated.variant.narration,
          audio: { ...latest.timeline.audio, voice: latestLocated.variant.voice },
        },
      },
      narration: [latestLocated.narration],
      workDir: voiceoverWorkDir(task.outputPlanId),
    }, task.adapter);
    const item = result.items[0];
    if (!item?.voiceover) return;

    const expectedPath = voiceoverOutputPath(task.outputPlanId, task.narrationId);
    const voiceover = item.voiceover.status === "ready" && item.voiceover.storagePath !== expectedPath
      ? { status: "failed" as const, reason: "tts_storage_path_mismatch" }
      : item.voiceover;

    const current = getOutputPlan(task.outputPlanId);
    if (!current) return;
    const currentLocated = narrationVariant(current, task.language, task.narrationId);
    if (!currentLocated) return;
    const currentFingerprint = createNarrationVoiceoverFingerprint(
      currentLocated.narration,
      currentLocated.variant.voice,
    );
    if (currentFingerprint !== task.fingerprint) return;

    updateOutputPlanVoiceovers(current.id, {
      expectedRevision: current.revision,
      updates: [{
        narrationId: task.narrationId,
        expectedFingerprint: task.fingerprint,
        expectedGenerationId: task.generationId,
        voiceover,
      }],
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "voiceover_generation_failed";
    if (/revision conflict|fingerprint conflict|generation conflict/i.test(message)) return;
    throw error;
  } finally {
    pendingFingerprints.delete(key);
  }
}

export function queueOutputPlanVoiceovers(request: QueueRequest, deps: QueueDependencies = {}): QueueResult {
  const outputPlan = getOutputPlan(request.outputPlanId);
  if (!outputPlan) throw new Error("Output plan not found");
  if (outputPlan.revision !== request.expectedRevision) {
    throw new Error(`Output plan revision conflict: expected ${request.expectedRevision}, current ${outputPlan.revision}`);
  }
  if (outputPlan.status !== "active") throw new Error("Only active output plans can be voiced");
  if (outputPlan.timeline.audio.voiceoverMode === "original") {
    return { outputPlan, queuedNarrationIds: [] };
  }

  const explicitNarrationIds = normalizeNarrationIds(outputPlan, request.narrationIds);
  const adapter = deps.adapter ?? configuredVoiceoverAdapter();
  const schedule = deps.schedule ?? ((task) => {
    queueMicrotask(() => {
      void Promise.resolve(task()).catch(() => undefined);
    });
  });
  const queuedNarrationIds: string[] = [];
  const pendingTasks: PendingTask[] = [];

  for (const narration of outputPlan.timeline.narration) {
    const selected = explicitNarrationIds
      ? explicitNarrationIds.includes(narration.id)
      : isRetryableStatus(narration.voiceover?.status ?? "queued");
    if (!selected) continue;
    validateVoiceoverIdentity(outputPlan.id, narration.id);

    const fingerprint = createNarrationVoiceoverFingerprint(narration, outputPlan.timeline.audio.voice);
    const key = pendingKey(outputPlan.id, narration.id, fingerprint);
    if (pendingFingerprints.has(key)) continue;

    pendingFingerprints.add(key);
    queuedNarrationIds.push(narration.id);
    const task: PendingTask = {
      outputPlanId: outputPlan.id,
      narrationId: narration.id,
      language: outputPlan.activeLanguage,
      fingerprint,
      generationId: generationId(),
      adapter,
    };
    pendingTasks.push(task);
  }

  let queuedPlan = outputPlan;
  if (pendingTasks.length) {
    try {
      queuedPlan = updateOutputPlanVoiceovers(outputPlan.id, {
        expectedRevision: outputPlan.revision,
        updates: pendingTasks.map((task) => ({
          narrationId: task.narrationId,
          expectedFingerprint: task.fingerprint,
          voiceover: { status: "queued" },
        })),
      }) ?? outputPlan;
    } catch (error) {
      for (const task of pendingTasks) {
        pendingFingerprints.delete(pendingKey(task.outputPlanId, task.narrationId, task.fingerprint));
      }
      throw error;
    }
    for (const task of pendingTasks) schedule(() => runVoiceoverTask(task));
  }

  return {
    outputPlan: queuedPlan,
    queuedNarrationIds,
  };
}

export function __resetVoiceoverGenerationForTests() {
  pendingFingerprints.clear();
}
