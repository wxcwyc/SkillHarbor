"use client";

import Link from "next/link";
import React, { useRef, useState } from "react";
import { useRouter } from "next/navigation";

type UploadState = "idle" | "uploading" | "done" | "error";

type VideoIngestAsset = {
  id: string;
  source?: string;
  needsUpload?: boolean;
  ingestStatus?: string;
};

type IngestResult = {
  asset: VideoIngestAsset;
  message: string;
};

const PLATFORMS = ["YouTube", "B站", "TikTok", "抖音", "小红书", "本地上传"];

export function ClipInputPanel() {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [url, setUrl] = useState("");
  const [urlError, setUrlError] = useState<string | null>(null);
  const [isIngesting, setIsIngesting] = useState(false);
  const [ingestResult, setIngestResult] = useState<IngestResult | null>(null);

  const [uploadState, setUploadState] = useState<UploadState>("idle");
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  function buildJobUrl(jobId: string) {
    return `/clip/jobs/${encodeURIComponent(jobId)}`;
  }

  async function createOrReuseJob(assetId: string) {
    const response = await fetch("/api/video/jobs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ assetId }),
    });
    const body = (await response.json()) as { job?: { id?: string }; error?: string };

    if (!response.ok || !body.job?.id) {
      throw new Error(body.error ?? "无法创建工作台");
    }

    return body.job.id;
  }

  async function handleUrlSubmit() {
    setUrlError(null);
    setIngestResult(null);

    try {
      setIsIngesting(true);
      const response = await fetch("/api/video/ingest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url }),
      });
      const body = (await response.json()) as { asset?: VideoIngestAsset; error?: string };

      if (!response.ok) {
        throw new Error(body.error ?? "无法识别的视频链接，请检查后重试");
      }

      if (body.asset?.needsUpload) {
        setIngestResult({
          asset: body.asset,
          message: `已识别为 ${body.asset.source ?? "受限平台"}，该平台需要上传原视频后继续分析`,
        });
        setUrlError("该平台需要上传原视频后继续分析");
        return;
      }

      if (body.asset?.id) {
        const jobId = await createOrReuseJob(body.asset.id);
        router.push(buildJobUrl(jobId));
        return;
      }

      setUrlError("无法识别的视频链接，请检查后重试");
    } catch (error) {
      setUrlError(error instanceof Error ? error.message : "无法识别的视频链接，请检查后重试");
    } finally {
      setIsIngesting(false);
    }
  }

  function continueWithAsset(assetId: string) {
    void createOrReuseJob(assetId)
      .then((jobId) => {
        router.push(buildJobUrl(jobId));
      })
      .catch((error) => {
        setUrlError(error instanceof Error ? error.message : "无法创建工作台");
      });
  }

  async function handleFile(file: File) {
    if (!file.type.startsWith("video/")) {
      setUploadError("请上传视频文件（MP4、MKV、MOV 等）");
      return;
    }

    setUploadState("uploading");
    setUploadError(null);

    try {
      const form = new FormData();
      form.append("file", file);

      if (ingestResult?.asset.needsUpload) {
        form.append("pendingAssetId", ingestResult.asset.id);
      }

      const response = await fetch("/api/video/assets/upload", {
        method: "POST",
        body: form,
      });
      const body = await response.json();

      if (!response.ok) {
        throw new Error(body.error ?? "上传失败");
      }

      setUploadState("done");
      const jobId = await createOrReuseJob(body.assetId ?? body.videoId);
      router.push(buildJobUrl(jobId));
    } catch (error) {
      setUploadError(error instanceof Error ? error.message : "上传失败");
      setUploadState("error");
    }
  }

  function onFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (file) {
      void handleFile(file);
    }
  }

  function onDrop(event: React.DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setIsDragging(false);
    const file = event.dataTransfer.files[0];
    if (file) {
      void handleFile(file);
    }
  }

  function openFilePicker() {
    fileInputRef.current?.click();
  }

  return (
    <div style={s.root}>
      <div style={s.hero}>
        <div style={s.heroLabel}>VideoOps</div>
        <h1 style={s.heroTitle}>VideoOps 智能剪辑工作台</h1>
        <p style={s.heroSub}>粘贴平台链接或上传本地视频，先识别来源，再进入后续理解、画像和剪辑流程。</p>
        <div style={s.entryLinks}>
          <Link href="/clip/library" style={s.libraryLink}>查看素材库</Link>
          <Link href="/clip/library" style={s.libraryLink}>最近工作</Link>
        </div>
      </div>

      <div style={s.platformBand}>
        {PLATFORMS.map((platform) => (
          <span key={platform} style={s.platformChip}>{platform}</span>
        ))}
      </div>

      <div style={s.inputCard}>
        <section style={s.section}>
          <label style={s.sectionLabel}>视频链接</label>
          <div style={s.inputRow}>
            <input
              type="text"
              style={s.textInput}
              placeholder="粘贴 YouTube / B站 / TikTok / 抖音 / 小红书 视频链接"
              value={url}
              onChange={(event) => {
                setUrl(event.target.value);
                setUrlError(null);
                setIngestResult(null);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter" && url.trim()) {
                  void handleUrlSubmit();
                }
              }}
            />
            <button
              style={{
                ...s.primaryBtn,
                opacity: url.trim() ? 1 : 0.45,
                cursor: url.trim() ? "pointer" : "not-allowed",
              }}
              onClick={() => void handleUrlSubmit()}
              disabled={!url.trim() || isIngesting}
            >
              {isIngesting ? "识别中..." : "分析"}
            </button>
          </div>
          {urlError && <p style={s.errorText}>{urlError}</p>}
          {ingestResult && (
            <div style={s.resultPanel}>
              <div>
                <strong style={s.resultTitle}>{ingestResult.message}</strong>
                <p style={s.hint}>受限平台不会绕过登录或抓取保护内容；如需继续，请上传源视频完成同一素材。</p>
              </div>
              {!ingestResult.asset.needsUpload && (
                <button style={s.secondaryBtn} onClick={() => continueWithAsset(ingestResult.asset.id)}>
                  进入剪辑
                </button>
              )}
            </div>
          )}
          <p style={s.hint}>支持 YouTube、B站链接识别；抖音、TikTok、小红书等受限平台会提示上传原视频。</p>
        </section>

        <div style={s.divider}><span style={s.dividerText}>或上传本地视频</span></div>

        <section style={s.section}>
          <div
            style={{ ...s.dropZone, ...(isDragging ? s.dropZoneActive : {}) }}
            onDragOver={(event) => {
              event.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={onDrop}
            onClick={openFilePicker}
            role="button"
            tabIndex={0}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                openFilePicker();
              }
            }}
          >
            {uploadState === "uploading" ? (
              <span style={s.dropZoneText}>上传中…</span>
            ) : (
              <>
                <span style={s.dropZoneIcon}>⬆</span>
                <span style={s.dropZoneText}>拖拽视频到此处，或点击选择文件</span>
                <span style={s.dropZoneHint}>MP4 · MKV · MOV · AVI · WebM</span>
              </>
            )}
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept="video/*"
            style={{ display: "none" }}
            onChange={onFileChange}
          />
          {uploadError && <p style={s.errorText}>{uploadError}</p>}
        </section>
      </div>
    </div>
  );
}

const s: Record<string, React.CSSProperties> = {
  root: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    padding: "48px 24px 80px",
    minHeight: "100vh",
    gap: 32,
  },
  hero: {
    textAlign: "center",
    maxWidth: 600,
  },
  heroLabel: {
    display: "inline-block",
    fontSize: 11,
    fontWeight: 600,
    letterSpacing: "0.1em",
    textTransform: "uppercase",
    color: "var(--accent)",
    background: "rgba(191,90,54,0.1)",
    borderRadius: 999,
    padding: "4px 14px",
    marginBottom: 16,
  },
  heroTitle: {
    margin: "0 0 12px",
    fontSize: 36,
    fontWeight: 800,
    lineHeight: 1.15,
    color: "var(--ink)",
  },
  heroSub: {
    margin: 0,
    fontSize: 15,
    lineHeight: 1.6,
    color: "var(--muted)",
  },
  entryLinks: {
    display: "flex",
    justifyContent: "center",
    gap: 16,
    marginTop: 16,
  },
  libraryLink: {
    display: "inline-flex",
    color: "var(--accent)",
    fontSize: 14,
    fontWeight: 700,
    textDecoration: "none",
  },
  platformBand: {
    width: "100%",
    maxWidth: 840,
    display: "flex",
    flexWrap: "wrap",
    justifyContent: "center",
    gap: 8,
  },
  platformChip: {
    fontSize: 12,
    fontWeight: 600,
    color: "var(--ink)",
    background: "var(--surface-strong)",
    border: "1px solid var(--line)",
    borderRadius: 999,
    padding: "6px 12px",
  },
  inputCard: {
    width: "100%",
    maxWidth: 840,
    background: "var(--surface-strong)",
    borderRadius: 14,
    border: "1px solid var(--line)",
    padding: "32px 36px 36px",
    display: "flex",
    flexDirection: "column",
    gap: 0,
  },
  section: {
    display: "flex",
    flexDirection: "column",
    gap: 8,
  },
  sectionLabel: {
    fontSize: 13,
    fontWeight: 600,
    color: "var(--ink)",
  },
  inputRow: {
    display: "flex",
    gap: 8,
  },
  textInput: {
    flex: 1,
    height: 44,
    padding: "0 14px",
    fontSize: 14,
    border: "1.5px solid var(--line)",
    borderRadius: 8,
    background: "var(--surface)",
    color: "var(--ink)",
    outline: "none",
    fontFamily: "inherit",
  },
  primaryBtn: {
    height: 44,
    padding: "0 22px",
    fontSize: 14,
    fontWeight: 600,
    color: "#fff",
    border: "none",
    borderRadius: 8,
    fontFamily: "inherit",
    transition: "opacity 0.15s, background 0.2s",
    whiteSpace: "nowrap",
    background: "var(--accent)",
  },
  hint: {
    margin: 0,
    fontSize: 12,
    color: "var(--muted)",
  },
  errorText: {
    margin: 0,
    fontSize: 13,
    color: "#c0392b",
  },
  resultPanel: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 16,
    padding: 14,
    borderRadius: 10,
    border: "1px solid var(--line)",
    background: "var(--surface)",
  },
  resultTitle: {
    display: "block",
    marginBottom: 4,
    fontSize: 13,
    color: "var(--ink)",
  },
  secondaryBtn: {
    height: 36,
    padding: "0 14px",
    fontSize: 13,
    fontWeight: 600,
    color: "var(--ink)",
    border: "1px solid var(--line)",
    borderRadius: 8,
    background: "var(--surface-strong)",
    fontFamily: "inherit",
    whiteSpace: "nowrap",
    cursor: "pointer",
  },
  divider: {
    display: "flex",
    alignItems: "center",
    gap: 12,
    margin: "24px 0",
  },
  dividerText: {
    fontSize: 12,
    color: "var(--muted)",
    whiteSpace: "nowrap",
  },
  dropZone: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    padding: "32px 24px",
    border: "2px dashed var(--line)",
    borderRadius: 10,
    cursor: "pointer",
    transition: "border-color 0.15s, background 0.15s",
    background: "transparent",
  },
  dropZoneActive: {
    borderColor: "var(--signal)",
    background: "var(--signal-soft)",
  },
  dropZoneIcon: {
    fontSize: 24,
    color: "var(--muted)",
  },
  dropZoneText: {
    fontSize: 14,
    fontWeight: 500,
    color: "var(--ink)",
  },
  dropZoneHint: {
    fontSize: 12,
    color: "var(--muted)",
  },
};
