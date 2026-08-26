# 在线切片预览与内容自适应配音 Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 让已物化的在线视频切片可安全预览并生成缩略图，让当前方案的最终成片可恢复预览，同时按内容类型和运营目标推荐可人工覆盖的配音模式、音色与语速。

**Architecture:** 服务端只通过受控媒体路由投影已就绪的物化片段，前端把线上切片的原始时间域映射为本地片段的零起点时间域；配音策略由纯函数集中计算并持久化到 OutputPlan，生成、配音和渲染阶段只消费该策略。现有本地上传资产继续使用原文件和原时间戳，不进入线上物化预览分支。

**Tech Stack:** Next.js App Router、React 19、TypeScript、Vitest、Testing Library、FFmpeg/ffprobe、JSON stores

---

## 成功标准

- 已就绪的线上物化片段支持完整请求和 HTTP Range 请求，且不能读取物化目录外的文件。
- 内容切片卡片显示物化片段首帧；点击卡片后播放器从该片段的本地 `0` 秒开始播放。
- 本地上传视频仍按源视频时间戳预览，既有测试不回归。
- 当前 OutputPlan 的最新成功视频产物在生成后和刷新后都能预览，其他方案的产物不会串入。
- 配音策略能区分 `original`、`commentary`、`replacement`，系统建议可被用户覆盖且不会被后续自动计算覆盖。
- 教程、知识、访谈默认保留原声；游戏与生活类默认短评；种草默认替换配音。
- `original` 不调用 TTS；`commentary` 允许旁白自然提前结束；`replacement` 继续执行严格时长校验。
- TTS 失败时渲染保留原声完成，并返回明确降级信息。
- 相关定向测试、TypeScript 检查和构建通过。

## Task 1：为物化片段增加安全媒体投影

**Files:**

- Create: `app/api/video/materialized-segments/[segmentId]/route.ts`
- Create: `test/app/video-materialized-segment-route.test.ts`
- Modify: `app/api/video/materializations/route.ts`
- Modify: `test/app/video-materializations-route.test.ts`

**Step 1: 写失败测试**

- 覆盖 ready 片段完整响应：`200`、`video/mp4`、`Accept-Ranges`。
- 覆盖 `Range: bytes=0-3`：`206`、正确 `Content-Range` 和字节。
- 覆盖非 ready、文件缺失、越界 Range、物化根目录外路径。
- 断言 materialization GET 只给 ready 片段返回 `playbackUrl` 和 `thumbnailUrl`，不返回 `storagePath`。

**Step 2: 运行测试确认 RED**

Run: `npm test -- test/app/video-materialized-segment-route.test.ts test/app/video-materializations-route.test.ts`

Expected: 路由不存在或响应没有公开 URL，测试失败。

**Step 3: 最小实现**

- 用 `getMaterializedSegment(segmentId)` 查服务端记录。
- 仅允许 `status === "ready"`、文件存在且规范化路径位于 `VIDEOOPS_DATA_DIR/media/materialized` 内。
- 复用当前 artifact 路由的 Range 语义；无效或越界 Range 返回 `416`。
- materialization GET 只组装受控 URL，不暴露文件系统路径。

**Step 4: 运行测试确认 GREEN**

Run: `npm test -- test/app/video-materialized-segment-route.test.ts test/app/video-materializations-route.test.ts`

**Step 5: 提交**

```bash
git add app/api/video/materialized-segments/[segmentId]/route.ts app/api/video/materializations/route.ts test/app/video-materialized-segment-route.test.ts test/app/video-materializations-route.test.ts
git commit -m "feat(视频): 提供在线切片安全预览地址"
```

## Task 2：从物化片段生成缩略图

**Files:**

- Modify: `src/video/slice-thumbnail.ts`
- Modify: `app/api/video/slice-thumbnail/route.ts`
- Modify: `test/video/slice-thumbnail.test.ts`
- Modify: `test/app/video-slice-thumbnail-route.test.ts`

**Step 1: 写失败测试**

- `segmentId` 指向 ready 文件时，从片段开头附近提取 JPEG。
- 非 ready、缺失文件或越界路径不能读取。
- 无物化帧时仍按“平台封面 → 404/前端占位图”降级。
- 保留本地上传按 `assetId + timestampMs` 截帧的既有行为。

**Step 2: 运行测试确认 RED**

Run: `npm test -- test/video/slice-thumbnail.test.ts test/app/video-slice-thumbnail-route.test.ts`

**Step 3: 最小实现**

- 路由接受可选 `segmentId`，有值时优先解析物化片段。
- 仅把经过目录边界验证的 ready 文件交给现有 FFmpeg 截帧逻辑。
- 缓存键包含片段 ID/更新时间，防止片段重试后复用旧图。

**Step 4: 运行测试确认 GREEN**

Run: `npm test -- test/video/slice-thumbnail.test.ts test/app/video-slice-thumbnail-route.test.ts`

**Step 5: 提交**

```bash
git add src/video/slice-thumbnail.ts app/api/video/slice-thumbnail/route.ts test/video/slice-thumbnail.test.ts test/app/video-slice-thumbnail-route.test.ts
git commit -m "feat(视频): 使用在线切片首帧作为缩略图"
```

## Task 3：把物化状态和预览信息传给切片界面

**Files:**

- Modify: `src/ui/clip/video-slice-panel.tsx`
- Modify: `src/ui/clip/slice-preview-list.tsx`
- Modify: `test/ui/video-slice-panel.test.tsx`
- Modify: `test/ui/slice-preview-list.test.tsx`

**Step 1: 写失败测试**

- ready 片段卡片使用服务端 `thumbnailUrl`。
- 点击 ready 片段回调携带 `playbackUrl`、原始起止时间和片段时长。
- 未就绪片段显示明确状态且不提供本地预览。
- materialization 轮询成功后更新每个 slice 的展示数据。

**Step 2: 运行测试确认 RED**

Run: `npm test -- test/ui/video-slice-panel.test.tsx test/ui/slice-preview-list.test.tsx`

**Step 3: 最小实现**

- 新增一个局部的 `MaterializedSlicePreview` 展示类型，不修改持久化 Slice 结构。
- 通过 `materializedSegmentId` 建立 slice 与公开 segment 响应的映射。
- 缩略图保持错误占位和可访问文本。

**Step 4: 运行测试确认 GREEN**

Run: `npm test -- test/ui/video-slice-panel.test.tsx test/ui/slice-preview-list.test.tsx`

**Step 5: 提交**

```bash
git add src/ui/clip/video-slice-panel.tsx src/ui/clip/slice-preview-list.tsx test/ui/video-slice-panel.test.tsx test/ui/slice-preview-list.test.tsx
git commit -m "feat(视频): 在切片卡片展示物化预览"
```

## Task 4：点击线上切片时从本地片段零点播放

**Files:**

- Modify: `src/ui/clip/video-editor.tsx`
- Modify: `test/ui/video-editor.test.tsx`

**Step 1: 写失败测试**

- 点击 ready 在线片段后主播放器使用 `playbackUrl`，当前时间从 `0` 开始。
- UI 仍显示该片段在源视频中的原始时间范围。
- 切换片段时重置本地播放时间，并在片段结束时暂停。
- 本地上传片段仍使用原 asset URL 并 seek 到源 `startMs`。

**Step 2: 运行测试确认 RED**

Run: `npm test -- test/ui/video-editor.test.tsx`

**Step 3: 最小实现**

- 增加仅用于播放器的 `selectedMaterializedPreview` 状态。
- 在线 ready 分支渲染现有 `VideoPreview`，不再依赖平台 iframe seek。
- 时间显示通过 `sourceStartMs + localCurrentMs` 映射回源时间域。
- 离开切片阶段或选择非物化片段时清理该状态。

**Step 4: 运行测试确认 GREEN**

Run: `npm test -- test/ui/video-editor.test.tsx test/ui/video-slice-panel.test.tsx`

**Step 5: 提交**

```bash
git add src/ui/clip/video-editor.tsx test/ui/video-editor.test.tsx
git commit -m "feat(视频): 点击在线切片即可本地预览"
```

## Task 5：稳定恢复当前方案的最终成片预览

**Files:**

- Modify: `src/ui/clip/video-editor.tsx`
- Modify: `test/ui/video-editor.test.tsx`
- Modify if required: `app/api/video/renders/route.ts`
- Modify if required: `test/app/video-renders-route.test.ts`

**Step 1: 写失败测试**

- 生成完成后立即切到最终成片播放器并使用 video artifact 的 `downloadUrl`。
- 刷新时只恢复当前 OutputPlan、当前 revision 的最新 completed render。
- 产物文件缺失、其他 plan 或旧 revision 均不恢复。

**Step 2: 运行测试确认 RED**

Run: `npm test -- test/ui/video-editor.test.tsx test/app/video-renders-route.test.ts`

**Step 3: 最小实现**

- 优先修正前端选择/恢复逻辑；只有现有列表顺序无法保证“最新”时才调整 renders API 排序。
- 不新增第二套成片媒体路由，继续使用已支持 Range 的 artifact 路由。
- 失败时显示可操作错误，不吞掉当前 plan 的恢复异常。

**Step 4: 运行测试确认 GREEN**

Run: `npm test -- test/ui/video-editor.test.tsx test/app/video-renders-route.test.ts test/app/video-render-route.test.ts`

**Step 5: 提交**

```bash
git add src/ui/clip/video-editor.tsx test/ui/video-editor.test.tsx app/api/video/renders/route.ts test/app/video-renders-route.test.ts
git commit -m "fix(视频): 恢复当前方案的最终成片预览"
```

## Task 6：建立集中、可测试的配音推荐策略

**Files:**

- Create: `src/video/voiceover/policy.ts`
- Create: `test/video/voiceover-policy.test.ts`
- Modify: `src/video/output-plan/types.ts`
- Modify: `src/video/campaign/types.ts`

**Step 1: 写失败测试**

- 覆盖设计矩阵全部内容类型的 mode、voice、speed、音量。
- 覆盖 education、entertainment、conversion/seeding、growth、brand 修正规则。
- 低置信度和 unknown 返回 `original`。
- 已有 `user_override` 输入原样返回，不被系统建议覆盖。

**Step 2: 运行测试确认 RED**

Run: `npm test -- test/video/voiceover-policy.test.ts`

**Step 3: 最小实现**

- 定义 `VoiceoverMode` 和 `VoiceoverStrategy`。
- 用单个纯函数接收 `contentType`、`confidence`、`objective`、可选 override。
- 返回 mode、voice、speed、originalVolume、voiceoverVolume、reason、version。
- 不在 UI、planner、render 中复制判断矩阵。

**Step 4: 运行测试确认 GREEN**

Run: `npm test -- test/video/voiceover-policy.test.ts`

**Step 5: 提交**

```bash
git add src/video/voiceover/policy.ts src/video/output-plan/types.ts src/video/campaign/types.ts test/video/voiceover-policy.test.ts
git commit -m "feat(视频): 建立内容自适应配音策略"
```

## Task 7：在方案生成和存储中持久化配音策略

**Files:**

- Modify: `src/video/campaign/planner.ts`
- Modify: `src/video/campaign/narration.ts`
- Modify: `src/video/output-plan/store.ts`
- Modify: `test/video/campaign-planner.test.ts`
- Modify: `test/video/campaign-narration.test.ts`
- Modify: `test/video/output-plan-store.test.ts`

**Step 1: 写失败测试**

- game/growth 生成 commentary 策略和短评旁白。
- knowledge/education 默认 original，timeline narration 为空。
- seeding/conversion 生成 replacement 策略和连续旁白。
- 存储旧 OutputPlan 时安全归一化；用户 override 更新后再次读取保持不变。

**Step 2: 运行测试确认 RED**

Run: `npm test -- test/video/campaign-planner.test.ts test/video/campaign-narration.test.ts test/video/output-plan-store.test.ts`

**Step 3: 最小实现**

- planner 在已有 portrait/brief 边界调用策略函数。
- `original` 不生成旁白项；`commentary` 只生成一个位于前半段、覆盖约 35–65% 的短评；`replacement` 保持连续旁白。
- OutputPlan 保存 `voiceoverMode` 和 `voiceoverStrategy`，人工编辑标记为 `user_override`。
- 兼容旧数据：有旁白的旧方案按 replacement 读取，无旁白按 original 读取，不改写历史文件。

**Step 4: 运行测试确认 GREEN**

Run: `npm test -- test/video/campaign-planner.test.ts test/video/campaign-narration.test.ts test/video/output-plan-store.test.ts`

**Step 5: 提交**

```bash
git add src/video/campaign/planner.ts src/video/campaign/narration.ts src/video/output-plan/store.ts test/video/campaign-planner.test.ts test/video/campaign-narration.test.ts test/video/output-plan-store.test.ts
git commit -m "feat(视频): 按内容类型生成配音方案"
```

## Task 8：让 TTS 与渲染按配音模式执行

**Files:**

- Modify: `src/video/voiceover/generation.ts`
- Modify: `src/video/voiceover/service.ts`
- Modify: `src/video/render/service.ts`
- Modify: `test/video/voiceover-generation.test.ts`
- Modify: `test/video/voiceover-service.test.ts`
- Modify: `test/video/render-service.test.ts`

**Step 1: 写失败测试**

- original 方案不排队、不调用 TTS。
- commentary 的短音频在其旁白窗口内合法，不再套用 replacement 的 80% 覆盖要求。
- replacement 过短/过长仍按现有规则失败。
- TTS 失败时 render 继续使用原声并完成，job 标记 degraded 且保留原因。
- original 但源素材没有音轨时返回明确警告，不静默切换配音模式。

**Step 2: 运行测试确认 RED**

Run: `npm test -- test/video/voiceover-generation.test.ts test/video/voiceover-service.test.ts test/video/render-service.test.ts`

**Step 3: 最小实现**

- voiceover route/service 根据 OutputPlan mode 决定跳过、短评或连续配音。
- 时长校验接收 mode，commentary 只验证自身窗口和允许的播放速率。
- render 以 mode 决定 narration 是否是硬依赖；失败时清空 AI 音轨输入并保留原声音量。
- 错误日志只输出失败、降级、关键标识和原因，不增加成功噪声。

**Step 4: 运行测试确认 GREEN**

Run: `npm test -- test/video/voiceover-generation.test.ts test/video/voiceover-service.test.ts test/video/render-service.test.ts test/app/video-output-plan-voiceover-route.test.ts`

**Step 5: 提交**

```bash
git add src/video/voiceover/generation.ts src/video/voiceover/service.ts src/video/render/service.ts test/video/voiceover-generation.test.ts test/video/voiceover-service.test.ts test/video/render-service.test.ts
git commit -m "fix(视频): 按配音模式执行生成与降级渲染"
```

## Task 9：提供系统建议和人工覆盖界面

**Files:**

- Modify: `src/ui/clip/video-editor-output-panel.tsx`
- Modify: `src/ui/clip/video-editor.tsx`
- Modify: `src/ui/clip/output-plan-editor-state.ts`
- Modify: `test/ui/video-editor-output-panel.test.tsx`
- Modify: `test/ui/video-editor.test.tsx`
- Modify: `test/ui/output-plan-editor-state.test.ts`

**Step 1: 写失败测试**

- 显示当前模式、系统推荐原因、音色、语速和两路音量。
- 用户切换模式或音色/语速后保存 `user_override`。
- 切换语言或重新打开方案不会覆盖人工选择。
- original 隐藏/禁用无意义的 AI 配音操作；commentary 和 replacement 的提示文案不同。
- 控件具备 label、键盘操作和窄屏可用布局。

**Step 2: 运行测试确认 RED**

Run: `npm test -- test/ui/video-editor-output-panel.test.tsx test/ui/video-editor.test.tsx test/ui/output-plan-editor-state.test.ts`

**Step 3: 最小实现**

- 在现有音频设置区域增加模式选择和推荐说明，不新建独立配置页。
- 所有变更继续走现有 OutputPlan 保存队列和 revision 冲突处理。
- 仅在用户实际编辑配音设置时把 strategy source 改为 `user_override`。

**Step 4: 运行测试确认 GREEN**

Run: `npm test -- test/ui/video-editor-output-panel.test.tsx test/ui/video-editor.test.tsx test/ui/output-plan-editor-state.test.ts`

**Step 5: 提交**

```bash
git add src/ui/clip/video-editor-output-panel.tsx src/ui/clip/video-editor.tsx src/ui/clip/output-plan-editor-state.ts test/ui/video-editor-output-panel.test.tsx test/ui/video-editor.test.tsx test/ui/output-plan-editor-state.test.ts
git commit -m "feat(视频): 支持查看和覆盖配音建议"
```

## Task 10：回归、集成与真实链路验证

**Files:**

- Modify only if a regression is found: files directly responsible for that regression
- Update: `docs/plans/2026-08-26-online-segment-preview-adaptive-voiceover.md`（记录验证结果）

**Step 1: 运行定向测试集合**

Run:

```bash
npm test -- test/app/video-materialized-segment-route.test.ts test/app/video-materializations-route.test.ts test/video/slice-thumbnail.test.ts test/app/video-slice-thumbnail-route.test.ts test/ui/video-slice-panel.test.tsx test/ui/slice-preview-list.test.tsx test/ui/video-editor.test.tsx test/video/voiceover-policy.test.ts test/video/campaign-planner.test.ts test/video/output-plan-store.test.ts test/video/voiceover-generation.test.ts test/video/voiceover-service.test.ts test/video/render-service.test.ts test/ui/video-editor-output-panel.test.tsx
```

Expected: 全部通过。

**Step 2: 运行静态检查和构建**

Run: `npx tsc --noEmit`

Run: `npm run build`

Expected: 退出码均为 0。

**Step 3: 运行相关完整回归**

Run: `npm test -- test/video test/app test/ui`

Expected: 无本次修改引入的失败；如存在历史失败，记录准确测试名和与本次改动无关的证据。

**Step 4: 本地人工验证**

- 在 `videoops_job_hgn1jmpd` 内容切片页确认四个 ready 片段均有缩略图。
- 逐个点击，确认播放器使用本地媒体 URL、从 0 秒播放并显示原始时间段。
- 确认同一页面的本地上传资产仍按源时间戳 seek。
- 生成一个 game/commentary 和一个 knowledge/original 方案，核对推荐、人工覆盖、TTS 行为。
- 生成最终成片，确认自动预览；刷新页面，确认只恢复当前方案成片。

**Step 5: 最终审查与提交**

- 运行 `git diff --check`。
- 检查 `git diff --stat` 和 `git status --short`，排除用户预先暂存的文档。
- 使用中文提交信息提交仅与本功能有关的剩余改动。

