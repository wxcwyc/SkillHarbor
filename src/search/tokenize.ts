const CJK_SEGMENT_REGEX = /[\u4e00-\u9fff]+|[a-z0-9]+/gi;

export function tokenizeQuery(input: string): string[] {
  const normalized = input.trim().toLowerCase();
  if (!normalized) {
    return [];
  }

  const matches = normalized.match(CJK_SEGMENT_REGEX) ?? [];
  const tokens = matches.flatMap((segment) =>
    /[\u4e00-\u9fff]/.test(segment)
      ? Array.from(segment).filter(Boolean)
      : [segment]
  );

  return [...new Set(tokens)];
}
