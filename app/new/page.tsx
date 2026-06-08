import React from "react";
import { UrlInputForm } from "../../src/ui/youtube/url-input-form";

export default function NewVideoPage() {
  return (
    <main style={{ maxWidth: 600, margin: "80px auto", padding: "0 24px" }}>
      <h1>Analyze a Video</h1>
      <p>Paste a YouTube URL to extract highlights and summary.</p>
      <UrlInputForm />
    </main>
  );
}
