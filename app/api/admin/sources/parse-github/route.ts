import { NextResponse } from "next/server";

import { loadItemDetail } from "../../../../../src/discovery/item-detail";
import { parseGithubRepoFullName } from "../../../../../src/discovery/github-repo-input";

export const runtime = "nodejs";

type ParseGithubRequest = {
  input?: string;
};

export async function POST(request: Request) {
  try {
    const payload = (await request.json()) as ParseGithubRequest;
    const repoFullName = parseGithubRepoFullName(payload.input ?? "");

    if (!repoFullName) {
      return NextResponse.json(
        {
          ok: false,
          error: "请输入有效的 GitHub 仓库地址或 owner/repo。"
        },
        { status: 400 }
      );
    }

    const itemId = `github:${repoFullName}`;
    const detail = await loadItemDetail(itemId, {
      forceRefresh: true,
      cacheFallback: true
    });

    return NextResponse.json({
      ok: true,
      itemId,
      repoFullName,
      title: detail.title,
      source: detail.source,
      analysisSource: detail.analysisSource ?? "unknown",
      detailUrl: `/item/${encodeURIComponent(itemId)}`
    });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error: error instanceof Error ? error.message : "GitHub 解析失败"
      },
      { status: 500 }
    );
  }
}
