import {
  createEvidenceRecord,
  deleteEvidenceRecord,
} from "./store";
import type { CreateEvidenceRecordInput } from "./types";
import {
  createSourceCapture,
  type CreateSourceCaptureInput,
} from "./source-capture-store";

type CaptureWithoutEvidenceId = Omit<CreateSourceCaptureInput, "evidenceId">;

export function persistImportedEvidence(
  input: {
    evidence: CreateEvidenceRecordInput;
    capture: CaptureWithoutEvidenceId;
  },
  dependencies: {
    createEvidenceRecord?: typeof createEvidenceRecord;
    createSourceCapture?: typeof createSourceCapture;
    deleteEvidenceRecord?: typeof deleteEvidenceRecord;
  } = {},
) {
  const createEvidence = dependencies.createEvidenceRecord ?? createEvidenceRecord;
  const createCapture = dependencies.createSourceCapture ?? createSourceCapture;
  const removeEvidence = dependencies.deleteEvidenceRecord ?? deleteEvidenceRecord;
  const evidence = createEvidence(input.evidence);

  try {
    createCapture({ ...input.capture, evidenceId: evidence.id });
    return evidence;
  } catch (error) {
    removeEvidence(evidence.id);
    throw error;
  }
}
