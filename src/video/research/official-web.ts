import {
  isSafePublicHttpsUrl,
  sameSourceHost,
  type ResearchSourceAdapter,
} from "./registry";

export function createOfficialWebResearchAdapter(): ResearchSourceAdapter {
  return {
    id: "official-web",
    sourceKind: "official",
    trustLevel: "primary",
    resolveSource(subject) {
      const url = subject.officialUrl?.trim();
      return url && isSafePublicHttpsUrl(url) ? new URL(url).toString() : null;
    },
    acceptsFinalUrl: sameSourceHost,
  };
}
