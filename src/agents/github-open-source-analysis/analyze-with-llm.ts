import { getSharedDatabase } from "../../db/shared";
import { requestChineseItemDetail } from "../../llm/provider";
import type { GithubDetailContext } from "../../discovery/github-detail-context";
import { buildGithubDetailSourceMaterial } from "../../discovery/github-detail-context";
import { dedupeLines, extractInstallSteps } from "./extract-signals";

export async function analyzeGithubContextWithLlm(context: GithubDetailContext) {
  const quickStartCandidates = dedupeLines(extractInstallSteps(context.readmeText));

  return requestChineseItemDetail(
    {
      title: context.repo.full_name,
      source: "github",
      description: buildGithubDetailSourceMaterial(context),
      quickStartCandidates
    },
    {
      db: getSharedDatabase()
    }
  );
}
