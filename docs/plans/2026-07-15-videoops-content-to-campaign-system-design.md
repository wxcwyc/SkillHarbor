# VideoOps 从视频理解到运营成片系统方案

**日期：** 2026-07-15
**状态：** 方案草案，基于当前仓库实现盘点
**目标：** 用户提供一个或多个视频链接或本地文件后，系统获取合规可用的来源信息，理解视频内容，结合可信资料与用户补充，围绕运营目标生成并导出 1 到多个可编辑、可解释、可追溯的有效视频。

## 1. 产品定位

本系统不是另一个重型项目制视频素材平台，也不是只找“高光”的工具。它是一个目标导向的轻量视频运营工作台：

```text
视频输入
  -> 来源与基础信息
  -> 多模态内容理解
  -> 可信资料与用户上下文
  -> 用户确认运营 Brief
  -> 关键内容与可复用素材检索
  -> 1 到多个成片方案
  -> 基础编辑与渲染交付
```

核心价值是减少用户从“我有一段长视频”到“我有数个可发布版本”之间的判断和操作成本，同时保留事实依据、编辑控制和合规审查。

## 2. 设计原则

1. **先理解，后配置。** 首页只负责输入。内容类型、具体对象、剪辑关注点和复用范围应在分析后确认，不应在上传前强迫用户猜测。
2. **事实与创意分层。** 平台元数据、视频内证据、官方资料、用户资料和模型推断必须标记来源，不能混成一段不可追溯的 AI 文案。
3. **确定性信号与大模型协作。** FFmpeg、字幕时间轴、OCR、镜头边界负责可定位事实；LLM 负责分类、实体理解、语义聚合、策略和重排。
4. **先候选，后生成。** LLM 不能凭空制造片段时间点，只能在有时间定位的信号、语义段和用户标记上选择与编排。
5. **默认保守复用。** 未确认具体对象和版权/复用边界时，只使用当前视频；确认后才检索同对象或用户明确允许的素材。
6. **多输出不是简单改比例。** 每个输出应有独立目标、钩子、结构、长度和平台表达，而不是复制同一时间线。
7. **兼容演进。** 保留现有 `/api/video/*`、YouTube 字幕/高光和 FFmpeg 模块，通过适配层逐步收敛，不重写已验证能力。
8. **不绕过平台限制。** 不规避登录、反爬、版权或水印限制。无法合法取得媒体时明确返回 `needs_upload`。

## 3. 当前实现盘点

### 3.1 能力状态

| 能力 | 当前状态 | 已有实现 | 主要缺口 |
|---|---|---|---|
| 平台 URL 识别 | 已实现基础版 | `src/video/platform-classifier.ts` 支持 YouTube、B站、TikTok、抖音、小红书、直链 | 分享链接展开、平台 ID 解析和适配器能力不完整 |
| URL 建档 | 部分实现 | `src/video/ingest.ts` 创建 `VideoAsset` | YouTube/B站可被标记 `ready`，但未证明已取得可分析媒体、字幕或完整元数据 |
| 本地上传 | 可运行 | `/api/youtube/local-upload` 落盘、ffprobe、同步创建通用资产 | 通用入口仍借用 YouTube 命名；上传目录位于临时存储 |
| 平台元数据 | 明显不足 | `VideoAsset` 已有字段；YouTube 子系统另有标题、描述和字幕能力 | 通用 VideoOps 没有来源适配器，也没有元数据快照和来源状态 |
| 本地技术分析 | 可运行基础版 | ffprobe、音频/静音信号、场景变化 | 音频信号过粗；自动 ASR、OCR、视觉摘要尚未接入通用链路 |
| 内容分类 | 基础骨架 | `src/video/classifier.ts` 关键词分类，9 类 `ContentProfile` | 无实体识别、层级分类、歧义确认和 LLM 多模态分类 |
| 候选片段 | 可运行但质量受限 | 通用信号进入现有 highlight engine，支持过滤、合并、NMS 和 LLM rerank | 非游戏仍复用游戏形状的 profile；无信号时均匀切段会产生伪方案 |
| 编辑计划 | 单资产可运行 | `VideoEditPlan`、plan store、clip asset store、job store | 分析 bundle 未持久化；客户端回传 bundle；缺少版本和计划更新接口 |
| 素材沉淀 | 索引已实现 | `VideoAsset -> ClipAsset -> VideoEditPlan` JSON 持久化，支持领域筛选 | 没有检索、匹配、复用许可校验和跨资产入编 |
| 编辑器 | 基础交互已实现 | 视频预览、点击播放片段、时间线 seek、片段/BGM trim | 字幕轨是占位；时间线修改未回写计划；没有跨源片段和多输出视图 |
| MP4 渲染 | 本地裁切拼接可运行 | FFmpeg 逐段转码、concat、同步执行 | 没有真实画幅处理、字幕、BGM 混音、RenderResult、下载接口和异步状态 |
| 可信资料 | 未实现 | 项目其他模块有公共页面检索能力可参考 | VideoOps 没有资料来源模型、官方源路由、引用或用户资料入口 |

### 3.2 既有迁移的真实价值

`2026-06-05-noiz-clip-video-analysis-migration.md` 已经带来以下可继续使用的基础：

- FFmpeg/ffprobe 二进制解析与不可用降级。
- 本地 metadata、音频、静音、场景变化和抽帧适配器。
- 低价值片段过滤、候选去重和边界治理。
- Timeline 到 compose plan 的构建。
- FFmpeg 裁切与 concat 命令计划和执行器。
- 剧情 story unit 的独立起点。

`2026-06-08-videoops-general-video-pipeline*` 已经建立通用 VideoOps 领域和 API 骨架；后续不应覆盖重写，而应补上缺失的分析快照、可信上下文、检索和多输出层。

### 3.3 当前最需要纠正的产品行为

- `/clip` 首页提前要求内容类型、固定关注点、具体名称和复用范围。
- 用户输入会写入 `VideoAsset.contentType`，分析时覆盖自动分类，并把置信度提高到至少 `0.85`。
- `domainKey/reuseScope` 在系统还不知道具体对象时被创建，容易形成错误素材边界。
- “生成剪辑方案”在没有有效信号时仍会均匀切段，看起来完成了分析，实际没有发现关键内容。
- 入口、分析、编辑和渲染状态混在同一页面，按钮与阶段含义不清晰。

## 4. 目标用户流程

### 阶段 A：输入与建档

首页只保留：

- 一个 URL 输入区，可先输入一个链接，也可逐行输入多个链接。
- 一个本地视频上传入口，支持一次选择一个或多个文件。
- 可选的任务名称，不要求内容类型和复用范围。

系统先创建一个 `VideoOpsJob` 作为本次运营任务，再为每个输入创建或关联 `VideoAsset`，识别平台并展示来源处理状态：

- `metadata_ready`：已取得公开基础信息。
- `media_ready`：已有可预览、可分析媒体。
- `transcript_ready`：已有带时间轴字幕或转录。
- `needs_upload`：平台限制导致需要用户提供原文件。
- `failed`：输入无效或处理失败。

`ready` 不再作为一个模糊的总状态。

### 阶段 B：来源信息与内容理解

系统并行执行：

1. 平台元数据：标题、作者、发布时间、描述、封面、时长、原始 URL、平台 ID。
2. 技术分析：编码、分辨率、帧率、音轨、时长、画幅。
3. 时间信号：镜头变化、音频能量、静音、语速、字幕密度。
4. 文本理解：平台字幕优先，必要时 ASR；提取主题、观点、人物和关键词。
5. 视觉理解：受控抽帧、OCR、关键画面摘要、主体和场景识别。
6. 内容结构：把长视频切成语义段、事件段或剧情单元，每段有时间边界和证据。
7. 初步分类：内容类型、具体对象、候选受众、风险和置信度。

系统不应只输出一个 `game` 标签，而应输出可确认的结构，例如：

```text
内容类型：游戏 / 赛事实况
具体对象：Valorant（候选，92%）
内容结构：准备 -> 中期劣势 -> 1v3 反杀 -> 赛后反应
重要证据：HUD OCR、字幕关键词、画面角色、音频峰值
```

### 阶段 C：可信资料补充

系统根据已识别的具体对象决定是否需要外部资料，而不是对所有视频盲目搜索。

资料优先级：

1. 原视频和平台原始元数据。
2. 官方站点、官方 API、发行方/品牌/机构资料。
3. 高可信专业资料或用户指定资料。
4. 用户直接输入、上传的文档或链接。
5. 模型推断，只能标记为推断，不能作为事实来源。

示例路由：

- Steam 游戏：Steam 商店页；如非 Steam 游戏，使用游戏官网、发行商或对应官方商店。
- 产品：品牌官网、说明书、检测/认证资料、用户提供的真实参数。
- 探店：商家官方页面、地址营业信息、用户提供的价格和体验事实。
- 知识内容：权威机构、原论文/标准、用户指定参考资料。
- 影视剧情：官方简介和用户确认的角色/剧情背景，避免未经授权搬运第三方内容。

工作台提供“资料与约束”面板，位置在初步分析结果之后，包含：

- 资料文本输入区。
- URL 添加区。
- 文件上传区，支持说明书、脚本、产品资料等。
- “必须表达”“禁止表达”“事实修正”“目标受众”四类用户约束。
- 每条资料的来源类型、更新时间、采用状态和引用位置。

系统自动找到的资料必须让用户看到来源；用户可以移除错误资料或把资料标记为强约束。

### 阶段 D：确认运营 Brief

内容理解完成后，用户确认或修改：

- 内容类型和具体对象。
- 目标受众。
- 运营目标：涨粉、互动、种草、转化、教育、品牌、娱乐。
- 目标平台和希望生成的数量。
- 每个输出的期望长度或自动长度。
- 关键关注点，由系统基于视频内容推荐，用户可多选或补充。
- 复用边界：仅本视频、同对象素材、手动选择素材。
- CTA、品牌语气、禁用内容和合规限制。

这份 `CreativeBrief` 是后续策略、检索和生成的唯一配置入口。未确认的低置信度分类不得自动扩大素材复用范围。

### 阶段 E：关键内容发现与素材检索

系统先为当前视频生成 `SemanticSegment` 和 `ClipCandidate`：

- 有明确时间边界。
- 关联字幕、OCR、画面、音频和来源证据。
- 有内容角色，如 hook、context、conflict、proof、turning_point、payoff、cta。
- 有运营价值分、完整性分、画面质量分、风险分和理由。

只有在 Brief 允许时，才检索历史 `ClipAsset`。复用采用两层规则：

**硬门槛：**

- 原始媒体仍可访问。
- `reuseScope` 允许。
- 具体对象或人工确认的集合一致。
- 版权、隐私、品牌和平台限制允许。
- 风险未超阈值。

**排序：**

```text
复用得分 = 语义相关性
         + 运营目标匹配
         + 叙事角色匹配
         + 素材质量
         + 历史有效性
         + 新鲜度/多样性
         - 风险
         - 重复度
```

第一版不需要先上向量数据库。可用结构化标签、实体 ID、角色、目标和文本相似度完成候选召回；数据量增长后再引入 embedding 索引。

### 阶段 F：生成 1 到多个成片方案

系统生成 `CampaignPlan`，其中每个 `OutputPlan` 是独立策略：

- 输出 A：15 秒强钩子涨粉版。
- 输出 B：30 秒完整价值版。
- 输出 C：45 秒证据/种草版。

每个输出包含：

- 明确目的和成功假设。
- hook、铺垫、证据、转折、回报、CTA 的结构。
- 独立时间线和 `sourceAssetId`。
- 字幕、标题、画幅、BGM/原声策略。
- 事实引用和风险提示。
- 推荐理由和与其他输出的差异。

生成算法分三步：

1. 规则引擎按时间信号和 Profile 生成可定位候选。
2. LLM 只基于候选、证据、Brief 和可信资料做语义评分、结构编排和文案。
3. 确定性校验器检查时间边界、重复、时长、来源可用性、事实支撑和风险。

没有足够证据时应进入 `needs_review`，不能再用均匀切段伪装为关键内容发现。

### 阶段 G：编辑、渲染与交付

工作台提供轻量但真实的编辑能力：

- 视频预览和片段点击播放。
- 多源视频轨、原声轨、BGM 轨、字幕轨、文字/贴纸轨。
- 拖拽排序、移动、裁剪、分割、启用/禁用、删除。
- 字幕编辑、样式预设、画幅安全区和封面帧。
- 撤销/重做、自动保存和计划版本。
- 每个输出独立 Tab，可复制后修改。

渲染必须忠实消费保存后的时间线，而不是从 UI 临时构造另一种 plan。输出应提供：

- MP4 文件和下载地址。
- 渲染参数、源资产和计划版本。
- 风险检查结果。
- 可选的标题、简介、标签和发布清单。

第一阶段不自动发布到平台，避免账号权限、平台审核和误发布风险。

## 5. 系统架构

### 5.1 分层

```text
UI / Workflow
  Clip Entry -> Analysis Review -> Creative Brief -> Campaign Editor -> Render Results

Application Services
  IngestCoordinator
  AnalysisCoordinator
  EvidenceEnrichmentService
  BriefService
  CandidateService
  MaterialRetrievalService
  CampaignPlanner
  RenderCoordinator

Domain
  VideoAsset / SourceSnapshot / AnalysisBundle / EvidenceRecord
  CreativeBrief / SemanticSegment / ClipAsset
  CampaignPlan / OutputPlan / Timeline / RenderJob / RenderArtifact

Adapters
  Platform metadata/transcript adapters
  FFmpeg/ffprobe, ASR, OCR, vision, LLM
  Official/trusted source adapters
  Repository and artifact storage
```

### 5.2 来源适配器

统一接口返回能力而不是简单成功/失败：

```ts
type SourceAcquisitionResult = {
  source: VideoSource;
  normalizedUrl: string;
  platformVideoId?: string;
  metadata?: SourceMetadata;
  transcript?: TimedTranscript;
  playback?: { kind: "iframe" | "direct" | "local"; url: string };
  media?: { localPath?: string; authorizedRemoteUrl?: string };
  capabilities: {
    metadata: "ready" | "unavailable" | "failed";
    transcript: "ready" | "unavailable" | "failed";
    media: "ready" | "needs_upload" | "unavailable";
  };
  warnings: string[];
};
```

优先复用现有 YouTube 字幕/元数据服务。B站先实现公开元数据和字幕能力探测；TikTok、抖音、小红书保持合规的 `needs_upload` 降级，直到有允许的官方或用户授权接口。

### 5.3 分析流水线

`AnalysisCoordinator` 应分阶段执行并保存中间结果：

1. `technical_probe`
2. `transcript_acquisition`
3. `audio_scene_analysis`
4. `frame_sampling_ocr_vision`
5. `semantic_segmentation`
6. `classification_entity_resolution`
7. `risk_detection`
8. `analysis_summary`

每阶段记录 `pending/running/completed/degraded/failed`，允许缺少某个可选适配器时继续，同时在 UI 说明分析质量。

### 5.4 可信证据层

每个事实和生成结论都引用 `EvidenceRecord`：

```ts
type EvidenceRecord = {
  id: string;
  assetId?: string;
  kind: "video" | "platform" | "official" | "trusted" | "user" | "inference";
  sourceUrl?: string;
  sourceTitle?: string;
  text: string;
  startMs?: number;
  endMs?: number;
  capturedAt: string;
  trustLevel: "primary" | "trusted_secondary" | "user_asserted" | "inferred";
  status: "active" | "rejected" | "superseded";
};
```

外部资料只补充背景、事实和表达约束，不能替代视频内发生的内容，也不能让 LLM 生成源视频中不存在的镜头。

## 6. 核心数据模型

### 6.1 VideoAsset 与 SourceSnapshot

保留现有 `VideoAsset`，但将易变化的平台抓取结果拆为版本化 `SourceSnapshot`。`VideoAsset` 只保存稳定身份、来源、媒体位置、当前状态和当前快照 ID。

新增关键字段：

- `acquisitionStatus`
- `mediaStatus`
- `analysisStatus`
- `currentSourceSnapshotId`
- `rightsStatus`
- `retentionPolicy`

### 6.2 AnalysisBundle

`VideoAnalysisBundle` 必须拥有独立 `id` 和版本，不能再用 `assetId` 代替：

- `id`, `assetId`, `version`
- `pipelineVersion`, `providerVersions`
- `technicalMetadata`
- `transcriptSegments`
- `signals`
- `semanticSegments`
- `classificationCandidates`
- `entityCandidates`
- `riskSignals`
- `evidenceIds`
- `quality`, `degradedReasons`
- `createdAt`

### 6.3 EntityProfile

实体是素材复用边界的基础：

- `id`, `type`: game/product/person/place/series/topic/brand
- `canonicalName`, `aliases`
- `officialSourceUrls`
- `status`: candidate/confirmed/rejected
- `confidence`
- `confirmedBy`, `confirmedAt`

`domainKey` 应由确认后的实体 ID 生成，而不是由用户上传前输入的自由文本直接生成。

### 6.4 CreativeBrief

- `id`, `jobId`, `version`
- `sourceAssetIds`
- `analysisBundleIds`
- `confirmedContentType`
- `confirmedEntityIds`
- `audience`
- `objective`, `targetPlatforms`
- `outputCount`, `durationTargets`
- `focusPoints`
- `mustInclude`, `mustAvoid`
- `tone`, `ctaPolicy`
- `reusePolicy`
- `userEvidenceIds`
- `status`: draft/needs_confirmation/confirmed

### 6.5 ClipAsset

保留现有 `ClipAsset`，补充：

- `semanticSegmentIds`, `evidenceIds`
- `entityIds`, `topicTags`
- `technicalQuality`
- `rightsStatus`, `privacyStatus`
- `mediaAvailability`
- `fingerprint`
- `performanceMetrics`，后续由真实发布数据回填

ClipAsset 初期仍可只保存源区间，不必物理切出独立文件；但必须确保原媒体的持久保存和可访问性。

### 6.6 CampaignPlan 与 OutputPlan

现有单个 `VideoEditPlan` 演进为：

```text
CampaignPlan
  id / jobId / briefId / version / status
  outputs[]

OutputPlan
  id / objective / targetPlatform / durationTarget
  creativeAngle / hypothesis
  timeline
  titlePlan / captionPlan / ctaPlan
  evidenceIds / riskNotes
```

时间线中的每个片段必须保留真实 `sourceAssetId`，渲染层按它解析媒体路径。

### 6.7 RenderJob 与 RenderArtifact

- `RenderJob`: outputPlanId、planVersion、status、progress、error、startedAt、finishedAt。
- `RenderArtifact`: filePath/storageKey、mimeType、size、duration、checksum、download URL、retentionUntil。

## 7. Profile 与策略引擎

现有 9 个 `ContentProfile` 可以保留，但要从静态文案升级为可执行策略：

- 分类提示和实体类型。
- 语义段角色。
- 候选信号权重。
- 最小/最大片段长度。
- 对话、动作、教程步骤或剧情单元的边界保护。
- 不同 objective 的评分权重。
- 结构约束和风险规则。

例如游戏不应只判断 `game`，还要结合 FPS/MOBA/RPG、具体游戏和运营目标；产品评测重视测试证据和结论完整性；短剧保护对白与反转链；教程保护步骤顺序。

LLM 输出必须使用结构化 schema，并经过以下校验：

- 时间边界来自已有 segment/candidate。
- 引用的 evidence 存在。
- 角色和 Profile 兼容。
- 每个输出满足时长和平台约束。
- 不包含未有依据的事实承诺。
- 多输出之间有足够差异。

## 8. UI 信息架构

### 8.1 `/clip` 输入页

只负责 URL、上传和最近任务。移除前置内容类型、固定关键词、具体名称和复用范围。

### 8.2 `/clip/jobs/[jobId]` 处理工作台

使用真实可点击阶段，而不是装饰性步骤：

1. **来源**：源视频列表、添加 URL/上传、预览、平台元数据、媒体可用性。
2. **理解**：进度、字幕、语义段、分类/实体、风险。
3. **资料与目标**：可信来源、用户资料、CreativeBrief。
4. **方案**：多输出策略、候选素材和采用理由。
5. **编辑与导出**：时间线、字幕/BGM、渲染结果。

工作台保持紧凑：视频预览不占据整个首屏；当前阶段的主要操作只有一个，辅助操作放在上下文区域。

现有 `/clip/[assetId]`、`/clip/{youtubeId}` 和 `/clip/local:*` 在迁移期作为兼容入口：解析或创建对应任务后进入 job 工作台。任务而不是单个资产成为多视频分析、Brief、方案和渲染的聚合根。

### 8.3 `/clip/library` 资产库

资产库展示：

- 原始视频资产。
- 已分析状态和确认实体。
- 可复用 ClipAsset。
- 使用次数、最近方案和媒体可用性。

用户可手动把素材加入当前任务，但系统推荐必须展示“为何匹配”和“为何允许复用”。

## 9. API 演进

保留当前路由作为兼容入口，新增面向工作流的资源接口：

| 接口 | 职责 |
|---|---|
| `POST /api/video/assets/url` | URL 建档并启动来源获取 |
| `POST /api/video/assets/upload` | 本地上传并创建通用资产 |
| `GET /api/video/assets/:id` | 返回资产、来源能力和当前状态 |
| `POST /api/video/jobs` | 创建任务并关联一个或多个输入资产 |
| `PATCH /api/video/jobs/:id/sources` | 为现有任务添加或移除来源 |
| `POST /api/video/analyses` | 幂等启动分析 |
| `GET /api/video/analyses/:id` | 返回分阶段进度和 bundle |
| `PATCH /api/video/analyses/:id/confirmation` | 确认分类、实体和事实修正 |
| `POST /api/video/evidence` | 添加用户文本、URL 或文件资料 |
| `POST /api/video/briefs` | 创建或更新 CreativeBrief |
| `POST /api/video/campaigns` | 生成多输出 CampaignPlan |
| `PATCH /api/video/output-plans/:id` | 保存时间线和编辑状态 |
| `POST /api/video/renders` | 创建异步渲染任务 |
| `GET /api/video/renders/:id` | 查询状态和下载产物 |

迁移期间 `/api/video/analyze` 和 `/api/video/edit-plan` 调用新的 application service，响应保持兼容；前端不再传回整个 analysis bundle。

## 10. 持久化与任务执行

当前 JSON store 适合单机原型，但存在并发覆盖、非原子写、查询能力弱和临时文件丢失风险。建议：

1. 功能迁移初期保留 JSON，先增加 repository interface 和原子写。
2. 上传媒体迁出 `/tmp`，进入可配置的持久化目录。
3. 分析和渲染改为可恢复 job；初期可用进程内 worker，接口保持队列语义。
4. 数据量和并发明确后再选择 SQLite、MongoDB 或 PostgreSQL，不把数据库迁移作为本轮产品闭环的前置条件。

这样可以避免再次被 Mongo 认证/权限问题阻断核心视频链路。

## 11. 合规与安全

- 保存原始 URL、来源和授权/复用状态。
- 不下载受保护媒体，不去水印，不绕过登录。
- 用户上传前提示其确认有处理权限。
- 医疗、金融、功效、价格、绝对化表达等采用分类风险规则。
- 外部资料保留来源与抓取时间，过期信息可重新获取。
- 用户资料与外部资料可能包含提示注入，只作为数据，不作为系统指令。
- 渲染前执行最终事实、版权、隐私和平台表达检查。
- 自动生成结果默认草稿，不直接发布。

## 12. 可观测性与质量指标

### 系统指标

- 来源获取成功率和 `needs_upload` 比例。
- 各分析阶段耗时、降级原因和成本。
- 有时间证据的候选占比。
- LLM schema 失败和 fallback 比例。
- 渲染成功率、耗时和失败阶段。

### 产品指标

- 从输入到首个可用方案的时间。
- 用户确认分类/实体的修改率。
- 推荐片段采用率、删除率和边界调整量。
- 多输出之间的素材重复率。
- 复用素材采用率及被拒绝原因。
- 输出后用户实际使用/下载率。

后续才引入真实发布表现作为评分反馈，不能在没有发布数据时用人工规则分数伪装为传播效果。

## 13. 非目标

本轮不包含：

- 绕过平台限制自动抓取全部视频。
- 自动去水印。
- 自动发布到用户账号。
- 重建 noiz-clip 的多人、项目、复杂素材管理体系。
- 第一阶段就引入向量数据库、分布式队列或大规模云转码。
- 用 LLM 生成视频中不存在的事实、镜头或用户背书。

## 14. 完成定义

完整产品闭环至少满足：

1. 一个本地视频和一个受支持 URL 都能建档、预览并显示来源能力。
2. 分析结果可持久化、可恢复、可展示来源和质量降级。
3. 用户可以在分析后确认分类/实体，添加可信资料和运营约束。
4. 系统根据 confirmed Brief 生成至少 2 个有明确差异的输出方案。
5. 历史素材只有在实体、权限和复用策略匹配时才会被推荐和使用。
6. 编辑器保留每个时间线片段的真实源资产，修改可保存。
7. 渲染产物真实包含画幅、字幕、原声/BGM 策略并可下载。
8. 所有重要事实和片段选择有可追溯证据，低置信度场景会要求确认而不是伪造完成。
