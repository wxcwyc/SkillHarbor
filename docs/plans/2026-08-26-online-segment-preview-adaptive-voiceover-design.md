# 在线切片预览与内容自适应配音设计

## 背景

在线平台视频完成内容分析和切片物化后，片段文件已经存在，但内容切片页面仍显示普通平台 iframe。点击切片只更新选择状态，不能控制该 iframe 跳转，也没有播放物化片段。缩略图服务只读取完整 `VideoAsset.storagePath`，因此没有完整本地源文件的在线资产返回 404。

现有 Campaign 流程还会为所有内容类型生成连续 AI 配音。配音模式、音色和语速主要由运营目标决定，知识、教程、访谈、游戏和商业内容共用同一套行为，无法表达“保留原声”“短 AI 点评”和“完整 AI 配音”的区别。

## 目标

- 在线片段物化完成后可以显示缩略图，并在内容切片页面点击预览。
- 本地片段从文件 0 秒开始播放，同时保留原视频时间范围作为来源信息。
- 最终成片完成后可以在页面内预览，并且只恢复当前输出方案的产物。
- 根据内容类型和运营目标推荐配音模式、音色、语速与混音参数。
- 用户可以覆盖系统推荐，人工选择不能被后续自动计算覆盖。
- 保持本地上传素材的现有播放、剪辑、渲染和发布流程不变。

## 非目标

- 不在本期支持每个平台一套独立实现。
- 不把服务端媒体绝对路径返回给浏览器。
- 不用 LLM 动态决定基础配音策略。
- `commentary` 第一版不实现多段复杂串场，只生成一条短点评。
- 不重做内容分类、切片算法或 FFmpeg 合成架构。

## 总体架构

采用“统一安全媒体投影 + 集中式配音策略”。

媒体层把已持久化的物化片段和成片 artifact 投影为受控 HTTP URL。API 只返回业务 ID、时间信息和安全 URL，不返回 `storagePath`。浏览器使用支持 Range 的媒体接口播放本地片段和成片。

策略层使用确定性纯函数，根据已确认的内容类型与运营目标生成推荐。推荐写入 OutputPlan，编辑器允许用户覆盖。渲染器只消费 OutputPlan 中已经确定的模式和参数，不在渲染阶段重新推断。

## 在线片段媒体投影

为 ready 状态的 `MaterializedSegment` 提供受控媒体接口。接口必须：

- 按 segment ID 读取记录。
- 只允许 `status=ready` 且文件存在的片段。
- 校验文件位于 VideoOps 物化媒体目录内。
- 支持 HTTP `Range`、`206` 和 `416`。
- 使用 `video/mp4` 响应，不暴露服务端路径。

物化任务查询的公共 segment 结构增加：

```ts
type MaterializedSegmentPresentation = {
  id: string;
  sourceAssetId: string;
  sourceStartMs: number;
  sourceEndMs: number;
  durationMs?: number;
  status: MaterializedSegmentStatus;
  playbackUrl?: string;
  thumbnailUrl?: string;
};
```

`playbackUrl` 和 `thumbnailUrl` 只在片段 ready 时返回。

## 切片预览与时间域

内容切片卡片保留原视频时间范围。物化片段本身已经精裁，因此：

- 原视频时间：`sourceStartMs` 到 `sourceEndMs`。
- 本地片段时间：0 到 `durationMs`。
- 点击 ready 片段时，主播放器切换为该片段的 `playbackUrl`，设置本地时间为 0 并播放。
- 到达本地片段结尾时停止。
- 切换片段时替换媒体 URL，不把原视频时间戳直接 seek 到本地片段。

下载未完成时保留安全回退：平台播放器可用则使用平台预览；否则显示“片段准备完成后可预览”。

本地上传素材继续使用现有完整源文件播放器和源时间戳 seek，不切换到物化片段逻辑。

## 缩略图

缩略图优先级：

1. ready 物化片段的首个有效画面。
2. 在线平台提供的安全远程封面。
3. UI 占位图。

物化片段缩略图按 segment ID、segment 更新时间和截帧策略版本缓存。首帧不可解码时允许在片段内使用一个很小的安全偏移重试。缩略图失败只影响展示，不能阻断播放、策略生成或渲染。

## 最终成片预览

继续复用现有 artifact Range 接口。编辑器需要保证：

- 渲染完成后立即记录当前 OutputPlan 的 artifacts，并切换到最终成片播放器。
- 恢复页面时只查询当前 OutputPlan 最新成功且文件存在的 video artifact。
- 切换 OutputPlan 时同步切换 artifact，不复用其他方案的成功状态。
- artifact 文件缺失时显示可重试状态，不显示失效播放器。

## 配音模式

```ts
type VoiceoverMode = "original" | "commentary" | "replacement";
```

- `original`：不调用 TTS，保留原声，不因没有 voiceover artifact 阻止渲染。
- `commentary`：生成一条短 AI 点评，主要覆盖成片前半段，目标覆盖 35%–65%，其余部分保留原声。提前结束属于设计结果，不是 `tts_duration_mismatch_short`。
- `replacement`：生成连续 AI 配音，目标覆盖 80%–95%，原声降低为背景。

OutputPlan 音频结构最小扩展：

```ts
timeline.audio.voiceoverMode: VoiceoverMode;
timeline.audio.voiceoverStrategy: {
  source: "system" | "user_override";
  version: string;
  contentType: VideoContentType;
  objective: VideoObjective;
  reason: string;
};
```

继续复用现有 `audio.voice`、`originalVolume`、`voiceoverVolume`、`narration` 和 `narrationVariants`。用户改变模式、音色、语速或音量后，策略来源改为 `user_override`。只有来源为 `system` 时，内容类型或运营目标变化才重新应用推荐。

## 配音策略矩阵

| 内容类型 | 默认模式 | 音色 / 语速 | 原声 / 配音 |
|---|---|---|---|
| game | commentary | Coral / 1.05x | 85% / 90% |
| short_drama | original | 手动启用时 Verse / 1.0x | 100% / 0% |
| knowledge | original | 手动启用时 Sage / 0.95x | 100% / 0% |
| tutorial | original | 手动启用时 Sage / 0.95x | 100% / 0% |
| interview | original | 手动启用时 Cedar / 0.95x | 100% / 0% |
| vlog | original | 手动启用时 Cedar / 1.0x | 100% / 0% |
| seeding | replacement | Nova / 1.0x | 20% / 100% |
| product_review | commentary | Nova / 1.0x | 70% / 95% |
| local_life | commentary | Coral / 1.0x | 75% / 90% |
| unknown | original | Alloy / 0.95x | 100% / 0% |

运营目标只做有限调整：

- `education` 优先原声；手动启用 AI 时使用 Sage / 0.95x。
- `entertainment` 可将游戏或本地生活提高至 1.05x，但不得超过 1.1x。
- `conversion` 与 `seeding` 只允许商业内容从点评升级为完整配音。
- `growth` 不得把知识、教程或访谈强制升级为 AI 配音。
- `brand` 优先原声或短点评，不默认替换人物声音。
- 内容类型未知或置信度不足时使用 `original`。

## Campaign 与渲染行为

Campaign planner 在创建 OutputPlan 前计算系统推荐：

- `original` 不生成 TTS narration，不排队 voiceover。
- `commentary` 使用较短的文案预算和独立覆盖范围，生成一条短点评。
- `replacement` 使用完整成片窗口和现有连续口播能力。

语音合成时长适配必须接收模式语义。`commentary` 的主动留白不能按 replacement 的覆盖阈值判断。播放速度修正仍限制在自然范围内。

渲染器按 OutputPlan 执行：

- `original` 直接使用原声音轨。
- `commentary` 混入短配音并保留主要原声。
- `replacement` 混入完整配音并降低原声。
- TTS 失败时保留原声完成成片，RenderJob 记录降级原因并在 UI 显示警告。

## 编辑器交互

AI 配音面板显示：

- 系统推荐模式和推荐理由。
- 原声、短点评、完整配音三个模式选项。
- 恢复系统推荐操作。
- 音色、语速、原声音量、配音音量。

`original` 模式禁用音色、语速和生成按钮。切换到 AI 模式后按当前模式重新生成 narration/voiceover。任何人工更改均持久化为 `user_override`。

## 错误处理与安全

- 片段不存在或未 ready：404 或稳定业务错误。
- Range 起点超出文件：416。
- 缩略图失败：返回占位行为，不阻断主流程。
- `original` 模式但源片段无音轨：显示明确警告并建议用户切换 AI，不静默改变模式。
- TTS 失败：RenderJob 标记 voiceover degraded/failed，但使用原声继续渲染。
- artifact 记录存在但文件丢失：不恢复播放器，允许重新渲染。
- 媒体接口必须校验持久化记录、状态、目录边界和文件存在性。

## 测试与验收

### 媒体接口

- ready 物化片段支持完整响应和 Range 响应。
- 非 ready、缺失文件、越界 Range 和非法路径被拒绝。
- 缩略图从物化片段生成并缓存。

### UI

- ready 切片显示缩略图。
- 点击切片使用本地 playback URL，从 0 秒播放并在结尾停止。
- 本地上传仍按完整源视频时间 seek。
- 最终成片完成后可预览；切换方案不会串用 artifact。
- 键盘操作、加载、空态和失败态可访问。

### 配音策略

- 游戏默认 commentary。
- 知识、教程、访谈默认 original。
- 种草默认 replacement。
- unknown 默认 original。
- 运营目标修正规则受内容类型边界限制。
- 用户覆盖不会被策略重算覆盖。
- original 不调用 TTS。
- commentary 允许设计范围内的提前结束。
- replacement 继续拒绝无法自然容纳的超长配音。
- TTS 失败仍能用原声完成渲染。

### 回归

- 本地上传分析、切片、编辑、渲染和发布测试保持通过。
- 游戏、知识/教程和商业内容至少各有一条端到端策略测试。
- TypeScript 类型检查和相关 UI/API 集成测试通过。

