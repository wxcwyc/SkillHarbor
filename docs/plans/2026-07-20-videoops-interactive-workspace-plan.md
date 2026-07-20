# VideoOps 交互式视频运营工作台方案与开发计划

**日期：** 2026-07-20  
**状态：** 既有方案的 UI/应用层补充计划，待实施  
**依赖：** `docs/plans/2026-07-15-videoops-content-to-campaign-system-design.md`、`docs/plans/2026-07-15-videoops-content-to-campaign-implementation-plan.md`

## 1. 目标与边界

本文件是当前开发的主线方案，优先解决 UI、交互式工作台、入口统一和应用服务接线。既有 Phase 0-9 方案作为辅方案和底座，提供数据模型、后端能力、API 契约、依赖关系与质量约束；两者并行推进，不要求先完成老方案全部阶段才开始前端。前端负责引导用户完成“输入 -> 理解 -> 确认 -> 画像 -> 策略 -> 切片 -> 编辑 -> 导出”；现有 YouTube 高光、FFmpeg signal、profile、candidate、LLM rerank 和 render 能力继续复用，不重写成熟算法。

ChatCut 只借鉴三点：分阶段引导、处理期间收集参数、用自然语言解释分析结果。产品核心仍以可追溯 `VideoAnalysisBundle`、`VideoPortrait`、`CreativeBrief` 和 `CampaignPlan` 为准，不把聊天记录当作事实或编辑计划。

## 2. 用户流程

```text
/clip
  输入 URL 或本地文件
      ↓
/clip/jobs/{jobId}
  来源建档、预览、处理状态
      ↓
  分析：字幕 -> ASR -> FFmpeg -> OCR/抽帧 -> 视觉（按质量门升级）
      ↓
  确认：分类、实体、可信资料、事实修正
      ↓
  画像：VideoPortrait 时间单元、结构、传播价值、风险
      ↓
  策略：CreativeBrief（平台、目标、数量、时长、关注点）
      ↓
  方案：候选切片 + LLM rerank + 多个 OutputPlan
      ↓
  编辑：多输出时间线、字幕、BGM、画幅、预览
      ↓
  导出：RenderJob、Artifact、下载
```

所有输入都创建或关联一个 `VideoOpsJob`。新流程不再根据 `video_asset_*`、`local:*` 或 YouTube ID 选择不同编辑器；旧 URL 继续兼容，但只作为重定向到 job 的兼容入口。

## 3. 页面信息架构

### 3.1 `/clip` 输入首页

只保留：

- URL 输入，可识别 YouTube、B站、TikTok、抖音、小红书。
- 本地视频上传和拖放。
- 最近任务/素材库入口。
- 平台能力和受限平台上传提示。

不出现内容类型、游戏名称、关注点、运营目标、目标平台或复用范围。首页不创建分类结论，不要求用户先理解视频。

### 3.2 `/clip/jobs/{jobId}` 工作台

采用桌面三栏、移动端上下堆叠布局：

- 顶部：任务名称、来源数量、当前阶段、保存/恢复状态。
- 左栏：来源资产列表、每个资产的预览和 capability status。
- 中栏：视频播放器、阶段内容、可点击时间轴。
- 右栏：当前阶段的确认或配置表单。
- 底部：阶段操作栏，仅显示当前阶段可执行动作。

阶段导航是状态化的，不允许跳过必要前置：

`来源` -> `分析` -> `确认` -> `画像` -> `策略` -> `方案` -> `编辑` -> `导出`

### 3.3 分析阶段

显示：

- 视频预览。
- 每个分析层级的状态、耗时、provider、降级原因和质量。
- 字幕覆盖率、ASR 缺口、OCR/视觉状态。
- 技术信号作为“分析证据”折叠展示。

`silenceBreak`、`sceneChange`、音频峰值等只作为候选证据，不直接命名为最终高光，也不直接显示为 `hook/proof/payoff`。

### 3.4 确认阶段

显示系统候选和证据：

- 内容类型和置信度。
- 具体实体候选及来源。
- 视频摘要、语言、受众建议。
- 用户确认/修正分类和实体。
- 可信资料文本、URL、文件上传。
- 事实补充、事实修正、背景约束和资料停用。

### 3.5 画像阶段

显示可确认的 `VideoPortrait`：

- 内容身份和摘要。
- 结构时间线：每个单元包含源资产、起止时间和 evidence IDs。
- 传播价值：知识、情绪、娱乐、实用、商业。
- 可剪机会：完整事件、视觉高点、反转、结果、钩子。
- 完整性约束、风险和质量降级。

点击时间单元必须让播放器跳转到对应源区间。用户确认画像后才允许进入策略阶段。

### 3.6 策略阶段

用内置向导或可选 LLM 对话收集 `CreativeBrief`：

- 目标平台。
- 运营目标：增长、互动、种草、转化、教育、品牌、娱乐。
- 输出数量。
- 每条目标时长。
- 画像推荐的关注点，可多选并允许补充。
- 字幕、BGM、画幅、语气、CTA、必须/禁止表达。
- 首期 `reuseMode` 固定为 `same_source`，不提供跨资产素材选择。

对话只能修改待确认表单，不直接写入事实、画像或时间线。用户确认后保存 Brief，记录 `strategySource: user | llm | mixed`。

### 3.7 方案与编辑阶段

方案页先给出 1 到 3 个有差异的输出卡片，再进入对应时间线：

- 方案名称、角度、目标、时长、来源片段。
- Hook、context、proof、turning point、payoff、CTA。
- 每个片段的 portrait unit、evidence、原因和风险。

编辑器支持拖拽排序、trim、split、禁用、字幕编辑、BGM、音量、画幅、预览和自动保存。技术候选和最终方案分层展示；用户可以展开查看信号依据。

## 4. 后端流程和 API

### 4.1 直接复用

- `src/video/sources/*`、`src/video/ingest.ts`：平台识别和能力状态。
- `src/video/upload.ts`、旧 `/api/youtube/local-upload`：上传兼容委托。
- `src/video/analysis/*`、`src/video/analysis-store.ts`：分阶段分析、缓存、质量门。
- `src/youtube/highlights/signals/*`：FFmpeg 音频、镜头、OCR 信号。
- `src/youtube/highlights/engine.ts`：确定性候选生成。
- `src/youtube/highlights/refiner.ts`：候选 LLM rerank。
- `src/video/portrait/*`、`brief/*`、`campaign/*`、`render/*`：画像、Brief、Campaign 和渲染模型。

### 4.2 统一入口 API

| API | 用途 | 处理方式 |
|---|---|---|
| `POST /api/video/jobs` | 创建任务并关联输入 | 新增；URL/上传统一进入 job |
| `PATCH /api/video/jobs/:jobId/sources` | 添加或补件 | 新增；支持 needs_upload 补件 |
| `GET /api/video/jobs/:jobId` | 恢复工作台 | 新增 |
| `POST /api/video/analyses` | 启动/复用分析 | 新增协调器入口；幂等 |
| `GET /api/video/analyses/:id` | 阶段进度和 bundle | 复用/补齐已有接口 |
| `PATCH /api/video/analyses/:id/confirmation` | 分类、实体、事实确认 | 复用已有确认逻辑 |
| `POST /api/video/evidence` | 用户资料和约束 | 复用已有接口 |
| `POST /api/video/portraits` | 生成画像 | 复用已有 service/store |
| `PATCH /api/video/portraits/:id` | 修改/确认画像 | 补齐确认和 stale 传播 |
| `POST /api/video/briefs` | 保存运营策略 | 复用已有 Brief API |
| `POST /api/video/campaigns` | 生成多输出方案 | 复用已有 planner |
| `PATCH /api/video/output-plans/:id` | 保存编辑时间线 | 复用已有 output-plan store |
| `POST /api/video/renders` | 异步渲染 | 复用已有 RenderJob |
| `GET /api/video/renders/:id` | 查询和下载 | 复用已有 artifact API |

旧 `/api/youtube/*` 保留兼容，但新 UI 不直接调用旧高光 API。旧 `/clip/{id}` 根据 ID 查找或创建 job 后重定向到工作台。

## 5. 生成方案的真实规则

```text
AnalysisBundle
  = metadata + transcript/ASR + FFmpeg signals + OCR/visual evidence
VideoPortrait
  = confirmed identity + semantic timeline units + value map + constraints
CreativeBrief
  = objective + platform + output count + focus + compliance
CandidateService
  = portrait units + content profile + brief objective
LLM rerank
  = semantic value + hook/angle + evidence validation + risk
CampaignPlan
  = distinct OutputPlans
```

FFmpeg 信号只负责低成本发现窗口；现有 highlight engine 可复用为候选底层。最终片段必须绑定 `VideoPortrait.timelineUnitId` 和 evidence，LLM 不得创建不存在的时间边界或无证据事实。没有足够证据时返回 `needs_review`，不把均匀切段伪装成高光。

## 6. 与既有 Phase 0-9 计划的关系

新的交互式工作流是开发优先级；既有计划按需提供对应的后端能力。前端每完成一个工作流，就接入已有 API；只有 API 或数据能力确实缺失时，才按既有 Phase 补实现，不为追求阶段编号而重复开发。

| 当前优先工作流 | 既有方案提供的底座 | 说明 |
|---|---|---|
| 统一入口与工作台骨架 | Phase 0-1 | 锁定兼容契约、统一来源、job 和 `/clip` |
| 分析与确认交互 | Phase 2-3 | 接入分阶段分析、实体、可信资料和术语 |
| 画像工作台 | Phase 4 | 使用既有 VideoPortrait API、版本和 stale 传播 |
| CreativeBrief 与对话向导 | Phase 5 | 对话只是 Brief 的输入方式，不改变 Brief 模型 |
| 多输出方案 | Phase 5 | 复用 CandidateService、CampaignPlan 和 OutputPlan |
| 编辑器与导出接线 | Phase 7-8 | 使用统一 Timeline、RenderJob 和 Artifact |
| 兼容迁移与恢复 | Phase 9 | 使用既有持久化、恢复、审计和迁移要求 |

Phase 6 的跨资产素材检索仍然不属于首期；首期 `reuseMode` 固定为 `same_source`。本文件不新增 `EntityKnowledgeProfile`、独立术语库、向量检索或多用户项目模型。

## 7. 开发计划

### Workstream 1：统一入口与工作台骨架（对应既有 Phase 0-1）

- 增加 job 聚合查询和来源补件 API。
- 本地上传、YouTube URL、其它 URL 全部返回/关联 job。
- 新建 `/clip/jobs/[jobId]`，旧路由只做兼容重定向。
- 实现阶段导航、来源栏、播放器、错误/加载/恢复状态。
- 验收：四类输入进入同一工作台，不再进入旧 `VideoEditor` 分叉。

### Workstream 2：分析与确认交互（对应既有 Phase 2-3）

- 将分析 coordinator 的阶段状态接入 UI。
- 分析期间显示字幕/ASR/视觉质量和成本降级。
- 接入分类、实体确认和 evidence panel。
- 验收：无字幕、受限平台、视觉不可用时都有明确降级，不展示伪高光。

### Workstream 3：画像工作台（对应既有 Phase 4）

- 接入 portrait 生成、查看、时间单元跳转和确认。
- 画像变更触发 Brief/Campaign stale。
- 验收：未确认画像不能生成正式剪辑方案。

### Workstream 4：CreativeBrief 与对话向导（对应既有 Phase 5）

- 增加策略表单和内置 LLM 对话面板。
- 对话只填充表单草稿，用户确认后提交 Brief。
- 根据画像推荐关注点，不再使用首页固定关键词。
- 验收：同一源视频可基于同一画像创建不同平台/目标 Brief。

### Workstream 5：画像驱动多输出方案（对应既有 Phase 5）

- CandidateService 复用现有 signals/engine。
- 对候选执行 LLM rerank、标题、Hook、CTA 和风险校验。
- 生成多个有不同角度的 OutputPlan。
- 验收：每个片段可追溯到画像单元和 evidence，至少两个输出有实质差异。

### Workstream 6：编辑器与导出接线（对应既有 Phase 7-8）

- 将 OutputPlan timeline 作为唯一编辑状态。
- 实现多输出 Tab、拖拽、trim、split、字幕/BGM/画幅和自动保存。
- 接入 RenderJob、artifact、下载和恢复。
- 验收：刷新后编辑状态不丢失，渲染消费的版本与 UI 保存版本一致。

### Workstream 7：兼容迁移与质量收尾（对应既有 Phase 9）

- 旧 YouTube 高光页面和旧本地编辑器保留只读/兼容入口。
- 清理新 UI 对旧 `/api/youtube/highlights` 的直接调用。
- 增加端到端测试：本地视频、YouTube URL、受限 URL、无字幕游戏视频、多输出渲染。
- 记录旧链路和新链路的能力差异，不删除旧数据。

## 7. 完成标准

- `/clip` 只负责输入和任务入口。
- 任意输入都进入同一 job 工作台。
- 用户能看到并确认系统对视频的理解。
- 技术候选不直接作为最终剪辑结果。
- 方案只由 confirmed `VideoPortrait + CreativeBrief` 生成。
- 现有 FFmpeg/highlight/LLM/render 能力被复用且旧 API 兼容。
- 多输出可以编辑、保存、恢复、渲染和下载。
- 关键测试、TypeScript 和真实 fixture 渲染通过。
