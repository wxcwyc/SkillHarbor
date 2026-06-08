# noiz-clip 视频切片与高光能力迁移到 SkillHarbor 方案

**日期：** 2026-06-05  
**状态：** 迁移设计方案，待实施  
**来源项目：** `/home/dministrator/projects/noiz-clip`  
**目标项目：** `/home/dministrator/projects/SkillHarbor`

## 目标

在 SkillHarbor 中实现切片、高光、视频分析与后续成片能力。迁移时参考 noiz-clip 已经验证过的媒体分析、切片评分、边界保护和渲染经验，但不整套复制 noiz-clip 的业务模型。

SkillHarbor 已有 YouTube/highlight 架构，因此迁移策略是：**模块级移植 + 适配现有架构**。

## 当前 SkillHarbor 基础

已确认 SkillHarbor 中已有以下模块：

- `src/youtube/highlights/engine.ts`：profile + signal + rule 的候选生成引擎。
- `src/youtube/highlights/signals/audio.ts`：音频信号接口，目前偏适配器/测试桩。
- `src/youtube/highlights/signals/scene-change.ts`：场景变化信号接口，目前偏适配器/测试桩。
- `src/youtube/highlights/signals/frame-ocr.ts`：帧/OCR 信号入口。
- `src/youtube/highlights/composer-types.ts`：未来合成计划类型。
- `src/youtube/highlights/compose-store.ts`：合成计划存储雏形。
- `src/youtube/local-ingest.ts`：本地视频入口。
- `docs/plans/2026-04-30-configurable-game-highlight-system-design.md`：可配置游戏高光系统设计。
- `docs/plans/2026-05-07-local-video-frame-extraction.md`：本地视频帧抽取计划。

因此目标不是新建一套平行系统，而是补强现有 `src/youtube/highlights/*` 管线。

## noiz-clip 可迁移能力

### 1. 媒体分析能力

参考文件：

- `/home/dministrator/projects/noiz-clip/server/src/utils/videoAnalyzer.js`
- `/home/dministrator/projects/noiz-clip/server/src/utils/ffmpegBinaries.js`

可迁移算法和能力：

- `extractMetadata`：ffprobe 元数据读取。
- `detectSceneChanges`：ffmpeg scene change 检测。
- `extractSegmentSignals`：片段音频能量、运动分数、峰值信号。
- `extractKeyframe`：关键帧抽取。
- `mergeSegments`：镜头/片段合并。
- `calculateHighlightScore`：高光基础评分。
- `calculateMultiDimScores`：多维质量评分思路。
- `buildEnergyProfile`：能量曲线经验。

迁移方式：改写为 TypeScript 纯函数或适配器，接入 SkillHarbor 现有 `HighlightSignal` 类型。

### 2. 高光与切片质量规则

参考文件：

- `/home/dministrator/projects/noiz-clip/server/src/utils/videoAnalyzer.js`
- `/home/dministrator/projects/noiz-clip/server/src/utils/aiEditing.js`
- `/home/dministrator/projects/noiz-clip/server/src/models/ClipAsset.js`

可迁移经验：

- 低质量片段过滤。
- 高光分数、情绪分数、运动分数综合。
- `minClipMs` / `maxClipMs` / `paddingBeforeMs` / `paddingAfterMs` 的边界治理。
- 不把每个镜头都当最终素材，游戏和短剧应按不同目标生成候选。
- 高光候选需要可解释 evidence，不只是分数。

SkillHarbor 中应映射为：

- `HighlightSignal.evidence`
- `HighlightCandidate.reasons`
- `HighlightProfile.output`
- `src/youtube/highlights/engine.ts` 的窗口合并和候选排序逻辑。

### 3. 合成与结尾体验

参考文件：

- `/home/dministrator/projects/noiz-clip/server/src/utils/renderEngine.js`

可迁移经验：

- 原声保留与 BGM 混音分离。
- 音频自然结束，不强行拉长。
- 画面比声音多停留约 1 秒，避免嘎然而止。
- 原声音频切点短淡出。
- 台词/片尾敏感片段不能被目标时长硬切。
- 合成时根据输出比例做 crop/safe pad，而不是切片阶段破坏原始比例。

SkillHarbor 阶段 5 再实现 ffmpeg 成片输出时迁移这些规则。

### 4. 短剧/剧情能力

参考文件：

- `/home/dministrator/projects/noiz-clip/server/src/models/DramaSceneRecord.js`
- `/home/dministrator/projects/noiz-clip/server/src/utils/videoAnalyzer.js`
- `/home/dministrator/projects/noiz-clip/server/src/utils/aiEditing.js`

不建议第一阶段迁移短剧完整模型。原因：SkillHarbor 当前重点是 YouTube/游戏高光，直接引入短剧的 `DramaSceneRecord`、剧情链、反转样片会扩大范围。

建议后续作为独立阶段迁移：剧情单元、剧情弧、反转链、关键对白保护。

## 安全迁移原则

1. **不整套复制 noiz-clip。** 只迁移算法、信号提取和渲染经验。
2. **保留 SkillHarbor 架构。** 以 `src/youtube/highlights/*` 为主线。
3. **先低成本确定性路径。** ffmpeg/ffprobe + transcript + rules 先跑通。
4. **外部重依赖全部可选。** Whisper、OCR、PySceneDetect、视觉模型必须 availability check，缺失时返回 `available:false`。
5. **不破坏已有 YouTube 行为。** 通过 compatibility adapter 逐步替换。
6. **每阶段 TDD。** 先写测试，再补实现。
7. **每阶段更新 graphify。** 修改后运行 `graphify update .`。
8. **保护现有未提交内容。** SkillHarbor 当前工作区有大量改动，不得回滚或覆盖无关文件。

## 迁移阶段

### Phase 0：建图、基线和现状盘点

目标：让 SkillHarbor 具备可导航、可验证的迁移基础。

任务：

- 运行 `graphify update .` 生成 `graphify-out`。
- 运行 `pnpm test` 记录基线。
- 盘点当前未提交/未跟踪文件，确认哪些是已有开发成果。
- 建立 `task_plan.md`、`findings.md`、`progress.md`，记录迁移进度。

验收：

- `graphify-out/GRAPH_REPORT.md` 存在。
- 基线测试结果已记录。
- 迁移计划被 graphify 收录。

### Phase 1：真实 ffmpeg 媒体分析适配器

目标：把 SkillHarbor 现有 signal 接口接上真实媒体分析。

任务：

- 新增或补强 ffmpeg/ffprobe binary resolver。
- 实现本地视频 metadata 读取。
- 在 `signals/audio.ts` 中实现真实音频峰值和 silence break 适配器。
- 在 `signals/scene-change.ts` 中实现真实 scene change 适配器。
- 对不可用二进制返回 `available:false`，不让流程失败。

验收：

- 本地视频能生成 `audioPeak`、`silenceBreak`、`sceneChange` signals。
- 无 ffmpeg 时测试覆盖 fallback。
- `pnpm test` 通过相关测试。

### Phase 2：高光候选质量优化

目标：迁移 noiz-clip 的高光评分、窗口合并和边界治理经验。

任务：

- 优化 `engine.ts` 的窗口评分，不只看单个 rule match。
- 增加低价值片段过滤。
- 将音频峰值、字幕密度、情绪、scene change 组合评分。
- 保留 explainable reasons 和 evidence。
- 增加重复候选去重/NMS。

验收：

- 游戏视频能得到更稳定的候选。
- 候选有明确 reasons/signals/evidence。
- 低价值 intro/outro/subscribe 片段被降权或过滤。

### Phase 3：本地视频帧抽取与可选视觉/OCR

目标：让本地视频也有帧级信号，而不依赖 YouTube storyboard。

任务：

- 优先实现浏览器 canvas 抽帧或服务端 ffmpeg 抽帧中的一种。
- 将帧传入 `frame-ocr` / 视觉分析接口。
- 限制帧数量、尺寸和隐私边界。
- OCR/视觉模型不可用时返回 fallback。

验收：

- 本地视频能产生 frame-related signals。
- 没有 OCR/视觉模型时高光管线仍可用。

### Phase 4：Timeline 与 Compose Plan 打通

目标：用户可以体验切片候选、编辑、保存合成计划。

任务：

- 高光候选写入 timeline。
- 支持用户调整 start/end/title/order/enabled。
- 保存 `YoutubeCompositionPlan`。
- API 与 UI 使用同一数据结构。

验收：

- 用户可以生成候选并保存编辑后的 timeline。
- compose plan 能从 timeline 构建。

### Phase 5：ffmpeg 成片输出

目标：真正输出 MP4。

任务：

- 实现 source clipping + concat。
- 支持输出比例 16:9 / 9:16 / 1:1。
- 支持保留原声、BGM、音量、短淡出。
- 结尾画面比声音多停留约 1 秒。
- 切片阶段保持原始比例，合成阶段再处理画幅。

验收：

- 可从 timeline 输出本地 MP4。
- 片尾不会声音/画面同时硬停。
- 原声/BGM 策略可控。

### Phase 6：剧情/短剧能力迁移

目标：在游戏高光稳定后，再迁移剧情单元和短剧反转能力。

任务：

- 引入 story unit / narrative arc 概念。
- 迁移关键对白保护。
- 迁移反转链、剧情高光、BGM 情绪流等模式。

验收：

- 短剧和游戏切片逻辑相互独立。
- 短剧能生成剧情单元，而不是单镜头碎片。

## 推荐下一步

先执行 Phase 0 + Phase 1：

1. 在 SkillHarbor 中运行：

```bash
graphify update .
pnpm test
```

2. 建立迁移工作文件：

```text
task_plan.md
findings.md
progress.md
```

3. 实现 ffmpeg metadata/audio/scene-change 三个真实适配器。

不要先做完整成片，也不要先迁移短剧模型。先让本地视频和 YouTube 视频都能稳定生成可解释的高光候选。
