const STEAM_STORE_HOST = "store.steampowered.com";
const STEAM_APP_DETAILS_URL = `https://${STEAM_STORE_HOST}/api/appdetails`;

const FIELD_LIMITS = {
  name: 160,
  shortDescription: 1_000,
  aboutTheGame: 6_000,
  listItems: 20,
  organizations: 10,
  listItem: 120,
  releaseDate: 120,
} as const;

type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

type SteamAppDetailsData = {
  name?: unknown;
  short_description?: unknown;
  about_the_game?: unknown;
  genres?: unknown;
  categories?: unknown;
  developers?: unknown;
  publishers?: unknown;
  release_date?: unknown;
};

export type SteamStructuredSource = {
  name: string;
  shortDescription: string;
  aboutTheGame: string;
  genres: string[];
  categories: string[];
  developers: string[];
  publishers: string[];
  releaseState: {
    comingSoon: boolean;
    date?: string;
  };
};

export type SteamEvidenceSource = {
  adapter: "steam";
  appId: string;
  sourceUrl: string;
  finalUrl: string;
  title: string;
  rawText: string;
  structuredSource: SteamStructuredSource;
};

function boundedText(value: unknown, limit: number) {
  if (typeof value !== "string") return "";
  return value.replace(/\s+/g, " ").trim().slice(0, limit);
}

function decodeHtmlEntities(value: string) {
  const named: Record<string, string> = {
    amp: "&",
    apos: "'",
    gt: ">",
    lt: "<",
    nbsp: " ",
    quot: "\"",
  };
  return value.replace(/&(#\d+|#x[\da-f]+|[a-z]+);/gi, (match, entity: string) => {
    if (entity.startsWith("#x")) {
      const codePoint = Number.parseInt(entity.slice(2), 16);
      return Number.isFinite(codePoint) ? String.fromCodePoint(codePoint) : match;
    }
    if (entity.startsWith("#")) {
      const codePoint = Number.parseInt(entity.slice(1), 10);
      return Number.isFinite(codePoint) ? String.fromCodePoint(codePoint) : match;
    }
    return named[entity.toLowerCase()] ?? match;
  });
}

function boundedHtmlText(value: unknown, limit: number) {
  if (typeof value !== "string") return "";
  return boundedText(
    decodeHtmlEntities(value.replace(/<br\s*\/?>/gi, "\n").replace(/<\/p>/gi, "\n").replace(/<[^>]*>/g, " ")),
    limit,
  );
}

function boundedStringList(value: unknown, limit: number) {
  if (!Array.isArray(value)) return [];
  const items = value
    .map((item) => boundedText(item, FIELD_LIMITS.listItem))
    .filter(Boolean);
  return [...new Set(items)].slice(0, limit);
}

function boundedDescriptionList(value: unknown) {
  if (!Array.isArray(value)) return [];
  return boundedStringList(
    value.map((item) =>
      item && typeof item === "object"
        ? (item as { description?: unknown }).description
        : undefined,
    ),
    FIELD_LIMITS.listItems,
  );
}

export function parseSteamAppId(value: string) {
  const input = value.trim();
  if (/^\d+$/.test(input)) return input;

  try {
    const url = new URL(input);
    if (url.protocol !== "https:" || url.hostname.toLowerCase() !== STEAM_STORE_HOST) return null;
    return url.pathname.match(/^\/app\/(\d+)(?:\/|$)/)?.[1] ?? null;
  } catch {
    return null;
  }
}

export function buildSteamAppDetailsUrl(appId: string) {
  if (!/^\d+$/.test(appId.trim())) {
    throw new Error("Steam AppID 无效");
  }
  const url = new URL(STEAM_APP_DETAILS_URL);
  url.searchParams.set("appids", appId.trim());
  url.searchParams.set("cc", "cn");
  url.searchParams.set("l", "schinese");
  return url.toString();
}

function normalizeSteamData(data: SteamAppDetailsData): SteamStructuredSource {
  const releaseDate =
    data.release_date && typeof data.release_date === "object"
      ? data.release_date as { coming_soon?: unknown; date?: unknown }
      : {};
  const comingSoon = releaseDate.coming_soon === true;

  return {
    name: boundedText(data.name, FIELD_LIMITS.name),
    shortDescription: boundedHtmlText(data.short_description, FIELD_LIMITS.shortDescription),
    aboutTheGame: boundedHtmlText(data.about_the_game, FIELD_LIMITS.aboutTheGame),
    genres: boundedDescriptionList(data.genres),
    categories: boundedDescriptionList(data.categories),
    developers: boundedStringList(data.developers, FIELD_LIMITS.organizations),
    publishers: boundedStringList(data.publishers, FIELD_LIMITS.organizations),
    releaseState: {
      comingSoon,
      ...(boundedText(releaseDate.date, FIELD_LIMITS.releaseDate)
        ? { date: boundedText(releaseDate.date, FIELD_LIMITS.releaseDate) }
        : {}),
    },
  };
}

export async function fetchSteamEvidenceSource(
  value: string,
  dependencies: { fetchImpl?: FetchLike } = {},
): Promise<SteamEvidenceSource> {
  const appId = parseSteamAppId(value);
  if (!appId) throw new Error("Steam AppID 无效");

  const requestUrl = buildSteamAppDetailsUrl(appId);
  let response: Response;
  try {
    response = await (dependencies.fetchImpl ?? fetch)(requestUrl, {
      headers: { Accept: "application/json" },
    });
  } catch (error) {
    const detail = error instanceof Error && error.message ? `：${error.message}` : "";
    throw new Error(`Steam 资料请求失败${detail}`);
  }
  if (!response.ok) {
    throw new Error(`Steam 资料请求失败（HTTP ${response.status}）`);
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new Error("Steam 资料响应格式无效");
  }

  const entry =
    payload && typeof payload === "object"
      ? (payload as Record<string, unknown>)[appId]
      : undefined;
  if (!entry || typeof entry !== "object" || (entry as { success?: unknown }).success !== true) {
    throw new Error("Steam 应用资料不可用");
  }
  const data = (entry as { data?: unknown }).data;
  if (!data || typeof data !== "object") {
    throw new Error("Steam 应用资料不可用");
  }

  const structuredSource = normalizeSteamData(data as SteamAppDetailsData);
  if (!structuredSource.name) {
    throw new Error("Steam 应用资料缺少名称");
  }
  const sourceUrl = `https://${STEAM_STORE_HOST}/app/${appId}/`;

  return {
    adapter: "steam",
    appId,
    sourceUrl,
    finalUrl: sourceUrl,
    title: structuredSource.name,
    rawText: JSON.stringify(data),
    structuredSource,
  };
}
