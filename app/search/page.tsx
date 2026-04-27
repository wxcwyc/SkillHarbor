import { extractBrowserDiscoveryResult, isUrlQuery } from "../../src/discovery/browser";
import React from "react";
import { searchGithubRepositoriesResult } from "../../src/discovery/github";
import { searchYoutubeVideosResult } from "../../src/discovery/youtube";
import { SearchView } from "../../src/ui/search/search-view";

type SearchPageProps = {
  searchParams?: Promise<{
    q?: string;
    topic?: string;
  }>;
};

export default async function SearchPage({ searchParams }: SearchPageProps) {
  const resolvedSearchParams = searchParams ? await searchParams : undefined;
  const query = resolvedSearchParams?.q ?? "codex";
  const topic = resolvedSearchParams?.topic;
  const normalizedTopic =
    topic === "skill" || topic === "project" || topic === "video" ? topic : "all";

  const results = [];
  const sourceErrors = [];

  if (isUrlQuery(query)) {
    const browserResult = await extractBrowserDiscoveryResult(query);
    results.push(...browserResult.items);
    if (browserResult.error) {
      sourceErrors.push(browserResult.error);
    }

    return (
      <SearchView
        query={query}
        topic={normalizedTopic}
        results={results}
        sourceErrors={sourceErrors}
      />
    );
  }

  if (normalizedTopic === "all" || normalizedTopic === "skill" || normalizedTopic === "project") {
    const githubResult = await searchGithubRepositoriesResult(query);
    results.push(...githubResult.items);
    if (githubResult.error) {
      sourceErrors.push(githubResult.error);
    }
  }

  if (normalizedTopic === "all" || normalizedTopic === "video") {
    const youtubeResult = await searchYoutubeVideosResult(query);
    results.push(...youtubeResult.items);
    if (youtubeResult.error) {
      sourceErrors.push(youtubeResult.error);
    }
  }

  return (
    <SearchView
      query={query}
      topic={normalizedTopic}
      results={results}
      sourceErrors={sourceErrors}
    />
  );
}
