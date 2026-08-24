import { execFile as nodeExecFile } from "node:child_process";
import { mkdir as nodeMkdir, rm as nodeRm, writeFile as nodeWriteFile } from "node:fs/promises";
import { dirname } from "node:path";
import { promisify } from "node:util";
import type { FfmpegRenderPlan } from "./render-ffmpeg";

type ExecFile = (file: string, args: string[], options?: { signal?: AbortSignal }) => Promise<{ stdout: string; stderr: string }>;

type ExecuteFfmpegRenderPlanDeps = {
  execFile?: ExecFile;
  mkdir?: typeof nodeMkdir;
  writeFile?: typeof nodeWriteFile;
  rm?: typeof nodeRm;
};

export type ExecuteFfmpegRenderPlanResult =
  | { status: "rendered"; outputPath: string }
  | { status: "unavailable"; reason: string };

const execFileAsync = promisify(nodeExecFile) as unknown as ExecFile;

function concatListContent(clipPaths: string[]) {
  return clipPaths
    .map((path) => `file '${path.replaceAll("'", "'\\''")}'`)
    .join("\n");
}

export async function executeFfmpegRenderPlan(
  plan: FfmpegRenderPlan,
  deps: ExecuteFfmpegRenderPlanDeps = {},
  signal?: AbortSignal,
  onProgress?: (progress: number) => void,
): Promise<ExecuteFfmpegRenderPlanResult> {
  if (!plan.available) {
    return { status: "unavailable", reason: plan.reason };
  }

  const mkdir = deps.mkdir ?? nodeMkdir;
  const writeFile = deps.writeFile ?? nodeWriteFile;
  const execFile = deps.execFile ?? execFileAsync;
  const rm = deps.rm ?? nodeRm;

  await mkdir(dirname(plan.concatListPath), { recursive: true });
  await writeFile(plan.concatListPath, concatListContent(plan.clipPaths), "utf8");
  for (const generatedFile of plan.generatedFiles ?? []) {
    await mkdir(dirname(generatedFile.path), { recursive: true });
    await writeFile(generatedFile.path, generatedFile.content, "utf8");
  }

  try {
    onProgress?.(0);
    for (const [index, command] of plan.commands.entries()) {
      if (signal) await execFile(command.file, command.args, { signal });
      else await execFile(command.file, command.args);
      onProgress?.((index + 1) / plan.commands.length);
    }
  } catch (error) {
    await Promise.allSettled([
      rm(plan.outputPath, { force: true }),
      ...plan.clipPaths.map((path) => rm(path, { force: true })),
    ]);
    throw error;
  }

  return { status: "rendered", outputPath: plan.outputPath };
}

export function __resetRenderRunnerWritesForTests() {
  // Intentionally empty. Tests inject write dependencies, this hook keeps test setup symmetric.
}
