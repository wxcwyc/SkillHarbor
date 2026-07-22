# VideoOps 从视频理解到运营成片开发计划

**日期：** 2026-07-15
**依赖方案：** `docs/plans/2026-07-15-videoops-content-to-campaign-system-design.md`
**目标：** 在不破坏现有本地上传、YouTube 分析、VideoOps 计划和 FFmpeg 渲染能力的前提下，分阶段完成“输入 -> 分析与可信资料 -> 实体与任务内术语确认 -> 视频画像 -> 运营目标/策略 -> 按画像切片 -> 组合新视频 -> 编辑与成片”的产品闭环。

> **2026-07-22 进度说明：** Phase 1 至 Phase 4 的核心模型、Store、API 和工作台流程已经落地；Phase 5、7、8 已有 Brief、Campaign、OutputPlan、Render 的后端能力和部分 UI，但仍需产品级端到端验收。Phase 2 的视觉理解实现已由[低成本事件理解开发计划](./2026-07-22-videoops-low-cost-event-understanding.md)细化并完成：分区、候选融合、3 至 5 帧局部理解、事件合并、全局理解、checkpoint/resume、进度 UI 和端到端契约测试均已接入。Phase 6 跨资产复用仍明确不在首期。

## 1. 实施约束

1. 继续使用 Next.js App Router、TypeScript、现有 LLM provider 和 FFmpeg 适配器。
2. 现有 `/api/video/*`、`/api/youtube/*` 和 `video_asset_*` ID 在迁移期保持可用。
3. 每个阶段先写行为测试，再改实现；每个任务只提交直接相关文件。
4. 外部服务不可用时返回明确的能力状态，不伪造成功。
5. 不在功能闭环前引入向量数据库、分布式队列或大规模数据库迁移。
6. 不把无信号的均匀切段当作成功分析；改为 `needs_review` 或低置信度草稿。
7. 用户现有 JSON 数据只能向前兼容读取，不做破坏性清理。

## 2. 成功标准

### 功能标准

- `/clip` 只负责一个或多个 URL、上传和最近任务，分析后才确认分类、实体和关注点；首期复用模式固定为同源，不在首页或工作台要求选择复用范围。
- 本地视频和受支持 URL 统一创建 `VideoAsset`，并显示 metadata/transcript/media 的独立能力状态。
- `VideoAnalysisBundle` 有独立 ID、版本、持久化记录和分阶段质量状态。
- 系统能自动接入可用的字幕/ASR、FFmpeg 信号、抽帧、OCR/视觉摘要，并允许降级。
- 用户可查看和修正分类/实体，可添加文本、URL、文件形式的可信资料和事实修正。
- 当前任务可归一实体别名和专业术语，但术语提示不能替代视频 evidence 或扩大素材来源。
- 系统把分析、证据、可信资料和用户修正生成独立的 `VideoPortrait`，并支持持久化、版本和确认。
- 用户在画像确认后配置运营目标与策略，形成只描述运营意图的 `CreativeBrief`。
- 系统只基于 `VideoPortrait + CreativeBrief` 生成切片，并组合成 1 到多个有实质差异的新视频方案。
- 同一源视频可复用已确认画像，为不同平台、目标或策略生成新的 Brief 和 CampaignPlan，不重复执行完整分析。
- Phase 0-5 不检索或编入任务外的历史 ClipAsset。
- 编辑器保存真实多源时间线，渲染器消费相同计划版本。
- MP4 输出执行画幅、字幕、原声/BGM 策略并生成可下载的产物记录。

### 质量标准

- 关键候选都有时间边界、理由和 evidence ID。
- 用户修改分析事实、资料、分类或实体后，旧画像标记 stale；旧 Brief 和计划不会被静默继续使用。
- 每个切片候选都能追溯到画像时间单元，而不是仅追溯到一段无结构的原始分析文本。
- LLM 失败不丢失已完成的确定性分析；输出明确标记降级。
- 重试分析、生成和渲染具有幂等语义，不重复创建不可控记录。
- 目标测试、TypeScript 检查通过；全量测试中的既有失败单独记录，不能混为本阶段回归。

## 3. 现有模块的处置

### 直接复用

- `src/youtube/highlights/signals/*`
- `src/youtube/highlights/engine.ts`
- `src/youtube/highlights/refiner.ts`
- `src/youtube/highlights/render-ffmpeg.ts`
- `src/youtube/highlights/render-runner.ts`
- `src/youtube/api.ts` 中已验证的 YouTube 元数据/字幕能力
- `src/llm/provider.ts`
- `src/video/types.ts`
- `src/video/asset-store.ts`
- `src/video/job-store.ts`
- `src/video/plan-store.ts`
- `src/video/clip-asset-store.ts`
- `src/video/content-profiles.ts`

### 演进而非重写

- `src/video/ingest.ts` 演进为来源获取协调器。
- `src/video/analyze.ts` 演进为分阶段分析协调器。
- `src/video/edit-plan.ts` 拆分为画像驱动的候选生成和 Campaign 规划，但保留兼容函数。
- `src/ui/clip/video-editor.tsx` 逐步拆出分析、画像、Brief、方案和导出阶段。
- `/api/youtube/local-upload` 保留兼容，内部转调新的通用上传服务。

### 逐步退役

- 首页预选内容类型、固定关键词、具体名称和复用范围。
- 用 `VideoAsset.contentType` 强制抬高分类置信度的默认行为。
- 用 `assetId` 冒充 `analysisBundleId`。
- 无有效信号时默认均匀切段。
- 前端重新拼装与 `VideoEditPlan` 不一致的临时 composition payload。

## 4. 阶段总览

| 阶段 | 交付结果 | 2026-07-22 状态 | 前置依赖 |
|---|---|---|---|
| Phase 0 | 锁定兼容契约和真实基线 | 已完成核心契约 | 无 |
| Phase 1 | 统一输入、来源状态和简化首页 | 已完成核心流程 | Phase 0 |
| Phase 2 | 可持久化、可恢复的多模态分析 | 已完成主链路；待扩充真实媒体样本 | Phase 1 |
| Phase 3 | 实体确认、可信资料和任务内术语归一 | 核心链路已完成；适配器继续扩展 | Phase 2 |
| Phase 4 | 生成、确认和持久化视频画像 | 已完成核心流程 | Phase 3 |
| Phase 5 | 运营策略、画像驱动切片和多输出 CampaignPlan | 后端已实现，端到端产品验收中 | Phase 4 |
| Phase 6 | R2 同对象跨资产素材检索与多源编排（后续） | 未开始，不在首期 | Phase 5 稳定后 |
| 后续阶段 | R3 跨任务多源互补合成、R4 知识/结构复用的新创作 | 未开始 | Phase 6 稳定后另行设计 |
| Phase 7 | 多输出编辑器与计划版本保存 | 部分实现 | Phase 5；多源需 Phase 6 |
| Phase 8 | 忠实渲染、产物和下载 | 基础实现 | Phase 7 |
| Phase 9 | 持久化、任务恢复、观测和迁移收尾 | 部分实现 | 可与后段部分并行 |

`EntityKnowledgeProfile`、持久化 `KnowledgeTerm` 和知识建议队列不属于上述首期阶段。只有同一实体已积累多个视频，并且重复维护背景资料或术语成为可测量成本时，才另建后续方案；该方案不得成为 Phase 0-5 闭环的前置依赖。

## 5. Phase 0：契约与基线

### Task 0.1：建立能力契约测试

**修改/新增：**

- `test/app/videoops-current-contract.test.ts`
- 必要时补充 `test/video/*`

锁定以下现有行为：

- 本地上传同时返回 `local:*` 和 `video_asset_*`，主流程使用 asset ID。
- 本地资产可预览、分析、生成计划并调用渲染。
- 受限平台返回 `needs_upload`。
- 旧 API 和旧 URL 不因新流程立即失效。

### Task 0.2：修正状态语义设计，不改行为

在 `src/video/types.ts` 增加向后兼容的新状态类型和 capability shape；旧 `ingestStatus` 保留到 Phase 1 完成迁移。

### Task 0.3：记录验证基线

运行：

```bash
corepack pnpm exec vitest run test/video test/app/video-ingest-route.test.ts test/app/video-analysis-routes.test.ts test/app/video-render-route.test.ts test/ui/video-editor.test.tsx
corepack pnpm exec tsc --noEmit
```

**验收：** 新契约测试通过；没有修改生产行为；记录全量测试既有失败。

## 6. Phase 1：统一输入与来源获取

### Task 1.1：建立 SourceAdapter 接口

**新增：**

- `src/video/sources/types.ts`
- `src/video/sources/registry.ts`
- `src/video/sources/local.ts`
- `src/video/sources/youtube.ts`
- `src/video/sources/bilibili.ts`
- `test/video/source-adapters.test.ts`

YouTube 适配器复用现有元数据/字幕服务；B站第一版至少返回公开元数据能力状态，不能仅因 URL 被识别就标记全部 ready。

### Task 1.2：改造来源状态

**修改：**

- `src/video/types.ts`
- `src/video/ingest.ts`
- `src/video/asset-store.ts`
- `app/api/video/ingest/route.ts`

增加 `metadataStatus`、`transcriptStatus`、`mediaStatus` 和 warnings。为旧资产读取时计算默认值，不破坏现有 JSON。

### Task 1.3：统一本地上传 API

**新增/修改：**

- `app/api/video/assets/upload/route.ts`
- `src/video/upload.ts`
- `app/api/youtube/local-upload/handler.ts`
- `test/app/video-upload-route.test.ts`

新的通用上传服务负责落盘、媒体分析和创建资产；旧 YouTube route 只做兼容委托。上传补件时接受 `pendingAssetId`，把 `needs_upload` 资产补全，而不是创建两个无关联记录。

### Task 1.4：简化 `/clip`

**修改：**

- `src/ui/youtube/clip-input-panel.tsx`
- `app/clip/page.tsx`
- `test/ui/clip-input-panel.test.tsx`
- `test/app/clip-page.test.tsx`

移除首页内容分类、固定关注点、具体名称和复用范围。保留 URL、上传、处理限制提示和最近任务入口。

### Task 1.5：统一 URL 路由

YouTube URL 也创建/关联 `VideoAsset`，资产预览仍使用 iframe；旧 `/clip/{youtubeId}` 保持兼容并可进入关联任务。禁止出现“能播放但没有资产”或“有资产但不能继续分析”的分叉。

### Task 1.6：以 VideoOpsJob 作为工作台聚合根

**新增/修改：**

- `app/api/video/jobs/route.ts`
- `app/api/video/jobs/[jobId]/sources/route.ts`
- `app/clip/jobs/[jobId]/page.tsx`
- `src/video/job-store.ts`
- 对应 API/page tests

一次输入创建一个任务并关联一个或多个资产；工作台内可继续添加 URL 或上传文件。现有 `/clip/[assetId]`、YouTube ID 和 `local:*` 路由通过兼容解析进入相应 job，避免后续多视频能力被单 asset 页面限制。

**Phase 1 验收：**

- YouTube URL 创建带真实来源状态的资产并可 iframe 预览。
- B站返回已实际取得的能力，不夸大 ready。
- 抖音/TikTok/小红书 URL 提示上传，上传后补全同一任务。
- 本地上传继续可预览和分析。
- 一个任务可包含多个来源并逐个显示处理状态。
- 首页不再提前写入分类和复用边界。

## 7. Phase 2：持久化多模态分析

### Task 2.1：AnalysisBundle 独立 ID 与 Store

**新增/修改：**

- `src/video/analysis-types.ts`
- `src/video/analysis-store.ts`
- `src/video/types.ts`
- `src/video/job-store.ts`
- `test/video/analysis-store.test.ts`

分析记录包含版本、pipeline/provider 版本、阶段状态、字幕质量、策略版本、各阶段输入规模/缓存命中/成本单位、总体质量和降级原因。修复 `analysisBundleIds: [assetId]`。

### Task 2.2：AnalysisCoordinator

**新增/修改：**

- `src/video/analysis/coordinator.ts`
- `src/video/analysis/policy.ts`
- `src/video/analyze.ts`
- `app/api/video/analyze/route.ts`
- `app/api/video/analyses/[analysisId]/route.ts`
- `test/video/analysis-coordinator.test.ts`
- `test/video/analysis-policy.test.ts`

API 只接收 `assetId` 和可选强制重跑/深度分析参数；前端不再传回 bundle。重复请求复用兼容版本的最新分析。Coordinator 每层执行质量门，证据足够时以 `sufficient_evidence` 跳过更贵阶段；证据不足时只把字幕缺口或候选窗口升级到下一层。

### Task 2.3：字幕与 ASR 接入

按顺序：兼容缓存 -> 平台字幕 -> 字幕缺口 Whisper/ASR -> 无媒体降级。复用现有 YouTube transcript、normalizer 和 Whisper 适配器，输出 `TimedTranscript` 的完整文本与带时间轴 segment；provider 真正提供词级时间戳时才保存 tokens。

YouTube 需要新增统一 transcript resolver 并保留现有 provider：

- 已有 OAuth 且当前视频可由授权用户管理时，优先 `captions.list -> captions.download` 官方路径。
- API key 只用于可公开读取的元数据，不能宣称可下载任意公开视频字幕。
- 普通公开视频继续按可用性/预期成本选择现有 `youtube-watch` 与 `supadata`，响应记录 `transcriptProvider`。
- 字幕轨列表成功但正文下载失败仍是 degraded/failed，不能标记 transcript ready。
- 每条字幕记录保存 manual/auto/asr、语言、coverageRatio、timestampPrecision、gapRanges 和版本。

### Task 2.4：抽帧、OCR 与视觉摘要接入

**复用：**

- `extractVideoFrames`
- `frame-ocr` signal adapter

实现两阶段视觉策略：先用 FFmpeg 场景变化、15 秒稀疏采样、感知哈希去重和低分辨率 OCR 建立候选；再只对字幕/ASR、音频峰值、镜头边界、OCR 或分类不确定性命中的窗口调用视觉模型。标准 policy 最多 120 张粗采样帧、12 个视觉窗口、每窗口 3 帧；视觉模型输入只传采样帧和必要上下文，所有结果按帧 hash + provider/model 缓存。

### Task 2.5：时序音频与语义分段

将当前整段音频平均值升级为低成本分窗能量、静音和语音活动序列；结合字幕、镜头形成 `SemanticSegment`。字幕充分时不执行全片 ASR；只转录空白区间及少量上下文。游戏、剧情、教程、访谈采用不同边界保护规则。

### Task 2.6：移除伪成功 fallback

`src/video/edit-plan.ts` 在没有可定位候选时返回 `needs_review` 和原因；仅在用户明确选择“均匀摘要切片”时生成均匀段。

**Phase 2 验收：**

- 分析刷新页面后仍可读取。
- 每个阶段显示完成、降级或失败原因。
- 有字幕视频保留时间轴；无字幕本地视频至少使用 FFmpeg + 帧理解。
- 字幕覆盖充分时不会重复执行全片 ASR 或视觉大模型。
- 字幕局部缺失时只对 gap ranges 做 ASR；视觉模型只接收预算内候选窗口。
- YouTube transcript 明确记录 official OAuth、youtube-watch、supadata 或 ASR 来源，不把 API key 描述成字幕权限。
- 相同视频和分析 policy 重跑能命中字幕、帧和视觉缓存，并记录各阶段成本。
- OCR/视觉/ASR 不可用时流程可继续，但不会伪装完整分析。
- 无可信候选时不自动生成“关键片段”。

## 8. Phase 3：实体、可信资料与任务内术语归一

### Task 3.1：实体候选与确认

**新增：**

- `src/video/entities/types.ts`
- `src/video/entities/resolver.ts`
- `src/video/entities/store.ts`
- `app/api/video/analyses/[analysisId]/confirmation/route.ts`
- `test/video/entity-resolver.test.ts`

从标题、平台信息、字幕、OCR 和视觉摘要生成候选实体。用户确认后才创建稳定 entity ID 和 domainKey。

### Task 3.2：EvidenceRecord 与来源策略

**新增：**

- `src/video/evidence/types.ts`
- `src/video/evidence/store.ts`
- `src/video/evidence/source-policy.ts`
- `test/video/evidence-store.test.ts`

区分 video/platform/official/trusted/user/inference；记录 URL、时间、信任等级和采用状态。

### Task 3.3：可信资料适配器

**新增：**

- `src/video/research/registry.ts`
- `src/video/research/official-web.ts`
- `src/video/research/steam.ts`
- `src/video/research/service.ts`
- `test/video/research-service.test.ts`

先实现注册表和 Steam/通用官方站点两个窄适配器。复用现有 public page extraction，但将网页内容视为不可信数据，防止提示注入。非 Steam 游戏必须路由到游戏官网或发行方，不把 Steam 当作所有游戏的权威源。

### Task 3.4：用户资料 API 与 UI

**新增/修改：**

- `app/api/video/evidence/route.ts`
- `src/ui/clip/evidence-panel.tsx`
- `src/ui/clip/video-editor.tsx`
- 对应 API/UI tests

支持文本、URL 和文件；支持事实补充、事实修正、背景说明和资料停用。资料位置在分析结果之后，不回到首页；必须表达、禁止表达和目标受众留到画像生成后的运营策略阶段。

### Task 3.5：任务内术语归一

**新增：**

- `src/video/terminology.ts`
- `test/video/terminology.test.ts`

实现轻量 `TerminologyHint`：canonical、aliases、category、source、可选 negativeSignals 和 evidence IDs。来源仅限少量 `ContentProfile` 内置提示、当前任务分析和用户补充；结果写入 AnalysisBundle，不创建独立 Store/API。内置提示可以没有 evidence，但视频命中记录必须有关联 evidence。负责实体别名、ASR/OCR 口语和专业事件词归一；禁止跨任务自动合并，禁止把 negativeSignals 作为正向候选。

**Phase 3 验收：**

- 用户能看到系统为何判断为某个游戏/产品/主题并确认或修正。
- 自动资料有来源 URL 和信任等级。
- 用户资料能被保存、停用并关联到后续视频画像。
- 低置信度实体默认只允许当前视频复用。
- 任务内术语归一能追溯到 canonical 值和 evidence，不是不可解释的裸标签。
- 不同任务和实体的术语提示不会自动合并。
- 术语提示只辅助当前任务理解，不会触发历史视频片段召回。

## 9. Phase 4：生成并确认视频画像

### Task 4.1：VideoPortrait 模型和 Store

**新增：**

- `src/video/portrait/types.ts`
- `src/video/portrait/store.ts`
- `test/video/video-portrait-store.test.ts`

画像必须有独立 ID、job ID、版本、source asset IDs、analysis bundle IDs、evidence IDs 和 `draft/needs_confirmation/confirmed/stale` 状态。画像时间单元必须保留真实源、时间边界和 evidence IDs；VideoOpsJob 同步增加 `portraiting/portrait_ready/portrait_confirmed` 阶段状态。

### Task 4.2：VideoPortraitService

**新增：**

- `src/video/portrait/service.ts`
- `src/video/portrait/schema.ts`
- `test/video/video-portrait-service.test.ts`

服务输入只能是已保存的 AnalysisBundle、有效 EvidenceRecord、已确认 EntityProfile、任务内 TerminologyHint 和用户确认结果，输出包括内容身份、摘要、结构、时间单元、价值地图、可剪机会、完整性约束、风险和质量。术语提示只能辅助归一，不能证明视频中出现某内容；LLM 可负责语义聚合，确定性校验器负责来源、时间边界、术语命中和 evidence 引用。LLM 不可用时生成结构化降级画像并记录 `degradedReasons`，仍允许用户审查和确认。

### Task 4.3：用 ContentProfile 辅助画像生成

**修改：**

- `src/video/content-profiles.ts`
- 新增 portrait profile schema/tests

为每类补充画像结构提示、实体类型、少量术语提示、时间单元角色、价值维度、完整性约束和风险规则。`ContentProfile` 是系统模板，`EntityProfile` 是确认身份，`TerminologyHint` 是任务内辅助值，`VideoPortrait` 是具体视频实例；术语提示不建立独立持久化领域。

### Task 4.4：画像 API、确认与失效传播

**新增：**

- `app/api/video/portraits/route.ts`
- `app/api/video/portraits/[portraitId]/route.ts`
- `src/video/portrait/staleness.ts`
- 对应 API tests

分析、有效资料、实体或事实修正发生变化时，关联画像变为 stale；画像变化继续使依赖的 Brief、CampaignPlan 和候选失效。正式切片只接受 confirmed 画像。

Phase 4 完成时同步改造兼容 `/api/video/edit-plan`：服务端解析最新 confirmed portrait；没有画像时返回 `409 portrait_confirmation_required`，不再接受客户端裸 AnalysisBundle 直接切片。

### Task 4.5：画像工作台

**拆分：**

- `src/ui/clip/video-editor.tsx`
- `src/ui/clip/source-panel.tsx`
- `src/ui/clip/analysis-panel.tsx`
- `src/ui/clip/video-portrait-panel.tsx`

画像面板展示内容身份、内容摘要、结构、时间单元、传播价值、可剪机会、限制、引用和质量降级。用户可修正后确认；时间单元点击应跳转视频对应区间。

**Phase 4 验收：**

- 分析和资料准备完成后必然产生一份独立 VideoPortrait 或明确的 `needs_review` 原因。
- 画像刷新后可恢复，并能追溯到分析版本和 evidence。
- 用户能修正和确认画像，点击时间单元能播放正确源视频区间。
- 分析或资料变化会使旧画像及下游产物失效。
- 尚未确认的画像不能进入正式切片。

## 10. Phase 5：运营策略、画像驱动切片与多输出 CampaignPlan

### Task 5.1：CreativeBrief 模型和版本

**新增：**

- `src/video/brief/types.ts`
- `src/video/brief/store.ts`
- `src/video/brief/service.ts`
- `app/api/video/briefs/route.ts`
- `test/video/brief-service.test.ts`

Brief 必须引用 confirmed `videoPortraitId + version`，只保存目标受众、运营目标、平台、数量、长度、关注点、同源片段重复度规则、必须/禁止表达、语气和 CTA。首期 `reuseMode` 固定为 `same_source`，API 对其它值返回校验错误。用户只提供目标时，系统根据画像生成建议策略；用户也可直接输入策略，记录 `strategySource`。画像版本变化时 Brief 标记 stale。

### Task 5.2：切片执行 Profile

**修改：**

- `src/video/content-profiles.ts`
- `src/video/edit-plan.ts`
- 新增 slicing profile schema/tests

为每类补充切片角色、信号权重、边界策略、objective 权重、风险规则和平台约束。移除通用 profile 中硬编码的 `genre: "game"`。

### Task 5.3：画像驱动候选资产化

新增 `CandidateService`，只能从 `VideoPortrait.timelineUnits` 和 `clipOpportunities` 生成带 evidence、角色、多维分数和风险的候选。首期每个候选的 `sourceAssetId` 必须属于当前 `VideoOpsJob.sourceAssetIds`，不调用历史素材检索。候选评分同时读取画像的价值/完整性约束和 Brief 的运营目标；禁止直接使用客户端上传的裸 bundle 绕过画像。

### Task 5.4：CampaignPlan 模型

**新增/修改：**

- `src/video/campaign/types.ts`
- `src/video/campaign/store.ts`
- `src/video/campaign/planner.ts`
- `app/api/video/campaigns/route.ts`
- `test/video/campaign-planner.test.ts`

一个 Campaign 引用固定 portrait/brief 版本，包含 1 到多个 OutputPlan；每个输出有独立 angle、hypothesis、时长、平台、时间线和文案。

### Task 5.5：LLM 结构化策略

LLM 输入限于已确认画像、Brief、候选摘要、引用 evidence 和平台规则。输出经过 schema、画像时间边界、事实引用、时长、重复和风险校验。失败时返回确定性单方案或 `needs_review`，不能静默生成模板化假方案。

### Task 5.6：运营策略 UI 与多样性约束

新增 `src/ui/clip/brief-panel.tsx`。系统从画像推荐受众、关注点、输出数量和长度，用户确认运营策略后再启动切片。增加跨输出重复度上限、不同 hook/angle 和素材预算；允许同一高价值 payoff 被复用，但必须解释其必要性。

**Phase 5 验收：**

- 用户可请求 1、2 或 3 个输出。
- 生成请求明确引用 confirmed portrait 和 confirmed Brief 版本。
- 至少两个输出在 hook、结构或目标上有实质差异。
- 每个片段可追溯到 portrait timeline unit、source asset 和 evidence。
- hook、caption、CTA 和 risk 不再都是固定模板。
- 同一资产以新平台或新策略再次创建 Brief 时复用 confirmed portrait，不重复运行完整分析。
- API 无法通过伪造 `sourceAssetId` 把任务外历史素材写入 CampaignPlan。

## 11. Phase 6（后续）：R2 同对象跨资产素材检索与多源编排

Phase 6 不属于首期同源闭环。只有 Phase 5 的画像版本、来源校验、权限字段和同源多输出稳定后才开始；Phase 0-5 的 UI 不展示本阶段入口。

### Task 6.1：补全 ClipAsset 复用元数据

增加 source portrait ID/version、portrait timeline unit ID、entity、topic、rights、media availability、fingerprint、technical quality 和 evidence IDs。为现有记录提供兼容默认值。

### Task 6.2：MaterialRetrievalService

**新增：**

- `src/video/retrieval/eligibility.ts`
- `src/video/retrieval/ranker.ts`
- `src/video/retrieval/service.ts`
- `test/video/material-retrieval.test.ts`

服务输入为当前 confirmed VideoPortrait 和 CreativeBrief。先执行硬门槛，再按画像对象/主题相关性、运营目标、角色、质量、多样性和风险排序。第一版使用结构化索引和文本相似度，不上向量数据库。

### Task 6.3：复用确认 UI

在方案阶段显示推荐素材、来源视频、与当前画像的匹配理由、允许复用原因和预览。用户可以采用、拒绝或只对本次任务启用。

### Task 6.4：多源计划

`CampaignPlanner` 和 Timeline 全程保留每个 clip 的 `sourceAssetId`。删除任何把所有来源重写为当前页面 `videoId` 的逻辑。

**Phase 6 验收：**

- 不同游戏/产品素材不会因同一内容大类而互相推荐。
- 每个复用候选都说明与当前画像哪些对象、主题或结构单元匹配。
- media 不可访问或 scope 不允许的片段不会进入候选。
- 用户采用历史片段后，OutputPlan 和渲染输入保留真实来源。
- 当前视频单独生成路径不受影响。

R3“跨任务多源互补合成”和 R4“知识/结构复用的新创作”不并入 Phase 6。二者需要分别补充任务级综合画像、互补性排序、事实时效校验，以及新脚本/旁白/视觉素材的生成与权利模型，待 R2 稳定后单独制定方案。

## 12. Phase 7：多输出编辑器

### Task 7.1：统一 Timeline schema

用一个保存于 OutputPlan 的 timeline 替代 UI 临时 `TimelineClip` 和 YouTube composition payload 之间的重复映射。增加 schema 版本和迁移函数。

### Task 7.2：编辑操作

支持：

- 输出 Tab 切换、复制和删除。
- 视频片段拖拽排序、移动、trim、split、删除、禁用。
- 多源片段预览。
- 字幕段编辑和样式预设。
- BGM、原声音量和淡入淡出。
- undo/redo 和自动保存。

不在这一阶段实现复杂特效系统。

### Task 7.3：计划更新和版本 API

**新增：**

- `PATCH /api/video/output-plans/:id`
- `POST /api/video/output-plans/:id/versions`

使用版本号避免旧页面覆盖新修改。历史方案可以恢复到时间线继续编辑。

**Phase 7 验收：**

- 刷新页面后编辑状态完整恢复。
- 切片顺序、边界、字幕和音频设置都进入保存计划。
- 多源片段点击后播放正确源和区间。
- 旧 generic editor 的基础 seek/trim 行为保持可用。

## 13. Phase 8：渲染与产物交付

### Task 8.1：RenderJob/Artifact Store

**新增：**

- `src/video/render/types.ts`
- `src/video/render/store.ts`
- `src/video/render/service.ts`
- `app/api/video/renders/route.ts`
- `app/api/video/renders/[renderId]/route.ts`
- `test/video/render-service.test.ts`

API 返回 render ID，前端轮询状态。初期 worker 可在同进程执行，但数据模型和 API 保持异步。

### Task 8.2：FFmpeg 渲染语义补齐

**修改：**

- `src/youtube/highlights/render-ffmpeg.ts`
- `src/youtube/highlights/render-runner.ts`

实现：

- 16:9、9:16、1:1 的 crop/safe pad。
- 不同输入分辨率、帧率和音轨的统一。
- 原声/BGM 混音、音量、淡入淡出。
- 字幕 burn-in 或 sidecar 策略。
- 片尾音画自然结束。
- 中断清理和失败阶段记录。

### Task 8.3：产物下载

新增带访问校验和 Range 支持的 artifact route。UI 展示文件大小、时长、方案版本、风险检查和下载操作，不直接暴露服务器绝对路径。

### Task 8.4：渲染契约测试

除命令参数单测外，加入小型真实 fixture 的集成测试，并使用 ffprobe 断言时长、分辨率、音轨和字幕/BGM结果。

**Phase 8 验收：**

- 保存的 OutputPlan 与渲染输入是同一版本。
- 多源视频可以输出 MP4。
- 9:16/1:1 真正改变输出画面。
- BGM、原声和字幕在产物中可验证。
- 用户可从 UI 下载产物，而不是只看到本机路径。

## 14. Phase 9：持久化、恢复与可观测性

### Task 9.1：Repository 边界和原子写

为 asset、analysis、evidence、portrait、brief、campaign、clip 和 render 建立 repository interface。JSON 实现使用临时文件 + rename 原子写和简单锁，避免并发覆盖。

### Task 9.2：持久媒体目录

将上传和渲染产物迁移到配置化持久目录；启动时检查旧 `/tmp` 记录并标记 `media_missing`，不静默失败。

### Task 9.3：任务恢复

应用启动后将中断的分析/渲染任务标记为可重试；支持显式 retry 和取消。不得让 HTTP 请求生命周期成为唯一任务生命周期。

### Task 9.4：指标和审计日志

记录来源获取、分析阶段、画像生成/确认、LLM fallback、候选采用、渲染结果和用户修正。日志不能包含 API key 或整份敏感用户资料。

### Task 9.5：数据迁移评估

在真实数据量和并发需求明确后再决定 SQLite、MongoDB 或 PostgreSQL。选择标准包括原子事务、JSON 查询、任务锁、备份和部署复杂度；数据库迁移单独写 RFC。

**Phase 9 验收：**

- 进程重启后资产、分析、画像、方案和渲染状态一致。
- 并发更新不会破坏 JSON。
- 丢失媒体有明确状态和修复入口。
- 可定位每个失败阶段和 provider fallback。

## 15. 端到端验收场景

### 场景 A：本地游戏长视频

上传 -> 自动识别候选游戏 -> 用户确认并补充官方资料 -> 生成包含比赛结构、反杀时间单元和传播价值的视频画像 -> 确认涨粉/抖音/2 个输出策略 -> 按画像切片并组合“15 秒反杀钩子版”和“30 秒过程价值版” -> 调整时间线 -> 渲染两个 9:16 MP4。

### 场景 B：YouTube 教程

输入 URL -> iframe 预览 -> 获取公开元数据和字幕 -> 识别教程步骤 -> 用户补充可信警告资料 -> 生成含完整步骤和错误边界的视频画像 -> 在策略中确认必须保留的警告 -> 按画像生成知识摘要版和操作步骤版 -> 输出带字幕视频。

### 场景 C：抖音分享链接

输入 URL -> 识别平台 -> 明确 `needs_upload` -> 用户上传原文件补全同一资产/任务 -> 进入正常分析并生成画像，不误走 YouTube API。

### 场景 D：种草视频与用户资料

上传产品实测视频 -> 识别产品 -> 用户添加官网参数 -> 生成事实、测试过程、卖点证据和风险边界画像 -> 在运营策略中添加“禁止医疗功效表述” -> 按画像生成种草与转化两个版本 -> 每个卖点能追溯到画像时间单元和用户/官方 evidence。

### 场景 E：同一对象素材复用

新视频画像确认实体为已归档游戏 -> 系统只推荐画像对象和运营策略匹配且允许复用的历史片段 -> 用户加入一个补充 context 片段 -> 多源预览、保存和渲染成功。

## 16. 每阶段验证模板

每个 Phase 完成前必须执行：

```bash
corepack pnpm exec vitest run <phase-targeted-tests>
corepack pnpm exec tsc --noEmit
```

涉及 UI 时增加：

- React Testing Library 行为测试。
- 桌面和移动视口截图检查。
- 视频/iframe 非空和控件不重叠检查。

涉及 FFmpeg 时增加：

- 命令计划单测。
- 小 fixture 真实执行。
- ffprobe 结果断言。

涉及外部平台或 LLM 时增加：

- adapter contract test。
- success/unavailable/needs_upload/rate_limit/failure 测试。
- 录制 fixture 或依赖注入，测试默认不访问真实网络。

## 17. 推荐执行顺序

第一里程碑先完成 Phase 0 到 Phase 3，交付可信的输入与理解底座：

```text
输入 -> 真实来源状态 -> 持久化分析 -> 实体/资料确认
```

第二里程碑完成 Phase 4 和 5，才形成第一个真正可用的单任务纵向闭环：

```text
生成并确认视频画像 -> 确认运营 Brief -> 按画像切片 -> 组合 1 到多个新视频方案
```

第三里程碑先完成 Phase 7-9，让同源方案可编辑、可渲染、可恢复；Phase 6 作为后续增强，让同对象历史素材在明确授权后可复用。R3/R4 再单独规划。每个里程碑都可独立演示，但只有完成 Phase 5 后才可以把系统描述为“从视频生成运营方案”的闭环。

不要先扩展更多首页选项，也不要先增加更多静态 ContentProfile。当前最高优先级是把来源、分析、可信资料和用户修正稳定沉淀为真正被下游消费的视频画像；画像没有生成并确认前，不进入正式切片合成。
