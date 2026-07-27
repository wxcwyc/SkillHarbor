import { synthesizeVoicePreview } from "../../../../src/video/voiceover/service";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const body = await request.json().catch(() => null) as {
    text?: unknown;
    language?: unknown;
    voice?: unknown;
    speed?: unknown;
  } | null;
  if (
    typeof body?.text !== "string" ||
    (body.language !== "zh-CN" && body.language !== "en-US") ||
    typeof body.voice !== "string" ||
    typeof body.speed !== "number"
  ) {
    return Response.json({ error: "text and valid voice settings are required" }, { status: 400 });
  }
  try {
    const audio = await synthesizeVoicePreview({
      text: body.text,
      language: body.language,
      voice: body.voice,
      speed: body.speed,
    });
    return new Response(new Uint8Array(audio), {
      headers: {
        "content-type": "audio/mpeg",
        "cache-control": "no-store",
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "voice_preview_failed";
    const status = message === "tts_provider_unavailable" ? 503 : message.startsWith("invalid_") ? 400 : 502;
    return Response.json({ error: message }, { status });
  }
}
