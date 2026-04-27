export type BrowserExtractLink = {
  href: string;
  text: string;
};

export type RawExtractedPage = {
  requestedUrl?: string;
  finalUrl?: string;
  title?: string;
  description?: string;
  textChunks: string[];
  links: Array<{
    href?: string | null;
    text?: string | null;
  }>;
};

export type BrowserExtractResult = {
  requestedUrl: string;
  finalUrl: string;
  title: string;
  summary: string;
  content: string;
  links: BrowserExtractLink[];
};

export type LightpandaRuntimeConfig = {
  browserWSEndpoint?: string;
  binaryPath?: string;
  repoPath?: string;
};
