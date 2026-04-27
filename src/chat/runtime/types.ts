export type ChatRuntimeRunStatus = "queued" | "running" | "completed" | "failed";

export type ChatRuntimeEventKind =
  | "start"
  | "end"
  | "error"
  | "tool_start"
  | "tool_end"
  | "assistant_delta"
  | "assistant_message";

export type ChatRuntimeEventPayload =
  | {
      type: "tool_call_started" | "tool_call_finished";
      tool: string;
    }
  | {
      type: "assistant_delta";
      text: string;
    }
  | {
      type: "assistant_message";
      text: string;
    }
  | {
      type: "lifecycle";
      phase: "run_started" | "run_completed" | "run_failed";
    }
  | {
      type: "error";
      text: string;
    };

export type ChatRuntimeEventRecord = {
  id: string;
  runId: string;
  kind: ChatRuntimeEventKind;
  createdAt: string;
  message?: string;
  payload?: ChatRuntimeEventPayload;
};

export type ChatRuntimeEventSummary = Pick<
  ChatRuntimeEventRecord,
  "kind" | "createdAt" | "message" | "payload"
>;

export type ChatRuntimeRunRecord = {
  id: string;
  sessionId: string;
  turnMode: "chat" | "action";
  action?: string;
  requiresConfirmation: boolean;
  status: ChatRuntimeRunStatus;
  createdAt: string;
  updatedAt: string;
  startedAt?: string;
  endedAt?: string;
  error?: string;
};

export type ChatRuntimeRunLifecycleSummary = {
  startedAt?: string;
  endedAt?: string;
  error?: string;
};

export type ChatRuntimeRunSummary = {
  runId: string;
  status: ChatRuntimeRunStatus;
  lifecycle: ChatRuntimeRunLifecycleSummary;
  result?: Record<string, unknown> | null;
  events: ChatRuntimeEventSummary[];
};
