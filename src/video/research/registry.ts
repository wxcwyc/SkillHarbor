export type ResearchSubject = {
  entityName: string;
  entityType: string;
  contentType: string;
  officialUrl?: string;
  steamAppId?: string;
  steamStoreUrl?: string;
};

export type ResearchDocument = {
  adapterId: string;
  sourceKind: "official" | "trusted";
  trustLevel: "primary" | "trusted_secondary";
  sourceUrl: string;
  sourceTitle: string;
  text: string;
  capturedAt: string;
  untrustedWebContent: true;
};

export type ResearchSourceAdapter = {
  id: string;
  resolveSource(subject: ResearchSubject): string | null;
  sourceKind: ResearchDocument["sourceKind"];
  trustLevel: ResearchDocument["trustLevel"];
  acceptsFinalUrl(sourceUrl: string, finalUrl: string): boolean;
};

export type ResearchRegistry = {
  adapters: ResearchSourceAdapter[];
  resolve(subject: ResearchSubject): Array<{ adapter: ResearchSourceAdapter; sourceUrl: string }>;
};

export function isSafePublicHttpsUrl(value: string) {
  try {
    const url = new URL(value);
    const hostname = url.hostname.toLowerCase();
    if (url.protocol !== "https:" || url.username || url.password) return false;
    if (hostname === "localhost" || hostname === "::1" || hostname.endsWith(".localhost")) return false;
    if (/^127\./.test(hostname) || /^10\./.test(hostname) || /^192\.168\./.test(hostname)) return false;
    if (/^169\.254\./.test(hostname) || /^172\.(1[6-9]|2\d|3[01])\./.test(hostname)) return false;
    return true;
  } catch {
    return false;
  }
}

export function sameSourceHost(sourceUrl: string, finalUrl: string) {
  if (!isSafePublicHttpsUrl(finalUrl)) return false;
  return new URL(sourceUrl).hostname.toLowerCase() === new URL(finalUrl).hostname.toLowerCase();
}

export function createResearchRegistry(adapters: ResearchSourceAdapter[]): ResearchRegistry {
  return {
    adapters: [...adapters],
    resolve(subject) {
      return adapters.flatMap((adapter) => {
        const sourceUrl = adapter.resolveSource(subject);
        return sourceUrl ? [{ adapter, sourceUrl }] : [];
      });
    },
  };
}
