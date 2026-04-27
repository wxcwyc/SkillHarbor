import React from "react";
import { listParsedGithubProjects } from "../../src/rankings/item-detail-store";
import { ParsedProjectsView } from "../../src/ui/projects/parsed-projects-view";

type ParsedProjectsPageProps = {
  searchParams?: Promise<{
    page?: string;
    language?: string;
    type?: string;
  }>;
};

function normalizeQueryValue(value: string | undefined) {
  const normalized = value?.trim();
  return normalized ? normalized : undefined;
}

function parsePositiveInt(value: string | undefined, fallback: number) {
  const parsed = Number.parseInt(value ?? "", 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return fallback;
  }

  return parsed;
}

export default async function ParsedProjectsPage({ searchParams }: ParsedProjectsPageProps) {
  const resolvedSearchParams = searchParams ? await searchParams : undefined;
  const page = parsePositiveInt(resolvedSearchParams?.page, 1);
  const language = normalizeQueryValue(resolvedSearchParams?.language);
  const projectType = normalizeQueryValue(resolvedSearchParams?.type);

  const data = await listParsedGithubProjects({
    page,
    pageSize: 24,
    language,
    projectType
  });

  return <ParsedProjectsView data={data} />;
}
