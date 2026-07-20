import { NextResponse } from "next/server";

import { refreshCreativeBriefStaleness } from "../../../../../src/video/brief/service";
import { confirmCreativeBrief, getCreativeBrief, updateCreativeBrief } from "../../../../../src/video/brief/store";
import type { UpdateCreativeBriefInput } from "../../../../../src/video/brief/types";

export const runtime = "nodejs";

type Context = { params: Promise<{ briefId: string }> };

export async function GET(_request: Request, context: Context) {
  const { briefId } = await context.params;
  const brief = refreshCreativeBriefStaleness(briefId);
  return brief ? NextResponse.json({ brief }) : NextResponse.json({ error: "Brief not found" }, { status: 404 });
}

export async function PATCH(request: Request, context: Context) {
  const { briefId } = await context.params;
  if (!getCreativeBrief(briefId)) return NextResponse.json({ error: "Brief not found" }, { status: 404 });
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  try {
    const brief = body?.action === "confirm"
      ? confirmCreativeBrief(briefId, typeof body.confirmedBy === "string" ? body.confirmedBy : undefined)
      : updateCreativeBrief(briefId, body as UpdateCreativeBriefInput);
    return NextResponse.json({ brief });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Brief update failed" }, { status: 409 });
  }
}
