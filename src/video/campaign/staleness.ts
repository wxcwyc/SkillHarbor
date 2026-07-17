import { refreshCreativeBriefStaleness } from "../brief/service";
import { markCampaignCandidatesStale } from "../candidates/store";
import { getVideoPortrait } from "../portrait/store";
import { markOutputPlansStaleByCampaign } from "../output-plan/store";
import { getCampaignPlan, markCampaignPlanStale } from "./store";

export function refreshCampaignPlanStaleness(id: string) {
  const campaign = getCampaignPlan(id);
  if (!campaign || campaign.status === "stale") return campaign;
  const portrait = getVideoPortrait(campaign.videoPortraitId);
  const brief = refreshCreativeBriefStaleness(campaign.creativeBriefId);
  let reason: string | null = null;
  if (!portrait || portrait.status !== "confirmed" || portrait.version !== campaign.videoPortraitVersion) reason = "portrait_stale";
  else if (!brief || brief.status !== "confirmed" || brief.version !== campaign.creativeBriefVersion) reason = "brief_stale";
  if (!reason) return campaign;
  markCampaignCandidatesStale(campaign.creativeBriefId, reason);
  markOutputPlansStaleByCampaign(campaign.id);
  return markCampaignPlanStale(campaign.id, reason);
}
