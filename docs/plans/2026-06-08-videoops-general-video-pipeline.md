# VideoOps General Video Pipeline Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Build a general VideoOps pipeline that accepts platform URLs or local uploads, classifies video content, and generates AI-assisted, compliance-aware edit plans.

**Architecture:** Add a new `src/video/*` domain while keeping existing `/api/youtube/*` compatibility. Reuse current YouTube/local highlight, ffmpeg signal, profile, timeline, and compose capabilities as adapters under a new `VideoAsset -> VideoAnalysisBundle -> ContentProfile -> VideoEditPlan` flow.

**Tech Stack:** Next.js App Router, TypeScript, Vitest, React Testing Library, Node `fetch`, existing ffmpeg adapters, existing OpenAI provider layer.

---

## Success Criteria

- URL ingest identifies YouTube, Bilibili, TikTok, Douyin, Xiaohongshu, local, and unknown sources.
- Restricted platforms return `needsUpload` instead of attempting login bypass, protected download, or watermark removal.
- Local uploads create `VideoAsset` records and keep using ffmpeg media analysis.
- Existing game profiles are reusable through a generic content profile layer.
- Short drama, seeding/commerce, knowledge, local life, tutorial, product review, interview, and vlog content profiles exist.
- `VideoEditPlan` contains clips, hook, storyline, captions, CTA, platform variants, objective, and risk notes.
- Tests prove local videos do not flow through YouTube ingest.
- `corepack pnpm exec tsc --noEmit` passes.

## Task 1: Video Domain Types

**Files:**
- Create: `src/video/types.ts`
- Test: `test/video/types.test.ts`

**Step 1: Write the failing test**

Create `test/video/types.test.ts`:

```ts
import { describe, expect, test } from "vitest";
import type {
  VideoAsset,
  VideoAnalysisBundle,
  VideoEditPlan,
  VideoSource
} from "../../src/video/types";

describe("video domain types", () => {
  test("supports first-wave video sources", () => {
    const sources: VideoSource[] = [
      "youtube",
      "bilibili",
      "tiktok",
      "douyin",
      "xiaohongshu",
      "local",
      "unknown"
    ];

    expect(sources).toContain("xiaohongshu");
  });

  test("models an upload asset and edit plan", () => {
    const asset: VideoAsset = {
      id: "video_asset_1",
      source: "local",
      inputType: "upload",
      ingestStatus: "ready",
      needsUpload: false,
      title: "demo",
      durationMs: 60_000,
      storagePath: "/tmp/demo.mp4",
      createdAt: "2026-06-08T00:00:00.000Z",
      updatedAt: "2026-06-08T00:00:00.000Z"
    };

    const bundle: VideoAnalysisBundle = {
      assetId: asset.id,
      metadata: { title: "demo", durationMs: 60_000 },
      signals: [],
      classification: {
        contentType: "game",
        confidence: 0.8,
        objective: "growth",
        reasons: ["game HUD and action signals"]
      },
      riskSignals: [],
      createdAt: asset.createdAt
    };

    const plan: VideoEditPlan = {
      id: "edit_plan_1",
      assetId: asset.id,
      objective: "growth",
      targetPlatform: "douyin",
      contentType: "game",
      selectedProfileId: "genre.fps.default",
      clips: [
        {
          id: "clip_1",
          sourceAssetId: asset.id,
          startMs: 5_000,
          endMs: 20_000,
          title: "Opening clutch",
          reason: "high action density",
          role: "hook",
          enabled: true
        }
      ],
      hook: "开局 3 秒看懂这波反打",
      storyline: ["hook", "proof", "payoff"],
      captionPlan: ["突出反打节点"],
      ctaPlan: ["关注看完整复盘"],
      riskNotes: [],
      platformVariants: [],
      createdAt: asset.createdAt
    };

    expect(bundle.assetId).toBe(asset.id);
    expect(plan.clips[0]?.role).toBe("hook");
  });
});
```

**Step 2: Run test to verify it fails**

Run:

```bash
corepack pnpm exec vitest run test/video/types.test.ts
```

Expected: FAIL because `src/video/types.ts` does not exist.

**Step 3: Write minimal implementation**

Create `src/video/types.ts` with exported types:

```ts
import type { HighlightSignal } from "../youtube/highlights/signals/types";

export type VideoSource =
  | "youtube"
  | "bilibili"
  | "tiktok"
  | "douyin"
  | "xiaohongshu"
  | "local"
  | "unknown";

export type VideoInputType = "url" | "upload";
export type VideoIngestStatus = "pending" | "ready" | "needs_upload" | "failed";
export type VideoContentType =
  | "game"
  | "short_drama"
  | "knowledge"
  | "seeding"
  | "local_life"
  | "tutorial"
  | "product_review"
  | "interview"
  | "vlog"
  | "unknown";
export type VideoObjective = "growth" | "conversion" | "seeding" | "education" | "entertainment" | "brand";

export type VideoAsset = {
  id: string;
  source: VideoSource;
  inputType: VideoInputType;
  ingestStatus: VideoIngestStatus;
  needsUpload: boolean;
  originalUrl?: string;
  storagePath?: string;
  platformVideoId?: string;
  title?: string;
  description?: string;
  author?: string;
  durationMs?: number;
  thumbnailUrl?: string;
  platformMetadata?: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
  lastError?: string;
};

export type VideoClassification = {
  contentType: VideoContentType;
  confidence: number;
  objective?: VideoObjective;
  reasons: string[];
  selectedProfileId?: string;
};

export type VideoAnalysisBundle = {
  assetId: string;
  metadata: {
    title?: string;
    description?: string;
    durationMs?: number;
    source?: VideoSource;
  };
  transcriptText?: string;
  ocrText?: string[];
  visualSummary?: string;
  signals: HighlightSignal[];
  classification: VideoClassification;
  riskSignals: string[];
  createdAt: string;
};

export type VideoEditClipRole = "hook" | "proof" | "turning_point" | "payoff" | "cta" | "context";

export type VideoEditClip = {
  id: string;
  sourceAssetId: string;
  startMs: number;
  endMs: number;
  title: string;
  reason: string;
  role: VideoEditClipRole;
  enabled: boolean;
};

export type VideoPlatformVariant = {
  targetPlatform: VideoSource;
  aspectRatio: "16:9" | "9:16" | "1:1";
  title?: string;
  captions?: string[];
  cta?: string;
};

export type VideoEditPlan = {
  id: string;
  assetId: string;
  objective: VideoObjective;
  targetPlatform: VideoSource;
  contentType: VideoContentType;
  selectedProfileId?: string;
  clips: VideoEditClip[];
  hook: string;
  storyline: string[];
  captionPlan: string[];
  ctaPlan: string[];
  riskNotes: string[];
  platformVariants: VideoPlatformVariant[];
  createdAt: string;
};
```

**Step 4: Run test to verify it passes**

Run:

```bash
corepack pnpm exec vitest run test/video/types.test.ts
```

Expected: PASS.

**Step 5: Commit**

Commit only these files if the worktree is clean enough to isolate:

```bash
git add src/video/types.ts test/video/types.test.ts
git commit -m "feat: add video domain types"
```

If unrelated dirty files are present, skip commit and record the reason in progress notes.

## Task 2: Platform URL Classifier

**Files:**
- Create: `src/video/platform-classifier.ts`
- Test: `test/video/platform-classifier.test.ts`

**Step 1: Write the failing test**

Create `test/video/platform-classifier.test.ts`:

```ts
import { describe, expect, test } from "vitest";
import { classifyVideoUrl } from "../../src/video/platform-classifier";

describe("classifyVideoUrl", () => {
  test.each([
    ["https://www.youtube.com/watch?v=dQw4w9WgXcQ", "youtube"],
    ["https://youtu.be/dQw4w9WgXcQ", "youtube"],
    ["https://www.bilibili.com/video/BV1xx411c7mD", "bilibili"],
    ["https://b23.tv/abcdef", "bilibili"],
    ["https://www.tiktok.com/@creator/video/1234567890", "tiktok"],
    ["https://v.douyin.com/abc123/", "douyin"],
    ["https://www.xiaohongshu.com/explore/65abc", "xiaohongshu"],
    ["https://xhslink.com/a/abc", "xiaohongshu"]
  ])("detects %s", (url, expected) => {
    expect(classifyVideoUrl(url).source).toBe(expected);
  });

  test("returns unknown for unsupported urls", () => {
    expect(classifyVideoUrl("https://example.com/video/1")).toEqual({
      source: "unknown",
      normalizedUrl: "https://example.com/video/1"
    });
  });

  test("handles invalid urls", () => {
    expect(classifyVideoUrl("not a url").source).toBe("unknown");
  });
});
```

**Step 2: Run test to verify it fails**

Run:

```bash
corepack pnpm exec vitest run test/video/platform-classifier.test.ts
```

Expected: FAIL because classifier does not exist.

**Step 3: Write minimal implementation**

Create `src/video/platform-classifier.ts`:

```ts
import type { VideoSource } from "./types";

export type ClassifiedVideoUrl = {
  source: VideoSource;
  normalizedUrl: string;
  platformVideoId?: string;
};

export function classifyVideoUrl(input: string): ClassifiedVideoUrl {
  const normalizedUrl = input.trim();

  try {
    const url = new URL(normalizedUrl);
    const host = url.hostname.replace(/^www\./, "").toLowerCase();

    if (host === "youtube.com" || host === "youtu.be" || host.endsWith(".youtube.com")) {
      return {
        source: "youtube",
        normalizedUrl,
        platformVideoId: host === "youtu.be" ? url.pathname.slice(1) : url.searchParams.get("v") ?? undefined
      };
    }

    if (host === "bilibili.com" || host.endsWith(".bilibili.com") || host === "b23.tv") {
      return { source: "bilibili", normalizedUrl };
    }

    if (host === "tiktok.com" || host.endsWith(".tiktok.com")) {
      return { source: "tiktok", normalizedUrl };
    }

    if (host === "douyin.com" || host.endsWith(".douyin.com")) {
      return { source: "douyin", normalizedUrl };
    }

    if (
      host === "xiaohongshu.com" ||
      host.endsWith(".xiaohongshu.com") ||
      host === "xhslink.com" ||
      host.endsWith(".xhslink.com")
    ) {
      return { source: "xiaohongshu", normalizedUrl };
    }

    return { source: "unknown", normalizedUrl };
  } catch {
    return { source: "unknown", normalizedUrl };
  }
}
```

**Step 4: Run test to verify it passes**

Run:

```bash
corepack pnpm exec vitest run test/video/platform-classifier.test.ts
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/video/platform-classifier.ts test/video/platform-classifier.test.ts
git commit -m "feat: classify video platform urls"
```

## Task 3: In-Memory Video Asset Store

**Files:**
- Create: `src/video/asset-store.ts`
- Test: `test/video/asset-store.test.ts`

**Step 1: Write the failing test**

Create `test/video/asset-store.test.ts`:

```ts
import { beforeEach, describe, expect, test } from "vitest";
import {
  __resetVideoAssetStoreForTests,
  createVideoAsset,
  getVideoAsset
} from "../../src/video/asset-store";

beforeEach(() => __resetVideoAssetStoreForTests());

describe("video asset store", () => {
  test("creates a url asset", () => {
    const asset = createVideoAsset({
      source: "youtube",
      inputType: "url",
      originalUrl: "https://youtu.be/demo",
      title: "Demo",
      ingestStatus: "ready",
      needsUpload: false
    });

    expect(asset.id).toMatch(/^video_asset_/);
    expect(getVideoAsset(asset.id)?.originalUrl).toBe("https://youtu.be/demo");
  });

  test("creates a needs-upload asset for restricted platforms", () => {
    const asset = createVideoAsset({
      source: "douyin",
      inputType: "url",
      originalUrl: "https://v.douyin.com/demo",
      ingestStatus: "needs_upload",
      needsUpload: true,
      lastError: "Restricted platform content requires upload"
    });

    expect(asset.needsUpload).toBe(true);
    expect(asset.lastError).toContain("requires upload");
  });
});
```

**Step 2: Run test to verify it fails**

Run:

```bash
corepack pnpm exec vitest run test/video/asset-store.test.ts
```

Expected: FAIL because store does not exist.

**Step 3: Write minimal implementation**

Create `src/video/asset-store.ts`:

```ts
import type { VideoAsset } from "./types";

const assets = new Map<string, VideoAsset>();

function nowIso() {
  return new Date().toISOString();
}

function makeId() {
  return `video_asset_${Math.random().toString(36).slice(2, 10)}`;
}

export function createVideoAsset(input: Omit<VideoAsset, "id" | "createdAt" | "updatedAt">) {
  const timestamp = nowIso();
  const asset: VideoAsset = {
    id: makeId(),
    ...input,
    createdAt: timestamp,
    updatedAt: timestamp
  };
  assets.set(asset.id, asset);
  return asset;
}

export function getVideoAsset(id: string) {
  return assets.get(id) ?? null;
}

export function updateVideoAsset(id: string, update: Partial<Omit<VideoAsset, "id" | "createdAt">>) {
  const existing = assets.get(id);
  if (!existing) return null;
  const updated = { ...existing, ...update, updatedAt: nowIso() };
  assets.set(id, updated);
  return updated;
}

export function __resetVideoAssetStoreForTests() {
  assets.clear();
}
```

**Step 4: Run test to verify it passes**

Run:

```bash
corepack pnpm exec vitest run test/video/asset-store.test.ts
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/video/asset-store.ts test/video/asset-store.test.ts
git commit -m "feat: add video asset store"
```

## Task 4: URL Ingest Service

**Files:**
- Create: `src/video/ingest.ts`
- Test: `test/video/ingest.test.ts`

**Step 1: Write the failing test**

Create `test/video/ingest.test.ts`:

```ts
import { beforeEach, describe, expect, test } from "vitest";
import { __resetVideoAssetStoreForTests } from "../../src/video/asset-store";
import { ingestVideoUrl } from "../../src/video/ingest";

beforeEach(() => __resetVideoAssetStoreForTests());

describe("ingestVideoUrl", () => {
  test("creates a ready youtube url asset", async () => {
    const asset = await ingestVideoUrl("https://www.youtube.com/watch?v=abc123");

    expect(asset.source).toBe("youtube");
    expect(asset.inputType).toBe("url");
    expect(asset.ingestStatus).toBe("ready");
    expect(asset.needsUpload).toBe(false);
    expect(asset.platformVideoId).toBe("abc123");
  });

  test("marks restricted short video platforms as needsUpload", async () => {
    const asset = await ingestVideoUrl("https://v.douyin.com/abc123/");

    expect(asset.source).toBe("douyin");
    expect(asset.ingestStatus).toBe("needs_upload");
    expect(asset.needsUpload).toBe(true);
    expect(asset.lastError).toContain("Upload the source video");
  });

  test("marks unknown urls as failed", async () => {
    const asset = await ingestVideoUrl("https://example.com/video/1");

    expect(asset.source).toBe("unknown");
    expect(asset.ingestStatus).toBe("failed");
  });
});
```

**Step 2: Run test to verify it fails**

Run:

```bash
corepack pnpm exec vitest run test/video/ingest.test.ts
```

Expected: FAIL because ingest service does not exist.

**Step 3: Write minimal implementation**

Create `src/video/ingest.ts`:

```ts
import { createVideoAsset } from "./asset-store";
import { classifyVideoUrl } from "./platform-classifier";

const NEEDS_UPLOAD_SOURCES = new Set(["tiktok", "douyin", "xiaohongshu"]);

export async function ingestVideoUrl(url: string) {
  const classified = classifyVideoUrl(url);

  if (classified.source === "unknown") {
    return createVideoAsset({
      source: "unknown",
      inputType: "url",
      originalUrl: classified.normalizedUrl,
      ingestStatus: "failed",
      needsUpload: false,
      lastError: "Unsupported or invalid video URL"
    });
  }

  if (NEEDS_UPLOAD_SOURCES.has(classified.source)) {
    return createVideoAsset({
      source: classified.source,
      inputType: "url",
      originalUrl: classified.normalizedUrl,
      platformVideoId: classified.platformVideoId,
      ingestStatus: "needs_upload",
      needsUpload: true,
      lastError: "Upload the source video to continue analysis for this platform."
    });
  }

  return createVideoAsset({
    source: classified.source,
    inputType: "url",
    originalUrl: classified.normalizedUrl,
    platformVideoId: classified.platformVideoId,
    ingestStatus: "ready",
    needsUpload: false
  });
}
```

**Step 4: Run test to verify it passes**

Run:

```bash
corepack pnpm exec vitest run test/video/ingest.test.ts
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/video/ingest.ts test/video/ingest.test.ts
git commit -m "feat: add video url ingest service"
```

## Task 5: Video Ingest API Route

**Files:**
- Create: `app/api/video/ingest/route.ts`
- Test: `test/app/video-ingest-route.test.ts`

**Step 1: Write the failing test**

Create `test/app/video-ingest-route.test.ts`:

```ts
import { beforeEach, describe, expect, test } from "vitest";
import { __resetVideoAssetStoreForTests } from "../../src/video/asset-store";

beforeEach(() => __resetVideoAssetStoreForTests());

describe("POST /api/video/ingest", () => {
  test("ingests a supported url", async () => {
    const { POST } = await import("../../app/api/video/ingest/route");
    const response = await POST(new Request("http://localhost/api/video/ingest", {
      method: "POST",
      body: JSON.stringify({ url: "https://www.youtube.com/watch?v=abc123" })
    }));

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.asset.source).toBe("youtube");
  });

  test("rejects missing url", async () => {
    const { POST } = await import("../../app/api/video/ingest/route");
    const response = await POST(new Request("http://localhost/api/video/ingest", {
      method: "POST",
      body: JSON.stringify({})
    }));

    expect(response.status).toBe(400);
  });
});
```

**Step 2: Run test to verify it fails**

Run:

```bash
corepack pnpm exec vitest run test/app/video-ingest-route.test.ts
```

Expected: FAIL because route does not exist.

**Step 3: Write minimal implementation**

Create `app/api/video/ingest/route.ts`:

```ts
import { NextResponse } from "next/server";
import { ingestVideoUrl } from "../../../../src/video/ingest";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { url?: string } | null;
  const url = body?.url?.trim();

  if (!url) {
    return NextResponse.json({ error: "Missing url" }, { status: 400 });
  }

  const asset = await ingestVideoUrl(url);
  return NextResponse.json({ asset });
}
```

**Step 4: Run test to verify it passes**

Run:

```bash
corepack pnpm exec vitest run test/app/video-ingest-route.test.ts
```

Expected: PASS.

**Step 5: Commit**

```bash
git add app/api/video/ingest/route.ts test/app/video-ingest-route.test.ts
git commit -m "feat: add video ingest api"
```

## Task 6: Content Profiles

**Files:**
- Create: `src/video/content-profiles.ts`
- Test: `test/video/content-profiles.test.ts`

**Step 1: Write the failing test**

Create `test/video/content-profiles.test.ts`:

```ts
import { describe, expect, test } from "vitest";
import { DEFAULT_CONTENT_PROFILES, resolveContentProfile } from "../../src/video/content-profiles";

describe("content profiles", () => {
  test("contains first-wave operating profiles", () => {
    expect(DEFAULT_CONTENT_PROFILES.map((profile) => profile.contentType)).toEqual(
      expect.arrayContaining(["game", "short_drama", "seeding", "knowledge", "local_life", "tutorial"])
    );
  });

  test("resolves profile by content type", () => {
    expect(resolveContentProfile("short_drama")?.id).toBe("content.short_drama.default");
  });

  test("game profile points to existing game profile family", () => {
    expect(resolveContentProfile("game")?.baseProfileIds).toContain("genre.fps.default");
  });
});
```

**Step 2: Run test to verify it fails**

Run:

```bash
corepack pnpm exec vitest run test/video/content-profiles.test.ts
```

Expected: FAIL because profiles do not exist.

**Step 3: Write minimal implementation**

Create `src/video/content-profiles.ts`:

```ts
import type { VideoContentType } from "./types";

export type ContentProfile = {
  id: string;
  contentType: VideoContentType;
  name: string;
  baseProfileIds: string[];
  clipRoles: string[];
  operatingStructure: string[];
  riskChecks: string[];
};

export const DEFAULT_CONTENT_PROFILES: ContentProfile[] = [
  {
    id: "content.game.default",
    contentType: "game",
    name: "游戏内容",
    baseProfileIds: ["genre.fps.default", "genre.moba.default", "genre.rpg.default"],
    clipRoles: ["hook", "skill", "turning_point", "payoff"],
    operatingStructure: ["peak action first", "context", "payoff", "follow for more"],
    riskChecks: ["copyrighted music", "toxic language"]
  },
  {
    id: "content.short_drama.default",
    contentType: "short_drama",
    name: "短剧/剧情",
    baseProfileIds: [],
    clipRoles: ["hook", "conflict", "reversal", "payoff"],
    operatingStructure: ["conflict", "misdirection", "reveal", "cliffhanger"],
    riskChecks: ["misleading claims", "sensitive themes"]
  },
  {
    id: "content.seeding.default",
    contentType: "seeding",
    name: "种草/带货",
    baseProfileIds: [],
    clipRoles: ["hook", "pain", "proof", "cta"],
    operatingStructure: ["pain point", "benefit", "proof", "compliant CTA"],
    riskChecks: ["false efficacy", "medical claims", "fake discount"]
  },
  {
    id: "content.knowledge.default",
    contentType: "knowledge",
    name: "知识科普",
    baseProfileIds: [],
    clipRoles: ["hook", "answer", "example", "summary"],
    operatingStructure: ["question", "answer", "example", "takeaway"],
    riskChecks: ["unsupported claims"]
  },
  {
    id: "content.local_life.default",
    contentType: "local_life",
    name: "探店/本地生活",
    baseProfileIds: [],
    clipRoles: ["hook", "environment", "experience", "recommendation"],
    operatingStructure: ["hook", "environment", "highlight", "avoidance tip", "recommendation"],
    riskChecks: ["undisclosed sponsorship", "absolute claims"]
  },
  {
    id: "content.tutorial.default",
    contentType: "tutorial",
    name: "教程",
    baseProfileIds: [],
    clipRoles: ["goal", "step", "result", "mistake"],
    operatingStructure: ["goal", "steps", "result", "common mistake"],
    riskChecks: ["unsafe instruction"]
  },
  {
    id: "content.product_review.default",
    contentType: "product_review",
    name: "产品评测",
    baseProfileIds: [],
    clipRoles: ["verdict", "test", "comparison", "fit"],
    operatingStructure: ["verdict first", "test", "pros and cons", "who it fits"],
    riskChecks: ["fake comparison", "undisclosed sponsorship"]
  },
  {
    id: "content.interview.default",
    contentType: "interview",
    name: "访谈",
    baseProfileIds: [],
    clipRoles: ["hook", "insight", "quote", "takeaway"],
    operatingStructure: ["strong quote", "context", "insight", "takeaway"],
    riskChecks: ["out of context quote"]
  },
  {
    id: "content.vlog.default",
    contentType: "vlog",
    name: "Vlog",
    baseProfileIds: [],
    clipRoles: ["hook", "moment", "emotion", "payoff"],
    operatingStructure: ["hook", "moment", "emotion", "payoff"],
    riskChecks: ["privacy exposure"]
  }
];

export function resolveContentProfile(contentType: VideoContentType) {
  return DEFAULT_CONTENT_PROFILES.find((profile) => profile.contentType === contentType) ?? null;
}
```

**Step 4: Run test to verify it passes**

Run:

```bash
corepack pnpm exec vitest run test/video/content-profiles.test.ts
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/video/content-profiles.ts test/video/content-profiles.test.ts
git commit -m "feat: add video content profiles"
```

## Task 7: Deterministic Content Classifier

**Files:**
- Create: `src/video/classifier.ts`
- Test: `test/video/classifier.test.ts`

**Step 1: Write the failing test**

Create `test/video/classifier.test.ts`:

```ts
import { describe, expect, test } from "vitest";
import { classifyVideoContent } from "../../src/video/classifier";

describe("classifyVideoContent", () => {
  test("classifies games from title and OCR", () => {
    const result = classifyVideoContent({
      title: "Valorant clutch montage",
      ocrText: ["headshot", "victory"]
    });

    expect(result.contentType).toBe("game");
    expect(result.selectedProfileId).toBe("content.game.default");
  });

  test("classifies seeding content from transcript", () => {
    const result = classifyVideoContent({
      transcriptText: "这个产品解决了通勤痛点，实测续航很好，适合新手入门。"
    });

    expect(result.contentType).toBe("seeding");
  });

  test("classifies short drama from reversal cues", () => {
    const result = classifyVideoContent({
      transcriptText: "她没想到真相竟然是这样，下一秒反转来了。"
    });

    expect(result.contentType).toBe("short_drama");
  });
});
```

**Step 2: Run test to verify it fails**

Run:

```bash
corepack pnpm exec vitest run test/video/classifier.test.ts
```

Expected: FAIL because classifier does not exist.

**Step 3: Write minimal implementation**

Create `src/video/classifier.ts`:

```ts
import { resolveContentProfile } from "./content-profiles";
import type { VideoClassification, VideoContentType } from "./types";

type ClassifierInput = {
  title?: string;
  description?: string;
  transcriptText?: string;
  ocrText?: string[];
};

const KEYWORDS: Array<{ contentType: VideoContentType; terms: string[] }> = [
  { contentType: "game", terms: ["valorant", "headshot", "victory", "boss", "团战", "击杀"] },
  { contentType: "short_drama", terms: ["反转", "真相", "误会", "打脸", "下一秒"] },
  { contentType: "seeding", terms: ["产品", "种草", "痛点", "实测", "适合", "购买"] },
  { contentType: "knowledge", terms: ["为什么", "原理", "科普", "结论", "误区"] },
  { contentType: "local_life", terms: ["探店", "人均", "避坑", "环境", "推荐"] },
  { contentType: "tutorial", terms: ["教程", "步骤", "怎么做", "操作", "新手"] },
  { contentType: "product_review", terms: ["评测", "优缺点", "对比", "测试"] },
  { contentType: "interview", terms: ["访谈", "采访", "嘉宾", "观点"] },
  { contentType: "vlog", terms: ["vlog", "日常", "记录", "旅行"] }
];

export function classifyVideoContent(input: ClassifierInput): VideoClassification {
  const haystack = [
    input.title,
    input.description,
    input.transcriptText,
    ...(input.ocrText ?? [])
  ].filter(Boolean).join("\n").toLowerCase();

  let best: { contentType: VideoContentType; score: number; terms: string[] } = {
    contentType: "unknown",
    score: 0,
    terms: []
  };

  for (const entry of KEYWORDS) {
    const matched = entry.terms.filter((term) => haystack.includes(term.toLowerCase()));
    if (matched.length > best.score) {
      best = { contentType: entry.contentType, score: matched.length, terms: matched };
    }
  }

  const profile = resolveContentProfile(best.contentType);
  return {
    contentType: best.contentType,
    confidence: best.score > 0 ? Math.min(0.95, 0.45 + best.score * 0.15) : 0.1,
    selectedProfileId: profile?.id,
    reasons: best.terms.map((term) => `matched keyword: ${term}`)
  };
}
```

**Step 4: Run test to verify it passes**

Run:

```bash
corepack pnpm exec vitest run test/video/classifier.test.ts
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/video/classifier.ts test/video/classifier.test.ts
git commit -m "feat: classify video content"
```

## Task 8: Video Analysis Bundle Service

**Files:**
- Create: `src/video/analyze.ts`
- Test: `test/video/analyze.test.ts`

**Step 1: Write the failing test**

Create `test/video/analyze.test.ts`:

```ts
import { beforeEach, describe, expect, test } from "vitest";
import { __resetVideoAssetStoreForTests, createVideoAsset } from "../../src/video/asset-store";
import { analyzeVideoAsset } from "../../src/video/analyze";

beforeEach(() => __resetVideoAssetStoreForTests());

describe("analyzeVideoAsset", () => {
  test("classifies an existing local asset", async () => {
    const asset = createVideoAsset({
      source: "local",
      inputType: "upload",
      ingestStatus: "ready",
      needsUpload: false,
      title: "Valorant clutch montage",
      durationMs: 60_000,
      storagePath: "/tmp/demo.mp4"
    });

    const bundle = await analyzeVideoAsset(asset.id, {
      ocrText: ["headshot", "victory"]
    });

    expect(bundle.assetId).toBe(asset.id);
    expect(bundle.classification.contentType).toBe("game");
  });

  test("throws for unknown asset", async () => {
    await expect(analyzeVideoAsset("missing")).rejects.toThrow("Missing video asset");
  });
});
```

**Step 2: Run test to verify it fails**

Run:

```bash
corepack pnpm exec vitest run test/video/analyze.test.ts
```

Expected: FAIL because service does not exist.

**Step 3: Write minimal implementation**

Create `src/video/analyze.ts`:

```ts
import { getVideoAsset } from "./asset-store";
import { classifyVideoContent } from "./classifier";
import type { VideoAnalysisBundle } from "./types";

type AnalyzeOptions = {
  transcriptText?: string;
  ocrText?: string[];
  visualSummary?: string;
};

export async function analyzeVideoAsset(assetId: string, options: AnalyzeOptions = {}): Promise<VideoAnalysisBundle> {
  const asset = getVideoAsset(assetId);
  if (!asset) {
    throw new Error("Missing video asset");
  }

  const classification = classifyVideoContent({
    title: asset.title,
    description: asset.description,
    transcriptText: options.transcriptText,
    ocrText: options.ocrText
  });

  return {
    assetId,
    metadata: {
      title: asset.title,
      description: asset.description,
      durationMs: asset.durationMs,
      source: asset.source
    },
    transcriptText: options.transcriptText,
    ocrText: options.ocrText,
    visualSummary: options.visualSummary,
    signals: [],
    classification,
    riskSignals: [],
    createdAt: new Date().toISOString()
  };
}
```

**Step 4: Run test to verify it passes**

Run:

```bash
corepack pnpm exec vitest run test/video/analyze.test.ts
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/video/analyze.ts test/video/analyze.test.ts
git commit -m "feat: add video analysis bundle service"
```

## Task 9: Video Edit Plan Service

**Files:**
- Create: `src/video/edit-plan.ts`
- Test: `test/video/edit-plan.test.ts`

**Step 1: Write the failing test**

Create `test/video/edit-plan.test.ts`:

```ts
import { describe, expect, test } from "vitest";
import { buildVideoEditPlan } from "../../src/video/edit-plan";
import type { VideoAnalysisBundle } from "../../src/video/types";

function makeBundle(contentType: VideoAnalysisBundle["classification"]["contentType"]): VideoAnalysisBundle {
  return {
    assetId: "asset-1",
    metadata: { title: "Demo", durationMs: 60_000, source: "local" },
    signals: [],
    classification: {
      contentType,
      confidence: 0.8,
      objective: "growth",
      selectedProfileId: `content.${contentType}.default`,
      reasons: []
    },
    riskSignals: [],
    createdAt: "2026-06-08T00:00:00.000Z"
  };
}

describe("buildVideoEditPlan", () => {
  test("builds a game edit plan with hook and clips", () => {
    const plan = buildVideoEditPlan(makeBundle("game"), {
      objective: "growth",
      targetPlatform: "douyin"
    });

    expect(plan.contentType).toBe("game");
    expect(plan.clips.length).toBeGreaterThan(0);
    expect(plan.hook).toBeTruthy();
    expect(plan.platformVariants[0]?.aspectRatio).toBe("9:16");
  });

  test("includes risk notes for seeding plans", () => {
    const plan = buildVideoEditPlan(makeBundle("seeding"), {
      objective: "conversion",
      targetPlatform: "xiaohongshu"
    });

    expect(plan.riskNotes.join(" ")).toContain("功效");
  });
});
```

**Step 2: Run test to verify it fails**

Run:

```bash
corepack pnpm exec vitest run test/video/edit-plan.test.ts
```

Expected: FAIL because service does not exist.

**Step 3: Write minimal implementation**

Create `src/video/edit-plan.ts`:

```ts
import { resolveContentProfile } from "./content-profiles";
import type { VideoAnalysisBundle, VideoEditPlan, VideoObjective, VideoSource } from "./types";

type BuildEditPlanOptions = {
  objective: VideoObjective;
  targetPlatform: VideoSource;
  keywords?: string;
};

function makeId() {
  return `edit_plan_${Math.random().toString(36).slice(2, 10)}`;
}

function aspectForPlatform(platform: VideoSource) {
  return platform === "douyin" || platform === "tiktok" || platform === "xiaohongshu" ? "9:16" : "16:9";
}

export function buildVideoEditPlan(bundle: VideoAnalysisBundle, options: BuildEditPlanOptions): VideoEditPlan {
  const durationMs = bundle.metadata.durationMs ?? 60_000;
  const profile = resolveContentProfile(bundle.classification.contentType);
  const clipRoles = profile?.clipRoles.length ? profile.clipRoles : ["hook", "proof", "payoff"];
  const clipCount = Math.min(3, clipRoles.length);
  const segmentMs = Math.max(8_000, Math.floor(durationMs / (clipCount + 1)));

  const clips = Array.from({ length: clipCount }, (_, index) => {
    const startMs = Math.max(0, segmentMs * index);
    const endMs = Math.min(durationMs, startMs + Math.min(30_000, segmentMs));
    return {
      id: `clip_${index + 1}`,
      sourceAssetId: bundle.assetId,
      startMs,
      endMs,
      title: `${profile?.name ?? "视频"}片段 ${index + 1}`,
      reason: `Matches ${clipRoles[index] ?? "highlight"} role for ${bundle.classification.contentType}`,
      role: (clipRoles[index] === "hook" ? "hook" : index === clipCount - 1 ? "payoff" : "proof") as const,
      enabled: true
    };
  });

  const riskNotes = [...bundle.riskSignals];
  if (bundle.classification.contentType === "seeding") {
    riskNotes.push("避免虚假功效、医疗金融夸大、虚假折扣或绝对化承诺。");
  }

  return {
    id: makeId(),
    assetId: bundle.assetId,
    objective: options.objective,
    targetPlatform: options.targetPlatform,
    contentType: bundle.classification.contentType,
    selectedProfileId: bundle.classification.selectedProfileId,
    clips,
    hook: options.keywords ? `围绕 ${options.keywords} 先给结论` : "先用最高价值片段建立注意力",
    storyline: profile?.operatingStructure ?? ["hook", "proof", "payoff"],
    captionPlan: ["用短句突出关键结论，避免遮挡主体画面。"],
    ctaPlan: ["使用合规 CTA，引导关注、收藏或查看完整内容。"],
    riskNotes,
    platformVariants: [
      {
        targetPlatform: options.targetPlatform,
        aspectRatio: aspectForPlatform(options.targetPlatform)
      }
    ],
    createdAt: new Date().toISOString()
  };
}
```

**Step 4: Run test to verify it passes**

Run:

```bash
corepack pnpm exec vitest run test/video/edit-plan.test.ts
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/video/edit-plan.ts test/video/edit-plan.test.ts
git commit -m "feat: build video edit plans"
```

## Task 10: Analyze and Edit Plan API Routes

**Files:**
- Create: `app/api/video/analyze/route.ts`
- Create: `app/api/video/edit-plan/route.ts`
- Test: `test/app/video-analysis-routes.test.ts`

**Step 1: Write the failing test**

Create `test/app/video-analysis-routes.test.ts`:

```ts
import { beforeEach, describe, expect, test } from "vitest";
import { __resetVideoAssetStoreForTests, createVideoAsset } from "../../src/video/asset-store";

beforeEach(() => __resetVideoAssetStoreForTests());

describe("video analysis api routes", () => {
  test("analyzes an asset and builds an edit plan", async () => {
    const asset = createVideoAsset({
      source: "local",
      inputType: "upload",
      ingestStatus: "ready",
      needsUpload: false,
      title: "Valorant clutch montage",
      durationMs: 60_000,
      storagePath: "/tmp/demo.mp4"
    });

    const { POST: analyzePOST } = await import("../../app/api/video/analyze/route");
    const analyzeResponse = await analyzePOST(new Request("http://localhost/api/video/analyze", {
      method: "POST",
      body: JSON.stringify({ assetId: asset.id, ocrText: ["headshot"] })
    }));
    expect(analyzeResponse.status).toBe(200);
    const analyzed = await analyzeResponse.json();
    expect(analyzed.bundle.classification.contentType).toBe("game");

    const { POST: editPlanPOST } = await import("../../app/api/video/edit-plan/route");
    const planResponse = await editPlanPOST(new Request("http://localhost/api/video/edit-plan", {
      method: "POST",
      body: JSON.stringify({
        bundle: analyzed.bundle,
        objective: "growth",
        targetPlatform: "douyin"
      })
    }));
    expect(planResponse.status).toBe(200);
    const planBody = await planResponse.json();
    expect(planBody.plan.clips.length).toBeGreaterThan(0);
  });
});
```

**Step 2: Run test to verify it fails**

Run:

```bash
corepack pnpm exec vitest run test/app/video-analysis-routes.test.ts
```

Expected: FAIL because routes do not exist.

**Step 3: Write minimal implementation**

Create `app/api/video/analyze/route.ts`:

```ts
import { NextResponse } from "next/server";
import { analyzeVideoAsset } from "../../../../src/video/analyze";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as {
    assetId?: string;
    transcriptText?: string;
    ocrText?: string[];
    visualSummary?: string;
  } | null;

  if (!body?.assetId) {
    return NextResponse.json({ error: "Missing assetId" }, { status: 400 });
  }

  try {
    const bundle = await analyzeVideoAsset(body.assetId, body);
    return NextResponse.json({ bundle });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to analyze video" },
      { status: 500 }
    );
  }
}
```

Create `app/api/video/edit-plan/route.ts`:

```ts
import { NextResponse } from "next/server";
import { buildVideoEditPlan } from "../../../../src/video/edit-plan";
import type { VideoAnalysisBundle, VideoObjective, VideoSource } from "../../../../src/video/types";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as {
    bundle?: VideoAnalysisBundle;
    objective?: VideoObjective;
    targetPlatform?: VideoSource;
    keywords?: string;
  } | null;

  if (!body?.bundle || !body.objective || !body.targetPlatform) {
    return NextResponse.json({ error: "Missing bundle, objective, or targetPlatform" }, { status: 400 });
  }

  const plan = buildVideoEditPlan(body.bundle, {
    objective: body.objective,
    targetPlatform: body.targetPlatform,
    keywords: body.keywords
  });

  return NextResponse.json({ plan });
}
```

**Step 4: Run test to verify it passes**

Run:

```bash
corepack pnpm exec vitest run test/app/video-analysis-routes.test.ts
```

Expected: PASS.

**Step 5: Commit**

```bash
git add app/api/video/analyze/route.ts app/api/video/edit-plan/route.ts test/app/video-analysis-routes.test.ts
git commit -m "feat: add video analysis api routes"
```

## Task 11: Clip Entry UI Uses Video Ingest

**Files:**
- Modify: `src/ui/youtube/clip-input-panel.tsx`
- Test: `test/ui/clip-input-panel.test.tsx`

**Step 1: Write the failing test**

Extend `test/ui/clip-input-panel.test.tsx`:

```ts
test("url submit calls video ingest for non-youtube platforms", async () => {
  global.fetch = vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({
      asset: {
        id: "video_asset_1",
        source: "douyin",
        needsUpload: true,
        ingestStatus: "needs_upload"
      }
    })
  }) as typeof fetch;

  render(<ClipInputPanel />);

  fireEvent.change(screen.getByPlaceholderText(/youtube/i), {
    target: { value: "https://v.douyin.com/abc123/" }
  });
  fireEvent.click(screen.getByRole("button", { name: "分析" }));

  await waitFor(() => {
    expect(global.fetch).toHaveBeenCalledWith(
      "/api/video/ingest",
      expect.objectContaining({ method: "POST" })
    );
  });
  expect(screen.getByText(/上传原视频/)).toBeInTheDocument();
});
```

**Step 2: Run test to verify it fails**

Run:

```bash
corepack pnpm exec vitest run test/ui/clip-input-panel.test.tsx
```

Expected: FAIL because UI only extracts YouTube IDs.

**Step 3: Write minimal implementation**

Modify `src/ui/youtube/clip-input-panel.tsx`:

- Keep existing YouTube fast path if `extractYoutubeVideoId(url)` succeeds.
- If not a YouTube URL but it looks like a URL, call `POST /api/video/ingest`.
- If response `asset.needsUpload` is true, show a concise Chinese message: `该平台需要上传原视频后继续分析`.
- If response is ready, route to `/clip/${encodeURIComponent(asset.id)}` or a future `/video/${asset.id}` depending on current editor compatibility. For first pass, use `/clip/${encodeURIComponent(asset.id)}` only if editor can handle asset IDs; otherwise keep message-only behavior.

**Step 4: Run test to verify it passes**

Run:

```bash
corepack pnpm exec vitest run test/ui/clip-input-panel.test.tsx
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/ui/youtube/clip-input-panel.tsx test/ui/clip-input-panel.test.tsx
git commit -m "feat: use video ingest from clip entry"
```

## Task 12: Full Verification

**Files:**
- No new files.

**Step 1: Run targeted test suite**

Run:

```bash
corepack pnpm exec vitest run test/video test/app/video-ingest-route.test.ts test/app/video-analysis-routes.test.ts test/ui/clip-input-panel.test.tsx
```

Expected: PASS.

**Step 2: Run TypeScript check**

Run:

```bash
corepack pnpm exec tsc --noEmit
```

Expected: PASS.

**Step 3: Run full test suite**

Run:

```bash
corepack pnpm test
```

Expected: PASS or same pre-existing baseline failures only. If failures appear, record exact files and whether they are new.

**Step 4: Update graph**

Run:

```bash
graphify update .
```

Expected: graph completes and updates `graphify-out`.

**Step 5: Commit final verification artifacts if applicable**

Only commit if changes are isolated:

```bash
git add docs/plans/2026-06-08-videoops-general-video-pipeline.md graphify-out
git commit -m "docs: plan videoops general video pipeline"
```

If unrelated dirty files are present, skip commit and report why.

