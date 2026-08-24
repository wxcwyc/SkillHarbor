import { createHash } from "node:crypto";
import { existsSync } from "node:fs";

import { getVideoAsset } from "../asset-store";
import { getRenderArtifact } from "../render/store";
import type { Publication } from "./types";

type RenderMedia = {
  id: string;
  kind: string;
  mimeType: string;
  storagePath: string;
};

type DirectMedia = {
  id: string;
  ingestStatus: string;
  mediaStatus?: string;
  storagePath?: string;
  platformMetadata?: Record<string, unknown>;
};

type Dependencies = {
  getRenderArtifact(id: string): RenderMedia | null;
  getVideoAsset(id: string): DirectMedia | null;
  pathExists(path: string): boolean;
};

export class PublicationMediaError extends Error {
  readonly code: string;
  readonly category = "provider_error";
  readonly retryable = false;

  constructor(code: string, message: string) {
    super(message);
    this.name = "PublicationMediaError";
    this.code = code;
  }
}

function failMissing(): never {
  throw new PublicationMediaError(
    "PUBLISHING_ARTIFACT_MISSING",
    "Publishing video file is unavailable",
  );
}

export function resolvePublicationMedia(
  publication: Publication,
  dependencies: Dependencies = {
    getRenderArtifact,
    getVideoAsset,
    pathExists: existsSync,
  },
): { filePath: string; mimeType: "video/mp4" } {
  let filePath: string;
  const directSource =
    publication.outputPlanId === `direct:${publication.renderArtifactId}`;

  if (directSource) {
    const asset = dependencies.getVideoAsset(publication.renderArtifactId);
    if (
      !asset ||
      asset.id !== publication.renderArtifactId ||
      asset.ingestStatus !== "ready" ||
      asset.mediaStatus !== "ready" ||
      !asset.storagePath ||
      asset.platformMetadata?.mimeType !== "video/mp4" ||
      !dependencies.pathExists(asset.storagePath)
    ) {
      return failMissing();
    }
    filePath = asset.storagePath;
  } else {
    const artifact = dependencies.getRenderArtifact(
      publication.renderArtifactId,
    );
    if (
      !artifact ||
      artifact.kind !== "video" ||
      artifact.mimeType !== "video/mp4" ||
      !dependencies.pathExists(artifact.storagePath)
    ) {
      return failMissing();
    }
    filePath = artifact.storagePath;
  }

  if (publication.renderArtifactFingerprint) {
    const fingerprint = createHash("sha256").update(filePath).digest("hex");
    if (fingerprint !== publication.renderArtifactFingerprint) {
      throw new PublicationMediaError(
        "PUBLISHING_ARTIFACT_FINGERPRINT_MISMATCH",
        "Publishing video file reference changed",
      );
    }
  }

  return { filePath, mimeType: "video/mp4" };
}
