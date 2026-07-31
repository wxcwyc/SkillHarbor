import { NextResponse } from "next/server";

import { suggestCreativeBriefAudience } from "../../../../../src/video/brief/service";
import { getCampaignPlan } from "../../../../../src/video/campaign/store";
import { getOutputPlan } from "../../../../../src/video/output-plan/store";
import { getVideoPortrait } from "../../../../../src/video/portrait/store";
import { getSharedPublishingDatabase } from "../../../../../src/video/publishing/shared-database";
import {
  insightIdsFromPortrait,
  matchAcceptedStrategyInsights,
} from "../../../../../src/video/publishing/strategy-matching";

export const runtime = "nodejs";

function required(params: URLSearchParams, name: string) {
  return params.get(name)?.trim() || null;
}

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const videoPortraitId = required(params, "videoPortraitId");
  const connectionId = required(params, "connectionId");
  const platform = required(params, "platform");
  const objective = required(params, "objective");
  const format = required(params, "format");
  if (!videoPortraitId || !connectionId || !platform || !objective || !format) {
    return NextResponse.json(
      { error: "videoPortraitId, connectionId, platform, objective and format are required" },
      { status: 400 },
    );
  }
  if (platform !== "youtube") {
    return NextResponse.json({ matches: [] });
  }
  const portrait = getVideoPortrait(videoPortraitId);
  if (!portrait || portrait.status !== "confirmed") {
    return NextResponse.json(
      { error: "A confirmed portrait is required" },
      { status: 422 },
    );
  }
  const database = getSharedPublishingDatabase();
  const insights = database.insights.list({
    status: "accepted",
    connectionId,
    objective,
    contentType: portrait.contentIdentity.contentType,
    format,
  });
  const excludedInsightIds = insightIdsFromPortrait(
    insights,
    portrait.id,
    (publicationId) => {
      const publication = database.publications.get(publicationId);
      const outputPlan = publication ? getOutputPlan(publication.outputPlanId) : null;
      return outputPlan ? getCampaignPlan(outputPlan.campaignId)?.videoPortraitId ?? null : null;
    },
  );
  const matches = matchAcceptedStrategyInsights(insights, {
    connectionId,
    platform,
    objective,
    contentType: portrait.contentIdentity.contentType,
    entityId: portrait.entityProfileIds[0] ?? null,
    entityName: portrait.contentIdentity.entityName || null,
    format,
    audience: suggestCreativeBriefAudience(portrait),
    excludedInsightIds,
  });
  return NextResponse.json({ matches });
}
