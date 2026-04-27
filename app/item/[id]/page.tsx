import React from "react";
import { loadItemDetail } from "../../../src/discovery/item-detail";
import { fetchYoutubeProjectRelatedVideosResult } from "../../../src/discovery/youtube";
import { ItemDetailView } from "../../../src/ui/item-detail/item-detail-view";

export const runtime = "nodejs";

type ItemDetailPageProps = {
  params: Promise<{
    id: string;
  }>;
  searchParams: Promise<{
    refresh?: string;
  }>;
};

export default async function ItemDetailPage({ params, searchParams }: ItemDetailPageProps) {
  const resolvedParams = await params;
  const resolvedSearchParams = await searchParams;
  const itemId = decodeURIComponent(resolvedParams.id);
  const [source, sourceKey] = itemId.split(":", 2);

  const item = await loadItemDetail(itemId, {
    forceRefresh: resolvedSearchParams.refresh === "1"
  });
  const relatedVideosResult =
    source === "github" && sourceKey
      ? await fetchYoutubeProjectRelatedVideosResult(sourceKey, 6)
      : null;

  return (
    <ItemDetailView
      item={item}
      relatedVideos={relatedVideosResult?.items ?? []}
      relatedVideosError={relatedVideosResult?.error ?? null}
      refreshHref={`/item/${encodeURIComponent(itemId)}?refresh=1`}
    />
  );
}
