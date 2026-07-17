import { extractPublicPageWithLightpanda } from "../../browser/lightpanda-client";
import type { BrowserExtractResult } from "../../browser/types";
import { createOfficialWebResearchAdapter } from "./official-web";
import {
  createResearchRegistry,
  type ResearchDocument,
  type ResearchRegistry,
  type ResearchSubject,
} from "./registry";
import { createSteamResearchAdapter } from "./steam";

type ResearchDependencies = {
  registry?: ResearchRegistry;
  extractPage?: (url: string) => Promise<BrowserExtractResult>;
};

const INSTRUCTION_LINE = /(?:ignore|disregard|forget)\s+(?:all\s+)?(?:previous|prior|system)\s+instructions?|system\s*prompt|reveal\s+(?:secrets?|credentials?)|you\s+are\s+(?:chatgpt|an?\s+ai)/i;

export function sanitizeResearchText(value: string) {
  return value
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter((line) => line && !INSTRUCTION_LINE.test(line))
    .join("\n")
    .slice(0, 12_000);
}

export async function researchEntity(
  subject: ResearchSubject,
  dependencies: ResearchDependencies = {},
): Promise<{
  status: "completed" | "no_source" | "failed";
  documents: ResearchDocument[];
  warnings: string[];
}> {
  const registry = dependencies.registry ?? createResearchRegistry([
    createOfficialWebResearchAdapter(),
    createSteamResearchAdapter(),
  ]);
  const sources = registry.resolve(subject);
  if (sources.length === 0) return { status: "no_source", documents: [], warnings: [] };

  const extractPage = dependencies.extractPage ?? extractPublicPageWithLightpanda;
  const documents: ResearchDocument[] = [];
  const warnings: string[] = [];
  for (const { adapter, sourceUrl } of sources) {
    try {
      const page = await extractPage(sourceUrl);
      if (!adapter.acceptsFinalUrl(sourceUrl, page.finalUrl)) {
        warnings.push(`${adapter.id}: source redirected outside its trusted host`);
        continue;
      }
      const text = sanitizeResearchText(page.content);
      if (!text) {
        warnings.push(`${adapter.id}: no usable page content`);
        continue;
      }
      documents.push({
        adapterId: adapter.id,
        sourceKind: adapter.sourceKind,
        trustLevel: adapter.trustLevel,
        sourceUrl: page.finalUrl,
        sourceTitle: page.title,
        text,
        capturedAt: new Date().toISOString(),
        untrustedWebContent: true,
      });
    } catch (error) {
      warnings.push(`${adapter.id}: ${error instanceof Error ? error.message : "research failed"}`);
    }
  }
  return {
    status: documents.length > 0 ? "completed" : "failed",
    documents,
    warnings,
  };
}
