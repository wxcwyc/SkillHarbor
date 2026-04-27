function normalizeGithubRepoPath(path: string) {
  const cleaned = path
    .replace(/^\/+|\/+$/g, "")
    .replace(/\.git$/i, "");

  const parts = cleaned.split("/").filter(Boolean);
  if (parts.length < 2) {
    return null;
  }

  const owner = parts[0]?.trim();
  const repo = parts[1]?.trim();
  if (!owner || !repo) {
    return null;
  }

  return `${owner}/${repo}`;
}

export function parseGithubRepoFullName(raw: string) {
  const value = raw.trim();
  if (!value) {
    return null;
  }

  const directMatch = value.match(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/);
  if (directMatch) {
    return directMatch[0];
  }

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }

  const host = url.hostname.toLowerCase();
  if (host !== "github.com" && host !== "www.github.com") {
    return null;
  }

  return normalizeGithubRepoPath(url.pathname);
}
