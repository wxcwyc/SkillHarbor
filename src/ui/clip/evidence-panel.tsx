"use client";

import React, { useEffect, useState } from "react";

type EvidenceItem = {
  id: string;
  text: string;
  factKind: "fact" | "claim" | "correction" | "context" | "constraint";
  sourceTitle?: string;
  sourceUrl?: string;
  isActive: boolean;
};

type Props = {
  jobId?: string;
  assetId: string;
  analysisId?: string;
};

export function EvidencePanel({ jobId, assetId, analysisId }: Props) {
  const [items, setItems] = useState<EvidenceItem[]>([]);
  const [text, setText] = useState("");
  const [sourceUrl, setSourceUrl] = useState("");
  const [factKind, setFactKind] = useState<EvidenceItem["factKind"]>("context");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isUrlOnlyImport = Boolean(sourceUrl.trim() && !text.trim() && !file);

  useEffect(() => {
    const params = new URLSearchParams({ assetId });
    if (jobId) params.set("jobId", jobId);
    if (analysisId) params.set("analysisBundleId", analysisId);
    let cancelled = false;
    void fetch(`/api/video/evidence?${params.toString()}`)
      .then(async (response) => response.ok ? response.json() : Promise.reject(new Error("资料加载失败")))
      .then((body: { evidence?: EvidenceItem[] }) => {
        if (!cancelled) setItems((body.evidence ?? []).filter((item) => item.isActive));
      })
      .catch((reason) => {
        if (!cancelled) setError(reason instanceof Error ? reason.message : "资料加载失败");
      });
    return () => { cancelled = true; };
  }, [analysisId, assetId, jobId]);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      let body: BodyInit;
      let headers: HeadersInit | undefined;
      if (file) {
        const form = new FormData();
        form.set("assetId", assetId);
        if (jobId) form.set("jobId", jobId);
        if (analysisId) form.set("analysisBundleId", analysisId);
        form.set("factKind", factKind);
        if (text.trim()) form.set("text", text.trim());
        if (sourceUrl.trim()) form.set("sourceUrl", sourceUrl.trim());
        form.set("file", file);
        body = form;
      } else {
        headers = { "Content-Type": "application/json" };
        body = JSON.stringify({
          jobId,
          assetId,
          analysisBundleId: analysisId,
          text: text.trim(),
          sourceUrl: sourceUrl.trim() || undefined,
          factKind,
        });
      }
      const response = await fetch("/api/video/evidence", { method: "POST", headers, body });
      const payload = await response.json() as { evidence?: EvidenceItem; error?: string };
      if (!response.ok || !payload.evidence) throw new Error(payload.error ?? "资料保存失败");
      setItems((current) => [payload.evidence!, ...current]);
      setText("");
      setSourceUrl("");
      setFile(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "资料保存失败");
    } finally {
      setBusy(false);
    }
  }

  async function deactivate(item: EvidenceItem) {
    const response = await fetch("/api/video/evidence", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: item.id, action: "deactivate" }),
    });
    if (response.ok) setItems((current) => current.filter((candidate) => candidate.id !== item.id));
  }

  return (
    <section style={s.root} aria-label="可信资料">
      <div style={s.heading}>
        <strong>可信资料</strong>
        <span>{items.length}</span>
      </div>
      <textarea
        aria-label="资料内容"
        style={s.textarea}
        value={text}
        onChange={(event) => setText(event.target.value)}
        placeholder="补充事实、修正或背景说明"
      />
      <input
        aria-label="资料链接"
        style={s.input}
        value={sourceUrl}
        onChange={(event) => setSourceUrl(event.target.value)}
        placeholder="公开 HTTPS 来源，可单独添加"
      />
      <div style={s.controls}>
        <select aria-label="资料类型" style={s.select} value={factKind} onChange={(event) => setFactKind(event.target.value as EvidenceItem["factKind"])}>
          <option value="fact">事实补充</option>
          <option value="correction">事实修正</option>
          <option value="context">背景说明</option>
          <option value="constraint">表达约束</option>
          <option value="claim">待核实主张</option>
        </select>
        <label style={s.fileButton}>
          选择文件
          <input
            aria-label="资料文件"
            type="file"
            accept=".txt,.md,.json,text/plain,text/markdown,application/json"
            style={{ display: "none" }}
            onChange={(event) => setFile(event.target.files?.[0] ?? null)}
          />
        </label>
      </div>
      {file ? <span style={s.fileName}>{file.name}</span> : null}
      <button type="button" style={s.addButton} disabled={busy || (!text.trim() && !sourceUrl.trim() && !file)} onClick={() => void submit()}>
        {busy ? (isUrlOnlyImport ? "解析资料中..." : "保存中...") : "添加资料"}
      </button>
      {error ? <p style={s.error}>{error}</p> : null}
      <div style={s.list}>
        {items.map((item) => (
          <details key={item.id} style={s.item}>
            <summary style={s.itemHead}>
              <span>{item.sourceTitle ?? item.factKind}</span>
              <span style={s.expandLabel}>查看</span>
            </summary>
            <p style={s.itemText}>{item.text}</p>
            <button type="button" aria-label={`停用 ${item.sourceTitle ?? item.factKind}`} style={s.deactivate} onClick={() => void deactivate(item)}>停用资料</button>
          </details>
        ))}
      </div>
    </section>
  );
}

const s: Record<string, React.CSSProperties> = {
  root: { display: "flex", flexDirection: "column", gap: 8, padding: 12, borderTop: "1px solid rgba(255,255,255,0.08)" },
  heading: { display: "flex", justifyContent: "space-between", fontSize: 12, color: "rgba(255,255,255,0.7)" },
  textarea: { minHeight: 68, resize: "vertical", borderRadius: 4, border: "1px solid rgba(255,255,255,0.12)", background: "rgba(0,0,0,0.2)", color: "inherit", padding: 8, fontSize: 12 },
  input: { height: 30, borderRadius: 4, border: "1px solid rgba(255,255,255,0.12)", background: "rgba(0,0,0,0.2)", color: "inherit", padding: "0 8px", fontSize: 12 },
  controls: { display: "flex", gap: 6 },
  select: { flex: 1, minWidth: 0, height: 30, borderRadius: 4, background: "#0d1216", color: "inherit", border: "1px solid rgba(255,255,255,0.12)", fontSize: 12 },
  fileButton: { display: "flex", alignItems: "center", padding: "0 8px", border: "1px solid rgba(255,255,255,0.12)", borderRadius: 4, fontSize: 11, cursor: "pointer" },
  fileName: { fontSize: 11, color: "rgba(255,255,255,0.45)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
  addButton: { height: 32, border: "1px solid rgba(54,201,154,0.42)", borderRadius: 4, background: "rgba(54,201,154,0.16)", color: "#9ce8cc", fontWeight: 700, cursor: "pointer" },
  error: { margin: 0, color: "#ef8e82", fontSize: 11 },
  list: { display: "flex", flexDirection: "column", gap: 6 },
  item: { border: "1px solid rgba(255,255,255,0.08)", borderRadius: 4, padding: 9, background: "rgba(255,255,255,0.035)" },
  itemHead: { display: "flex", justifyContent: "space-between", gap: 8, fontSize: 11, color: "rgba(255,255,255,0.72)", cursor: "pointer" },
  expandLabel: { color: "#77ddb9", fontSize: 10 },
  itemText: { margin: "6px 0 0", fontSize: 12, lineHeight: 1.45, color: "rgba(255,255,255,0.72)" },
  deactivate: { marginTop: 8, border: 0, padding: 0, background: "transparent", color: "rgba(255,255,255,0.45)", cursor: "pointer", fontSize: 11 },
};
