import Link from "next/link";
import React from "react";

import { SignalDeck } from "../../../src/ui/signal-deck";
import { listVideoAssets } from "../../../src/video/asset-store";
import type { VideoAsset, VideoContentType, VideoReuseScope } from "../../../src/video/types";

export const runtime = "nodejs";

const CONTENT_LABELS: Record<VideoContentType, string> = {
  game: "游戏",
  short_drama: "短剧",
  knowledge: "知识",
  seeding: "种草",
  local_life: "本地生活",
  tutorial: "教程",
  product_review: "评测",
  interview: "访谈",
  vlog: "Vlog",
  unknown: "未分类",
};

const REUSE_LABELS: Record<VideoReuseScope, string> = {
  asset: "仅本视频",
  domain: "同类可复用",
  global: "全局素材",
};

function formatDate(value: string) {
  return value.slice(0, 10);
}

function assetTitle(asset: VideoAsset) {
  return asset.title || asset.originalUrl || asset.id;
}

function assetMeta(asset: VideoAsset) {
  return [
    asset.contentType ? CONTENT_LABELS[asset.contentType] : "未分类",
    asset.domainLabel || asset.domainKey,
    asset.reuseScope ? REUSE_LABELS[asset.reuseScope] : undefined,
    asset.source,
    `更新 ${formatDate(asset.updatedAt)}`,
  ].filter(Boolean);
}

export default function ClipLibraryPage() {
  const assets = listVideoAssets();

  return (
    <SignalDeck
      eyebrow="VideoOps · Library"
      title="视频素材库"
      lede="按内容类型和具体领域沉淀上传过的视频，回到旧素材继续分析、切片和生成剪辑方案。"
    >
      {assets.length === 0 ? (
        <section className="panel">
          <h3>暂无视频素材</h3>
          <p>从剪辑入口上传本地视频或录入平台链接后，资产会出现在这里。</p>
          <Link href="/clip" className="meta-chip active-chip">
            去上传
          </Link>
        </section>
      ) : (
        <section className="panel" aria-label="视频素材列表">
          <div style={styles.headerRow}>
            <h3 style={styles.panelTitle}>已归档素材</h3>
            <Link href="/clip" className="meta-chip">
              新增素材
            </Link>
          </div>
          <div style={styles.grid}>
            {assets.map((asset) => (
              <article key={asset.id} style={styles.card}>
                <div>
                  <div style={styles.topLine}>
                    <span className="meta-chip">{asset.inputType === "upload" ? "本地上传" : "链接"}</span>
                    <span className="meta-chip">{asset.ingestStatus}</span>
                  </div>
                  <h3 style={styles.title}>{assetTitle(asset)}</h3>
                  <p style={styles.idLine}>{asset.id}</p>
                </div>
                <div className="meta-row">
                  {assetMeta(asset).map((entry) => (
                    <span key={entry} className="meta-chip">
                      {entry}
                    </span>
                  ))}
                </div>
                {asset.tags && asset.tags.length > 0 ? (
                  <p style={styles.tags}>{asset.tags.slice(0, 8).join(" / ")}</p>
                ) : null}
                <Link href={`/clip/${encodeURIComponent(asset.id)}`} className="meta-chip active-chip">
                  打开工作台
                </Link>
              </article>
            ))}
          </div>
        </section>
      )}
    </SignalDeck>
  );
}

const styles: Record<string, React.CSSProperties> = {
  headerRow: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 16,
    marginBottom: 18,
  },
  panelTitle: {
    margin: 0,
  },
  grid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))",
    gap: 14,
  },
  card: {
    display: "flex",
    minHeight: 230,
    flexDirection: "column",
    justifyContent: "space-between",
    gap: 14,
    padding: 18,
    border: "1px solid var(--line)",
    borderRadius: 8,
    background: "rgba(255,255,255,0.72)",
  },
  topLine: {
    display: "flex",
    flexWrap: "wrap",
    gap: 8,
    marginBottom: 12,
  },
  title: {
    margin: "0 0 8px",
    fontSize: 18,
    lineHeight: 1.35,
  },
  idLine: {
    margin: 0,
    color: "var(--muted)",
    fontSize: 12,
    wordBreak: "break-all",
  },
  tags: {
    margin: 0,
    color: "var(--muted)",
    fontSize: 13,
    lineHeight: 1.5,
  },
};
