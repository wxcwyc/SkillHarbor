import type {
  SourceAcquisitionRequest,
  SourceAcquisitionResult,
  SourceAdapter,
  SourceMetadata,
  TimedTranscript,
} from "./types";

export type BilibiliSourceAdapterDependencies = {
  getPublicMetadata(url: string): Promise<SourceMetadata | null>;
  getPublicTranscript(url: string): Promise<TimedTranscript | null>;
};

export function createBilibiliSourceAdapter(
  dependencies: Partial<BilibiliSourceAdapterDependencies> = {},
): SourceAdapter {
  const getPublicMetadata = dependencies.getPublicMetadata ?? (async () => null);
  const getPublicTranscript = dependencies.getPublicTranscript ?? (async () => null);

  return {
    source: "bilibili",
    async acquire(input: SourceAcquisitionRequest): Promise<SourceAcquisitionResult> {
      const warnings: string[] = [];
      const [metadataResult, transcriptResult] = await Promise.allSettled([
        getPublicMetadata(input.normalizedUrl),
        getPublicTranscript(input.normalizedUrl),
      ]);
      const metadata = metadataResult.status === "fulfilled" ? metadataResult.value : null;
      const transcript = transcriptResult.status === "fulfilled" ? transcriptResult.value : null;

      if (metadataResult.status === "rejected") {
        warnings.push(metadataResult.reason instanceof Error ? metadataResult.reason.message : "Bilibili public metadata request failed.");
      }

      if (transcriptResult.status === "rejected") {
        warnings.push(
          transcriptResult.reason instanceof Error ? transcriptResult.reason.message : "Bilibili public subtitles probe failed.",
        );
      }

      return {
        source: "bilibili",
        normalizedUrl: input.normalizedUrl,
        metadata: metadata ?? undefined,
        transcript: transcript ?? undefined,
        capabilities: {
          metadata: metadata ? "ready" : metadataResult.status === "rejected" ? "failed" : "unavailable",
          transcript: transcript ? "ready" : transcriptResult.status === "rejected" ? "failed" : "unavailable",
          media: "unavailable",
        },
        warnings,
      };
    },
  };
}
