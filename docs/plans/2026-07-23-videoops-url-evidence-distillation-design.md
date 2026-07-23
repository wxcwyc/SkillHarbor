# VideoOps URL Evidence Distillation Design

## Goal

Turn a user-provided URL into concise, Chinese, reviewable supporting material for the current video task. Raw page text remains internal for traceability and is never shown as the evidence body or passed wholesale into video understanding.

## Scope

- Steam URLs use Steam's structured `appdetails` API instead of scraping the storefront.
- Other public HTTPS URLs continue to use the existing browser extractor.
- Both paths normalize into one source document and use the configured VideoOps LLM to produce Chinese structured material.
- Manually entered text and uploaded text files keep their current behavior.
- Supporting material explains an entity but never proves that an event occurred in the video.

This does not introduce a project knowledge base, cross-video recall, Steam search UI, or automatic promotion to official fact.

## Data Flow

```text
URL
  -> source classifier
  -> Steam adapter OR generic page extractor
  -> raw source capture (internal only)
  -> sanitization and bounded input
  -> LLM evidence distillation
  -> validation
  -> Chinese evidence text
  -> EvidenceRecord(kind=user, adoption=pending)
```

## Processed Material

The model returns:

- entity name and source type;
- short Chinese summary;
- verified source facts;
- core mechanisms or content characteristics;
- selling points relevant to video operations;
- searchable topic tags;
- risks, limitations, and uncertain claims.

The server validates field types and limits list sizes. It renders the validated result into stable Chinese sections before saving it as the visible `EvidenceRecord.text`.

## Raw Capture

Raw captures are stored separately in `source-captures.json`, linked to the evidence record and task association. The evidence list API never returns raw text. A capture stores source URL, final URL, source title, source adapter, capture time, content hash, and bounded raw text.

## Failure Behavior

- Unsafe or cross-host URLs are rejected before persistence.
- Steam API failures return a clear import error; they do not fall back to noisy storefront text.
- Generic extraction with no useful content is rejected.
- Missing or failed LLM connection returns a clear Chinese error and does not save raw text as visible evidence.
- Invalid model output is rejected rather than degraded to the original page body.

## UI

The existing evidence panel remains the entry point. During URL import, the button reads `解析资料中...`. Saved URL material displays the source title and processed Chinese sections only.

## Verification

- Unit tests for Steam URL/AppID parsing and structured API normalization.
- Unit tests for LLM output validation and Chinese evidence rendering.
- Route tests proving raw storefront text is not returned as evidence.
- Store tests proving captures persist separately and are absent from evidence list responses.
- Existing manual text and file evidence tests remain green.

