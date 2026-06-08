import { randomUUID } from "node:crypto";

import {
  refreshYoutubeAnalysis,
  type YoutubeAnalysisRefreshStage
} from "./api";

export type YoutubeAnalysisJobStatus = "pending" | "running" | "succeeded" | "failed";

export type YoutubeAnalysisJobRecord = {
  id: string;
  videoId: string;
  stage: YoutubeAnalysisRefreshStage;
  status: YoutubeAnalysisJobStatus;
  createdAt: string;
  updatedAt: string;
  startedAt?: string;
  completedAt?: string;
  error?: string;
};

const jobs = new Map<string, YoutubeAnalysisJobRecord>();

function updateJob(id: string, patch: Partial<YoutubeAnalysisJobRecord>) {
  const existing = jobs.get(id);
  if (!existing) {
    return null;
  }

  const updated = {
    ...existing,
    ...patch,
    updatedAt: new Date().toISOString()
  };
  jobs.set(id, updated);
  return updated;
}

async function runJob(id: string) {
  const job = updateJob(id, {
    status: "running",
    startedAt: new Date().toISOString()
  });
  if (!job) {
    return;
  }

  try {
    await refreshYoutubeAnalysis({
      videoId: job.videoId,
      stage: job.stage
    });
    updateJob(id, {
      status: "succeeded",
      completedAt: new Date().toISOString()
    });
  } catch (error) {
    updateJob(id, {
      status: "failed",
      completedAt: new Date().toISOString(),
      error: error instanceof Error ? error.message : "Unknown YouTube analysis job failure"
    });
  }
}

export function createYoutubeAnalysisJob(input: {
  videoId: string;
  stage: YoutubeAnalysisRefreshStage;
}) {
  const timestamp = new Date().toISOString();
  const job: YoutubeAnalysisJobRecord = {
    id: randomUUID(),
    videoId: input.videoId,
    stage: input.stage,
    status: "pending",
    createdAt: timestamp,
    updatedAt: timestamp
  };

  jobs.set(job.id, job);
  void runJob(job.id);
  return job;
}

export function getYoutubeAnalysisJob(id: string) {
  return jobs.get(id) ?? null;
}

export function __resetYoutubeAnalysisJobsForTests() {
  jobs.clear();
}
