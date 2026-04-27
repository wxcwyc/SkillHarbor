import { describe, expect, test, vi, beforeEach } from "vitest";

const getCachedItemDetail = vi.fn();
const getCachedItemDetailRecord = vi.fn();
const saveCachedItemDetail = vi.fn();
const deleteCachedItemDetail = vi.fn();
const analyzeGithubOpenSourceProject = vi.fn();
const fetchGithubRepoFreshness = vi.fn();

vi.mock("../../src/rankings/item-detail-store", () => ({
  getCachedItemDetail,
  getCachedItemDetailRecord,
  saveCachedItemDetail,
  deleteCachedItemDetail
}));

vi.mock("../../src/agents/github-open-source-analysis", () => ({
  analyzeGithubOpenSourceProject
}));

vi.mock("../../src/discovery/github-detail-context", () => ({
  fetchGithubRepoFreshness
}));

describe("item detail cache", () => {
  beforeEach(() => {
    vi.resetModules();
    getCachedItemDetail.mockReset();
    getCachedItemDetailRecord.mockReset();
    saveCachedItemDetail.mockReset();
    deleteCachedItemDetail.mockReset();
    analyzeGithubOpenSourceProject.mockReset();
    fetchGithubRepoFreshness.mockReset();
  });

  test("returns cached detail without re-running github analysis", async () => {
    const cached = {
      id: "github:microsoft/typescript",
      kind: "project" as const,
      source: "github" as const,
      title: "microsoft/typescript",
      url: "https://github.com/microsoft/typescript",
      valueProposition: "cached value",
      projectIdeas: [],
      reasonsToWatch: [],
      bestFor: [],
      quickStart: [],
      evidence: [],
      metrics: {}
    };

    getCachedItemDetail.mockResolvedValue(cached);

    const { loadItemDetail } = await import("../../src/discovery/item-detail");
    const detail = await loadItemDetail("github:microsoft/typescript");

    expect(detail).toEqual(cached);
    expect(analyzeGithubOpenSourceProject).not.toHaveBeenCalled();
    expect(saveCachedItemDetail).not.toHaveBeenCalled();
  });

  test("saves freshly analyzed github detail into cache", async () => {
    const fresh = {
      id: "github:microsoft/typescript",
      kind: "project" as const,
      source: "github" as const,
      title: "microsoft/typescript",
      url: "https://github.com/microsoft/typescript",
      valueProposition: "fresh value",
      projectIdeas: [],
      reasonsToWatch: [],
      bestFor: [],
      quickStart: [],
      evidence: [],
      metrics: {}
    };

    getCachedItemDetail.mockResolvedValue(null);
    analyzeGithubOpenSourceProject.mockResolvedValue(fresh);

    const { loadItemDetail } = await import("../../src/discovery/item-detail");
    const detail = await loadItemDetail("github:microsoft/typescript");

    expect(detail).toEqual(fresh);
    expect(analyzeGithubOpenSourceProject).toHaveBeenCalledWith("microsoft/typescript");
    expect(saveCachedItemDetail).toHaveBeenCalledWith("github:microsoft/typescript", fresh, {
      sourceUpdatedAt: undefined,
      sourcePushedAt: undefined
    });
  });

  test("does not cache fallback github detail results", async () => {
    const fallback = {
      id: "github:microsoft/typescript",
      kind: "project" as const,
      source: "github" as const,
      title: "microsoft/typescript",
      url: "https://github.com/microsoft/typescript",
      analysisSource: "fallback" as const,
      analysisWarning: "LLM provider failed with 401",
      valueProposition: "fallback value",
      projectIdeas: [],
      reasonsToWatch: [],
      bestFor: [],
      quickStart: [],
      evidence: [],
      metrics: {}
    };

    getCachedItemDetail.mockResolvedValue(null);
    analyzeGithubOpenSourceProject.mockResolvedValue(fallback);

    const { loadItemDetail } = await import("../../src/discovery/item-detail");
    const detail = await loadItemDetail("github:microsoft/typescript");

    expect(detail).toEqual(fallback);
    expect(saveCachedItemDetail).not.toHaveBeenCalled();
  });

  test("force refresh bypasses cached detail and persists fresh llm analysis", async () => {
    const cached = {
      id: "github:microsoft/typescript",
      kind: "project" as const,
      source: "github" as const,
      title: "microsoft/typescript",
      url: "https://github.com/microsoft/typescript",
      analysisSource: "fallback" as const,
      analysisWarning: "stale fallback",
      valueProposition: "cached value",
      projectIdeas: [],
      reasonsToWatch: [],
      bestFor: [],
      quickStart: [],
      evidence: [],
      metrics: {}
    };
    const fresh = {
      id: "github:microsoft/typescript",
      kind: "project" as const,
      source: "github" as const,
      title: "microsoft/typescript",
      url: "https://github.com/microsoft/typescript",
      analysisSource: "llm" as const,
      valueProposition: "fresh llm value",
      projectIdeas: [],
      reasonsToWatch: [],
      bestFor: [],
      quickStart: [],
      evidence: [],
      metrics: {}
    };

    getCachedItemDetail.mockResolvedValue(cached);
    analyzeGithubOpenSourceProject.mockResolvedValue(fresh);

    const { loadItemDetail } = await import("../../src/discovery/item-detail");
    const detail = await loadItemDetail("github:microsoft/typescript", { forceRefresh: true });

    expect(detail).toEqual(fresh);
    expect(deleteCachedItemDetail).toHaveBeenCalledWith("github:microsoft/typescript");
    expect(analyzeGithubOpenSourceProject).toHaveBeenCalledWith("microsoft/typescript");
    expect(saveCachedItemDetail).toHaveBeenCalledWith("github:microsoft/typescript", fresh, {
      sourceUpdatedAt: undefined,
      sourcePushedAt: undefined
    });
  });

  test("reuses github cache when source repo freshness is unchanged", async () => {
    const cached = {
      itemId: "github:microsoft/typescript",
      cachedAt: "2026-03-31T12:00:00.000Z",
      sourceUpdatedAt: "2026-03-30T00:00:00.000Z",
      sourcePushedAt: "2026-03-29T00:00:00.000Z",
      detail: {
        id: "github:microsoft/typescript",
        kind: "project" as const,
        source: "github" as const,
        title: "microsoft/typescript",
        url: "https://github.com/microsoft/typescript",
        valueProposition: "cached value",
        projectIdeas: [],
        reasonsToWatch: [],
        bestFor: [],
        quickStart: [],
        evidence: [],
        metrics: {
          updatedAt: "2026-03-30T00:00:00.000Z",
          pushedAt: "2026-03-29T00:00:00.000Z"
        }
      }
    };

    getCachedItemDetailRecord.mockResolvedValue(cached);
    fetchGithubRepoFreshness.mockResolvedValue({
      updatedAt: "2026-03-30T00:00:00.000Z",
      pushedAt: "2026-03-29T00:00:00.000Z"
    });

    const { loadItemDetail } = await import("../../src/discovery/item-detail");
    const detail = await loadItemDetail("github:microsoft/typescript", {
      revalidateGithubOnSourceUpdate: true
    });

    expect(detail).toEqual(cached.detail);
    expect(analyzeGithubOpenSourceProject).not.toHaveBeenCalled();
    expect(saveCachedItemDetail).not.toHaveBeenCalled();
  });

  test("re-analyzes github detail when upstream repo has newer push", async () => {
    const cached = {
      itemId: "github:microsoft/typescript",
      cachedAt: "2026-03-31T12:00:00.000Z",
      sourceUpdatedAt: "2026-03-30T00:00:00.000Z",
      sourcePushedAt: "2026-03-29T00:00:00.000Z",
      detail: {
        id: "github:microsoft/typescript",
        kind: "project" as const,
        source: "github" as const,
        title: "microsoft/typescript",
        url: "https://github.com/microsoft/typescript",
        valueProposition: "cached value",
        projectIdeas: [],
        reasonsToWatch: [],
        bestFor: [],
        quickStart: [],
        evidence: [],
        metrics: {
          updatedAt: "2026-03-30T00:00:00.000Z",
          pushedAt: "2026-03-29T00:00:00.000Z"
        }
      }
    };
    const fresh = {
      id: "github:microsoft/typescript",
      kind: "project" as const,
      source: "github" as const,
      title: "microsoft/typescript",
      url: "https://github.com/microsoft/typescript",
      valueProposition: "fresh value",
      projectIdeas: [],
      reasonsToWatch: [],
      bestFor: [],
      quickStart: [],
      evidence: [],
      metrics: {
        updatedAt: "2026-04-01T00:00:00.000Z",
        pushedAt: "2026-04-01T00:00:00.000Z"
      }
    };

    getCachedItemDetailRecord.mockResolvedValue(cached);
    fetchGithubRepoFreshness.mockResolvedValue({
      updatedAt: "2026-04-01T00:00:00.000Z",
      pushedAt: "2026-04-01T00:00:00.000Z"
    });
    analyzeGithubOpenSourceProject.mockResolvedValue(fresh);

    const { loadItemDetail } = await import("../../src/discovery/item-detail");
    const detail = await loadItemDetail("github:microsoft/typescript", {
      revalidateGithubOnSourceUpdate: true
    });

    expect(detail).toEqual(fresh);
    expect(analyzeGithubOpenSourceProject).toHaveBeenCalledWith("microsoft/typescript");
    expect(saveCachedItemDetail).toHaveBeenCalledWith("github:microsoft/typescript", fresh, {
      sourceUpdatedAt: "2026-04-01T00:00:00.000Z",
      sourcePushedAt: "2026-04-01T00:00:00.000Z"
    });
  });

  test("stores fallback detail when cacheFallback is enabled", async () => {
    const fallback = {
      id: "github:microsoft/typescript",
      kind: "project" as const,
      source: "github" as const,
      title: "microsoft/typescript",
      url: "https://github.com/microsoft/typescript",
      analysisSource: "fallback" as const,
      valueProposition: "fallback value",
      projectIdeas: [],
      reasonsToWatch: [],
      bestFor: [],
      quickStart: [],
      evidence: [],
      metrics: {
        updatedAt: "2026-04-01T00:00:00.000Z",
        pushedAt: "2026-04-01T00:00:00.000Z"
      }
    };

    getCachedItemDetail.mockResolvedValue(null);
    analyzeGithubOpenSourceProject.mockResolvedValue(fallback);

    const { loadItemDetail } = await import("../../src/discovery/item-detail");
    const detail = await loadItemDetail("github:microsoft/typescript", {
      cacheFallback: true
    });

    expect(detail).toEqual(fallback);
    expect(saveCachedItemDetail).toHaveBeenCalledWith("github:microsoft/typescript", fallback, {
      sourceUpdatedAt: "2026-04-01T00:00:00.000Z",
      sourcePushedAt: "2026-04-01T00:00:00.000Z"
    });
  });
});
