import { Buffer } from "node:buffer";

type GithubRepoPayload = {
  full_name: string;
  html_url: string;
  description?: string | null;
  stargazers_count?: number;
  language?: string | null;
  default_branch?: string;
  updated_at?: string;
  pushed_at?: string;
};

type GithubContentsItem = {
  name?: string;
  path?: string;
  type?: string;
};

export type GithubDetailContext = {
  repo: GithubRepoPayload;
  readmeText: string;
  rootFiles: string[];
  keyFiles: Array<{
    path: string;
    content: string;
  }>;
};

export type GithubRepoFreshness = {
  updatedAt?: string;
  pushedAt?: string;
};

const KEY_FILE_CANDIDATES = [
  "package.json",
  "pyproject.toml",
  "Cargo.toml",
  "go.mod",
  "requirements.txt",
  "docker-compose.yml",
  "docker-compose.yaml",
  "Makefile"
] as const;

function githubHeaders() {
  return {
    Accept: "application/vnd.github+json",
    ...(process.env.GITHUB_TOKEN
      ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` }
      : {})
  };
}

function decodeGithubContent(payload: { content?: string; encoding?: string }) {
  if (!payload.content || payload.encoding !== "base64") {
    return "";
  }

  return Buffer.from(payload.content, "base64").toString("utf8");
}

function truncateContent(content: string, maxChars = 4000) {
  const trimmed = content.trim();
  if (trimmed.length <= maxChars) {
    return trimmed;
  }

  return `${trimmed.slice(0, maxChars)}\n...`;
}

async function fetchJson(url: string) {
  const response = await fetch(url, {
    headers: githubHeaders()
  });

  if (!response.ok) {
    throw new Error(`GitHub detail fetch failed with ${response.status} for ${url}`);
  }

  return response.json();
}

async function fetchOptionalJson(url: string) {
  const response = await fetch(url, {
    headers: githubHeaders()
  });

  if (!response.ok) {
    return null;
  }

  return response.json();
}

export async function fetchGithubDetailContext(
  repoFullName: string
): Promise<GithubDetailContext> {
  const repo = (await fetchJson(
    `https://api.github.com/repos/${repoFullName}`
  )) as GithubRepoPayload;

  const readmePayload = (await fetchOptionalJson(
    `https://api.github.com/repos/${repoFullName}/readme`
  )) as { content?: string; encoding?: string } | null;
  const readmeText = readmePayload ? decodeGithubContent(readmePayload) : "";

  const contentsPayload = (await fetchOptionalJson(
    `https://api.github.com/repos/${repoFullName}/contents`
  )) as GithubContentsItem[] | null;

  const rootFiles = (contentsPayload ?? [])
    .map((item) => item.name?.trim())
    .filter((value): value is string => Boolean(value));

  const selectedPaths = KEY_FILE_CANDIDATES.filter((candidate) => rootFiles.includes(candidate));

  const keyFilesRaw = await Promise.all(
    selectedPaths.map(async (path) => {
      const payload = (await fetchOptionalJson(
        `https://api.github.com/repos/${repoFullName}/contents/${encodeURIComponent(path)}`
      )) as { content?: string; encoding?: string } | null;

      const content = payload ? truncateContent(decodeGithubContent(payload)) : "";
      if (!content) {
        return null;
      }

      return {
        path,
        content
      };
    })
  );

  const keyFiles = keyFilesRaw.filter((entry): entry is NonNullable<typeof entry> => entry !== null);

  return {
    repo,
    readmeText,
    rootFiles,
    keyFiles
  };
}

export async function fetchGithubRepoFreshness(
  repoFullName: string
): Promise<GithubRepoFreshness> {
  const repo = (await fetchJson(
    `https://api.github.com/repos/${repoFullName}`
  )) as GithubRepoPayload;

  return {
    updatedAt: repo.updated_at,
    pushedAt: repo.pushed_at
  };
}

export function buildGithubDetailSourceMaterial(context: GithubDetailContext) {
  const sections = [
    `Repository: ${context.repo.full_name}`,
    `Description: ${context.repo.description ?? ""}`,
    `Language: ${context.repo.language ?? ""}`,
    `Stars: ${context.repo.stargazers_count ?? 0}`,
    `Default branch: ${context.repo.default_branch ?? ""}`,
    `Root files: ${context.rootFiles.join(", ")}`
  ];

  if (context.readmeText.trim()) {
    sections.push(`README:\n${truncateContent(context.readmeText, 12000)}`);
  }

  for (const keyFile of context.keyFiles) {
    sections.push(`Key file ${keyFile.path}:\n${keyFile.content}`);
  }

  return sections.filter(Boolean).join("\n\n");
}
