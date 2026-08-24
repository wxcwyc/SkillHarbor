const POLL_DELAYS_MS = [2_000, 4_000, 6_000] as const;
const MAX_POLL_ATTEMPTS = 12;

export function voiceoverPollDelay(attempt: number) {
  if (attempt < 0 || attempt >= MAX_POLL_ATTEMPTS) return null;
  return POLL_DELAYS_MS[attempt] ?? 10_000;
}
