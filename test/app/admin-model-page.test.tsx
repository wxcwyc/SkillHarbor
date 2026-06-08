import React from "react";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test } from "vitest";

import AdminModelPage from "../../app/admin/model/page";
import { clearSharedDatabaseForTests, getSharedDatabase } from "../../src/db/shared";
import { makeStoredConnection } from "../../src/llm/auth/store";

const tempDirs: string[] = [];
const originalHome = process.env.HOME;

function useTempSharedDb() {
  const dir = mkdtempSync(join(tmpdir(), "skillharbor-admin-page-"));
  tempDirs.push(dir);
  process.env.SKILLHARBOR_DB_PATH = join(dir, "skillharbor.sqlite");
  clearSharedDatabaseForTests();
}

afterEach(() => {
  cleanup();
  clearSharedDatabaseForTests();
  delete process.env.SKILLHARBOR_DB_PATH;
  process.env.HOME = originalHome;

  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe("admin model page", () => {
  test("renders persisted model connections on initial load", async () => {
    useTempSharedDb();

    const db = getSharedDatabase();
    db.upsertLlmConnection(
      makeStoredConnection({
        authType: "codex-oauth",
        accountLabel: "browser-login",
        accessToken: "access_123"
      })
    );

    render(await AdminModelPage());

    expect(screen.getByText("已通过 Codex OAuth 连接")).toBeInTheDocument();
    expect(screen.getByText("browser-login")).toBeInTheDocument();
    expect(screen.getByText("YouTube AI 能力")).toBeInTheDocument();
    expect(
      screen.getByText("当前 YouTube AI 会优先尝试复用项目里的 OpenAI 连接。实际摘要、翻译和高光能力请以下方测试结果为准。")
    ).toBeInTheDocument();
  });

  test("does not render detected codex session on initial load", async () => {
    useTempSharedDb();

    const homeDir = mkdtempSync(join(tmpdir(), "skillharbor-admin-home-"));
    tempDirs.push(homeDir);
    mkdirSync(join(homeDir, ".codex"), { recursive: true });
    const accessToken = [
      "header",
      Buffer.from(
        JSON.stringify({
          "https://api.openai.com/auth": {
            chatgpt_account_id: "acct_123"
          }
        })
      ).toString("base64url"),
      "sig"
    ].join(".");
    writeFileSync(
      join(homeDir, ".codex", "auth.json"),
      JSON.stringify({
        email: "demo@example.com",
        tokens: {
          access_token: accessToken,
          refresh_token: "session-refresh-token"
        }
      })
    );
    process.env.HOME = homeDir;

    render(await AdminModelPage());

    expect(screen.queryByText("已通过 Codex 会话连接")).toBeNull();
    expect(screen.queryByText("demo@example.com")).toBeNull();
  });
});
