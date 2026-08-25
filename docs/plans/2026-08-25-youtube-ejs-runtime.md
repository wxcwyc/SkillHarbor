# YouTube EJS Runtime Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 让 YouTube 在线视频探测和片段下载统一启用 Node EJS 挑战求解，并使用已验证的播放器客户端组合。

**Architecture:** 在现有 `yt-dlp-runner` 命令构造边界维护一份共享的 YouTube 兼容参数，同时注入 inspect 和 section download 命令。现有 Cookie、resolver、FFmpeg 和本地上传数据流保持不变。

**Tech Stack:** TypeScript、Node.js 22、yt-dlp、Vitest、FFmpeg/ffprobe

---

### Task 1: 用测试锁定两类命令的 EJS 参数

**Files:**
- Modify: `test/video/yt-dlp-runner.test.ts`

**Step 1: Write the failing test**

在现有命令构造测试中分别断言 inspect 和 section 命令包含：

```ts
expect(command.args).toEqual(expect.arrayContaining([
  "--js-runtimes",
  "node",
  "--extractor-args",
  "youtube:player_client=default,web_embedded",
]));
```

保留 Cookie 参数断言，证明新参数不会替代认证配置。

**Step 2: Run test to verify it fails**

Run: `pnpm exec vitest run test/video/yt-dlp-runner.test.ts`

Expected: FAIL，因为现有命令尚未包含 `--js-runtimes` 和 `--extractor-args`。

**Step 3: Commit the failing test**

```bash
git add test/video/yt-dlp-runner.test.ts
git commit -m "test(视频): 覆盖YouTube EJS运行参数"
```

### Task 2: 在共享命令边界启用 Node EJS

**Files:**
- Modify: `src/video/materialization/yt-dlp-runner.ts`

**Step 1: Write minimal implementation**

定义不可变的共享参数并分别加入 inspect 和 section 命令：

```ts
const YOUTUBE_RUNTIME_ARGS = [
  "--js-runtimes", "node",
  "--extractor-args", "youtube:player_client=default,web_embedded",
] as const;
```

不增加环境变量、不移除 `--ignore-config`，也不改变 Cookie 参数位置之外的行为。

**Step 2: Run focused tests**

Run: `pnpm exec vitest run test/video/yt-dlp-runner.test.ts test/video/materialization-runtime.test.ts`

Expected: PASS。

**Step 3: Commit implementation**

```bash
git add src/video/materialization/yt-dlp-runner.ts
git commit -m "fix(视频): 启用YouTube EJS挑战求解"
```

### Task 3: 更新运维说明并完成回归验证

**Files:**
- Modify: `docs/video-materialization-operations.md`

**Step 1: Update operations documentation**

说明 Node.js 22 是 YouTube EJS challenge solver 的运行依赖；项目会固定传入 `--js-runtimes node` 和已验证的播放器客户端组合。注明 Cookie 仍是登录认证凭据，PO Token Provider 暂不需要。

**Step 2: Run regression tests**

Run:

```bash
pnpm exec vitest run test/video test/ui/video-slice-panel.test.tsx
pnpm exec tsc --noEmit
git diff --check
```

Expected: 全部通过。

**Step 3: Run real YouTube verification**

使用部署 Cookie 调用项目构造出的等价参数，下载目标视频 0–5 秒到 `/tmp`，然后运行：

```bash
ffprobe -v error -show_entries format=duration,size -show_entries stream=codec_type,codec_name,width,height -of json <output>
```

Expected: 约 5 秒、最高 720p，且同时包含视频和音频流。验证后删除临时文件。

**Step 4: Commit documentation**

```bash
git add docs/video-materialization-operations.md
git commit -m "docs(视频): 补充YouTube EJS运行要求"
```

**Step 5: Review and integrate**

检查仅修改计划内文件；完成代码评审后快进合并到 `master`，保留 `master` 上用户已有的未提交文件。
