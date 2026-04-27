import type { DiscoveryItemDetail } from "../discovery/types";
import type { MongoClient } from "mongodb";

const COLLECTION_NAME = "item_detail_cache";

type CachedItemDetailRecord = {
  itemId: string;
  detail: DiscoveryItemDetail;
  cachedAt: string;
  sourceUpdatedAt?: string;
  sourcePushedAt?: string;
};

export type CachedItemDetailFreshness = {
  sourceUpdatedAt?: string;
  sourcePushedAt?: string;
};

export type ParsedGithubProjectListItem = {
  itemId: string;
  title: string;
  url: string;
  analysisSource?: DiscoveryItemDetail["analysisSource"];
  valueProposition: string;
  stars: number;
  language?: string;
  projectType?: string;
  cachedAt: string;
  sourceUpdatedAt?: string;
  sourcePushedAt?: string;
};

export type ListParsedGithubProjectsInput = {
  page?: number;
  pageSize?: number;
  language?: string;
  projectType?: string;
};

export type ListParsedGithubProjectsResult = {
  items: ParsedGithubProjectListItem[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  availableLanguages: string[];
  availableProjectTypes: string[];
  appliedLanguage?: string;
  appliedProjectType?: string;
};

let ensureIndexesPromise: Promise<void> | null = null;

function shouldBypassMongo() {
  return process.env.NODE_ENV === "test";
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function normalizeFilterValue(value: string | undefined) {
  const normalized = value?.trim();
  return normalized ? normalized : undefined;
}

async function getCollection(client: MongoClient) {
  const db = client.db(process.env.SKILLHARBOR_MONGO_DB ?? "skillharbor");
  return db.collection<CachedItemDetailRecord>(COLLECTION_NAME);
}

async function ensureParsedProjectIndexes(client: MongoClient) {
  if (!ensureIndexesPromise) {
    ensureIndexesPromise = (async () => {
      const collection = await getCollection(client);
      await collection.createIndex({ itemId: 1 }, { name: "item_detail_item_id" });
      await collection.createIndex(
        {
          "detail.source": 1,
          "detail.kind": 1,
          "detail.metrics.stars": -1,
          cachedAt: -1
        },
        { name: "parsed_projects_sort" }
      );
      await collection.createIndex({ "detail.metrics.language": 1 }, { name: "parsed_projects_language" });
      await collection.createIndex({ "detail.metrics.projectType": 1 }, { name: "parsed_projects_type" });
    })();
  }

  await ensureIndexesPromise;
}

export async function getCachedItemDetail(itemId: string) {
  const record = await getCachedItemDetailRecord(itemId);
  return record?.detail ?? null;
}

export async function getCachedItemDetailRecord(itemId: string) {
  if (shouldBypassMongo()) {
    return null;
  }

  const { getMongoClient } = await import("./mongo-store");
  const client = await getMongoClient();
  const collection = await getCollection(client);
  return collection.findOne({ itemId });
}

export async function saveCachedItemDetail(
  itemId: string,
  detail: DiscoveryItemDetail,
  freshness: CachedItemDetailFreshness = {}
) {
  if (shouldBypassMongo()) {
    return detail;
  }

  const { getMongoClient } = await import("./mongo-store");
  const client = await getMongoClient();
  const collection = await getCollection(client);

  await collection.updateOne(
    { itemId },
    {
      $set: {
        itemId,
        detail,
        cachedAt: new Date().toISOString(),
        sourceUpdatedAt: freshness.sourceUpdatedAt,
        sourcePushedAt: freshness.sourcePushedAt
      }
    },
    { upsert: true }
  );

  return detail;
}

export async function deleteCachedItemDetail(itemId: string) {
  if (shouldBypassMongo()) {
    return;
  }

  const { getMongoClient } = await import("./mongo-store");
  const client = await getMongoClient();
  const collection = await getCollection(client);

  await collection.deleteOne({ itemId });
}

export async function listParsedGithubProjects(
  input: ListParsedGithubProjectsInput = {}
): Promise<ListParsedGithubProjectsResult> {
  const page = clamp(Math.floor(input.page ?? 1), 1, 10_000);
  const pageSize = clamp(Math.floor(input.pageSize ?? 24), 1, 100);
  const language = normalizeFilterValue(input.language);
  const projectType = normalizeFilterValue(input.projectType);

  if (shouldBypassMongo()) {
    return {
      items: [],
      page,
      pageSize,
      total: 0,
      totalPages: 1,
      availableLanguages: [],
      availableProjectTypes: [],
      appliedLanguage: language,
      appliedProjectType: projectType
    };
  }

  const { getMongoClient } = await import("./mongo-store");
  const client = await getMongoClient();
  await ensureParsedProjectIndexes(client);
  const collection = await getCollection(client);

  const baseMatch: Record<string, unknown> = {
    "detail.source": "github",
    "detail.kind": "project"
  };
  const match: Record<string, unknown> = {
    ...baseMatch,
    ...(language ? { "detail.metrics.language": language } : {}),
    ...(projectType ? { "detail.metrics.projectType": projectType } : {})
  };

  const [listFacet, filterFacet] = await Promise.all([
    collection
      .aggregate<{
        items: CachedItemDetailRecord[];
        total: Array<{ value: number }>;
      }>([
        { $match: match },
        {
          $facet: {
            items: [
              {
                $sort: {
                  "detail.metrics.stars": -1,
                  cachedAt: -1,
                  itemId: 1
                }
              },
              { $skip: (page - 1) * pageSize },
              { $limit: pageSize },
              {
                $project: {
                  _id: 0,
                  itemId: 1,
                  detail: 1,
                  cachedAt: 1,
                  sourceUpdatedAt: 1,
                  sourcePushedAt: 1
                }
              }
            ],
            total: [{ $count: "value" }]
          }
        }
      ])
      .toArray(),
    collection
      .aggregate<{
        _id: null;
        languages: Array<string | null>;
        projectTypes: Array<string | null>;
      }>([
        { $match: baseMatch },
        {
          $group: {
            _id: null,
            languages: { $addToSet: "$detail.metrics.language" },
            projectTypes: { $addToSet: "$detail.metrics.projectType" }
          }
        }
      ])
      .toArray()
  ]);

  const facet = listFacet[0];
  const total = facet?.total[0]?.value ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const normalizedPage = Math.min(page, totalPages);

  const rawItems =
    total > 0 && (facet?.items?.length ?? 0) === 0 && page > totalPages
      ? await collection
          .find(match, {
            projection: {
              _id: 0,
              itemId: 1,
              detail: 1,
              cachedAt: 1,
              sourceUpdatedAt: 1,
              sourcePushedAt: 1
            }
          })
          .sort({
            "detail.metrics.stars": -1,
            cachedAt: -1,
            itemId: 1
          })
          .skip((normalizedPage - 1) * pageSize)
          .limit(pageSize)
          .toArray()
      : (facet?.items ?? []);

  const items = rawItems.map((record) => ({
    itemId: record.itemId,
    title: record.detail.title,
    url: record.detail.url,
    analysisSource: record.detail.analysisSource,
    valueProposition: record.detail.valueProposition,
    stars: typeof record.detail.metrics.stars === "number" ? record.detail.metrics.stars : 0,
    language:
      typeof record.detail.metrics.language === "string"
        ? record.detail.metrics.language
        : undefined,
    projectType:
      typeof record.detail.metrics.projectType === "string"
        ? record.detail.metrics.projectType
        : undefined,
    cachedAt: record.cachedAt,
    sourceUpdatedAt: record.sourceUpdatedAt,
    sourcePushedAt: record.sourcePushedAt
  }));

  const availableLanguages = (filterFacet[0]?.languages ?? [])
    .filter((value): value is string => typeof value === "string" && value.trim().length > 0)
    .sort((a, b) => a.localeCompare(b, "en"));

  const availableProjectTypes = (filterFacet[0]?.projectTypes ?? [])
    .filter((value): value is string => typeof value === "string" && value.trim().length > 0)
    .sort((a, b) => a.localeCompare(b, "en"));

  return {
    items,
    page: normalizedPage,
    pageSize,
    total,
    totalPages,
    availableLanguages,
    availableProjectTypes,
    appliedLanguage: language,
    appliedProjectType: projectType
  };
}
