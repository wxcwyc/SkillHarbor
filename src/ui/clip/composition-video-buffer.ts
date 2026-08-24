const READY_TOLERANCE_MS = 750;

export function prepareStandbyVideo(
  video: HTMLVideoElement,
  sourceStartMs: number,
  volume: number,
) {
  video.pause();
  video.muted = true;
  video.volume = volume;
  try {
    video.currentTime = sourceStartMs / 1_000;
  } catch {
    // Metadata can still be loading. The editor will fall back to the current player.
  }
}

export function activatePreparedVideo(
  active: HTMLVideoElement,
  standby: HTMLVideoElement,
  sourceStartMs: number,
  volume: number,
) {
  const ready = standby.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA
    && !standby.seeking
    && Math.abs(standby.currentTime * 1_000 - sourceStartMs) <= READY_TOLERANCE_MS;
  if (!ready) return false;

  active.pause();
  active.muted = true;
  standby.volume = volume;
  standby.muted = false;
  void standby.play().catch(() => {});
  return true;
}
