type CampaignLogLevel = "info" | "warn" | "error";

export function campaignTextPreview(value: string, maxLength = 120) {
  const text = value.trim().replace(/\s+/g, " ");
  return [...text].slice(0, maxLength).join("");
}

export function logCampaign(
  level: CampaignLogLevel,
  event: string,
  details: Record<string, unknown>,
) {
  if (process.env.NODE_ENV === "test") return;
  const message = `[VideoOps][Campaign] ${event} ${JSON.stringify(details)}`;
  if (level === "error") {
    console.error(message);
  } else if (level === "warn") {
    console.warn(message);
  } else {
    console.info(message);
  }
}
