"use client";

import React, { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { HighlightCompositionEditor } from "../../../../../src/ui/youtube/highlight-composition-editor";
import type { YoutubeHighlightTimelineRecord } from "../../../../../src/youtube/types";
import type { YoutubeCompositionPlan } from "../../../../../src/youtube/highlights/composer-types";

type PageState = "loading" | "ready" | "saved" | "error";

export default function HighlightsEditPage() {
  const params = useParams();
  const videoId = typeof params?.videoId === "string" ? params.videoId : "";

  const [timeline, setTimeline] = useState<YoutubeHighlightTimelineRecord | null>(null);
  const [state, setState] = useState<PageState>("loading");
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!videoId) return;
    fetch(`/api/youtube/highlights/timeline?videoId=${encodeURIComponent(videoId)}`)
      .then(async (res) => {
        if (res.ok) {
          setTimeline(await res.json());
        }
        setState("ready");
      })
      .catch(() => {
        setState("ready");
      });
  }, [videoId]);

  async function handleSave(plan: YoutubeCompositionPlan) {
    const res = await fetch("/api/youtube/highlights/compose", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(plan)
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new Error(body.error ?? "Compose save failed");
    }
    setState("saved");
    setMessage("Composition saved.");
  }

  if (state === "loading") {
    return <p>Loading timeline…</p>;
  }

  return (
    <main style={{ maxWidth: 900, margin: "40px auto", padding: "0 24px" }}>
      <h1>Edit Highlights Composition</h1>
      {message && <p style={{ color: "green" }}>{message}</p>}
      <HighlightCompositionEditor videoId={videoId} timeline={timeline} onSave={handleSave} />
    </main>
  );
}
