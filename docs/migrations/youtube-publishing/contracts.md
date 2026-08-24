# 发布运营契约与适配边界

## 1. 数据流

```text
Google OAuth -> youtube_connections
MP4 upload -> target video asset store
direct create -> publications + youtube_upload job (atomic)
worker claim -> resumable YouTube upload -> provider processing check
released -> publishedAt -> 24h/72h/7d analytics jobs
analytics snapshot -> strategy evaluation -> strategy insight
```

Web 进程不得直接执行 YouTube 大文件上传。提交成功只代表任务已经持久化并等待 worker。

## 2. 环境变量

```dotenv
YOUTUBE_CLIENT_ID=
YOUTUBE_CLIENT_SECRET=
YOUTUBE_REDIRECT_URI=http://localhost:<port>/api/youtube/oauth/callback
YOUTUBE_TOKEN_ENCRYPTION_KEY=<base64 encoded 32-byte key>
VIDEOOPS_PUBLISHING_DB_PATH=<absolute durable sqlite path>
VIDEOOPS_WORKER_ID=<optional stable worker name>
```

生成加密密钥：

```bash
openssl rand -base64 32
```

密钥用于 AES-256-GCM 加密 refresh token。已有授权数据存在时不可更换，否则旧凭据无法解密。

OAuth scopes：

```text
https://www.googleapis.com/auth/youtube.upload
https://www.googleapis.com/auth/youtube.readonly
https://www.googleapis.com/auth/yt-analytics.readonly
```

## 3. 数据库实体

`database.ts` 是当前完整可执行 schema，包含：

- `youtube_connections`
- `youtube_oauth_states`
- `publications`
- `publishing_jobs`
- `performance_snapshots`
- `strategy_evaluations`
- `strategy_insights`

必须保留的数据库约束：

- `publications.idempotency_key` 唯一。
- 每个 publication/window 只有一个 performance snapshot。
- publication 与首个 upload job 原子创建。
- job claim、lease renewal、checkpoint 和 completion 使用所有权校验。
- provider upload 开始、session URL 已保存或 providerVideoId 已产生后，不能直接本地取消。
- 已发布 publication 不能被分析任务反向改回其他状态。

目标项目若不用 SQLite，只替换 `PublishingDatabase` 和 `PublicationPersistence` 实现，不修改领域服务和 worker 状态规则。

## 4. HTTP 接口

### OAuth 与频道

| Method | Path | 用途 |
|---|---|---|
| POST | `/api/youtube/oauth/start` | 返回 Google authorization URL |
| GET | `/api/youtube/oauth/callback` | 校验 state、换 token、读取频道并跳回频道页 |
| GET | `/api/youtube/connections` | 返回脱敏频道列表 |
| PATCH | `/api/youtube/connections/:id` | 更新默认可见性和立即/预约模式 |
| POST | `/api/youtube/connections/:id/refresh` | 刷新并验证授权 |
| DELETE | `/api/youtube/connections/:id` | 尝试远程 revoke，并始终清除本地凭据 |

频道策略请求：

```json
{
  "defaultPrivacyStatus": "private",
  "defaultScheduleMode": "immediate"
}
```

### 直接发布

`POST /api/video/publications/direct`

```json
{
  "connectionId": "connection-id",
  "assetId": "target-project-video-asset-id",
  "metadata": {
    "title": "Video title",
    "description": "Description",
    "tags": ["tag-1", "tag-2"]
  },
  "privacyStatus": "private",
  "scheduledAt": null
}
```

限制：标题必填且不超过 100 字符；描述不超过 5000 字符；标签组合不超过 500 字符；预约时间必须在未来且 `privacyStatus` 必须为 `private`。

成功返回脱敏的 `publication` 和 `job`。相同资产、频道、元数据、可见性和预约时间重复提交时返回已有任务。

### 发布生命周期

| Method | Path | 用途 |
|---|---|---|
| GET | `/api/video/publications` | 列出 publication 和 jobs |
| GET | `/api/video/publications/:id` | 单条详情 |
| POST | `/api/video/publications/:id/retry` | 重试可重试失败 |
| POST | `/api/video/publications/:id/cancel` | 仅在 provider upload 开始前取消 |
| POST | `/api/video/publications/:id/sync` | 手动入队分析窗口同步 |
| GET | `/api/video/publications/:id/performance` | 指标快照 |
| GET | `/api/video/publications/:id/evaluations` | 策略评测 |

策略洞察接口直接参考 `manifest.json` 中对应路由，保持 proposed/accepted/rejected/superseded 状态机。

## 5. 目标项目适配点

### 必改：媒体资产

目标项目实现以下语义即可，不必复制 SkillHarbor 的视频资产系统：

```ts
type PublishableMedia = {
  id: string;
  filePath: string;
  mimeType: "video/mp4";
  durationMs?: number;
};
```

`publication-route-service.ts` 在建任务前验证资产存在、ready、MP4 且 worker 可访问。`publication-media.ts` 在 worker 真正上传前再次解析并验证，防止文件在排队期间丢失或被替换。

对象存储项目可以把 `filePath` 适配成 worker 下载后的临时路径，但不能把大文件读进 Web 进程内存。

### 必改：项目鉴权

当前路由没有包含目标项目的用户/租户鉴权。目标项目必须在所有 OAuth、connection、publication、performance 和 insight 路由增加自身鉴权，并确保 connection/publication 按租户隔离。

### 可选：策略洞察 LLM

`strategy-insights.ts` 使用 `src/llm/provider.ts`。目标项目没有兼容 LLM provider 时：

1. 保留指标采集和 deterministic evaluation。
2. 将策略洞察生成适配到目标 LLM 接口，或暂时关闭洞察生成 UI。
3. 不要伪造 LLM 输出。

### 可选：编辑流程来源

目标项目只需要已剪辑视频直接发布时，不移植 `optionalEditorIntegration`，并把 `publication-route-service.ts` 中 campaign/brief/portrait/output-plan/render 读取全部删除，只保留 `createDirect`、查询、重试和取消。

## 6. Worker 不变量

- upload 进度通过 checkpoint 持久化。
- resumable session URL 必须先持久化再上传字节。
- token quota、5xx 和网络错误保持 retryable；只有 invalid/revoked credentials 才暂停连接并要求重新授权。
- YouTube processing 完成不等于预约视频已公开；预约任务必须等待 provider release confirmation 后才写 `publishedAt`。
- analytics 时间窗以真实 `publishedAt` 为基准。
- worker lease 丢失后必须停止写入，避免旧 worker 覆盖新 worker 状态。

## 7. UI 行为

- 频道页：授权、刷新、删除、默认可见性、默认立即/预约模式。
- 内容发布页：多个 MP4、独立任务行、频道默认策略、逐行覆盖、复制到其他频道、批量应用、最多 3 个并发提交。
- 数据监控页：queued/uploading/processing/published/failed/cancelled、上传进度、retry/cancel、性能窗口。
- 策略洞察页：筛选、接受和拒绝。
- 预约模式自动使用 private，每条视频仍选择具体日期时间。

## 8. 验收清单

1. OAuth state 一次性且过期不可用，API 不泄漏 token、secret、session URL。
2. 多个频道可独立保存默认策略。
3. 单个 MP4 可立即发布为 private/unlisted/public。
4. 预约发布必须 private，且在 YouTube 实际 release 前保持 processing。
5. 多文件和同文件多频道会产生独立任务，不发生笛卡尔积式隐式发布。
6. 重复点击不会创建重复 publication。
7. worker 重启后可从 SQLite 和 resumable session 恢复。
8. provider upload 开始后取消被拒绝。
9. token 网络/5xx/quota 错误可重试，不错误标记 needs_reauth。
10. 发布后同步 24h、72h、7d 数据，直接发布使用独立策略分类。
11. 桌面和 390px 移动端无横向溢出、文字遮挡或不可操作控件。
12. 运行 `manifest.json` 中 required-tests 对应的目标项目测试、类型检查和构建。
