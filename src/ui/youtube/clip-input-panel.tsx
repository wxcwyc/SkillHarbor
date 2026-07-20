"use client";

import Link from "next/link";
import React, { useEffect, useRef, useState } from "react";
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
  jobId?: string;
  message: string;
};

type LocalUploadResult = {
  error?: string;
  job?: { id?: string };
};

const PLATFORMS = ["YouTube", "B站", "TikTok", "抖音", "小红书", "本地上传"];

export function ClipInputPanel() {
  const router = useRouter();

  const [url, setUrl] = useState("");
  const [urlError, setUrlError] = useState<string | null>(null);
  const [isIngesting, setIsIngesting] = useState(false);
  const [ingestResult, setIngestResult] = useState<IngestResult | null>(null);

  const [uploadState, setUploadState] = useState<UploadState>("idle");
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadedBytes, setUploadedBytes] = useState(0);
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const uploadRequestRef = useRef<XMLHttpRequest | null>(null);

  useEffect(() => () => uploadRequestRef.current?.abort(), []);

  function buildJobUrl(jobId: string) {
    return `/clip/jobs/${encodeURIComponent(jobId)}`;
  }

  async function handleUrlSubmit() {
    setUrlError(null);
    setIngestResult(null);
    try {
      setIsIngesting(true);
      const res = await fetch("/api/video/ingest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url,
        })
      });
      const body = (await res.json()) as { asset?: VideoIngestAsset; job?: { id?: string }; error?: string };
      if (!res.ok) throw new Error(body.error ?? "无法识别的视频链接，请检查后重试");
      if (body.asset?.needsUpload) {
        setIngestResult({
          asset: body.asset,
          jobId: body.job?.id,
          message: `已识别为 ${body.asset.source ?? "受限平台"}，该平台需要上传原视频后继续分析`
        });
        setUrlError("该平台需要上传原视频后继续分析");
        return;
      }
      if (body.asset?.id) {
        setIngestResult({
          asset: body.asset,
          jobId: body.job?.id,
          message: `已识别为 ${body.asset.source ?? "视频平台"}，可以进入剪辑工作台`
        });
        return;
      }
      setUrlError("无法识别的视频链接，请检查后重试");
    } catch (err) {
      setUrlError(err instanceof Error ? err.message : "无法识别的视频链接，请检查后重试");
    } finally {
      setIsIngesting(false);
    }
  }

  function continueWithJob(jobId: string) {
    router.push(buildJobUrl(jobId));
  }

  async function handleFile(file: File) {
    if (!file.type.startsWith("video/")) {
      setUploadError("请上传视频文件（MP4、MKV、MOV 等）");
      return;
    }
    setUploadState("uploading");
    setUploadError(null);
    setUploadFile(file);
    setUploadProgress(0);
    setUploadedBytes(0);
    try {
      const form = new FormData();
      form.append("file", file);
      const body = await new Promise<LocalUploadResult>((resolve, reject) => {
        const request = new XMLHttpRequest();
        uploadRequestRef.current = request;
        request.open("POST", "/api/youtube/local-upload");
        request.responseType = "json";
        request.upload.onprogress = (event) => {
          if (!event.lengthComputable || event.total <= 0) return;
          setUploadedBytes(event.loaded);
          setUploadProgress(Math.min(100, Math.round((event.loaded / event.total) * 100)));
        };
        request.onload = () => {
          uploadRequestRef.current = null;
          const response = request.response as LocalUploadResult | null;
          if (request.status < 200 || request.status >= 300) {
            reject(new Error(response?.error ?? `上传失败 (${request.status})`));
            return;
          }
          resolve(response ?? {});
        };
        request.onerror = () => {
          uploadRequestRef.current = null;
          reject(new Error("上传连接中断，请检查网络后重试"));
        };
        request.onabort = () => {
          uploadRequestRef.current = null;
          reject(new Error("上传已取消"));
        };
        request.send(form);
      });
      setUploadState("done");
      if (!body.job?.id) throw new Error("上传成功但未创建视频任务");
      router.push(buildJobUrl(body.job.id));
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "上传失败");
      setUploadState("error");
    }
  }

  function formatBytes(bytes: number) {
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  function onFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (file) handleFile(file);
  }

  function onDrop(e: React.DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files[0];
    if (file) handleFile(file);
  }

  return (
    <div style={s.root}>
      {/* Hero */}
      <div style={s.hero}>
        <div style={s.heroLabel}>VideoOps</div>
        <h1 style={s.heroTitle}>创建视频任务</h1>
        <p style={s.heroSub}>输入视频链接或上传原文件，系统会自动识别内容并生成可编辑的剪辑方案。</p>
        <Link href="/clip/library" style={s.libraryLink}>查看素材库</Link>
      </div>

      <div style={s.platformBand}>
        {PLATFORMS.map((platform) => (
          <span key={platform} style={s.platformChip}>{platform}</span>
        ))}
      </div>

      {/* Input card */}
      <div style={s.inputCard}>
        {/* URL */}
        <section style={s.section}>
          <label style={s.sectionLabel}>视频链接</label>
          <div style={s.inputRow}>
            <input
              type="text"
              style={s.textInput}
              placeholder="粘贴 YouTube / B站 / TikTok / 抖音 / 小红书 视频链接"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && url.trim() && handleUrlSubmit()}
            />
            <button
              style={{
                ...s.primaryBtn,
                background: "var(--accent)",
                opacity: url.trim() ? 1 : 0.45,
                cursor: url.trim() ? "pointer" : "not-allowed"
              }}
              onClick={handleUrlSubmit}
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
                <p style={s.hint}>
                  受限平台不会绕过登录或抓取保护内容，请上传源视频继续。
                </p>
              </div>
              {!ingestResult.asset.needsUpload && ingestResult.jobId && (
                <button style={s.secondaryBtn} onClick={() => continueWithJob(ingestResult.jobId!)}>
                  进入剪辑
                </button>
              )}
            </div>
          )}
          <p style={s.hint}>支持 YouTube、B站链接识别；抖音、TikTok、小红书等受限平台会提示上传原视频。</p>
        </section>

        <div style={s.divider}><span style={s.dividerText}>或上传本地视频</span></div>

        {/* Local Upload */}
        <section style={s.section}>
          <div
            style={{ ...s.dropZone, ...(isDragging ? s.dropZoneActive : {}) }}
            onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={onDrop}
            onClick={() => uploadState !== "uploading" && fileInputRef.current?.click()}
            role={uploadState === "uploading" ? undefined : "button"}
            tabIndex={uploadState === "uploading" ? undefined : 0}
            onKeyDown={(e) => uploadState !== "uploading" && e.key === "Enter" && fileInputRef.current?.click()}
          >
            {uploadState === "uploading" ? (
              <div style={s.uploadProgressPanel}>
                <div style={s.uploadProgressHeader}>
                  <div style={s.uploadFileInfo}>
                    <span style={s.uploadStatusDot} />
                    <div><strong style={s.uploadFileName}>{uploadFile?.name}</strong><span style={s.uploadPhase}>{uploadProgress < 100 ? "正在上传本地视频" : "传输完成，服务器正在建档"}</span></div>
                  </div>
                  <strong style={s.uploadPercent}>{uploadProgress}%</strong>
                </div>
                <div
                  role="progressbar"
                  aria-label="本地视频上传进度"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={uploadProgress}
                  style={s.uploadTrack}
                >
                  <span style={{ ...s.uploadTrackValue, width: `${uploadProgress}%` }} />
                </div>
                <div style={s.uploadProgressMeta}>
                  <span>{formatBytes(uploadedBytes)} / {formatBytes(uploadFile?.size ?? 0)}</span>
                  <span>{uploadProgress < 100 ? "请勿关闭页面" : "正在创建视频资产与任务"}</span>
                </div>
              </div>
            ) : (
              <>
                <span style={s.dropZoneIcon}>⬆</span>
                <span style={s.dropZoneText}>拖拽视频到此处，或点击选择文件</span>
                <span style={s.dropZoneHint}>MP4 · MKV · MOV · AVI · WebM</span>
              </>
            )}
          </div>
          <input ref={fileInputRef} type="file" accept="video/*" style={{ display: "none" }} onChange={onFileChange} />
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
    gap: 32
  },
  hero: {
    textAlign: "center",
    maxWidth: 600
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
    marginBottom: 16
  },
  heroTitle: {
    margin: "0 0 12px",
    fontSize: 36,
    fontWeight: 800,
    lineHeight: 1.15,
    color: "var(--ink)"
  },
  heroSub: {
    margin: 0,
    fontSize: 15,
    lineHeight: 1.6,
    color: "var(--muted)"
  },
  libraryLink: {
    display: "inline-flex",
    marginTop: 16,
    color: "var(--accent)",
    fontSize: 14,
    fontWeight: 700,
    textDecoration: "none"
  },
  gameGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(3, 1fr)",
    gap: 16,
    width: "100%",
    maxWidth: 840
  },
  gameCard: {
    display: "flex",
    flexDirection: "column",
    alignItems: "flex-start",
    gap: 4,
    padding: "24px 20px 20px",
    borderRadius: 14,
    border: "none",
    cursor: "pointer",
    textAlign: "left",
    position: "relative",
    transition: "outline 0.15s, box-shadow 0.15s",
    fontFamily: "inherit"
  },
  gameName: {
    fontSize: 16,
    fontWeight: 700,
    lineHeight: 1.2
  },
  gameNameEn: {
    fontSize: 11,
    color: "rgba(255,255,255,0.4)",
    fontWeight: 400,
    marginTop: 2
  },
  gameTagline: {
    fontSize: 12,
    color: "rgba(255,255,255,0.5)",
    marginTop: 8
  },
  gameActiveBadge: {
    position: "absolute",
    top: 12,
    right: 12,
    fontSize: 10,
    fontWeight: 700,
    color: "#fff",
    borderRadius: 999,
    padding: "2px 8px",
    letterSpacing: "0.05em"
  },
  platformBand: {
    width: "100%",
    maxWidth: 840,
    display: "flex",
    flexWrap: "wrap",
    justifyContent: "center",
    gap: 8
  },
  platformChip: {
    fontSize: 12,
    fontWeight: 600,
    color: "var(--ink)",
    background: "var(--surface-strong)",
    border: "1px solid var(--line)",
    borderRadius: 999,
    padding: "6px 12px"
  },
  objectiveRow: {
    width: "100%",
    maxWidth: 840,
    display: "flex",
    flexDirection: "column",
    gap: 10
  },
  kwSection: {
    width: "100%",
    maxWidth: 840,
    display: "flex",
    flexDirection: "column",
    gap: 10
  },
  kwLabel: {
    fontSize: 13,
    fontWeight: 600,
    color: "var(--ink)"
  },
  kwChips: {
    display: "flex",
    flexWrap: "wrap",
    gap: 8
  },
  kwChip: {
    fontSize: 13,
    fontWeight: 500,
    borderRadius: 999,
    padding: "6px 16px",
    cursor: "pointer",
    fontFamily: "inherit",
    transition: "background 0.15s, color 0.15s"
  },
  kwHint: {
    margin: 0,
    fontSize: 12,
    color: "var(--muted)"
  },
  archiveSection: {
    width: "100%",
    maxWidth: 840,
    display: "flex",
    flexDirection: "column",
    gap: 10
  },
  scopeRow: {
    display: "flex",
    flexWrap: "wrap",
    gap: 8
  },
  scopeBtn: {
    height: 32,
    padding: "0 14px",
    borderRadius: 999,
    border: "1px solid var(--line)",
    background: "rgba(255,255,255,0.06)",
    color: "var(--muted)",
    cursor: "pointer",
    fontFamily: "inherit",
    fontSize: 12,
    fontWeight: 600
  },
  scopeBtnActive: {
    border: "1px solid var(--signal)",
    background: "var(--signal)",
    color: "#fff"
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
    gap: 0
  },
  section: {
    display: "flex",
    flexDirection: "column",
    gap: 8
  },
  sectionLabel: {
    fontSize: 13,
    fontWeight: 600,
    color: "var(--ink)"
  },
  inputRow: {
    display: "flex",
    gap: 8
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
    fontFamily: "inherit"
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
    whiteSpace: "nowrap"
  },
  hint: {
    margin: 0,
    fontSize: 12,
    color: "var(--muted)"
  },
  errorText: {
    margin: 0,
    fontSize: 13,
    color: "#c0392b"
  },
  resultPanel: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 16,
    padding: 14,
    borderRadius: 10,
    border: "1px solid var(--line)",
    background: "var(--surface)"
  },
  resultTitle: {
    display: "block",
    marginBottom: 4,
    fontSize: 13,
    color: "var(--ink)"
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
    cursor: "pointer"
  },
  divider: {
    display: "flex",
    alignItems: "center",
    gap: 12,
    margin: "24px 0"
  },
  dividerText: {
    fontSize: 12,
    color: "var(--muted)",
    whiteSpace: "nowrap"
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
    background: "transparent"
  },
  dropZoneActive: {
    borderColor: "var(--signal)",
    background: "var(--signal-soft)"
  },
  dropZoneIcon: {
    fontSize: 24,
    color: "var(--muted)"
  },
  dropZoneText: {
    fontSize: 14,
    fontWeight: 500,
    color: "var(--ink)"
  },
  dropZoneHint: {
    fontSize: 12,
    color: "var(--muted)"
  },
  uploadProgressPanel: {
    width: "100%",
    display: "grid",
    gap: 14
  },
  uploadProgressHeader: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 16
  },
  uploadFileInfo: {
    minWidth: 0,
    display: "flex",
    alignItems: "center",
    gap: 10
  },
  uploadStatusDot: {
    flex: "0 0 auto",
    width: 8,
    height: 8,
    borderRadius: "50%",
    background: "#28a87d",
    boxShadow: "0 0 0 4px rgba(40,168,125,0.12)"
  },
  uploadFileName: {
    display: "block",
    maxWidth: 560,
    overflow: "hidden",
    color: "var(--ink)",
    fontSize: 13,
    textOverflow: "ellipsis",
    whiteSpace: "nowrap"
  },
  uploadPhase: {
    display: "block",
    marginTop: 3,
    color: "var(--muted)",
    fontSize: 11
  },
  uploadPercent: {
    color: "#16785b",
    fontSize: 18,
    fontVariantNumeric: "tabular-nums"
  },
  uploadTrack: {
    height: 7,
    overflow: "hidden",
    borderRadius: 4,
    background: "rgba(40,36,32,0.1)"
  },
  uploadTrackValue: {
    display: "block",
    height: "100%",
    borderRadius: 4,
    background: "#28a87d",
    transition: "width 120ms linear"
  },
  uploadProgressMeta: {
    display: "flex",
    flexWrap: "wrap",
    justifyContent: "space-between",
    gap: 12,
    color: "var(--muted)",
    fontSize: 10,
    fontVariantNumeric: "tabular-nums"
  }
};
