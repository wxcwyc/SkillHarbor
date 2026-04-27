declare global {
  var __skillHarborLeaderboardSchedulerStarted__: boolean | undefined;
}

function millisecondsUntilNextUtcRun(now = new Date()) {
  const next = new Date(now);
  next.setUTCHours(12, 59, 0, 0);

  if (next.getTime() <= now.getTime()) {
    next.setUTCDate(next.getUTCDate() + 1);
  }

  return next.getTime() - now.getTime();
}

export function startLeaderboardScheduler() {
  if (process.env.NODE_ENV === "test" || process.env.SKILLHARBOR_DISABLE_LEADERBOARD_SCHEDULER === "1") {
    return;
  }

  if (globalThis.__skillHarborLeaderboardSchedulerStarted__) {
    return;
  }

  globalThis.__skillHarborLeaderboardSchedulerStarted__ = true;

  const scheduleNext = () => {
    const delay = millisecondsUntilNextUtcRun();

    setTimeout(async () => {
      try {
        const { captureLeaderboardSnapshot } = await import("./leaderboard-snapshots");
        await captureLeaderboardSnapshot();
      } catch (error) {
        console.error("Failed to capture leaderboard snapshot", error);
      } finally {
        scheduleNext();
      }
    }, delay);
  };

  scheduleNext();
}
