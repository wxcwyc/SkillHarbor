import { NextResponse } from "next/server";

import { loadItemDetail } from "../../../../../src/discovery/item-detail";

export const runtime = "nodejs";

type RouteContext = {
  params: Promise<{
    id: string;
  }>;
};

export async function GET(_request: Request, context: RouteContext) {
  try {
    const { id } = await context.params;
    const requestUrl = new URL(_request.url);
    const item = await loadItemDetail(decodeURIComponent(id), {
      forceRefresh: requestUrl.searchParams.get("refresh") === "1"
    });
    return NextResponse.json({ item });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unknown detail failure" },
      { status: 404 }
    );
  }
}
