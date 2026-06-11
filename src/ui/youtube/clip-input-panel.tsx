"use client";

import Link from "next/link";
import React, { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { extractYoutubeVideoId } from "../../youtube/youtube-url";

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

type ContentProfileOption = {
  id: string;
  name: string;
  label: string;
  tagline: string;
  color: string;
  bg: string;
  keywords: string[];
};

const CONTENT_TYPES: ContentProfileOption[] = [
  {
    id: "game",
    name: "游戏",
    label: "Game",
    tagline: "操作、反杀、团战、关键战局",
    color: "#4caf7d",
    bg: "linear-gradient(135deg,rgba(30,58,38,0.95) 0%,rgba(18,40,28,0.98) 100%)",
    keywords: ["团战", "击杀", "反杀", "Boss战", "关键时刻"]
  },
  {
    id: "short_drama",
    name: "短剧/剧情",
    label: "Drama",
    tagline: "冲突、误会、反转、悬念",
    color: "#c9943a",
    bg: "linear-gradient(135deg,rgba(58,40,18,0.95) 0%,rgba(40,26,10,0.98) 100%)",
    keywords: ["反转", "冲突", "误会", "真相", "下一秒"]
  },
  {
    id: "seeding",
    name: "种草/带货",
    label: "Commerce",
    tagline: "痛点、实测、卖点、合规 CTA",
    color: "#d06b54",
    bg: "linear-gradient(135deg,rgba(76,32,28,0.95) 0%,rgba(42,18,16,0.98) 100%)",
    keywords: ["痛点", "实测", "适合", "产品", "购买"]
  },
  {
    id: "knowledge",
    name: "知识科普",
    label: "Knowledge",
    tagline: "问题、结论、例子、总结",
    color: "#6ab4d8",
    bg: "linear-gradient(135deg,rgba(18,38,58,0.95) 0%,rgba(10,24,40,0.98) 100%)",
    keywords: ["为什么", "原理", "误区", "结论", "例子"]
  },
  {
    id: "local_life",
    name: "探店/本地生活",
    label: "Local",
    tagline: "环境、体验、避坑、推荐",
    color: "#6fa84e",
    bg: "linear-gradient(135deg,rgba(36,58,24,0.95) 0%,rgba(18,35,14,0.98) 100%)",
    keywords: ["探店", "环境", "人均", "避坑", "推荐"]
  },
  {
    id: "tutorial",
    name: "教程/评测",
    label: "How-to",
    tagline: "步骤、对比、结果、适用人群",
    color: "#7b5ea7",
    bg: "linear-gradient(135deg,rgba(45,34,70,0.95) 0%,rgba(26,20,44,0.98) 100%)",
    keywords: ["教程", "步骤", "评测", "对比", "优缺点"]
  }
];

const PLATFORMS = ["YouTube", "B站", "TikTok", "抖音", "小红书", "本地上传"];
const TARGET_PLATFORMS = [
  { label: "抖音", value: "douyin" },
  { label: "TikTok", value: "tiktok" },
  { label: "小红书", value: "xiaohongshu" },
  { label: "YouTube", value: "youtube" },
  { label: "B站", value: "bilibili" }
];
const OBJECTIVES = [
  { label: "传播增长", value: "growth" },
  { label: "引流种草", value: "seeding" },
  { label: "知识转化", value: "education" },
  { label: "品牌曝光", value: "brand" }
];

export function ClipInputPanel() {
  const router = useRouter();

  const [selectedContent, setSelectedContent] = useState<ContentProfileOption | null>(null);
  const [activeKeywords, setActiveKeywords] = useState<string[]>([]);

  const [url, setUrl] = useState("");
  const [urlError, setUrlError] = useState<string | null>(null);
  const [isIngesting, setIsIngesting] = useState(false);
  const [ingestResult, setIngestResult] = useState<IngestResult | null>(null);
  const [objective, setObjective] = useState(OBJECTIVES[0].value);
  const [targetPlatform, setTargetPlatform] = useState(TARGET_PLATFORMS[0].value);
  const [domainLabel, setDomainLabel] = useState("");
  const [reuseScope, setReuseScope] = useState<"asset" | "domain" | "global">("domain");

  const [uploadState, setUploadState] = useState<UploadState>("idle");
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  function selectContent(profile: ContentProfileOption) {
    if (selectedContent?.id === profile.id) {
      setSelectedContent(null);
      setActiveKeywords([]);
    } else {
      setSelectedContent(profile);
      setActiveKeywords([]);
    }
  }

  function toggleKeyword(kw: string) {
    setActiveKeywords((prev) =>
      prev.includes(kw) ? prev.filter((k) => k !== kw) : [...prev, kw]
    );
  }

  function buildClipUrl(videoId: string) {
    const params = new URLSearchParams();
    if (selectedContent) params.set("contentType", selectedContent.id);
    params.set("objective", objective);
    params.set("targetPlatform", targetPlatform);
    const kws = activeKeywords.length > 0 ? activeKeywords : (selectedContent?.keywords.slice(0, 3) ?? []);
    if (kws.length > 0) params.set("keywords", kws.join(","));
    const qs = params.toString();
    return `/clip/${encodeURIComponent(videoId)}${qs ? `?${qs}` : ""}`;
  }

  function domainPlaceholder() {
    switch (selectedContent?.id) {
      case "game":
        return "例如：Valorant、王者荣耀、原神";
      case "short_drama":
        return "例如：剧名、账号名、人物线";
      case "seeding":
        return "例如：品牌/品类/产品名";
      case "local_life":
        return "例如：城市/店名/品类";
      default:
        return "例如：具体系列、主题、产品或账号";
    }
  }

  async function handleUrlSubmit() {
    setUrlError(null);
    setIngestResult(null);
    const videoId = extractYoutubeVideoId(url);
    if (videoId) {
      router.push(buildClipUrl(videoId));
      return;
    }

    try {
      setIsIngesting(true);
      const res = await fetch("/api/video/ingest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url,
          contentType: selectedContent?.id,
          domainLabel: domainLabel.trim() || undefined,
          reuseScope,
          tags: [
            ...(activeKeywords.length > 0 ? activeKeywords : (selectedContent?.keywords.slice(0, 3) ?? [])),
            targetPlatform,
            objective
          ].join(",")
        })
      });
      const body = (await res.json()) as { asset?: VideoIngestAsset; error?: string };
      if (!res.ok) throw new Error(body.error ?? "无法识别的视频链接，请检查后重试");
      if (body.asset?.needsUpload) {
        setIngestResult({
          asset: body.asset,
          message: `已识别为 ${body.asset.source ?? "受限平台"}，该平台需要上传原视频后继续分析`
        });
        setUrlError("该平台需要上传原视频后继续分析");
        return;
      }
      if (body.asset?.id) {
        setIngestResult({
          asset: body.asset,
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

  function continueWithAsset(assetId: string) {
    router.push(buildClipUrl(assetId));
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
      if (selectedContent) {
        form.append("contentType", selectedContent.id);
      }
      if (domainLabel.trim()) {
        form.append("domainLabel", domainLabel.trim());
      }
      form.append("reuseScope", reuseScope);
      const tags = [
        ...(activeKeywords.length > 0 ? activeKeywords : (selectedContent?.keywords.slice(0, 3) ?? [])),
        targetPlatform,
        objective
      ];
      if (tags.length > 0) {
        form.append("tags", tags.join(","));
      }
      const res = await fetch("/api/youtube/local-upload", { method: "POST", body: form });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? "上传失败");
      setUploadState("done");
      router.push(buildClipUrl(body.assetId ?? body.videoId));
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "上传失败");
      setUploadState("error");
    }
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
        <h1 style={s.heroTitle}>VideoOps 智能剪辑工作台</h1>
        <p style={s.heroSub}>粘贴平台链接或上传本地视频，先识别来源与内容类型，再生成面向传播、引流、种草的剪辑方案。</p>
        <Link href="/clip/library" style={s.libraryLink}>查看素材库</Link>
      </div>

      <div style={s.platformBand}>
        {PLATFORMS.map((platform) => (
          <span key={platform} style={s.platformChip}>{platform}</span>
        ))}
      </div>

      <div style={s.objectiveRow}>
        <span style={s.kwLabel}>运营目标</span>
        <div style={s.kwChips}>
          {OBJECTIVES.map((item) => {
            const active = objective === item.value;
            return (
              <button
                key={item.value}
                style={{
                  ...s.kwChip,
                  background: active ? "var(--accent)" : "rgba(255,255,255,0.06)",
                  color: active ? "#fff" : "var(--muted)",
                  border: active ? "1px solid var(--accent)" : "1px solid var(--line)"
                }}
                onClick={() => setObjective(item.value)}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      <div style={s.objectiveRow}>
        <span style={s.kwLabel}>目标平台</span>
        <div style={s.kwChips}>
          {TARGET_PLATFORMS.map((item) => {
            const active = targetPlatform === item.value;
            return (
              <button
                key={item.value}
                style={{
                  ...s.kwChip,
                  background: active ? "var(--signal)" : "rgba(255,255,255,0.06)",
                  color: active ? "#fff" : "var(--muted)",
                  border: active ? "1px solid var(--signal)" : "1px solid var(--line)"
                }}
                onClick={() => setTargetPlatform(item.value)}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Content profile cards */}
      <div style={s.gameGrid}>
        {CONTENT_TYPES.map((profile) => {
          const active = selectedContent?.id === profile.id;
          return (
            <button
              key={profile.id}
              style={{
                ...s.gameCard,
                background: profile.bg,
                outline: active ? `2.5px solid ${profile.color}` : "2px solid transparent",
                boxShadow: active ? `0 0 0 1px ${profile.color}40, 0 8px 32px ${profile.color}22` : "0 2px 12px rgba(0,0,0,0.3)"
              }}
              onClick={() => selectContent(profile)}
            >
              <span style={s.gameNameEn}>{profile.label}</span>
              <span style={{ ...s.gameName, color: profile.color }}>{profile.name}</span>
              <span style={s.gameTagline}>{profile.tagline}</span>
              {active && (
                <span style={{ ...s.gameActiveBadge, background: profile.color }}>已选</span>
              )}
            </button>
          );
        })}
      </div>

      {/* Keyword chips — shown when a content profile is selected */}
      {selectedContent && (
        <div style={s.kwSection}>
          <span style={s.kwLabel}>剪辑关注点（可多选）</span>
          <div style={s.kwChips}>
            {selectedContent.keywords.map((kw) => {
              const on = activeKeywords.includes(kw);
              return (
                <button
                  key={kw}
                  style={{
                    ...s.kwChip,
                    background: on ? selectedContent.color : "rgba(255,255,255,0.06)",
                    color: on ? "#fff" : "rgba(255,255,255,0.65)",
                    border: on ? `1px solid ${selectedContent.color}` : "1px solid rgba(255,255,255,0.12)"
                  }}
                  onClick={() => toggleKeyword(kw)}
                >
                  {kw}
                </button>
              );
            })}
          </div>
          <p style={s.kwHint}>未选则使用该内容类型的默认关注点</p>
        </div>
      )}

      <div style={s.archiveSection}>
        <label style={s.sectionLabel} htmlFor="clip-domain-label">具体名称</label>
        <input
          id="clip-domain-label"
          aria-label="具体名称"
          type="text"
          style={s.textInput}
          placeholder={domainPlaceholder()}
          value={domainLabel}
          onChange={(event) => setDomainLabel(event.target.value)}
        />
        <div style={s.scopeRow} aria-label="复用范围">
          {[
            { label: "仅本视频", value: "asset" as const },
            { label: "同类可复用", value: "domain" as const },
            { label: "全局素材", value: "global" as const }
          ].map((item) => (
            <button
              key={item.value}
              type="button"
              style={{
                ...s.scopeBtn,
                ...(reuseScope === item.value ? s.scopeBtnActive : {})
              }}
              onClick={() => setReuseScope(item.value)}
            >
              {item.label}
            </button>
          ))}
        </div>
        <p style={s.kwHint}>用于素材入库和复用边界；同一游戏、产品或系列内才会推荐复用。</p>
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
                background: selectedContent ? selectedContent.color : "var(--accent)",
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
                  当前目标：
                  {OBJECTIVES.find((item) => item.value === objective)?.label}
                  {" / "}
                  {TARGET_PLATFORMS.find((item) => item.value === targetPlatform)?.label}
                  。受限平台不会绕过登录或抓取保护内容，请上传源视频继续。
                </p>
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

        {/* Local Upload */}
        <section style={s.section}>
          <div
            style={{ ...s.dropZone, ...(isDragging ? s.dropZoneActive : {}) }}
            onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={onDrop}
            onClick={() => fileInputRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => e.key === "Enter" && fileInputRef.current?.click()}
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
  }
};
