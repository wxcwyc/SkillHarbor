export type VideoJobContext = {
  jobId: string;
  entityLabel: string;
  backgroundText: string;
  trustedText: string;
  trustedUrls: string[];
  updatedAt: string;
};

export type VideoJobContextInput = Omit<VideoJobContext, "updatedAt">;
