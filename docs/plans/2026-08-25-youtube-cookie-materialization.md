# YouTube Cookie Materialization Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 为 YouTube 在线片段物化增加安全的 Cookie 文件支持、可定位的认证错误和原任务重试能力。

**Architecture:** Worker 从 `YT_DLP_COOKIES_PATH` 读取唯一 Cookie 文件引用，在启动时校验后注入通用 materialization runtime。yt-dlp runner 为 inspect 和 section download 统一追加 `--cookies`，并把 YouTube 登录验证错误转成稳定错误码；业务 Store 和 API 只保存错误码，不保存 Cookie 路径或内容。

**Tech Stack:** TypeScript、Node.js `execFile`/`fs`、yt-dlp、Vitest、React。

---

### Task 1: Cookie 参数与文件校验

**Files:**
- Modify: `test/video/yt-dlp-runner.test.ts`
- Modify: `src/video/materialization/yt-dlp-runner.ts`

**Step 1: Write the failing tests**

增加测试证明：

```ts
expect(buildYtDlpInspectCommand({ sourceUrl, cookiesPath: "/run/secrets/youtube.txt" }).args)
  .toContainSequence(["--cookies", "/run/secrets/youtube.txt"]);
expect(buildYtDlpSectionCommand({ ...section, cookiesPath: "/run/secrets/youtube.txt" }).args)
  .toContainSequence(["--cookies", "/run/secrets/youtube.txt"]);
expect(() => validateYtDlpCookiesFile(validPath)).not.toThrow();
expect(() => validateYtDlpCookiesFile(invalidPath)).toThrow("cookie_file_unavailable");
```

同时覆盖不存在、目录、不可识别头和合法 `# Netscape HTTP Cookie File`。

**Step 2: Run test to verify it fails**

Run: `pnpm vitest run test/video/yt-dlp-runner.test.ts`

Expected: FAIL，因为 command input 尚无 `cookiesPath`，校验函数不存在。

**Step 3: Write minimal implementation**

在 runner 中增加：

```ts
type YtDlpAuthOptions = { cookiesPath?: string };

function cookieArgs(cookiesPath?: string) {
  return cookiesPath ? ["--cookies", cookiesPath] : [];
}

export function validateYtDlpCookiesFile(cookiesPath: string) {
  // 普通文件、R_OK | W_OK、首行是 Netscape/HTTP Cookie File，否则抛 cookie_file_unavailable。
}
```

将 `cookiesPath` 加入 inspect 与 section input，并只以参数数组传递。

**Step 4: Run test to verify it passes**

Run: `pnpm vitest run test/video/yt-dlp-runner.test.ts`

Expected: PASS。

### Task 2: Runtime 统一透传 Cookie

**Files:**
- Modify: `test/video/materialization-runtime.test.ts`
- Modify: `src/video/materialization/runtime.ts`
- Modify: `src/video/materialization/resolvers/youtube.ts`

**Step 1: Write the failing test**

构造带 `ytDlpCookiesPath` 的 runtime，分别捕获 resolver inspect 和 `downloadSection` 输入，断言二者收到同一路径。

**Step 2: Run test to verify it fails**

Run: `pnpm vitest run test/video/materialization-runtime.test.ts test/video/youtube-materialization-resolver.test.ts`

Expected: FAIL，因为 runtime 只透传 `ytDlpPath`。

**Step 3: Write minimal implementation**

为 `createMaterializationExecutorDependencies` 和 `createDefaultOnlineMediaResolverRegistry` 增加 `ytDlpCookiesPath?: string`，resolver 的默认 inspect 调用 `inspectWithYtDlp(sourceUrl, { binaryPath, cookiesPath })`，fetch 调用 `downloadSectionWithYtDlp` 时传递同一路径。

**Step 4: Run test to verify it passes**

Run: `pnpm vitest run test/video/materialization-runtime.test.ts test/video/youtube-materialization-resolver.test.ts`

Expected: PASS。

### Task 3: 认证错误稳定分类

**Files:**
- Modify: `test/video/yt-dlp-runner.test.ts`
- Modify: `test/video/materialization-executor.test.ts`
- Modify: `src/video/materialization/yt-dlp-runner.ts`
- Modify: `src/video/materialization/executor.ts`
- Modify: `src/video/materialization/types.ts`

**Step 1: Write the failing tests**

模拟 execFile 错误的 `stderr` 包含 `Sign in to confirm you’re not a bot`，断言 runner 抛出的错误对象 `code === "youtube_auth_required"`；再断言 executor 把该码持久化到 segment，而不是降级成 `resolver_failed`。测试只断言稳定错误码，不能快照原始 Cookie 或完整 stderr。

**Step 2: Run tests to verify they fail**

Run: `pnpm vitest run test/video/yt-dlp-runner.test.ts test/video/materialization-executor.test.ts`

Expected: FAIL，当前 executor 会映射成 `resolver_failed`。

**Step 3: Write minimal implementation**

扩展 `MaterializationErrorCode`：

```ts
| "youtube_auth_required"
| "cookie_file_unavailable"
```

runner 仅检查错误对象的 message/stderr 是否包含 YouTube 官方认证提示，匹配时抛带稳定 `code` 的脱敏错误；executor 只接受已知 materialization 错误码，其余仍按阶段映射。

**Step 4: Run tests to verify they pass**

Run: `pnpm vitest run test/video/yt-dlp-runner.test.ts test/video/materialization-executor.test.ts`

Expected: PASS。

### Task 4: Worker 配置与安全日志

**Files:**
- Modify: `.env.example`
- Modify: `scripts/video-materialization-worker.ts`
- Modify: `docs/video-materialization-operations.md`

**Step 1: Add configuration behavior**

Worker 读取 `YT_DLP_COOKIES_PATH`；配置时先调用 `validateYtDlpCookiesFile`，再创建 dependencies。启动日志只输出：

```text
[video-materialization-worker] yt-dlp <version>; cookies=configured; mode=continuous
```

不得输出路径。未配置时输出 `cookies=disabled`。

**Step 2: Update operator documentation**

记录 Cookie 文件必须为 Netscape 格式、首次手动导出、yt-dlp 会原位回写、文件权限建议、失效后的重新导出和 Worker 重启步骤。删除“不支持 Cookie”的旧描述，保留“不自动读取浏览器登录态、不绕过 DRM”。

**Step 3: Verify static checks**

Run: `pnpm exec tsc --noEmit && git diff --check`

Expected: exit 0。

### Task 5: UI 认证提示与重试

**Files:**
- Modify: `test/ui/video-slice-panel.test.tsx`
- Modify: `src/ui/clip/video-slice-panel.tsx`

**Step 1: Write the failing test**

恢复一个 `failed` job，其 segment 带 `errorCode: "youtube_auth_required"`，断言页面显示“需要配置或更新 YouTube Cookie”，并仍显示“重试下载”按钮。

**Step 2: Run test to verify it fails**

Run: `pnpm vitest run test/ui/video-slice-panel.test.tsx`

Expected: FAIL，当前只显示“失败”。

**Step 3: Write minimal implementation**

状态文案优先读取 segment.errorCode：`youtube_auth_required` 映射为“Cookie 缺失或失效”，其他错误保持现有文案；不向 UI 返回路径或 stderr。

**Step 4: Run test to verify it passes**

Run: `pnpm vitest run test/ui/video-slice-panel.test.tsx`

Expected: PASS。

### Task 6: 回归与真实任务验证

**Files:**
- Verify only

**Step 1: Run focused regression**

Run:

```bash
pnpm vitest run test/video/yt-dlp-runner.test.ts test/video/youtube-materialization-resolver.test.ts test/video/materialization-runtime.test.ts test/video/materialization-executor.test.ts test/video/materialization-worker.test.ts test/app/video-materializations-route.test.ts test/ui/video-slice-panel.test.tsx
pnpm exec tsc --noEmit
git diff --check
```

Expected: all tests pass; TypeScript and whitespace checks exit 0。

**Step 2: Validate the authorized YouTube URL**

配置有效 Cookie 文件后重启 Worker，在切片页点击“重试下载”。验证四个 segment 都进入 `ready`，每个 storage file 存在并可由 ffprobe 检测音视频流。不得在测试输出或交付记录中展示 Cookie 内容。
