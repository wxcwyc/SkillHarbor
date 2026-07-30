# YouTube 自动发布、数据评测与策略学习设计

## 1. 目标

在现有单视频分析、视频画像、运营策略、成片编辑和发布包装之后，增加 YouTube 单平台闭环：

```text
YouTube 账号授权
  -> 自动或定时发布
  -> 24h / 72h / 7d 数据快照
  -> 方案效果评测
  -> 可审核的策略洞察
  -> 后续新视频采用已确认洞察
```

首期不自动重做或重发已经发布的视频。评测结果只沉淀为后续新视频的运营经验，且必须经过用户确认。

## 2. 参考边界

只参考 `ClipForge` 的以下能力：

- YouTube OAuth 授权、频道识别和重新授权状态。
- 上传账号与频道绑定。
- 视频上传任务、失败分类和重试。
- YouTube Data API 与 Analytics API 指标回收。
- 账号状态刷新和数据同步任务。

不迁移以下实现：

- Windows Task Scheduler。
- 外部 Python CLI 和 OpenClaw 容器依赖。
- JSON 设置文件或磁盘统计快照。
- ClipForge 的项目、素材和批处理体系。

当前项目使用 TypeScript 原生实现，并直接关联 `VideoPortrait`、`CreativeBrief`、`OutputPlan`、`RenderArtifact` 和发布包装。

参考实现：

- `ClipForge/server/src/modules/tracking-accounts`
- `ClipForge/server/src/modules/youtube`
- `ClipForge/server/src/modules/task-publish`
- `ClipForge/python-tools/lib/upload/youtube_analytics_client.py`
- `ClipForge/python-tools/lib/upload/account_registry.py`

官方接口：

- YouTube OAuth 2.0 Web Server Flow：
  https://developers.google.com/youtube/v3/guides/auth/server-side-web-apps
- YouTube resumable upload：
  https://developers.google.com/youtube/v3/guides/using_resumable_upload_protocol
- YouTube videos.insert：
  https://developers.google.com/youtube/v3/docs/videos/insert
- YouTube Analytics reports.query：
  https://developers.google.com/youtube/analytics/reference/reports/query
- YouTube Analytics metrics：
  https://developers.google.com/youtube/analytics/metrics

## 3. 设计原则

1. 发布记录冻结输入快照，后续编辑不改变历史归因。
2. OAuth Token 不进入 JSON、日志或前端响应，Refresh Token 必须加密保存。
3. 上传、同步和评测任务必须持久化、可恢复和幂等。
4. 原始指标、确定性评分和 LLM 解释分层保存。
5. 数据不足时只展示事实，不输出优化结论。
6. 策略洞察按频道、目标、内容类型、实体和视频形态隔离。
7. 只有用户确认的洞察才能影响后续新视频。
8. 一次实验默认只改变一到两个主要变量，保留可归因性。

## 4. 系统架构

系统运行两个独立进程：

### 4.1 Next.js Web/API

- 发起和完成 OAuth。
- 管理已授权频道。
- 创建发布任务。
- 展示发布状态和数据。
- 接受或拒绝策略洞察。
- 在新视频运营策略阶段展示匹配洞察。

### 4.2 videoops-worker

- 执行可恢复视频上传。
- 执行立即或定时发布。
- 检查 YouTube 视频处理状态。
- 运行 24h、72h、7d 数据同步。
- 生成确定性评测。
- 生成策略洞察解释。

任务采用数据库队列和租约锁。Worker 异常退出后，租约到期任务可以继续执行。同一发布幂等键只能关联一个 YouTube 视频。

## 5. 数据模型

### 5.1 YouTubeConnection

保存频道授权关系：

- `id`
- `channelId`
- `channelTitle`
- `scopes`
- `encryptedRefreshToken`
- `accessTokenExpiresAt`
- `status`: `active | needs_reauth | revoked | error`
- `lastValidatedAt`
- `createdAt`
- `updatedAt`

首期请求最小权限：

- `https://www.googleapis.com/auth/youtube.upload`
- `https://www.googleapis.com/auth/youtube.readonly`
- `https://www.googleapis.com/auth/yt-analytics.readonly`

OAuth 使用服务端回调、短期授权会话和 `state` 校验。加密密钥由环境变量提供，不写入仓库。

### 5.2 Publication

保存一次不可变发布快照：

- `id`
- `outputPlanId`
- `outputPlanRevision`
- `renderArtifactId`
- `connectionId`
- `platform`
- `metadataSnapshot`
- `strategySnapshot`
- `privacyStatus`
- `scheduledAt`
- `publishedAt`
- `providerVideoId`
- `providerUrl`
- `status`
- `idempotencyKey`
- `createdAt`
- `updatedAt`

`metadataSnapshot` 包含标题、描述、标签、封面文案和置顶评论。`strategySnapshot` 包含运营目标、策略、受众、内容类型、实体、片段结构、解说和视频形态。

### 5.3 PublishJob

- `id`
- `publicationId`
- `kind`
- `status`: `queued | running | retry_wait | completed | failed | cancelled`
- `stage`
- `progress`
- `attempt`
- `nextAttemptAt`
- `leaseOwner`
- `leaseExpiresAt`
- `resumableSessionUrl`
- `lastErrorCode`
- `lastErrorMessage`
- `createdAt`
- `updatedAt`

上传过程持久化 resumable session，网络中断后继续上传而不是创建新视频。

### 5.4 PerformanceSnapshot

在 24h、72h、7d 保存不可变快照：

- `id`
- `publicationId`
- `window`: `24h | 72h | 7d`
- `capturedAt`
- `dataThroughDate`
- `status`: `ready | data_pending | partial | failed`
- `metrics`
- `rawResponseRef`

首期指标：

- `views`
- `engagedViews`
- `averageViewDuration`
- `averageViewPercentage`
- `estimatedMinutesWatched`
- `likes`
- `comments`
- `shares`
- `subscribersGained`
- `subscribersLost`

接口暂未返回的指标保持 `null`，不能转为零。

### 5.5 StrategyEvaluation

- `id`
- `publicationId`
- `snapshotWindow`
- `baselineScope`
- `baselineSampleSize`
- `dataQuality`
- `objective`
- `scores`
- `deltas`
- `status`: `descriptive | low_confidence | evaluable`
- `createdAt`

评分由确定性代码生成，LLM 不能修改指标和评分。

### 5.6 StrategyInsight

- `id`
- `evaluationId`
- `scope`
- `finding`
- `recommendation`
- `variablesToChange`
- `supportingPublicationIds`
- `confidence`
- `status`: `proposed | accepted | rejected | superseded`
- `acceptedAt`
- `createdAt`
- `updatedAt`

`scope` 至少包含：

- `connectionId`
- `platform`
- `objective`
- `contentType`
- `entityId`（可选）
- `format`
- `audience`（可选）

## 6. 发布流程

1. 用户在发布阶段选择已授权频道。
2. 系统校验最终成片、发布文案、频道授权和隐私配置。
3. 系统冻结 `OutputPlan`、成片和发布包装快照。
4. 创建 `Publication` 和幂等 `PublishJob`。
5. Worker 创建或恢复 YouTube resumable upload session。
6. 上传完成后保存 `providerVideoId`。
7. Worker轮询 YouTube 处理状态。
8. 视频可用后标记 `published`，并创建 24h、72h、7d 同步任务。

立即发布和定时发布共用同一数据模型。未通过 Google 审核的 API 项目可能限制上传视频的公开状态，界面必须展示真实返回状态，不能承诺一定公开。

## 7. 数据同步与评测

### 7.1 时间窗口

- 24h：早期分发、开场和初始互动。
- 72h：观看质量、互动和订阅转化。
- 7d：最终评测和策略洞察。

Analytics 数据可能滞后。若指定窗口的数据尚未覆盖，记录 `data_pending` 并退避重试，不创建错误结论。

### 7.2 基线

基线匹配顺序：

1. 同频道、同运营目标、同内容类型、同视频形态。
2. 样本足够时增加同实体或系列条件。
3. 样本不足时回退到频道整体基线。

样本规则：

- 少于 3 条：只展示描述性数据。
- 3 至 4 条：允许低置信度趋势。
- 5 条及以上：允许生成正式优化建议。

### 7.3 目标评分

- 涨粉引流：订阅净增长率、观看质量和互动率。
- 完播传播：平均观看百分比、平均观看时长、有效观看和分享率。
- 互动讨论：评论率、点赞率和分享率。
- 种草推荐：观看质量、评论、分享和订阅等代理指标，必须标记为代理。
- 转化成交：没有外部转化数据时，不得输出成交效果结论。

不同视频时长、频道规模和发布时间必须先归一化或通过同类基线比较，不能直接比较绝对播放量。

## 8. 策略学习

评测先由确定性代码产生指标差异和可用事实，再由 LLM 生成易读解释与建议。

策略洞察可以影响后续新视频的：

- Brief 默认策略。
- 候选片段排序和结构偏好。
- 成片时长和信息密度。
- 解说语气、观点类型和 CTA 位置。
- 标题、描述、标签和置顶评论。
- 视频形态和发布时间建议。

策略洞察不能：

- 修改或重发旧视频。
- 召回旧视频片段。
- 跨频道、内容类型或实体无条件复用。
- 根据单条视频宣称因果关系。
- 未经用户确认直接写入策略画像。

新视频进入运营策略阶段时，界面展示：

- 匹配到的历史洞察。
- 每条洞察的适用范围和数据证据。
- 本次准备采用的变量。
- 用户取消应用的入口。

## 9. API

### 9.1 频道授权

```text
GET    /api/youtube/connections
POST   /api/youtube/oauth/start
GET    /api/youtube/oauth/callback
DELETE /api/youtube/connections/:id
```

### 9.2 发布

```text
POST /api/video/publications
GET  /api/video/publications/:id
POST /api/video/publications/:id/retry
POST /api/video/publications/:id/cancel
```

### 9.3 数据与评测

```text
GET  /api/video/publications/:id/performance
POST /api/video/publications/:id/sync
GET  /api/video/publications/:id/evaluations
```

### 9.4 策略洞察

```text
GET  /api/video/strategy-insights
POST /api/video/strategy-insights/:id/accept
POST /api/video/strategy-insights/:id/reject
GET  /api/video/strategy-insights/matches
```

## 10. 前端

### 10.1 发布阶段

- 显示最终成片和发布包装。
- 选择频道、公开范围和立即或定时发布。
- 未授权时在当前流程发起 OAuth。
- 显示上传、处理、成功或失败状态。

### 10.2 数据监控

- 按发布视频展示 24h、72h、7d 快照。
- 分开展示原始指标、分项评分和系统解释。
- 明确数据截止日期、缺失指标和样本状态。

### 10.3 策略洞察

- 展示结论、证据、适用范围、置信度和建议变量。
- 支持接受和拒绝。
- 展示洞察在后续哪些新视频中被采用。

## 11. 失败处理

- OAuth 失效：标记 `needs_reauth`，暂停新任务，保留历史数据。
- 上传中断：恢复 resumable session。
- YouTube 处理中：保持 `processing`，继续检查。
- Analytics 暂无数据：记录 `data_pending`，退避重试。
- 指标同步失败：保留上次快照，不覆盖为零。
- 评测失败：保留原始快照，允许重算。
- LLM 洞察失败：保留确定性评测，允许单独重试。
- 用户撤销授权：停止后续任务，不删除历史发布和评测。

## 12. 安全

- OAuth Client Secret 和 Token 不进入仓库。
- Refresh Token 使用独立环境密钥加密。
- OAuth 回调校验 `state`、过期时间和单次消费。
- 日志只记录连接 ID、频道 ID、错误分类和请求关联 ID。
- API 不返回 Refresh Token、Access Token、Client Secret 或 resumable session URL。
- 删除连接时撤销授权优先，撤销失败仍清理本地凭据并记录审计事件。

## 13. 验收标准

1. 能授权一个 YouTube 频道，并在重启后保持连接。
2. 能将已确认最终成片和发布包装上传到正确频道。
3. 同一幂等请求不会创建两个 YouTube 视频。
4. Worker 中断后能恢复任务和上传。
5. 能形成 24h、72h、7d 不可变数据快照。
6. 数据缺失或滞后不会被记为零。
7. 评测按目标生成分项结果，并遵守样本阈值。
8. 用户能接受或拒绝策略洞察。
9. 只有已接受且作用域匹配的洞察会进入后续新视频运营策略。
10. 已发布视频不会被自动重做或重发。

