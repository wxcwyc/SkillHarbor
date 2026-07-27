import { readFile, stat } from "node:fs/promises";
import { isAbsolute, relative, resolve } from "node:path";

import { NextResponse } from "next/server";

import { VIDEOOPS_DATA_DIR } from "../../../../../../../src/video/persistence";
import { getOutputPlan } from "../../../../../../../src/video/output-plan/store";

export const runtime = "nodejs";

type Context = { params: Promise<{ outputPlanId: string; narrationId: string }> };

function parseRange(value: string | null, size: number) {
  if (!value?.startsWith("bytes=")) return null;
  const [startValue, endValue] = value.slice(6).split("-");
  const start = startValue ? Number(startValue) : 0;
  const end = endValue ? Number(endValue) : size - 1;
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end < start) return null;
  return { start, end: Math.min(end, size - 1) };
}

function isOutputPlanVoiceoverPath(storagePath: string, outputPlanId: string) {
  const root = resolve(VIDEOOPS_DATA_DIR, "media", "voiceovers", outputPlanId);
  const candidate = resolve(storagePath);
  const child = relative(root, candidate);
  return Boolean(child) && !child.startsWith("..") && !isAbsolute(child);
}

export async function GET(request: Request, context: Context) {
  const { outputPlanId, narrationId } = await context.params;
  const outputPlan = getOutputPlan(outputPlanId);
  const narration = outputPlan?.timeline.narration.find((item) => item.id === narrationId);
  const storagePath = narration?.voiceover?.storagePath;
  if (!outputPlan || !narration || narration.voiceover?.status !== "ready" || !storagePath || !isOutputPlanVoiceoverPath(storagePath, outputPlanId)) {
    return NextResponse.json({ error: "Voiceover not found" }, { status: 404 });
  }

  try {
    const file = await stat(storagePath);
    const range = parseRange(request.headers.get("range"), file.size);
    if (range && range.start >= file.size) {
      return new Response(null, { status: 416, headers: { "content-range": `bytes */${file.size}` } });
    }

    const start = range?.start ?? 0;
    const end = range?.end ?? file.size - 1;
    const headers = new Headers({
      "content-type": "audio/mpeg",
      "accept-ranges": "bytes",
      "content-length": String(end - start + 1),
      "content-disposition": `inline; filename="${narrationId}.mp3"`,
    });
    if (range) headers.set("content-range", `bytes ${start}-${end}/${file.size}`);

    const audio = await readFile(storagePath);
    return new Response(audio.subarray(start, end + 1), { status: range ? 206 : 200, headers });
  } catch {
    return NextResponse.json({ error: "Voiceover file is missing" }, { status: 410 });
  }
}
