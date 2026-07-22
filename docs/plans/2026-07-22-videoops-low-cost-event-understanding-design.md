# VideoOps 低成本事件理解设计

**日期：** 2026-07-22  
**状态：** 已确认  
**实施状态：** 自动化链路已完成；真实媒体回归样本待纳入仓库
**上位方案：** `docs/plans/2026-07-15-videoops-content-to-campaign-system-design.md`  
**目标：** 用低成本技术信号召回视频事件，以有限的多帧 LLM 分析生成可验证的结构化事件和 VideoPortrait，不把完整视频交给模型。

## 1. 决策

采用渐进式事件分析，但把原计划第一、二期合并为一个首发版本：

1. 全片执行低成本技术分析。
2. 多类信号融合为有限数量的事件候选。
3. 对候选帧执行时间去重、感知去重和质量过滤。
4. 每个事件生成 3 至 5 帧的时间上下文组。
5. 多模态 LLM 分别识别局部事件。
6. 合并重复或相邻事件。
7. 全局 LLM 只读取结构化事件摘要、字幕摘要和可信资料，生成完整视频理解。
8. VideoPortrait 继续作为切片和 CreativeBrief 的唯一内容依据。

当前不实现 CLIP embedding、向量数据库、LPIPS 和通用/领域目标检测。即使视频长达数小时，也优先通过分区、低成本召回和分层 LLM 汇总控制成本。

## 2. 与既有系统的关系

本设计只增强 7 月 15 日方案中的 `frame_sampling_ocr_vision`、`semantic_segmentation` 和 `analysis_summary`，不改变以下领域边界：

- `/clip` 仍只负责创建来源任务。
- 可信资料和用户上下文仍是辅助信息，不能证明视频事件。
- `VideoAnalysisBundle` 保存分析证据和结构化事件。
- `VideoPortrait` 是用户确认前的视频内容画像。
- `CreativeBrief` 在画像确认后表达运营目标。
- 切片、编排和渲染仍以 `VideoPortrait + CreativeBrief` 为输入。
- 首期素材复用仍固定为 `same_source`。

现有 FFprobe、场景变化、音频时间轴、ASR、视觉模型、语义模型、证据校验和缓存继续复用。现有全视频固定 12/20 个视觉窗口的策略改为分区预算和全局预算。

## 3. 总体流水线

```text
VideoAsset
  -> TechnicalProbe
  -> AnalysisPartition[]
  -> SignalTimeline
  -> FrameCandidate[]
  -> EventCandidate[]
  -> EventFrameGroup[]
  -> LocalEventObservation[]
  -> MergedVideoEvent[]
  -> GlobalVideoUnderstanding
  -> VideoAnalysisBundle
  -> VideoPortrait
```

LLM 输入严格限制为候选事件帧组和结构化上下文。原始视频不会作为一个完整输入上传给视觉模型。

## 4. 长视频分区

### 4.1 分区原则

分区是分析调度单元，不是最终剪辑片段。系统优先在镜头边界、长静音、章节字幕或平台章节处切分，并设置最大分区长度，避免单个任务无限增长。

- 默认目标分区长度：5 分钟。
- 默认最大分区长度：10 分钟。
- 相邻分区保留 2 秒上下文重叠。
- 分区边界优先吸附到附近镜头边界或长静音结束点。
- 数小时视频按分区流式处理，不一次性保留所有原始帧。

### 4.2 分区预算

- 标准分析：每个分区最多 6 个局部 LLM 事件。
- 深度分析：每个分区最多 10 个局部 LLM 事件。
- 每分钟至少保留一个低成本覆盖候选，但覆盖候选只有晋级为事件后才进入 LLM。
- 全局事件不使用固定 12/20 上限；先保留分区事件，再按内容价值、证据质量和重复度执行全局压缩。
- 全局 LLM 超出单次结构化输入预算时，按分区摘要执行树状汇总。

## 5. 低成本信号层

首发版本使用以下信号：

1. 固定间隔覆盖：普通视频 5 秒，游戏或视觉主导内容 2 秒；超长视频可按分区策略放宽。
2. 镜头变化：复用 FFmpeg scene score，保存边界和分数。
3. 音频：复用音量峰值、语音活动和静音结束；加入 ASR 关键词时间点。
4. 运动强度：优先使用 FFmpeg 可获得的运动向量或低分辨率帧差，记录中位数和 90 分位数，避免少量特效像素主导结果。
5. OCR/UI 变化：比较相邻覆盖帧的归一化文字、文字区域和置信度；不仅保存单帧 OCR 文本。
6. 感知差异：使用已有 pHash，并增加低成本 SSIM 或等价灰度结构差异；不引入 CLIP。
7. 图像质量：清晰度、亮度、黑屏比例和重复帧。

所有信号先归一化到 `[0, 1]`，并保留原始值、provider、时间范围和证据 ID。

## 6. 候选融合与评分

### 6.1 FrameCandidate

```ts
type FrameCandidate = {
  timestampMs: number;
  partitionId: string;
  reasons: Array<"uniform" | "scene" | "motion" | "ocr" | "audio" | "asr_keyword">;
  scores: {
    scene?: number;
    perceptualChange?: number;
    motion?: number;
    ocrChange?: number;
    audio?: number;
    quality?: number;
  };
  evidenceIds: string[];
};
```

固定间隔候选用于覆盖，不自动获得高价值分数。

### 6.2 EventCandidate

时间接近且窗口重叠的 FrameCandidate 合并为 EventCandidate。事件窗口默认从最早信号前 1.5 秒延伸到最晚信号后 2 秒，并受镜头边界和分区边界约束。

```ts
type EventCandidate = {
  id: string;
  partitionId: string;
  startMs: number;
  peakMs: number;
  endMs: number;
  signalScores: Record<string, number>;
  score: number;
  reasons: string[];
  evidenceIds: string[];
};
```

候选评分读取现有 `ContentProfile.slicing.signalWeights`，并增加质量、覆盖和重复惩罚。分类未确认时使用通用权重；分类完成后只重新评分，不重复执行底层技术分析。

硬过滤包括黑屏、严重模糊、无效时间范围和完全重复事件。低分事件可以保留在诊断记录中，但不进入视觉 LLM。

## 7. EventFrameGroup

每个入选事件生成有角色的帧组，而不是均匀抽取无语义角色的图片：

```ts
type EventFrameGroup = {
  eventCandidateId: string;
  frames: Array<{
    timestampMs: number;
    role: "before" | "start" | "peak" | "after" | "confirmation";
    evidenceIds: string[];
  }>;
  transcriptSegments: VideoTranscriptSegment[];
  ocrChanges: OcrChange[];
  signalScores: Record<string, number>;
};
```

- 标准事件使用 `before/peak/after` 三帧。
- 有明确结果信号或多个信号共同命中时增加 `start/confirmation`，最多五帧。
- 边界不足时允许少于三帧，但不得伪造时间点。
- 帧选择优先清晰且信息量高的真实候选；角色时间点不能跨越事件窗口。

## 8. 两阶段 LLM

### 8.1 局部事件识别

每个 EventFrameGroup 单独或以小批次发送给视觉 LLM。输入包括有序帧、精确时间、局部 ASR/字幕、OCR 变化和信号分数。输出必须包含：

- subject、action、result
- startMs、peakMs、endMs
- evidenceIds
- confidence、uncertainty
- eventType、valueDimensions、recommendedUses、avoidReasons

服务端继续校验时间范围和视频证据。非法可选字段只降级，不丢弃证据有效的事件。

### 8.2 结构化事件合并

相邻且主体、动作和结果一致的事件合并；跨分区重叠区域产生的重复事件按证据质量保留一份。没有可靠语义一致性时不合并。

### 8.3 全局理解

全局 LLM 不读取原始图片，只读取：

- 按时间排序的已验证事件。
- 分区字幕摘要和必要原文引用。
- 分类、实体候选。
- 用户背景和可信资料，明确标记为辅助上下文。

输出视频主题、内容结构、主要对象、关键事件、高潮、结果、缺失上下文和风险，供 VideoPortraitService 使用。事实必须引用视频 evidence；可信资料只能解释对象和术语。

## 9. 成本和质量门

- 底层技术分析按 asset + pipeline version 缓存。
- 帧按 asset version + timestamp + extractor version 缓存。
- 局部事件按帧 hash、文本证据、prompt version 和 model 缓存。
- 全局理解按已验证事件 hash、上下文版本和 model 缓存。
- 若字幕和 OCR 已提供充分的可定位事件，允许减少视觉事件预算。
- 若一个分区没有高价值候选，只保存覆盖摘要，不强制调用视觉 LLM。
- UI 显示分区进度、候选数量、进入 LLM 的事件数量、降级原因和缓存命中，不展示底层噪声信号列表作为画像。

## 10. API 与持久化

保持现有入口兼容：

- `POST /api/video/analyze` 继续触发分析。
- `GET /api/video/analyses/:analysisId` 返回增量阶段和最终 bundle。
- 现有 job progress/log 接口显示分区和事件阶段。

扩展 `VideoAnalysisBundle` 保存：

- analysis partitions
- signal timeline summary
- event candidates summary
- local event observations
- merged semantic events
- global understanding
- 各阶段预算、耗时、缓存和降级原因

大型中间帧不写入 JSON bundle；只保存可重建的时间戳、hash、证据和缓存引用。

## 11. 失败和降级

- FFmpeg 不可用：媒体技术分析失败，不能伪装完整分析。
- OCR 不可用：继续使用字幕、音频、scene、motion 和视觉 LLM，并记录降级。
- 局部 LLM 部分失败：保留成功事件，可针对失败事件重试。
- 全局 LLM 失败：保留局部结构化事件并允许重试，不生成确定性伪画像。
- 某分区失败：其他分区继续，最终画像进入 `needs_review` 并指出缺失区间。
- 用户补充资料变化：只使全局理解和画像失效，不重复底层视频分析。

## 12. 验收标准

1. 10 分钟和数小时视频都按分区执行，模型请求不包含完整视频。
2. 技术分析覆盖全片，视觉 LLM 只接收预算内事件帧组。
3. 每个局部事件具有时间范围、帧角色和真实 evidence IDs。
4. 同一镜头连续高分帧不会产生大量重复事件。
5. OCR 数值或文字变化、音频峰值、动作峰值和镜头变化可以共同提升事件候选分数。
6. 内容类型变化只触发候选重新评分，不重复 FFmpeg、OCR 或抽帧。
7. 全局理解只消费已验证结构化事件和辅助上下文。
8. 分析失败不会退回只含 `sceneChange/silenceBreak` 名称的伪画像。
9. VideoPortrait 能呈现具体发生内容、时间证据、价值点、可剪机会和不确定性。
10. 不新增 CLIP、向量数据库或目标检测运行依赖。
