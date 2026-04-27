export type SchedulerArgs = {
  once: boolean;
  baseUrl?: string;
  timeoutMs?: number;
};

export type SchedulerConfig = {
  once: boolean;
  baseUrl: string;
  timeoutMs: number;
};

export function parseArgs(argv: string[]): SchedulerArgs;
export function toSchedulerConfig(
  args: SchedulerArgs,
  env: Record<string, string | undefined>
): SchedulerConfig;
export function millisecondsUntilNextUtcRun(now?: Date): number;
