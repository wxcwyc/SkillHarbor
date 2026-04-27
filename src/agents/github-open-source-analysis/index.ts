import { fetchGithubDetailContext } from "../../discovery/github-detail-context";
import type { DiscoveryItemDetail } from "../../discovery/types";
import { analyzeGithubContextWithLlm } from "./analyze-with-llm";
import { buildGithubFallbackDetail } from "./fallback";
import {
  dedupeLines,
  extractInstallSteps,
  makeEvidence
} from "./extract-signals";

function inferProjectType(input: {
  rootFiles: string[];
  readmeText: string;
}) {
  const rootFiles = new Set(input.rootFiles.map((name) => name.toLowerCase()));
  const readme = input.readmeText.toLowerCase();

  if (
    rootFiles.has("next.config.js") ||
    rootFiles.has("next.config.ts") ||
    rootFiles.has("vite.config.js") ||
    rootFiles.has("vite.config.ts") ||
    rootFiles.has("astro.config.mjs") ||
    rootFiles.has("nuxt.config.js") ||
    rootFiles.has("nuxt.config.ts")
  ) {
    return "Web App";
  }

  if (rootFiles.has("docker-compose.yml") || rootFiles.has("docker-compose.yaml") || rootFiles.has("dockerfile")) {
    return "Service";
  }

  if (
    /\b(command line|cli)\b/.test(readme) ||
    /\busage:\s+\w+/.test(readme) ||
    /\bnpx\s+\w+/.test(readme)
  ) {
    return "CLI Tool";
  }

  if (
    /\b(template|boilerplate|starter)\b/.test(readme)
  ) {
    return "Template";
  }

  if (
    /\b(sdk|library|package)\b/.test(readme) ||
    rootFiles.has("go.mod") ||
    rootFiles.has("cargo.toml")
  ) {
    return "Library";
  }

  if (
    /\b(agent|automation|workflow)\b/.test(readme) ||
    rootFiles.has("pyproject.toml") ||
    rootFiles.has("requirements.txt")
  ) {
    return "Automation";
  }

  return "General";
}

export async function analyzeGithubOpenSourceProject(
  repoFullName: string
): Promise<DiscoveryItemDetail> {
  const context = await fetchGithubDetailContext(repoFullName);
  const quickStartCandidates = dedupeLines(extractInstallSteps(context.readmeText));
  const llmResult = await analyzeGithubContextWithLlm(context);
  const detail = llmResult.ok && llmResult.detail
    ? llmResult.detail
    : buildGithubFallbackDetail(context);

  return {
    id: `github:${context.repo.full_name}`,
    kind: "project",
    source: "github",
    title: context.repo.full_name,
    url: context.repo.html_url,
    analysisSource: llmResult.ok ? "llm" : "fallback",
    analysisWarning: llmResult.ok ? undefined : llmResult.error ?? "LLM detail analysis unavailable",
    valueProposition: detail.valueProposition,
    projectIdeas: detail.projectIdeas,
    reasonsToWatch: detail.reasonsToWatch,
    bestFor: detail.bestFor,
    quickStart:
      detail.quickStart.length > 0 ? dedupeLines(detail.quickStart) : quickStartCandidates,
    evidence: makeEvidence(context.repo.description ?? "", context.readmeText),
    sourceDescription: context.repo.description ?? "",
    metrics: {
      stars: context.repo.stargazers_count ?? 0,
      ...(context.repo.language ? { language: context.repo.language } : {}),
      projectType: inferProjectType({
        rootFiles: context.rootFiles,
        readmeText: context.readmeText
      }),
      ...(context.repo.updated_at ? { updatedAt: context.repo.updated_at } : {}),
      ...(context.repo.pushed_at ? { pushedAt: context.repo.pushed_at } : {})
    }
  };
}
