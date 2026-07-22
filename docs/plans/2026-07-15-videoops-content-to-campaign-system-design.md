# VideoOps 从视频理解到运营成片系统方案

**日期：** 2026-07-15
**状态：** 持续实施；2026-07-22 已完成低成本事件理解主链路
**目标：** 用户提供一个或多个视频链接或本地文件后，系统获取合规可用的来源信息，理解视频内容，结合可信资料与用户补充生成可确认的视频画像，再根据视频画像和运营目标进行切片、组合，生成并导出 1 到多个可编辑、可解释、可追溯的新视频。

> **2026-07-22 实施更新：** 本文定义的领域流程不变。多模态内容理解已采用“长视频分区 -> 低成本信号召回 -> 3 至 5 帧局部事件理解 -> 结构化事件合并 -> 全局理解”的实现，详见 [`2026-07-22-videoops-low-cost-event-understanding-design.md`](./2026-07-22-videoops-low-cost-event-understanding-design.md) 和对应的[开发计划](./2026-07-22-videoops-low-cost-event-understanding.md)。旧的全片固定 12/20 个视觉窗口只保留为历史迁移背景，不再是当前主路径。

## 1. 产品定位

本系统不是另一个重型项目制视频素材平台，也不是只找“高光”的工具。它是一个目标导向的轻量视频运营工作台：

```text
视频输入
  -> 来源与基础信息
  -> 多模态内容理解
  -> 可信资料与用户上下文
  -> 实体确认与任务内术语归一
  -> 生成并确认视频画像
  -> 确认运营目标与策略
  -> 按画像切片（首期仅使用本任务源视频）
  -> 组合成 1 到多个新视频
  -> 基础编辑与渲染交付
```

核心价值是减少用户从“我有一段长视频”到“我有数个可发布版本”之间的判断和操作成本，同时保留事实依据、编辑控制和合规审查。

## 2. 设计原则

1. **先理解，后配置。** 首页只负责输入。内容类型、具体对象和剪辑关注点应在分析后确认，不应在上传前强迫用户猜测；首期固定为同源复用，不要求用户选择复用范围。
2. **事实与创意分层。** 平台元数据、视频内证据、官方资料、用户资料和模型推断必须标记来源，不能混成一段不可追溯的 AI 文案。
3. **分析先沉淀为视频画像。** 来源信息、视频内证据、可信资料和用户修正先形成版本化视频画像；后续切片不能绕过画像直接消费零散分析输入。
4. **确定性信号与大模型协作。** FFmpeg、字幕时间轴、OCR、镜头边界负责可定位事实；LLM 负责把证据组织为视频画像，并在画像和运营策略约束下进行候选重排与编排。
5. **画像与策略分离。** 视频画像回答“这个视频是什么、讲了什么、哪里发生了什么、有什么价值和风险”；运营 Brief 回答“面向谁、在哪个平台、为了什么、生成几个什么版本”。
6. **先画像，后切片。** LLM 不能凭空制造片段时间点，只能从画像中的时间单元、证据和用户标记中选择与编排。
7. **复用分级交付。** 首期只复用本任务源视频的分析、画像和片段来生成不同平台/策略版本；跨资产片段、跨视频合成和知识再创作必须在后续阶段分别实现和授权。
8. **多输出不是简单改比例。** 每个输出应有独立目标、钩子、结构、长度和平台表达，而不是复制同一时间线。
9. **兼容演进。** 保留现有 `/api/video/*`、YouTube 字幕/高光和 FFmpeg 模块，通过适配层逐步收敛，不重写已验证能力。
10. **不绕过平台限制。** 不规避登录、反爬、版权或水印限制。无法合法取得媒体时明确返回 `needs_upload`。

## 3. 当前实现盘点

### 3.1 2026-07-22 实施状态

| 能力 | 当前状态 | 已落地边界 | 后续工作 |
|---|---|---|---|
| 来源与任务入口 | 已实现主流程 | URL/上传统一建档，来源能力分维度保存，工作台可恢复 | 继续补齐受限平台的官方授权获取能力 |
| 分阶段分析 | 已实现 | 分析 bundle 版本化持久化，字幕/ASR/FFmpeg/抽帧/OCR 可按能力降级，任务显示阶段进度 | 用真实媒体持续校准策略和成本 |
| 低成本事件理解 | 已实现 | 5 分钟目标分区、最多 10 分钟；信号融合；每分区 6/10 个事件；3 至 5 帧局部 LLM；结构化全局 LLM；checkpoint/resume | 增加真实视频回归样本，不引入 CLIP/目标检测 |
| 可信资料与确认 | 已实现核心链路 | 用户资料进入分析上下文，分析确认和实体画像有独立持久化记录 | 文件资料和更多官方来源适配器继续扩展 |
| VideoPortrait | 已实现 | 画像持久化、确认、失效传播、证据时间单元和 UI；局部视觉事件可进入画像 | 持续提高内容类型画像质量 |
| Brief/Campaign/输出计划 | 后端已实现，产品闭环仍在完善 | CreativeBrief、CampaignPlan、OutputPlan、版本恢复已有模型/API | 完成多输出编辑体验和全链路实测 |
| 渲染与交付 | 基础能力已实现 | Render store/service/API 和既有 FFmpeg 裁切拼接可用 | 继续补齐字幕、BGM、画幅与真实产物验收 |
| 跨资产复用 | 未进入首期 | 当前固定 `same_source`，不会自动召回历史视频片段 | R2 以后单独实施 |

### 3.2 2026-07-15 初始基线（历史）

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
| 视频画像 | 未实现 | 已有 `VideoAnalysisBundle`、分类和 Profile 类型可作为输入 | 没有独立、持久化、可确认的画像产物；当前代码直接从 analysis bundle 生成剪辑计划 |

### 3.3 既有迁移的真实价值

`2026-06-05-noiz-clip-video-analysis-migration.md` 已经带来以下可继续使用的基础：

- FFmpeg/ffprobe 二进制解析与不可用降级。
- 本地 metadata、音频、静音、场景变化和抽帧适配器。
- 低价值片段过滤、候选去重和边界治理。
- Timeline 到 compose plan 的构建。
- FFmpeg 裁切与 concat 命令计划和执行器。
- 剧情 story unit 的独立起点。

`2026-06-08-videoops-general-video-pipeline*` 已经建立通用 VideoOps 领域和 API 骨架；后续不应覆盖重写，而应在 `AnalysisBundle` 与剪辑计划之间补上视频画像，再补齐可信上下文、检索和多输出层。

### 3.4 noiz-clip 项目画像、知识库与术语的借鉴边界

参考实现：

- `~/projects/noiz-clip/server/src/models/ProjectKnowledge.js`
- `~/projects/noiz-clip/server/src/models/KnowledgeTerm.js`
- `~/projects/noiz-clip/server/src/models/ProjectKnowledgeSuggestion.js`
- `~/projects/noiz-clip/server/src/utils/knowledgeTermRuntime.js`
- `~/projects/noiz-clip/docs/plans/2026-07-02-knowledge-governance-and-evolution-plan.md`

直接借鉴四项经过实际链路验证的原则：

1. 背景知识、术语提示、单条视频/片段事实必须分层，不能把自然语言背景直接当素材命中证据。
2. 任务内术语提示需要 canonical 名称、别名、类别和负向信号，分析命中时保留对应 evidence。
3. 用户确认的视频事实不可被后续自动分析静默覆盖。
4. 负向元素只能排除或降权，不能在 prompt 拼接后重新变成正向 hard condition。

不直接照搬其 `ProjectKnowledge`、持久化 `KnowledgeTerm`、知识建议队列、多用户素材库、Mongo 模型和游戏专用字段。首期只实现当前任务内的轻量术语归一；发行商相同不能扩大术语来源。长期对象知识只有在同一实体积累多个视频、重复维护背景资料成为实际成本后才单独设计。

### 3.5 初始版本需要纠正的产品行为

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

系统先并行执行低成本的元数据、技术探测和确定性时序信号，再按“字幕 -> 语音 -> 画面”的成本阶梯补足内容理解：

1. 平台元数据：标题、作者、发布时间、描述、封面、时长、原始 URL、平台 ID。
2. 技术分析：编码、分辨率、帧率、音轨、时长、画幅。
3. 时间信号：镜头变化、音频能量、静音、语速、字幕密度。
4. 文本理解：平台字幕优先，必要时 ASR；提取主题、观点、人物和关键词。
5. 视觉理解：受控抽帧、OCR、关键画面摘要、主体和场景识别。
6. 内容结构：把长视频切成语义段、事件段或剧情单元，每段有时间边界和证据。
7. 初步分类：内容类型、具体对象、候选受众、风险和置信度。

#### 成本分层与升级条件

| 层级 | 输入与处理 | 默认行为 | 升级条件 |
|---|---|---|---|
| L0 | 缓存、平台元数据、ffprobe、时长、镜头/静音/音量等本地确定性信号 | 总是执行或复用缓存 | 不直接产生语义结论 |
| L1 | 平台人工字幕、自动字幕、已有逐字稿 | 最优先，保留原始时间轴和来源 | 字幕缺失、覆盖不足、无可靠时间轴或语言质量低 |
| L2 | 音轨 ASR | 只转录字幕缺口或全片无字幕时执行 | 仍无法解释关键区间，或内容明显依赖画面 |
| L3 | 稀疏抽帧、场景变化、相似帧去重、低分辨率 OCR | 只建立视觉候选和可定位证据 | 候选仍不确定、需要视觉证明或属于视觉主导内容 |
| L4 | 视觉大模型 | 只分析筛选后的高价值/高不确定窗口 | 达到预算、证据覆盖目标或继续分析的边际价值不足时停止 |

字幕不是有/无布尔值。系统必须计算 `coverageRatio`、时间戳精度、语言、人工/自动类型和空白区间。字幕覆盖充分时不重复跑全片 ASR；局部缺口只转录缺口及少量上下文。平台只提供全文但没有可靠时间轴时，可以保存全文用于分类，但不能据此制造切片时间点。

视觉主导内容包括游戏实况、无对白混剪、产品操作演示、屏幕录制和重要信息主要存在于 UI/OCR 的视频。这些类型可以更早进入 L3，但仍不能默认逐帧调用视觉模型。

系统不应只输出一个 `game` 标签，而应输出可确认的结构，例如：

```text
内容类型：游戏 / 赛事实况
具体对象：Valorant（候选，92%）
内容结构：准备 -> 中期劣势 -> 1v3 反杀 -> 赛后反应
重要证据：HUD OCR、字幕关键词、画面角色、音频峰值
```

### 阶段 C：确认分类/实体并补充可信资料

用户先查看初步分类和实体候选，确认或修正具体游戏、产品、人物、地点、系列或主题。系统再根据已确认实体决定是否需要外部资料，而不是对所有视频盲目搜索；低置信度且未确认的实体不自动触发定向资料检索。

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
- “事实补充”“事实修正”“背景说明”“无效资料”四类资料处理。
- 每条资料的来源类型、更新时间、采用状态和引用位置。

系统自动找到的资料必须让用户看到来源；用户可以移除错误资料或把资料标记为强约束。

实体确认后，系统可从当前视频、官方资料和用户输入生成任务内 `TerminologyHint`，用于统一简称、别名和专业表达，例如把游戏简称映射到已确认实体，把 ASR/OCR 中的口语映射为统一事件名称。首期提示只包含 `canonical`、`aliases`、`category` 和可选 `negativeSignals`，随 AnalysisBundle 保存，不建设独立知识库、作用域查询或审核流程。术语提示只能辅助当前任务理解，不能证明视频中出现某内容，也不会触发历史视频片段召回。

### 阶段 D：生成并确认视频画像

前面的来源获取、视频分析、分类/实体确认、可信资料和用户修正都服务于一个明确产物：`VideoPortrait`。

视频画像必须回答：

- 这是什么视频：内容类型、子类型、具体对象、人物/产品/地点和主题。
- 视频讲了什么：核心内容摘要、事实、观点、剧情或操作过程。
- 视频怎样展开：开场、上下文、冲突/问题、过程、转折、证据、结果和结尾。
- 什么时候发生：每个内容单元有 `sourceAssetId`、`startMs`、`endMs` 和 evidence IDs。
- 有什么可传播价值：知识价值、情绪价值、娱乐价值、实用价值、商业价值及其依据。
- 有什么可剪机会：完整事件、关键表达、视觉高点、证据段、反转、结果和可作钩子的内容。
- 有什么限制：事实不确定项、对白/步骤完整性、版权、隐私和表达风险。
- 画像质量如何：覆盖率、置信度、降级原因和仍缺少的资料。

用户在画像页确认或修改分类、实体、事实修正和关键内容单元。确认后的画像成为切片的事实合同；分析或资料发生变化时生成新版本，旧画像以及依赖它的策略和方案标记为 stale。

### 阶段 E：确认运营目标与策略

视频画像确认后，用户配置：

- 目标受众，系统可根据画像建议。
- 运营目标：涨粉、互动、种草、转化、教育、品牌、娱乐。
- 目标平台和希望生成的数量。
- 每个输出的期望长度或自动长度。
- 关键关注点，由系统从画像的传播价值和可剪机会中推荐，用户可多选或补充。
- 同源片段使用规则：是否允许多个输出使用同一关键片段，以及跨输出重复度上限。
- 必须表达、禁止表达、CTA、品牌语气和合规限制。

简单模式下，用户只需选择运营目标和目标平台，系统根据视频画像生成建议策略；高级模式允许用户直接提供完整策略。两种模式最终都保存为 `CreativeBrief`，并记录策略来自用户还是系统建议。

这份 `CreativeBrief` 只描述运营目标和策略，并必须引用一个已确认的 `VideoPortrait` 版本。后续切片的完整输入是 `VideoPortrait + CreativeBrief`；二者任何一方变化都要重新评估候选和方案。首期 `reuseMode` 固定为 `same_source`，不检索任务以外的历史素材。

### 阶段 F：根据画像进行同源切片

系统从画像中的时间单元和可剪机会生成 `ClipCandidate`，而不是重新从零解释原视频：

- 有明确时间边界。
- 关联字幕、OCR、画面、音频和来源证据。
- 有内容角色，如 hook、context、conflict、proof、turning_point、payoff、cta。
- 有运营价值分、完整性分、画面质量分、风险分和理由。

候选评分同时读取画像的内容价值、完整性/风险约束和 Brief 的运营目标。首期候选只能来自当前 `VideoOpsJob.sourceAssetIds`，历史 `ClipAsset` 不参与召回；同一关键片段可被不同输出复用，但每个输出必须有独立目标和结构，并受跨输出重复度约束。

### 4.1 复用能力分类与交付边界

“复用”不是单一能力，按输入来源和创作方式拆为四类：

| 级别 | 名称 | 含义 | 交付阶段 |
|---|---|---|---|
| R1 | 同源/任务内策略复用 | 同一任务明确输入的源视频复用已完成的分析、画像和可定位片段，为不同平台、受众、目标或策略生成多个版本 | **首期实现（Phase 0-5）** |
| R2 | 同对象跨资产片段复用 | 从历史视频中检索同一游戏、产品、人物或系列的已授权片段，加入当前方案 | 后续（Phase 6） |
| R3 | 跨任务多源互补合成 | 从当前任务以外的多个视频画像中检索相似或互补内容单元，形成新的跨源叙事、对比、合集或论证结构 | 后续独立阶段 |
| R4 | 知识/结构复用的新创作 | 只复用已验证事实、观点和内容结构，生成新脚本、旁白或新视觉素材，而不直接复用原片段 | 后续独立阶段 |

R1 的边界是创建任务时由用户明确提供并确认的 `VideoOpsJob.sourceAssetIds`：任务包含一个源视频时只使用该视频；用户明确输入多个视频时，这些视频构成固定任务内来源集，不视为历史素材召回。首期不会在生成过程中自动从资产库扩展来源。R1 复用的是已持久化分析和画像，不重复执行昂贵分析；新 Brief 只重新生成候选排序和 CampaignPlan。

R2-R4 不能仅凭相似度自动启用。后续实现必须增加来源授权、媒体可用性、实体/事实一致性、时效性、上下文完整性、互补性和技术适配校验。高相似只用于召回候选，不能作为允许使用的依据。

当前阶段的产品和 API 约束：

- UI 不展示“同类可复用”“全局素材”或历史素材推荐开关。
- `CreativeBrief.reuseMode` 仅接受 `same_source`，服务端拒绝其它模式。
- `CandidateService` 只读取当前任务已确认画像中的 `timelineUnits` 和 `clipOpportunities`。
- `CampaignPlan` 每个片段的 `sourceAssetId` 必须属于当前任务，校验失败则拒绝保存或渲染。
- 资产库继续沉淀原视频、画像和片段索引，为后续 R2-R4 准备数据，但不在首期自动消费。

以下历史素材规则属于 R2，保留为后续设计，不进入首期实现：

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

R2 第一版不需要先上向量数据库。可用结构化标签、实体 ID、角色、目标和文本相似度完成候选召回；数据量增长后再引入 embedding 索引。R3 还需要评估内容互补性，不能只按相似度排序。

### 阶段 G：组合生成 1 到多个新视频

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

1. 规则引擎从已确认画像的时间单元中生成可定位候选，并遵守画像中的完整性和风险边界。
2. LLM 只基于视频画像、候选、Brief 和引用证据做语义评分、结构编排和文案。
3. 确定性校验器检查时间边界、重复、时长、来源可用性、事实支撑和风险。

没有足够证据时应进入 `needs_review`，不能再用均匀切段伪装为关键内容发现。

### 阶段 H：编辑、渲染与交付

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
  Clip Entry -> Analysis Review -> Video Portrait -> Creative Brief -> Campaign Editor -> Render Results

Application Services
  IngestCoordinator
  AnalysisCoordinator
  EvidenceEnrichmentService
  VideoPortraitService
  BriefService
  CandidateService
  MaterialRetrievalService (R2+, deferred)
  CampaignPlanner
  RenderCoordinator

Domain
  VideoAsset / SourceSnapshot / AnalysisBundle / EvidenceRecord
  EntityProfile / TerminologyHint
  VideoPortrait / CreativeBrief / SemanticSegment / ClipAsset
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

优先复用现有 YouTube 字幕/元数据服务，但必须区分官方接口与现有第三方/页面字幕能力：

1. 先读取已持久化且版本兼容的字幕。
2. 用户已经通过 OAuth 授权且视频属于其可管理频道时，优先使用 YouTube Data API `captions.list` 获取轨道，再用 `captions.download` 下载字幕。
3. 对任意公开视频，YouTube Data API 的 API key 不能直接下载字幕；`captions.list/download` 都要求 OAuth。此时才使用现有 `youtube-watch` 或配置的 `supadata` provider，并明确记录 provider、失败和成本。
4. YouTube 没有可用字幕但已有合法可分析媒体时，进入缺口 ASR；只有 iframe 而没有授权媒体时不能假装完成 ASR，应提示上传或以降级质量继续。

`captions.list` 只返回字幕轨信息，不包含正文；系统不能把列到轨道误判为取得逐字稿。统一 `TimedTranscript` 保存完整文本、带时间轴 segment，并在 provider 真正返回词级时间戳时可选保存 tokens；不得根据句段时间人为伪造逐词时间。B站先实现公开元数据和字幕能力探测；TikTok、抖音、小红书保持合规的 `needs_upload` 降级，直到有允许的官方或用户授权接口。

官方权限与配额依据：[YouTube Captions: list](https://developers.google.com/youtube/v3/docs/captions/list)、[YouTube Captions: download](https://developers.google.com/youtube/v3/docs/captions/download)。

### 5.3 分析流水线

`AnalysisCoordinator` 应按成本策略分阶段执行并保存中间结果：

1. `technical_probe`
2. `transcript_acquisition`
3. `audio_scene_analysis`
4. `frame_sampling_ocr_vision`
5. `semantic_segmentation`
6. `classification_entity_resolution`
7. `risk_detection`
8. `analysis_summary`

每阶段记录 `pending/running/completed/degraded/failed`，允许缺少某个可选适配器时继续，同时在 UI 说明分析质量。

Coordinator 每完成一层都运行质量门：检查文本覆盖、可定位时间单元、实体置信度、视觉依赖度和当前运营任务所需证据。满足目标就跳过更贵层级，并记录 `skippedReason: sufficient_evidence`；不满足时只把缺口区间传给下一层。每次分析保存 `analysisPolicyVersion`、provider、输入规模、缓存命中、估算/实际成本单位、耗时和升级原因，便于后续用真实数据调整预算。

视觉预算使用可验证上限，而不是把整条视频送入模型。2026-07-22 起，旧的全片固定 12/20 个视觉窗口策略已被分区事件预算取代：默认每个分区最多 6 个局部事件，深度分析最多 10 个；每个事件只提交 3 至 5 帧上下文。候选由固定覆盖、FFmpeg scene、低分辨率帧差、OCR 变化、音频峰值和 ASR 关键词融合而成，并按帧 hash、模型和 prompt version 缓存。完整算法、长视频内存边界和降级规则以 7 月 22 日低成本事件理解设计为准。

分析流水线的输出是可追溯的观察与证据，不是最终画像。`VideoPortraitService` 在分析、可信资料和用户确认完成后生成画像；切片服务只接受已保存的画像版本。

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
- `transcriptQuality`: provider、track kind、language、coverage、timestamp precision、gap ranges
- `signals`
- `semanticSegments`
- `classificationCandidates`
- `entityCandidates`
- `riskSignals`
- `evidenceIds`
- `quality`, `degradedReasons`
- `analysisPolicyVersion`, `stageCosts`, `totalCostUnits`
- `createdAt`

### 6.3 EntityProfile

实体用于内容理解，也是后续 R2-R4 素材复用边界的基础；首期不会据此自动召回历史素材：

- `id`, `type`: game/product/person/place/series/topic/brand
- `canonicalName`, `aliases`
- `officialSourceUrls`
- `status`: candidate/confirmed/rejected
- `confidence`
- `confirmedBy`, `confirmedAt`

`domainKey` 应由确认后的实体 ID 生成，而不是由用户上传前输入的自由文本直接生成。

### 6.4 TerminologyHint

首期 `TerminologyHint` 是当前任务的轻量值对象，不拥有独立 Store、API 或生命周期：

- `canonical`
- `aliases`
- `category`: entity/event/scene/ui_signal/value/risk
- `negativeSignals?`
- `source`: system/analysis/user
- `evidenceIds?`

它可由少量内置 `ContentProfile` 术语、当前任务分析和用户补充生成，随 AnalysisBundle 保存。系统提示本身可以没有 evidence，但记录“当前视频命中该术语”时必须关联当前视频 evidence，并只把命中结果写入 VideoPortrait；`negativeSignals` 只能排除或降权，不能成为正向候选。不同实体的任务提示不能自动合并。

### 6.5 VideoPortrait

`VideoPortrait` 是分析准备工作的最终产物，也是切片的直接内容依据：

- `id`, `jobId`, `version`, `status`
- `sourceAssetIds`, `analysisBundleIds`, `evidenceIds`
- `contentType`, `contentSubtype`
- `entityIds`, `people`, `products`, `places`, `topics`
- `terminologyMatches`
- `summary`, `facts`, `claims`, `uncertainties`
- `narrativeStructure` 或 `processStructure`
- `timelineUnits[]`
- `valueMap`: knowledge/emotion/entertainment/practical/commercial
- `clipOpportunities[]`
- `integrityConstraints`: 对白、步骤、事件和前后文保护
- `riskBoundaries`
- `quality`, `degradedReasons`, `missingContext`
- `createdAt`, `confirmedAt`

其中每个 `timelineUnit` 至少包含：

- `sourceAssetId`, `startMs`, `endMs`
- `role`, `summary`
- `entityIds`, `topicTags`
- `valueSignals`, `riskSignals`
- `evidenceIds`

一个任务只有一个源视频时，画像直接描述该视频；多个源视频时，画像同时保留每个来源的时间单元和任务级综合理解，不能丢失片段所属源。

画像状态为 `draft -> needs_confirmation -> confirmed -> stale`。只有 `confirmed` 画像可以进入正式切片；允许用户生成未确认预览，但必须明确标记为低置信度草稿。

### 6.6 CreativeBrief

- `id`, `jobId`, `version`
- `sourceAssetIds`
- `videoPortraitId`, `videoPortraitVersion`
- `audience`
- `objective`, `targetPlatforms`
- `strategySource`: user/generated/hybrid
- `strategySummary`
- `outputCount`, `durationTargets`
- `focusPoints`
- `mustInclude`, `mustAvoid`
- `tone`, `ctaPolicy`
- `reuseMode`: 首期固定为 `same_source`；后续再扩展 cross_asset/multi_source/knowledge_only
- `crossOutputReusePolicy`: 同源片段在多个输出间的重复度和必要性规则
- `userEvidenceIds`
- `status`: draft/needs_confirmation/confirmed

`CreativeBrief` 不重复保存画像事实，只保存运营目标、策略和用户约束。

### 6.7 ClipAsset

保留现有 `ClipAsset`，补充：

- `semanticSegmentIds`, `evidenceIds`
- `terminologyMatches`: canonical 术语、命中信号、置信度和 evidence IDs
- `entityIds`, `topicTags`
- `technicalQuality`
- `rightsStatus`, `privacyStatus`
- `mediaAvailability`
- `fingerprint`
- `performanceMetrics`，后续由真实发布数据回填

ClipAsset 初期仍可只保存源区间，不必物理切出独立文件；但必须确保原媒体的持久保存和可访问性。

### 6.8 CampaignPlan 与 OutputPlan

现有单个 `VideoEditPlan` 演进为：

```text
CampaignPlan
  id / jobId / portraitId / briefId / version / status
  outputs[]

OutputPlan
  id / objective / targetPlatform / durationTarget
  creativeAngle / hypothesis
  timeline
  titlePlan / captionPlan / ctaPlan
  evidenceIds / riskNotes
```

时间线中的每个片段必须保留真实 `sourceAssetId`，渲染层按它解析媒体路径。

### 6.9 RenderJob 与 RenderArtifact

- `RenderJob`: outputPlanId、planVersion、status、progress、error、startedAt、finishedAt。
- `RenderArtifact`: filePath/storageKey、mimeType、size、duration、checksum、download URL、retentionUntil。

## 7. Profile 与策略引擎

需要明确区分四个核心概念：

- `ContentProfile`：系统内置的分类剪辑规则模板，例如游戏、短剧、教程；它不是某条视频的画像。
- `EntityProfile`：当前任务确认的游戏、产品、人物、系列或主题身份。
- `VideoPortrait`：基于某个任务实际视频、证据和用户修正生成的实例化画像。
- `CreativeBrief`：基于已确认视频画像形成的本次运营目标和策略。

`TerminologyHint` 只是 AnalysisBundle/VideoPortrait 的任务内辅助值，不增加第五个持久化领域层。以上概念不能互相代替；不能因术语提示存在就把它升级为切片 hard 条件，只有当前视频 evidence 能证明候选片段。

现有 9 个 `ContentProfile` 可以保留，但要从静态文案升级为生成画像和执行切片时使用的规则模板：

- 分类提示和实体类型。
- 语义段角色。
- 候选信号权重。
- 最小/最大片段长度。
- 对话、动作、教程步骤或剧情单元的边界保护。
- 不同 objective 的评分权重。
- 结构约束和风险规则。

例如游戏不应只判断 `game`，还要结合 FPS/MOBA/RPG、具体游戏和运营目标；产品评测重视测试证据和结论完整性；短剧保护对白与反转链；教程保护步骤顺序。

画像生成和方案生成的 LLM 输出都必须使用独立的结构化 schema，并经过以下校验：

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
2. **分析与资料**：进度、字幕、语义段、可信来源、用户资料、任务内术语归一和风险。
3. **视频画像**：内容身份、结构、时间单元、传播价值、可剪机会、限制和确认状态。
4. **运营策略**：目标、受众、平台、数量、关注点、同源重复度规则和 CreativeBrief。
5. **切片与组合**：当前任务源视频的候选片段、采用理由和多输出结构。
6. **编辑与导出**：时间线、字幕/BGM、渲染结果。

工作台保持紧凑：视频预览不占据整个首屏；当前阶段的主要操作只有一个，辅助操作放在上下文区域。

现有 `/clip/[assetId]`、`/clip/{youtubeId}` 和 `/clip/local:*` 在迁移期作为兼容入口：解析或创建对应任务后进入 job 工作台。任务而不是单个资产成为多视频分析、Brief、方案和渲染的聚合根。

### 8.3 `/clip/library` 资产库

资产库首期展示和恢复长期资产，但不自动向当前任务推荐历史片段：

- 原始视频资产。
- 已分析状态和确认实体。
- 已沉淀 ClipAsset 及其来源、画像版本和媒体可用性。
- 使用次数、最近方案和媒体可用性。

用户可从资产库回到同一源视频，以新的平台或运营策略创建 Brief 并复用其画像。跨资产素材推荐和手动入编属于 R2，Phase 6 后再开放，并必须展示“为何匹配”和“为何允许复用”。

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
| `POST /api/video/portraits` | 从分析、证据和用户修正生成视频画像 |
| `GET /api/video/portraits/:id` | 返回画像版本、质量和确认状态 |
| `PATCH /api/video/portraits/:id` | 修正或确认视频画像 |
| `POST /api/video/briefs` | 创建或更新 CreativeBrief |
| `POST /api/video/campaigns` | 生成多输出 CampaignPlan |
| `PATCH /api/video/output-plans/:id` | 保存时间线和编辑状态 |
| `POST /api/video/renders` | 创建异步渲染任务 |
| `GET /api/video/renders/:id` | 查询状态和下载产物 |

迁移期间 `/api/video/analyze` 和 `/api/video/edit-plan` 调用新的 application service，响应保持兼容；前端不再传回整个 analysis bundle。

兼容是分阶段的：Phase 4 完成前保留旧 edit-plan 行为；Phase 4 后，`/api/video/edit-plan` 必须在服务端解析最新 confirmed portrait。没有已确认画像时返回 `409 portrait_confirmation_required`，不能继续接受客户端裸 bundle 绕过画像。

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

- 从输入到首个可确认画像的时间。
- 画像确认前后的字段修改率和时间单元修正率。
- 从画像确认到首个可用方案的时间。
- 用户确认分类/实体的修改率。
- 推荐片段采用率、删除率和边界调整量。
- 多输出之间的素材重复率。
- 同源画像复用次数、跨输出片段重复率及重新分析节省量。
- R2 开放后再统计跨资产素材采用率及被拒绝原因。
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
- 首期建设 `EntityKnowledgeProfile`、持久化 `KnowledgeTerm`、知识建议队列或独立知识库管理后台。
- 自动检索或编入任务外的历史片段（R2）。
- 基于相似/互补视频的跨源自动合成（R3）。
- 基于历史画像自动生成全新脚本、旁白或视觉素材（R4）。

## 14. 完成定义

完整产品闭环至少满足：

1. 一个本地视频和一个受支持 URL 都能建档、预览并显示来源能力。
2. 分析结果可持久化、可恢复、可展示来源和质量降级。
3. 用户可以在分析后确认分类/实体，添加可信资料和事实修正。
4. 系统能在当前任务内归一实体别名和专业术语，且术语提示不能替代视频 evidence。
5. 系统基于分析、可信资料和用户确认生成可持久化、可版本化、可确认的视频画像。
6. 用户确认运营目标或策略后，系统以 `VideoPortrait + CreativeBrief` 为输入生成有证据的切片候选。
7. 系统把候选片段组合成至少 1 个新视频；请求多输出时，各输出有明确策略差异。
8. 同一源视频可在不重复分析的情况下，为不同平台或运营策略生成新 Brief 和 CampaignPlan；首期不会推荐或使用任务外历史素材。
9. 编辑器保留每个时间线片段的真实源资产，修改可保存。
10. 渲染产物真实包含画幅、字幕、原声/BGM 策略并可下载。
11. 所有画像事实和片段选择有可追溯证据，低置信度场景会要求确认而不是伪造完成。
