import {
  isSafePublicHttpsUrl,
  sameSourceHost,
  type ResearchSourceAdapter,
} from "./registry";

function validSteamStoreUrl(value: string) {
  if (!isSafePublicHttpsUrl(value)) return null;
  const url = new URL(value);
  if (url.hostname.toLowerCase() !== "store.steampowered.com") return null;
  if (!/^\/app\/\d+(?:\/|$)/.test(url.pathname)) return null;
  return url.toString();
}

export function createSteamResearchAdapter(): ResearchSourceAdapter {
  return {
    id: "steam",
    sourceKind: "trusted",
    trustLevel: "trusted_secondary",
    resolveSource(subject) {
      if (subject.entityType !== "game" && subject.contentType !== "game") return null;
      const explicitUrl = subject.steamStoreUrl?.trim();
      if (explicitUrl) return validSteamStoreUrl(explicitUrl);
      const appId = subject.steamAppId?.trim();
      return appId && /^\d+$/.test(appId)
        ? `https://store.steampowered.com/app/${appId}/`
        : null;
    },
    acceptsFinalUrl(sourceUrl, finalUrl) {
      return sameSourceHost(sourceUrl, finalUrl) && Boolean(validSteamStoreUrl(finalUrl));
    },
  };
}
