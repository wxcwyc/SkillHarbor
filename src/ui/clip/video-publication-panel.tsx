"use client";

import React, { useState } from "react";

import type { OutputDeliveryMetadata, OutputPlan } from "../../video/output-plan/types";
import styles from "./video-publication-panel.module.css";
import { YoutubeChannelSelector, type YouTubeChannelConnection } from "./youtube-channel-selector";
import { YoutubePublishControl } from "./youtube-publish-control";

type Artifact = {
  id?: string;
  kind: "video" | "subtitle" | "voiceover" | "delivery";
  downloadUrl: string;
  sizeBytes?: number;
  durationMs?: number;
  width?: number;
  height?: number;
  outputPlanRevision?: number;
};

type Props = {
  plan: OutputPlan;
  artifacts: Artifact[];
  publicationGenerationBusy: boolean;
  onDeliveryChange: (value: OutputDeliveryMetadata) => void;
  onRegeneratePublication: () => void;
  onSelectionChange?: (connection: YouTubeChannelConnection | null) => void;
};

export function VideoPublicationPanel(props: Props) {
  const { plan } = props;
  const [selectedChannel, setSelectedChannel] = useState<YouTubeChannelConnection | null>(null);
  const finalVideoArtifact = props.artifacts.find((artifact) =>
    artifact.kind === "video" && artifact.outputPlanRevision === plan.revision,
  );
  const publicationPackageReady = plan.delivery.generation?.status === "succeeded"
    && plan.delivery.generation.validationErrors.length === 0;

  function handleSelectionChange(connection: YouTubeChannelConnection | null) {
    setSelectedChannel(connection);
    props.onSelectionChange?.(connection);
  }

  return (
    <section className="videoops-property-panel videoops-publication-panel" aria-label="发布设置">
      <div className={styles.panelHeader}>
        <div className="videoops-property-heading">
          <span>发布设置</span>
          <strong>{plan.delivery.generation?.status === "succeeded" ? "发布文案已就绪" : plan.delivery.generation?.status === "failed" ? "发布文案生成失败" : "生成发布文案"}</strong>
          <small>YouTube · 当前成片</small>
        </div>
        <button type="button" disabled={props.publicationGenerationBusy} onClick={props.onRegeneratePublication}>
          {props.publicationGenerationBusy ? "生成中..." : "重新生成发布文案"}
        </button>
      </div>

      {plan.delivery.generation?.status === "failed" ? (
        <p className={styles.error}>{plan.delivery.generation.validationErrors.map((item) => item.message).join("；")}</p>
      ) : null}

      <section className={styles.section} aria-labelledby="publication-copy-heading">
        <div className={styles.sectionHeading}>
          <span>01</span>
          <h2 id="publication-copy-heading">发布文案</h2>
        </div>
        <div className={styles.formGrid}>
          <label className={styles.fullWidth}>
            主标题
            <input aria-label="发布标题" value={plan.delivery.title} onChange={(event) => props.onDeliveryChange({ ...plan.delivery, title: event.target.value })} />
          </label>
          {[0, 1].map((index) => (
            <label key={index}>
              备选标题 {index + 1}
              <input
                aria-label={`备选标题 ${index + 1}`}
                value={plan.delivery.alternativeTitles?.[index] ?? ""}
                onChange={(event) => {
                  const alternativeTitles = [...(plan.delivery.alternativeTitles ?? ["", ""])];
                  alternativeTitles[index] = event.target.value;
                  props.onDeliveryChange({ ...plan.delivery, alternativeTitles });
                }}
              />
            </label>
          ))}
          <label>
            封面文案
            <input aria-label="封面文案" value={plan.delivery.coverText ?? ""} onChange={(event) => props.onDeliveryChange({ ...plan.delivery, coverText: event.target.value })} />
          </label>
          <label>
            标签
            <input aria-label="发布标签" value={plan.delivery.tags.join(", ")} onChange={(event) => props.onDeliveryChange({ ...plan.delivery, tags: event.target.value.split(/[,，]/).map((value) => value.trim()).filter(Boolean) })} />
          </label>
          <label className={styles.fullWidth}>
            发布描述
            <textarea aria-label="发布描述" value={plan.delivery.description} onChange={(event) => props.onDeliveryChange({ ...plan.delivery, description: event.target.value })} />
          </label>
          <label className={styles.fullWidth}>
            置顶评论
            <textarea aria-label="置顶评论" value={plan.delivery.pinnedComment ?? ""} onChange={(event) => props.onDeliveryChange({ ...plan.delivery, pinnedComment: event.target.value })} />
          </label>
        </div>
        {plan.delivery.missingInformation?.length ? (
          <div className="videoops-property-summary">
            <span>待补充</span>
            <p>{plan.delivery.missingInformation.join("；")}</p>
          </div>
        ) : null}
      </section>

      <section className={styles.section} aria-labelledby="publication-channel-heading">
        <div className={styles.sectionHeading}>
          <span>02</span>
          <h2 id="publication-channel-heading">发布频道</h2>
        </div>
        <YoutubeChannelSelector
          selectedConnectionId={selectedChannel?.id ?? null}
          onSelectionChange={handleSelectionChange}
        />
      </section>

      <section className={styles.section} aria-labelledby="publication-submit-heading">
        <div className={styles.sectionHeading}>
          <span>03</span>
          <h2 id="publication-submit-heading">本次发布</h2>
        </div>
        <YoutubePublishControl
          outputPlanId={plan.id}
          outputPlanRevision={plan.revision}
          publicationPackageReady={publicationPackageReady}
          selectedConnectionId={selectedChannel?.id ?? null}
          defaultPrivacyStatus={selectedChannel?.defaultPrivacyStatus}
          defaultScheduleMode={selectedChannel?.defaultScheduleMode}
          finalVideoArtifact={finalVideoArtifact && finalVideoArtifact.id && typeof finalVideoArtifact.sizeBytes === "number" && typeof finalVideoArtifact.durationMs === "number" && typeof finalVideoArtifact.width === "number" && typeof finalVideoArtifact.height === "number" && typeof finalVideoArtifact.outputPlanRevision === "number"
            ? {
                id: finalVideoArtifact.id,
                sizeBytes: finalVideoArtifact.sizeBytes,
                durationMs: finalVideoArtifact.durationMs,
                width: finalVideoArtifact.width,
                height: finalVideoArtifact.height,
                downloadUrl: finalVideoArtifact.downloadUrl,
                outputPlanRevision: finalVideoArtifact.outputPlanRevision,
              }
            : null}
        />
      </section>

      <section className={styles.section} aria-labelledby="publication-assets-heading">
        <div className={styles.sectionHeading}>
          <span>04</span>
          <h2 id="publication-assets-heading">发布产物</h2>
        </div>
        <div className="videoops-property-downloads" aria-label="发布产物">
          {props.artifacts.filter((artifact) => artifact.kind !== "delivery").map((artifact) => (
            <a key={`${artifact.kind}-${artifact.downloadUrl}`} href={artifact.downloadUrl}>
              {artifact.kind === "video" ? "下载最终成片" : artifact.kind === "subtitle" ? "下载字幕" : artifact.kind === "voiceover" ? "下载配音" : "下载发布清单"}
            </a>
          ))}
          <a href={`/api/video/output-plans/${encodeURIComponent(plan.id)}/publication`}>
            下载发布清单
          </a>
        </div>
      </section>
    </section>
  );
}
