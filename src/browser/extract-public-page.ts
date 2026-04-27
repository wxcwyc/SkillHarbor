import type { BrowserExtractResult, RawExtractedPage } from "./types";

function normalizeTextChunk(value: string | undefined | null) {
  return (value ?? "").replace(/\s+/g, " ").trim();
}

function buildContent(textChunks: string[]) {
  return textChunks
    .map((chunk) => normalizeTextChunk(chunk))
    .filter(Boolean)
    .join("\n\n");
}

function buildSummary(input: { description?: string; content: string }) {
  const description = normalizeTextChunk(input.description);
  if (description) {
    return description;
  }

  const [firstParagraph = ""] = input.content.split("\n\n");
  return firstParagraph.trim();
}

function normalizeLink(
  href: string | undefined | null,
  text: string | undefined | null,
  baseUrl: string
) {
  const normalizedHref = (href ?? "").trim();
  if (!normalizedHref) {
    return null;
  }

  try {
    return {
      href: new URL(normalizedHref, baseUrl).toString(),
      text: normalizeTextChunk(text)
    };
  } catch {
    return null;
  }
}

export function normalizeExtractedPage(input: RawExtractedPage): BrowserExtractResult {
  const requestedUrl = input.requestedUrl?.trim() || input.finalUrl?.trim() || "";
  const finalUrl = input.finalUrl?.trim() || requestedUrl;
  const content = buildContent(input.textChunks);

  return {
    requestedUrl,
    finalUrl,
    title: normalizeTextChunk(input.title),
    summary: buildSummary({
      description: input.description,
      content
    }),
    content,
    links: input.links
      .map((link) => normalizeLink(link.href, link.text, finalUrl))
      .filter((link): link is NonNullable<typeof link> => Boolean(link))
  };
}
