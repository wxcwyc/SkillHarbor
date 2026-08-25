import { createMaterializationExecutorDependencies } from "../src/video/materialization/runtime";
import {
  acquireMaterializationWorkerLock,
  recoverInterruptedMaterializationJobs,
  runMaterializationWorkerOnce,
} from "../src/video/materialization/worker";
import {
  checkYtDlpHealth,
  validateYtDlpCookiesFile,
} from "../src/video/materialization/yt-dlp-runner";
import {
  formatMaterializationLog,
  shouldLogMaterializationEvent,
} from "../src/video/materialization/logging";

const POLL_INTERVAL_MS = 1_000;

async function main() {
  const releaseWorkerLock = acquireMaterializationWorkerLock();
  const stop = () => {
    releaseWorkerLock();
    process.exit(0);
  };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);

  try {
    const once = process.argv.includes("--once");
    const ytDlpPath = process.env.YT_DLP_PATH?.trim() || undefined;
    const ytDlpCookiesPath = process.env.YT_DLP_COOKIES_PATH?.trim() || undefined;
    const debug = process.env.VIDEO_MATERIALIZATION_DEBUG?.trim().toLowerCase() === "true";
    if (ytDlpCookiesPath) validateYtDlpCookiesFile(ytDlpCookiesPath);
    const health = await checkYtDlpHealth({ binaryPath: ytDlpPath });
    console.info(
      `[video-materialization-worker] yt-dlp ${health.version}; cookies=${ytDlpCookiesPath ? "configured" : "disabled"}; jsRuntime=node; clients=default,web_embedded; debug=${debug ? "enabled" : "disabled"}; mode=${once ? "once" : "continuous"}`,
    );
    const dependencies = createMaterializationExecutorDependencies({
      ytDlpPath,
      ytDlpCookiesPath,
      onEvent(event) {
        if (!shouldLogMaterializationEvent(event, debug)) return;
        const message = `[video-materialization-worker] ${formatMaterializationLog(event, debug)}`;
        if (event.type === "segment_failed" || event.type === "job_failed") console.error(message);
        else console.info(message);
      },
    });
    await recoverInterruptedMaterializationJobs();

    do {
      try {
        const processed = await runMaterializationWorkerOnce({ dependencies });
        if (once) return;
        if (!processed) await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
      } catch (error) {
        const code = error && typeof error === "object" && "code" in error
          ? String(error.code)
          : error instanceof Error ? error.message : "materialization_failed";
        console.error(`[video-materialization-worker] worker_iteration_failed code=${code}`);
        if (once) throw error;
      }
    } while (true);
  } finally {
    process.removeListener("SIGINT", stop);
    process.removeListener("SIGTERM", stop);
    releaseWorkerLock();
  }
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : "worker_failed";
  console.error(`[video-materialization-worker] stopped: ${message}`);
  process.exitCode = 1;
});
