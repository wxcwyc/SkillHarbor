import { NextResponse } from "next/server";

import { rewriteOutputPlanNarration } from "../../../../../../src/video/output-plan/narration-rewrite";
import { SUPPORTED_TTS_VOICES } from "../../../../../../src/video/voiceover/service";

export const runtime = "nodejs";

type Context = { params: Promise<{ outputPlanId: string }> };

export async function POST(request: Request, context: Context) {
  const { outputPlanId } = await context.params;
  const body = await request.json().catch(() => null) as {
    expectedRevision?: number;
    voice?: { language?: unknown; voice?: unknown; speed?: unknown };
  } | null;
  if (!Number.isInteger(body?.expectedRevision)) {
    return NextResponse.json({ error: "expectedRevision is required" }, { status: 400 });
  }
  const voice = body?.voice;
  if (voice && (
    (voice.language !== "zh-CN" && voice.language !== "en-US") ||
    typeof voice.voice !== "string" ||
    !SUPPORTED_TTS_VOICES.includes(voice.voice as typeof SUPPORTED_TTS_VOICES[number]) ||
    typeof voice.speed !== "number"
  )) {
    return NextResponse.json({ error: "valid voice settings are required" }, { status: 400 });
  }
  try {
    const result = voice
      ? await rewriteOutputPlanNarration(
          outputPlanId,
          body!.expectedRevision!,
          undefined,
          voice as { language: "zh-CN" | "en-US"; voice: string; speed: number },
        )
      : await rewriteOutputPlanNarration(outputPlanId, body!.expectedRevision!);
    return NextResponse.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Narration rewrite failed";
    const status = /not found/i.test(message) ? 404 : /revision conflict/i.test(message) ? 409 : 422;
    return NextResponse.json({ error: message }, { status });
  }
}
