import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { ModelConnectionView } from "../../src/ui/model-connection/model-connection-view";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

beforeEach(() => {
  vi.useRealTimers();
});

describe("model connection page", () => {
  test("shows oauth and api-key methods without exposing codex session", () => {
    render(
      <ModelConnectionView
        connections={[
          {
            id: "conn_1",
            provider: "openai",
            authType: "codex-oauth",
            accountLabel: "acct_123",
            state: "connected",
            scopes: ["model:read"],
            createdAt: "2026-03-12T10:00:00.000Z",
            updatedAt: "2026-03-12T10:00:00.000Z",
            origin: "saved"
          }
        ]}
      />
    );

    expect(screen.getByRole("heading", { name: "模型连接" })).toBeInTheDocument();
    expect(screen.getByText("已通过 Codex OAuth 连接")).toBeInTheDocument();
    expect(screen.getByText("OpenAI")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Codex OAuth" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "API Key" })).toBeInTheDocument();
    expect(screen.queryByText("已通过 Codex 会话连接")).toBeNull();
    expect(screen.queryByRole("button", { name: "使用 Codex 会话" })).toBeNull();
  });

  test("shows missing state when no connection is available", () => {
    render(<ModelConnectionView connections={[]} />);

    expect(screen.getByText("当前没有可用模型连接")).toBeInTheDocument();
    expect(
      screen.getByText(
        "选择一种 OpenAI 连接方式。当前推荐路径是 Codex OAuth，也可以显式保存 API Key 作为备用连接。"
      )
    ).toBeInTheDocument();
  });

  test("does not render detected codex session candidates", () => {
    render(
      <ModelConnectionView
        connections={[
          {
            id: "detected_codex-session",
            provider: "openai",
            authType: "codex-session",
            accountLabel: "demo@example.com",
            state: "connected",
            scopes: ["model:read"],
            createdAt: "2026-03-12T10:00:00.000Z",
            updatedAt: "2026-03-12T10:00:00.000Z",
            origin: "detected"
          }
        ]}
      />
    );

    expect(screen.queryByText("demo@example.com")).toBeNull();
    expect(screen.queryByText("已通过 Codex 会话连接")).toBeNull();
    expect(screen.queryByRole("button", { name: "使用 Codex 会话" })).toBeNull();
  });

  test("starts real codex oauth flow and refreshes connection state after completion", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          authorizeUrl: "https://auth.openai.com/oauth/authorize?client_id=app_EMoamEEZ73f0CkXaXp7hrann&state=test",
          session: {
            id: "session_1",
            oauthState: "state_1"
          }
        })
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          ok: true,
          connectionId: "conn_1",
          accountLabel: "acct_123"
        })
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          connections: [
            {
              id: "conn_1",
              provider: "openai",
              authType: "codex-oauth",
              accountLabel: "acct_123",
              state: "connected",
              scopes: ["openid profile email offline_access"],
              createdAt: "2026-03-12T10:00:00.000Z",
              updatedAt: "2026-03-12T10:00:00.000Z",
              origin: "saved"
            }
          ]
        })
      });
    const windowOpen = vi.fn();

    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("open", windowOpen);

    render(<ModelConnectionView connections={[]} />);

    fireEvent.click(screen.getByRole("button", { name: "Codex OAuth" }));
    fireEvent.click(screen.getByRole("button", { name: "打开 OpenAI 登录页" }));

    expect(await screen.findByDisplayValue(/client_id=app_EMoamEEZ73f0CkXaXp7hrann/)).toBeInTheDocument();
    expect(windowOpen).toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("回调地址"), {
      target: {
        value: "http://localhost:1455/auth/callback?code=abc123&state=state_1"
      }
    });
    fireEvent.click(screen.getByRole("button", { name: "完成 Codex OAuth 授权" }));

    await waitFor(() => {
      expect(screen.getByText("已通过 Codex OAuth 连接")).toBeInTheDocument();
    });
    expect(screen.getByText("acct_123")).toBeInTheDocument();
  });

  test("keeps polling oauth completion even when an existing oauth connection is expired", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          authorizeUrl: "https://auth.openai.com/oauth/authorize?client_id=app_EMoamEEZ73f0CkXaXp7hrann&state=test",
          session: {
            id: "session_2",
            oauthState: "state_2"
          }
        })
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          connections: [
            {
              id: "conn_1",
              provider: "openai",
              authType: "codex-oauth",
              accountLabel: "acct_456",
              state: "connected",
              scopes: ["openid profile email offline_access"],
              createdAt: "2026-03-12T10:00:00.000Z",
              updatedAt: "2026-03-12T10:00:00.000Z",
              origin: "saved"
            }
          ]
        })
      });
    const windowOpen = vi.fn();
    const setIntervalSpy = vi
      .spyOn(globalThis, "setInterval")
      .mockImplementation((((handler: TimerHandler) => {
        queueMicrotask(() => {
          if (typeof handler === "function") {
            void handler();
          }
        });
        return 1 as unknown as ReturnType<typeof setInterval>;
      }) as unknown) as typeof globalThis.setInterval);
    const clearIntervalSpy = vi
      .spyOn(globalThis, "clearInterval")
      .mockImplementation(() => {});

    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("open", windowOpen);

    render(
      <ModelConnectionView
        connections={[
          {
            id: "conn_old",
            provider: "openai",
            authType: "codex-oauth",
            accountLabel: "acct_old",
            state: "expired",
            scopes: ["openid profile email offline_access"],
            createdAt: "2026-03-12T10:00:00.000Z",
            updatedAt: "2026-03-12T10:00:00.000Z",
            origin: "saved",
            lastError: "token expired"
          }
        ]}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "Codex OAuth" }));
    fireEvent.click(screen.getByRole("button", { name: "打开 OpenAI 登录页" }));

    await waitFor(() => {
      expect(screen.getByText("acct_456")).toBeInTheDocument();
    });
    expect(fetchMock).toHaveBeenNthCalledWith(2, "/api/llm/connection");
    expect(setIntervalSpy).toHaveBeenCalled();
    expect(clearIntervalSpy).toHaveBeenCalled();
  });

  test("saves an api key connection", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ ok: true })
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          connections: [
            {
              id: "conn_2",
              provider: "openai",
              authType: "api-key",
              accountLabel: "Primary OpenAI Key",
              state: "connected",
              scopes: ["model:read"],
              createdAt: "2026-03-12T10:00:00.000Z",
              updatedAt: "2026-03-12T10:00:00.000Z",
              origin: "saved"
            }
          ]
        })
      });

    vi.stubGlobal("fetch", fetchMock);

    render(<ModelConnectionView connections={[]} />);

    fireEvent.click(screen.getByRole("button", { name: "API Key" }));
    fireEvent.change(screen.getByLabelText("连接名称"), {
      target: { value: "Primary OpenAI Key" }
    });
    fireEvent.change(screen.getByLabelText("API Key"), {
      target: { value: "sk-demo" }
    });
    fireEvent.click(screen.getByRole("button", { name: "保存 API Key" }));

    await waitFor(() => {
      expect(screen.getByText("已通过 API Key 连接")).toBeInTheDocument();
    });
    expect(screen.getByText("可用于 Responses API")).toBeInTheDocument();

    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      "/api/llm/connection/api-key",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          accountLabel: "Primary OpenAI Key",
          apiKey: "sk-demo"
        })
      })
    );
  });
});
