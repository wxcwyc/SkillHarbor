import type {
  EvidenceAdoptionState,
  EvidenceSourceKind,
  EvidenceTrustLevel,
} from "./types";
import { isSafePublicHttpsUrl } from "../research/registry";

type EvidenceSourcePolicyInput = {
  kind: EvidenceSourceKind;
  sourceUrl?: string;
  adoptionState: EvidenceAdoptionState;
  confirmedAsFactAt?: string;
};

export function evidenceTrustLevelForKind(kind: EvidenceSourceKind): EvidenceTrustLevel {
  switch (kind) {
    case "trusted":
      return "trusted_secondary";
    case "user":
      return "user_asserted";
    case "inference":
      return "inferred";
    case "video":
    case "platform":
    case "official":
      return "primary";
  }
}

export function applyEvidenceSourcePolicy(input: EvidenceSourcePolicyInput) {
  if (input.kind === "official" && (!input.sourceUrl || !isSafePublicHttpsUrl(input.sourceUrl))) {
    throw new Error("official evidence requires an https sourceUrl");
  }

  if (input.kind === "trusted" && (!input.sourceUrl || !isSafePublicHttpsUrl(input.sourceUrl))) {
    throw new Error("trusted evidence requires an https sourceUrl");
  }

  if (input.kind === "inference" && input.adoptionState === "adopted" && !input.confirmedAsFactAt) {
    throw new Error("inference evidence cannot be adopted without explicit confirmation");
  }

  return {
    trustLevel: evidenceTrustLevelForKind(input.kind),
  };
}
