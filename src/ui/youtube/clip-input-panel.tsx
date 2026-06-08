"use client";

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

type GameProfile = {
  id: string;
  name: string;
  nameEn: string;
  tagline: string;
  emoji: string;
  color: string;
  bg: string;
  keywords: string[];
};

const GAMES: GameProfile[] = [
  {
    id: "ark",
    name: "方舟：生存进化",
    nameEn: "ARK: Survival Evolved",
    tagline: "驯服·突袭·进化",
    emoji: "🦕",
    color: "#4caf7d",
    bg: "linear-gradient(135deg,rgba(30,58,38,0.95) 0%,rgba(18,40,28,0.98) 100%)",
    keywords: ["驯服", "突袭", "PvP", "Boss战", "变异", "孵蛋", "tame", "raid"]
  },
  {
    id: "bellwright",
    name: "颂钟长鸣",
    nameEn: "Bellwright",
    tagline: "攻城·建村·征战",
    emoji: "⚔️",
    color: "#c9943a",
    bg: "linear-gradient(135deg,rgba(58,40,18,0.95) 0%,rgba(40,26,10,0.98) 100%)",
    keywords: ["攻城", "守卫", "招募", "建村", "任务", "siege", "defend"]
  },
  {
    id: "above-snow",
    name: "Above the Snow",
    nameEn: "Above the Snow",
    tagline: "冬存·经营·求生",
    emoji: "❄️",
    color: "#6ab4d8",
    bg: "linear-gradient(135deg,rgba(18,38,58,0.95) 0%,rgba(10,24,40,0.98) 100%)",
    keywords: ["过冬", "暴雪", "食物危机", "庇护所", "blizzard", "starve", "survive"]
  }
];

const PLATFORMS = ["YouTube", "B站", "TikTok", "抖音", "小红书", "本地上传"];
const OBJECTIVES = ["传播增长", "引流种草", "知识转化", "品牌曝光"];

export function ClipInputPanel() {
  const router = useRouter();

  const [selectedGame, setSelectedGame] = useState<GameProfile | null>(null);
  const [activeKeywords, setActiveKeywords] = useState<string[]>([]);

  const [url, setUrl] = useState("");
  const [urlError, setUrlError] = useState<string | null>(null);
  const [isIngesting, setIsIngesting] = useState(false);
  const [ingestResult, setIngestResult] = useState<IngestResult | null>(null);
  const [objective, setObjective] = useState(OBJECTIVES[0]);

  const [uploadState, setUploadState] = useState<UploadState>("idle");
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  function selectGame(game: GameProfile) {
    if (selectedGame?.id === game.id) {
      setSelectedGame(null);
      setActiveKeywords([]);
    } else {
      setSelectedGame(game);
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
    if (selectedGame) params.set("game", selectedGame.id);
    const kws = activeKeywords.length > 0 ? activeKeywords : (selectedGame?.keywords.slice(0, 3) ?? []);
    if (kws.length > 0) params.set("keywords", kws.join(","));
    const qs = params.toString();
    return `/clip/${encodeURIComponent(videoId)}${qs ? `?${qs}` : ""}`;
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
        body: JSON.stringify({ url })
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
      const res = await fetch("/api/youtube/local-upload", { method: "POST", body: form });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? "上传失败");
      setUploadState("done");
      router.push(buildClipUrl(body.videoId));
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
            const active = objective === item;
            return (
              <button
                key={item}
                style={{
                  ...s.kwChip,
                  background: active ? "var(--accent)" : "rgba(255,255,255,0.06)",
                  color: active ? "#fff" : "var(--muted)",
                  border: active ? "1px solid var(--accent)" : "1px solid var(--line)"
                }}
                onClick={() => setObjective(item)}
              >
                {item}
              </button>
            );
          })}
        </div>
      </div>

      {/* Content profile cards */}
      <div style={s.gameGrid}>
        {GAMES.map((game) => {
          const active = selectedGame?.id === game.id;
          return (
            <button
              key={game.id}
              style={{
                ...s.gameCard,
                background: game.bg,
                outline: active ? `2.5px solid ${game.color}` : "2px solid transparent",
                boxShadow: active ? `0 0 0 1px ${game.color}40, 0 8px 32px ${game.color}22` : "0 2px 12px rgba(0,0,0,0.3)"
              }}
              onClick={() => selectGame(game)}
            >
              <span style={s.gameEmoji}>{game.emoji}</span>
              <span style={{ ...s.gameName, color: game.color }}>{game.name}</span>
              <span style={s.gameNameEn}>{game.nameEn}</span>
              <span style={s.gameTagline}>{game.tagline}</span>
              {active && (
                <span style={{ ...s.gameActiveBadge, background: game.color }}>已选</span>
              )}
            </button>
          );
        })}
      </div>

      {/* Keyword chips — shown when a game is selected */}
      {selectedGame && (
        <div style={s.kwSection}>
          <span style={s.kwLabel}>高光关键词（可多选）</span>
          <div style={s.kwChips}>
            {selectedGame.keywords.map((kw) => {
              const on = activeKeywords.includes(kw);
              return (
                <button
                  key={kw}
                  style={{
                    ...s.kwChip,
                    background: on ? selectedGame.color : "rgba(255,255,255,0.06)",
                    color: on ? "#fff" : "rgba(255,255,255,0.65)",
                    border: on ? `1px solid ${selectedGame.color}` : "1px solid rgba(255,255,255,0.12)"
                  }}
                  onClick={() => toggleKeyword(kw)}
                >
                  {kw}
                </button>
              );
            })}
          </div>
          <p style={s.kwHint}>未选则使用游戏默认关键词</p>
        </div>
      )}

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
                background: selectedGame ? selectedGame.color : "var(--accent)",
                opacity: url.trim() ? 1 : 0.45,
                cursor: url.trim() ? "pointer" : "not-allowed"
              }}
              onClick={handleUrlSubmit}
              disabled={!url.trim() || isIngesting}
            >
              {isIngesting ? "识别中..." : selectedGame ? `分析 ${selectedGame.emoji}` : "分析"}
            </button>
          </div>
          {urlError && <p style={s.errorText}>{urlError}</p>}
          {ingestResult && (
            <div style={s.resultPanel}>
              <div>
                <strong style={s.resultTitle}>{ingestResult.message}</strong>
                <p style={s.hint}>当前目标：{objective}。受限平台不会绕过登录或抓取保护内容，请上传源视频继续。</p>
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
  gameEmoji: {
    fontSize: 32,
    marginBottom: 8,
    display: "block"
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
