import { NextResponse } from "next/server";

import { extractBrowserDiscoveryResult, isUrlQuery } from "../../../../src/discovery/browser";
import { searchGithubRepositories } from "../../../../src/discovery/github";
import { searchYoutubeVideos } from "../../../../src/discovery/youtube";

function normalizeTopic(value: string | null) {
  if (!value || value === "all") {
    return "all";
  }
  if (value === "skill" || value === "project" || value === "video") {
    return value;
  }
  return null;
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const query = url.searchParams.get("q")?.trim();
  const topic = normalizeTopic(url.searchParams.get("topic"));

  if (!query) {
    return NextResponse.json({ error: "Missing q" }, { status: 400 });
  }
  if (!topic) {
    return NextResponse.json({ error: "Invalid topic" }, { status: 400 });
  }

  const results = [];

  if (isUrlQuery(query)) {
    const browserResult = await extractBrowserDiscoveryResult(query);
    return NextResponse.json({
      query,
      topic,
      results: browserResult.items,
      sourceErrors: browserResult.error ? [browserResult.error] : []
    });
  }

  if (topic === "all" || topic === "skill" || topic === "project") {
    results.push(...(await searchGithubRepositories(query)));
  }

  if (topic === "all" || topic === "video") {
    results.push(...(await searchYoutubeVideos(query)));
  }

  return NextResponse.json({
    query,
    topic,
    results
  });
}
