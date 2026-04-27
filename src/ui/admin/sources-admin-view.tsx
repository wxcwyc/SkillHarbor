"use client";

import React, { useState } from "react";

type ParseGithubResponse = {
  ok: boolean;
  error?: string;
  itemId?: string;
  repoFullName?: string;
  title?: string;
  source?: string;
  analysisSource?: string;
  detailUrl?: string;
};

export function SourcesAdminView() {
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ParseGithubResponse | null>(null);

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = input.trim();
    if (!trimmed) {
      setError("请输入 GitHub 地址。");
      setResult(null);
      return;
    }

    setLoading(true);
    setError(null);
    setResult(null);

    try {
      const response = await fetch("/api/admin/sources/parse-github", {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ input: trimmed })
      });
      const payload = (await response.json()) as ParseGithubResponse;

      if (!response.ok || !payload.ok) {
        setError(payload.error ?? "解析失败");
        setResult(null);
      } else {
        setResult(payload);
      }
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "请求失败");
      setResult(null);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="admin-source-workspace">
      <form className="admin-source-form" onSubmit={submit} aria-label="GitHub 仓库解析表单">
        <label htmlFor="github-url-input">GitHub 仓库地址</label>
        <input
          id="github-url-input"
          aria-label="GitHub 仓库地址"
          value={input}
          disabled={loading}
          onChange={(event) => setInput(event.target.value)}
          placeholder="https://github.com/vercel/next.js 或 vercel/next.js"
        />
        <div className="admin-source-actions">
          <button type="submit" disabled={loading}>
            {loading ? "解析中..." : "解析并存库"}
          </button>
          <span className="meta-chip">支持 URL 或 owner/repo</span>
        </div>
      </form>

      {error ? <p className="admin-runs-error">{error}</p> : null}

      {result?.ok ? (
        <div className="admin-source-result">
          <p>已完成解析并写入缓存：</p>
          <div className="meta-row">
            <span className="meta-chip">{result.repoFullName}</span>
            <span className="meta-chip">来源 {result.source}</span>
            <span className="meta-chip">分析 {result.analysisSource}</span>
          </div>
          {result.detailUrl ? (
            <p>
              <a href={result.detailUrl}>查看详情页</a>
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
