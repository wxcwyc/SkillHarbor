"use client";

import React, { useEffect, useState } from "react";

import { Panel, SignalDeck } from "../signal-deck";
import type { SafeConnection } from "../../llm/auth/store";

type ModelConnectionViewProps = {
  connections: SafeConnection[];
};

type ConnectionMethod = "codex-oauth" | "api-key";

type ConnectionCapability = {
  label: string;
  detail: string;
};

function authTypeLabel(authType: SafeConnection["authType"]) {
  if (authType === "codex-oauth") {
    return "已通过 Codex OAuth 连接";
  }
  return "已通过 API Key 连接";
}

function stateLabel(state: SafeConnection["state"]) {
  if (state === "expired") {
    return "连接已过期";
  }
  if (state === "reauth_required") {
    return "需要重新授权";
  }
  if (state === "missing") {
    return "当前没有可用模型连接";
  }
  return "连接可用";
}

function methodDescription(method: ConnectionMethod) {
  if (method === "codex-oauth") {
    return "通过 OpenAI 登录网页完成 Codex OAuth 授权。登录成功后，把完整回调地址粘贴回来完成绑定。";
  }
  return "手动保存 OpenAI API Key，作为显式的备用连接方式。";
}

function capabilityForConnection(connection: SafeConnection): ConnectionCapability {
  if (connection.authType === "api-key") {
    return {
      label: "可用于 Responses API",
      detail: "前提是这条 key 具备 api.responses.write 等必要 scopes。"
    };
  }

  if (connection.authType === "codex-oauth") {
    return {
      label: "可用于 Codex Responses",
      detail: "这条连接会调用 chatgpt.com/backend-api/codex/responses。"
    };
  }

  return {
    label: "未支持的连接类型",
    detail: "Codex 会话不再作为 SkillHarbor 的模型连接来源。"
  };
}

export function ModelConnectionView({ connections }: ModelConnectionViewProps) {
  const [items, setItems] = useState(
    connections.filter((connection) => connection.authType !== "codex-session")
  );
  const [selectedMethod, setSelectedMethod] = useState<ConnectionMethod>("codex-oauth");
  const [apiKeyLabel, setApiKeyLabel] = useState("OpenAI API Key");
  const [apiKey, setApiKey] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [isBusy, setIsBusy] = useState(false);
  const [sessionId, setSessionId] = useState("");
  const [authorizeUrl, setAuthorizeUrl] = useState("");
  const [redirectUrl, setRedirectUrl] = useState("");

  const hasConnections = items.length > 0;
  const oauthConnection = items.find(
    (connection) => connection.authType === "codex-oauth" && connection.origin === "saved"
  );
  const oauthRequiresAttention =
    oauthConnection?.state === "expired" || oauthConnection?.state === "reauth_required";

  async function refreshConnections() {
    const response = await fetch("/api/llm/connection");
    const payload = (await response.json()) as { connections: SafeConnection[] };
    setItems(payload.connections.filter((connection) => connection.authType !== "codex-session"));
  }

  function resetFeedback() {
    setMessage("");
    setError("");
  }

  async function startOauthFlow() {
    resetFeedback();
    setIsBusy(true);

    const response = await fetch("/api/llm/codex-oauth/start", {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        mode: "local-callback"
      })
    });

    if (!response.ok) {
      const payload = (await response.json()) as { error?: string };
      setError(payload.error ?? "无法启动 Codex OAuth 授权流程");
      setIsBusy(false);
      return;
    }

    const payload = (await response.json()) as {
      authorizeUrl: string;
      session: { id: string };
    };

    setAuthorizeUrl(payload.authorizeUrl);
    setSessionId(payload.session.id);
    globalThis.open?.(payload.authorizeUrl, "_blank", "noopener,noreferrer");
    setMessage("已打开 OpenAI 登录页。默认会通过本机 localhost:1455 自动完成授权；如果浏览器没有自动返回成功，再手动粘贴完整回调地址。");
    setIsBusy(false);
  }

  async function completeOauthFlow() {
    resetFeedback();
    setIsBusy(true);

    const response = await fetch("/api/llm/codex-oauth/complete", {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        sessionId,
        redirectUrl
      })
    });

    if (!response.ok) {
      const payload = (await response.json()) as { error?: string };
      setError(payload.error ?? "无法完成 Codex OAuth 授权");
      setIsBusy(false);
      return;
    }

    await refreshConnections();
    setRedirectUrl("");
    setMessage("Codex OAuth 已完成。");
    setIsBusy(false);
  }

  useEffect(() => {
    if (!sessionId || oauthConnection?.state === "connected") {
      return;
    }

    let active = true;
    const interval = globalThis.setInterval(async () => {
      try {
        const response = await fetch("/api/llm/connection");
        const payload = (await response.json()) as { connections: SafeConnection[] };
        if (!active) {
          return;
        }

        setItems(payload.connections);
        const connected = payload.connections.find(
          (connection) => connection.authType === "codex-oauth" && connection.origin === "saved"
        );

        if (connected) {
          setMessage("Codex OAuth 已自动完成。");
          setSessionId("");
          setAuthorizeUrl("");
          setRedirectUrl("");
          globalThis.clearInterval(interval);
        }
      } catch {
        // Ignore transient polling failures; manual paste remains available.
      }
    }, 1500);

    return () => {
      active = false;
      globalThis.clearInterval(interval);
    };
  }, [oauthConnection?.state, sessionId]);

  async function saveApiKey() {
    resetFeedback();
    setIsBusy(true);

    const response = await fetch("/api/llm/connection/api-key", {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        accountLabel: apiKeyLabel,
        apiKey
      })
    });

    if (!response.ok) {
      const payload = (await response.json()) as { error?: string };
      setError(payload.error ?? "无法保存 API Key");
      setIsBusy(false);
      return;
    }

    await refreshConnections();
    setApiKey("");
    setMessage("API Key 已保存。");
    setIsBusy(false);
  }

  return (
      <SignalDeck
      eyebrow="Admin"
      title="模型连接"
      lede="为当前项目连接 OpenAI。当前仅支持显式完成的 Codex OAuth，或显式保存的 API Key。"
    >
      <div className="grid two">
        <Panel title="当前连接">
          {hasConnections ? (
            <ul>
              {items.map((connection) => (
                <li key={connection.id}>
                  <strong>{authTypeLabel(connection.authType)}</strong>
                  <div>{connection.accountLabel}</div>
                  <div>{stateLabel(connection.state)}</div>
                  <div>{connection.origin === "detected" ? "来源：本机检测" : "来源：已保存连接"}</div>
                  <div>{capabilityForConnection(connection).label}</div>
                  <div>{capabilityForConnection(connection).detail}</div>
                  {connection.lastError ? <div>{connection.lastError}</div> : null}
                </li>
              ))}
            </ul>
          ) : (
            <p>当前没有可用模型连接</p>
          )}
        </Panel>
        <Panel title="Provider">
          <p>OpenAI</p>
          <p>选择一种 OpenAI 连接方式。当前推荐路径是 Codex OAuth，也可以显式保存 API Key 作为备用连接。</p>
        </Panel>
      </div>
      <div className="grid two">
        <Panel title="连接方式">
          <div className="search-box">
            <button type="button" onClick={() => setSelectedMethod("codex-oauth")}>
              Codex OAuth
            </button>
            <button type="button" onClick={() => setSelectedMethod("api-key")}>
              API Key
            </button>
          </div>
          <p>{methodDescription(selectedMethod)}</p>
          {message ? <p>{message}</p> : null}
          {error ? <p>{error}</p> : null}
        </Panel>
        <Panel title="操作">
          {selectedMethod === "codex-oauth" ? (
            <div className="search-box">
              {oauthRequiresAttention ? (
                <p>
                  {oauthConnection?.state === "expired"
                    ? "当前 Codex OAuth 已过期。系统会先尝试自动刷新；如果仍不可用，请重新授权。"
                    : "当前 Codex OAuth 需要重新授权。请重新打开 OpenAI 登录页完成授权。"}
                </p>
              ) : null}
              <button type="button" onClick={startOauthFlow} disabled={isBusy}>
                打开 OpenAI 登录页
              </button>
              {authorizeUrl ? (
                <>
                  <label htmlFor="authorize-url">授权地址</label>
                  <input id="authorize-url" aria-label="授权地址" value={authorizeUrl} readOnly />
                  <label htmlFor="callback-url">回调地址</label>
                  <input
                    id="callback-url"
                    aria-label="回调地址"
                    value={redirectUrl}
                    onChange={(event) => setRedirectUrl(event.target.value)}
                  />
                  <button
                    type="button"
                    onClick={completeOauthFlow}
                    disabled={isBusy || !sessionId || !redirectUrl.trim()}
                  >
                    完成 Codex OAuth 授权
                  </button>
                </>
              ) : null}
            </div>
          ) : null}

          {selectedMethod === "api-key" ? (
            <div className="search-box">
              <label htmlFor="api-key-label">连接名称</label>
              <input
                id="api-key-label"
                aria-label="连接名称"
                value={apiKeyLabel}
                onChange={(event) => setApiKeyLabel(event.target.value)}
              />
              <label htmlFor="api-key-value">API Key</label>
              <input
                id="api-key-value"
                aria-label="API Key"
                type="password"
                value={apiKey}
                onChange={(event) => setApiKey(event.target.value)}
              />
              <button
                type="button"
                onClick={saveApiKey}
                disabled={isBusy || !apiKey.trim()}
              >
                保存 API Key
              </button>
            </div>
          ) : null}
        </Panel>
      </div>
    </SignalDeck>
  );
}
