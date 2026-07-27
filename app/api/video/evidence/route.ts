import { NextResponse } from "next/server";

import { getStoredVideoAnalysisBundle } from "../../../../src/video/analysis-store";
import { getVideoAsset } from "../../../../src/video/asset-store";
import { persistImportedEvidence } from "../../../../src/video/evidence/import-persistence";
import {
  createEvidenceRecord,
  deactivateEvidenceRecord,
  getEvidenceRecord,
  listEvidenceRecords,
  reactivateEvidenceRecord,
  updateEvidenceRecord,
} from "../../../../src/video/evidence/store";
import type { EvidenceFactKind } from "../../../../src/video/evidence/types";
import { importUrlEvidence } from "../../../../src/video/evidence/url-import";
import { getVideoOpsJob } from "../../../../src/video/job-store";
import { markVideoPortraitsStaleForAssociation } from "../../../../src/video/portrait/staleness";
import { isSafePublicHttpsUrl } from "../../../../src/video/research/registry";

export const runtime = "nodejs";

const FACT_KINDS = new Set<EvidenceFactKind>(["fact", "claim", "correction", "context", "constraint"]);
const FILE_TYPES = new Set(["text/plain", "text/markdown", "application/json"]);
const MAX_FILE_BYTES = 1_000_000;

type UserEvidenceInput = {
  jobId?: string;
  assetId?: string;
  analysisBundleId?: string;
  kind?: string;
  sourceUrl?: string;
  sourceTitle?: string;
  text?: string;
  factKind?: string;
};

function optionalString(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function errorMessage(error: unknown) {
  if (error instanceof Error) return error.message;
  if (error && typeof error === "object" && "message" in error) {
    return optionalString((error as { message?: unknown }).message);
  }
  return undefined;
}

function errorStatus(error: unknown) {
  if (!error || typeof error !== "object" || !("status" in error)) return 400;
  return (error as { status?: unknown }).status === 503 ? 503 : 400;
}

function validateAssociations(input: UserEvidenceInput) {
  if (!input.jobId && !input.assetId && !input.analysisBundleId) {
    return "Evidence must be attached to a job, asset, or analysis";
  }
  const job = input.jobId ? getVideoOpsJob(input.jobId) : null;
  const asset = input.assetId ? getVideoAsset(input.assetId) : null;
  const analysis = input.analysisBundleId ? getStoredVideoAnalysisBundle(input.analysisBundleId) : null;
  if (input.jobId && !job) return "VideoOps job not found";
  if (input.assetId && !asset) return "Video asset not found";
  if (input.analysisBundleId && !analysis) return "Video analysis not found";
  if (analysis && input.assetId && analysis.assetId !== input.assetId) return "Analysis does not belong to asset";
  const associatedAssetId = input.assetId ?? analysis?.assetId;
  if (job && associatedAssetId && !job.sourceAssetIds.includes(associatedAssetId)) {
    return "Asset does not belong to job";
  }
  if (job && analysis && !job.analysisBundleIds.includes(analysis.id)) {
    return "Analysis does not belong to job";
  }
  return null;
}

function parseFactKind(value: unknown): EvidenceFactKind | null {
  return typeof value === "string" && FACT_KINDS.has(value as EvidenceFactKind)
    ? value as EvidenceFactKind
    : null;
}

async function parseCreateInput(request: Request): Promise<UserEvidenceInput & { file?: File }> {
  const contentType = request.headers.get("content-type") ?? "";
  if (contentType.includes("multipart/form-data")) {
    const form = await request.formData();
    const file = form.get("file");
    return {
      jobId: optionalString(form.get("jobId")),
      assetId: optionalString(form.get("assetId")),
      analysisBundleId: optionalString(form.get("analysisBundleId")),
      sourceUrl: optionalString(form.get("sourceUrl")),
      sourceTitle: optionalString(form.get("sourceTitle")),
      text: optionalString(form.get("text")),
      factKind: optionalString(form.get("factKind")),
      file: file instanceof File ? file : undefined,
    };
  }
  return await request.json() as UserEvidenceInput;
}

async function readTextFile(file: File) {
  if (typeof file.text === "function") return file.text();
  if (typeof file.arrayBuffer === "function") {
    return Buffer.from(await file.arrayBuffer()).toString("utf8");
  }
  if (typeof FileReader !== "undefined") {
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(reader.error ?? new Error("Failed to read evidence file"));
      reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : "");
      reader.readAsText(file);
    });
  }
  throw new Error("Evidence file cannot be read");
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const jobId = optionalString(searchParams.get("jobId"));
  const assetId = optionalString(searchParams.get("assetId"));
  const analysisBundleId = optionalString(searchParams.get("analysisBundleId"));
  const includeInactive = searchParams.get("includeInactive") === "true";
  if (!jobId && !assetId && !analysisBundleId) {
    return NextResponse.json({ error: "Evidence association filter is required" }, { status: 400 });
  }
  return NextResponse.json({
    evidence: listEvidenceRecords({ jobId, assetId, analysisBundleId, includeInactive }),
  });
}

export async function POST(request: Request) {
  try {
    const input = await parseCreateInput(request);
    if (input.kind && input.kind !== "user") {
      return NextResponse.json({ error: "Client evidence must use kind user" }, { status: 400 });
    }
    const associationError = validateAssociations(input);
    if (associationError) return NextResponse.json({ error: associationError }, { status: 400 });
    if (input.sourceUrl && !isSafePublicHttpsUrl(input.sourceUrl)) {
      return NextResponse.json({ error: "sourceUrl must be a public HTTPS URL" }, { status: 400 });
    }
    const factKind = parseFactKind(input.factKind);
    if (!factKind) return NextResponse.json({ error: "Invalid factKind" }, { status: 400 });

    let text = optionalString(input.text);
    let sourceUrl = optionalString(input.sourceUrl);
    let sourceTitle = optionalString(input.sourceTitle);
    let importedSource: Awaited<ReturnType<typeof importUrlEvidence>> | undefined;
    if (input.file) {
      if (input.file.size > MAX_FILE_BYTES || !FILE_TYPES.has(input.file.type || "text/plain")) {
        return NextResponse.json({ error: "Unsupported or oversized evidence file" }, { status: 400 });
      }
      text = optionalString(await readTextFile(input.file));
      sourceTitle = sourceTitle ?? input.file.name;
    }
    if (!text && sourceUrl) {
      importedSource = await importUrlEvidence(sourceUrl);
      text = importedSource.text;
      sourceUrl = importedSource.finalUrl;
      sourceTitle = sourceTitle ?? importedSource.sourceTitle;
    }
    if (!text) return NextResponse.json({ error: "Evidence text is required" }, { status: 400 });

    const capturedAt = new Date().toISOString();
    const evidenceInput = {
      jobId: optionalString(input.jobId),
      assetId: optionalString(input.assetId),
      analysisBundleId: optionalString(input.analysisBundleId),
      kind: "user" as const,
      sourceUrl,
      sourceTitle,
      entityName: importedSource?.entityName,
      text,
      capturedAt,
      factKind,
    };
    const evidence = importedSource
      ? persistImportedEvidence({
          evidence: evidenceInput,
          capture: {
            jobId: optionalString(input.jobId),
            assetId: optionalString(input.assetId),
            analysisBundleId: optionalString(input.analysisBundleId),
            adapter: importedSource.adapter,
            sourceUrl: importedSource.sourceUrl,
            finalUrl: importedSource.finalUrl,
            sourceTitle: importedSource.sourceTitle,
            rawText: importedSource.rawText,
            capturedAt,
          },
        })
      : createEvidenceRecord(evidenceInput);
    markVideoPortraitsStaleForAssociation(evidence, "evidence_changed");
    return NextResponse.json({ evidence }, { status: 201 });
  } catch (error) {
    return NextResponse.json(
      { error: errorMessage(error) ?? "Invalid evidence payload" },
      { status: errorStatus(error) },
    );
  }
}

export async function PATCH(request: Request) {
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  const id = optionalString(body?.id);
  if (!id) return NextResponse.json({ error: "Evidence id is required" }, { status: 400 });
  const existing = getEvidenceRecord(id);
  if (!existing || existing.kind !== "user") {
    return NextResponse.json({ error: "User evidence not found" }, { status: 404 });
  }
  if (body?.action === "deactivate") {
    const evidence = deactivateEvidenceRecord(id);
    if (evidence) markVideoPortraitsStaleForAssociation(evidence, "evidence_changed");
    return NextResponse.json({ evidence });
  }
  if (body?.action === "reactivate") {
    const evidence = reactivateEvidenceRecord(id);
    if (evidence) markVideoPortraitsStaleForAssociation(evidence, "evidence_changed");
    return NextResponse.json({ evidence });
  }
  const factKind = body?.factKind === undefined ? existing.factKind : parseFactKind(body.factKind);
  if (!factKind) return NextResponse.json({ error: "Invalid factKind" }, { status: 400 });
  const text = body?.text === undefined ? existing.text : optionalString(body.text);
  if (!text) return NextResponse.json({ error: "Evidence text is required" }, { status: 400 });
  const evidence = updateEvidenceRecord(id, { text, factKind });
  if (evidence) markVideoPortraitsStaleForAssociation(evidence, "evidence_changed");
  return NextResponse.json({ evidence });
}
