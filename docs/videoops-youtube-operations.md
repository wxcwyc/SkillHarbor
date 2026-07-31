# YouTube 运维手册

本文只记录 Task13 里仓库已经实现的 YouTube 发布运维接口、脚本和约束。没有对应仓库脚本或路由的内容，会明确标成“未提供”。

## 系统边界

独立 publishing SQLite 持久化以下发布域数据：

- YouTube 频道授权
- publication 冻结快照
- 上传、处理检查和指标同步作业
- 24h、72h、7d 性能快照
- 评测结果与策略洞察

尚未完成上传的 publication 还依赖 Web/Worker 可读取对应的 `RenderArtifact` store 记录和视频文件。上传完成并取得 provider video ID 后，处理检查、指标同步、评测和洞察主要依靠 publishing SQLite 与有效频道授权继续运行。

创建新的 publication 还依赖 Web 侧现有的 `VideoPortrait -> CreativeBrief -> Campaign -> OutputPlan -> RenderArtifact` 数据，以及 RenderArtifact 指向的视频文件可读。

因此，publishing SQLite 备份能够恢复发布历史和反馈闭环，但不能单独恢复完整的视频分析、编辑与新发布创建能力。整站迁移时还必须迁移上游 VideoOps stores、媒体文件和 publishing SQLite。

## 运行时与环境变量

必须配置的环境变量：

- `YOUTUBE_CLIENT_ID`
- `YOUTUBE_CLIENT_SECRET`
- `YOUTUBE_REDIRECT_URI`
- `YOUTUBE_TOKEN_ENCRYPTION_KEY`
- `VIDEOOPS_PUBLISHING_DB_PATH`
- `VIDEOOPS_WORKER_ID`

已确认的实现细节：

- `.env.example` 里 `YOUTUBE_REDIRECT_URI` 目前是空值，不是固定默认值。
- 认证回调路由是 `GET /api/youtube/oauth/callback`，因此 `YOUTUBE_REDIRECT_URI` 必须和这个回调地址一致。
- `VIDEOOPS_PUBLISHING_DB_PATH` 未设置时，开发环境默认使用 `.data/videoops-publishing.sqlite`。
- 生产环境下 `VIDEOOPS_PUBLISHING_DB_PATH` 必须是绝对路径。
- SQLite 连接开启了 `WAL`、`busy_timeout=5000` 和外键约束。

## Google Cloud 与 OAuth

### 需要启用的 Google 能力

代码实际调用了这些 Google 接口：

- Google OAuth 授权端点
- YouTube Data API v3
- YouTube Analytics API v2

### 需要的 OAuth scopes

`createYouTubeOAuthService()` 只接受下面三个 scope：

- `https://www.googleapis.com/auth/youtube.upload`
- `https://www.googleapis.com/auth/youtube.readonly`
- `https://www.googleapis.com/auth/yt-analytics.readonly`

只在 Google Cloud OAuth consent screen 中声明这三个实际使用的 scope。不要提前加入未使用的 scope。

### OAuth 验证影响

- 面向组织外用户发布前，在 Google Cloud Console 查看每个 scope 当前被标记为 non-sensitive、sensitive 还是 restricted。
- 如果其中包含 sensitive 或 restricted scope，需要按 Google 当前要求完成 OAuth app verification；内部 Google Workspace / Cloud Identity 使用等场景可能符合豁免条件。
- 验证通常需要说明每个 scope 的用途。Google 要求演示时，应展示授权页和本系统中实际使用这些权限的流程。
- 新增 scope、修改 redirect URI、应用名称、Logo、主页或隐私政策后，可能需要重新验证。生产代码不要在新增 scope 获批前请求它。

官方入口：

- [YouTube Data API OAuth](https://developers.google.com/youtube/v3/guides/authentication)
- [Google OAuth app verification](https://support.google.com/cloud/answer/13463073)
- [Verification requirements](https://support.google.com/cloud/answer/13464321)

### 授权流程

1. 调用 `POST /api/youtube/oauth/start` 获取 `authorizationUrl`。
2. 用户在 Google 完成授权后，Google 回调到 `GET /api/youtube/oauth/callback?code=...&state=...`。
3. 服务端用 `code` 换取 token，并调用 `channels.list?part=id,snippet&mine=true` 获取当前频道身份。
4. 刷新 token 会被加密后写入 SQLite。

### 代码里的 OAuth 约束

- `state` 是一次性的，15 分钟过期。
- 授权 URL 使用了 `access_type=offline`、`include_granted_scopes=true` 和 `prompt=consent`。
- 回调会校验返回的 scope 集合，缺少必需 scope 会失败。
- 如果 Google 没有返回新的 `refresh_token`，但同一频道已有一个仍然有效的 active connection，代码会尝试复用旧的加密 refresh token。
- 如果既没有新的 `refresh_token`，也没有可复用的 active connection，回调会要求重新授权。

### 相关路由

| 方法 | 路径 | 作用 |
| --- | --- | --- |
| `POST` | `/api/youtube/oauth/start` | 返回 `authorizationUrl` |
| `GET` | `/api/youtube/oauth/callback` | 接收 Google 回调并完成授权 |
| `GET` | `/api/youtube/connections` | 列出已授权频道 |
| `DELETE` | `/api/youtube/connections/{connectionId}` | 撤销频道并清理本地凭据 |

## 加密 Key 生成与轮换

`YOUTUBE_TOKEN_ENCRYPTION_KEY` 的实现约束是：

- 必须是 base64 编码。
- 解码后长度必须正好是 32 字节。
- 加密算法是 `aes-256-gcm`，IV 长度是 12 字节。
- 返回/存储的密文格式是 `{ version, iv, ciphertext, tag }`。

### 生成

仓库里没有专门的 key 生成脚本或命令。

可以在部署环境生成一个新的 32 字节随机 key：

```bash
openssl rand -base64 32
```

把输出作为 secret 注入 Web 和 Worker 的 `YOUTUBE_TOKEN_ENCRYPTION_KEY`，不要写入仓库、日志或普通配置文件。

### 轮换

仓库里没有实现 key 轮换流程。

当前实现不支持同时读取新旧 key。直接替换 key 会导致旧的 `encryptedRefreshToken` 无法解密。

当前可执行的安全轮换流程：

1. 停止 Web 写入和 Worker，进入维护窗口。
2. 备份 publishing SQLite 数据库。
3. 使用旧 key 启动 Web，逐个撤销现有频道授权；这会清理本地密文，但保留发布和效果历史。
4. 再次停止 Web，把 Web 和 Worker 的 key 同时替换为新 key。
5. 启动 Web 和 Worker，逐个重新授权频道。
6. 验证频道为 `active`，并用一条 private publication 验证上传。

需要无停机轮换时，应另行实现带 key version 的双 key 读取与批量重加密；仓库当前没有这项能力。

## Web 与 Worker 启动

### Web

仓库现成脚本：

```bash
npm run dev
npm run build
npm run start
```

说明：

- `npm run dev` 启动 Next.js 开发服务器。
- `npm run build` + `npm run start` 是生产启动路径。

### Worker

仓库现成脚本：

```bash
npm run videoops:worker
npm run videoops:worker:once
```

说明：

- `npm run videoops:worker` 持续轮询并处理作业。
- `npm run videoops:worker:once` 只执行一次 `runOnce()`，然后退出。
- `VIDEOOPS_WORKER_ID` 未设置时，worker 会回退到 `videoops-worker-${pid}`。

### Worker 处理的作业类型

worker 只处理这三类作业：

- `youtube_upload`
- `youtube_processing_check`
- `youtube_analytics_sync`

## 重新授权

### 何时需要重新授权

已确认会进入重新授权状态的情况：

- 上传或处理检查返回 `401` / `needs_reauth` / `revoked`
- Analytics scope 缺失
- 刷新 token 失效或被撤销

### 运维动作

1. 重新调用 `POST /api/youtube/oauth/start`。
2. 让用户重新完成 Google 授权。
3. 回调成功后，连接会被更新为 active。

### 相关状态

- 连接状态会变成 `needs_reauth` 或 `revoked`。
- 相关作业会被转到 `retry_wait`，等待重新授权后再继续。

## 重试与“死信”查看

### 现状

仓库里没有独立的 dead-letter 队列表，也没有单独的 DLQ API。

失败作业保留在 SQLite 的 `publishing_jobs` 表里，实际查看入口是现有 publication 接口。

### 查看入口

| 方法 | 路径 | 作用 |
| --- | --- | --- |
| `GET` | `/api/video/publications` | 列出所有 publication 及其 jobs |
| `GET` | `/api/video/publications/{publicationId}` | 查看单个 publication 和全部 jobs |

可重点观察这些字段：

- `status`
- `stage`
- `attempt`
- `nextAttemptAt`
- `lastErrorCode`
- `retryable`

### 重试入口

| 方法 | 路径 | 作用 |
| --- | --- | --- |
| `POST` | `/api/video/publications/{publicationId}/retry` | 重试失败 publication |

约束：

- 只有最新作业是 `failed` 且 `retryable=true` 时才允许重试。
- 重试会创建新的 upload job，并保留历史作业记录。

### 失败语义

- `retry_wait` 表示等待重试，不是最终失败。
- `failed` 表示永久失败，作业会留在数据库里，供上述 publication 接口查看。

## 手动指标同步

### 入口

| 方法 | 路径 | 作用 |
| --- | --- | --- |
| `POST` | `/api/video/publications/{publicationId}/sync` | 只负责入队 Analytics 同步作业 |
| `GET` | `/api/video/publications/{publicationId}/performance` | 查看已落库的性能快照 |

### 请求体

`POST /api/video/publications/{publicationId}/sync` 只接受：

```json
{ "window": "24h" }
```

`window` 也可以是：

- `72h`
- `7d`

### 关键点

- 这个 route 只入队，不会在 HTTP 请求里直接打 Google 接口。
- 真正的 provider 请求由 worker 处理。
- 某个 window 一旦已有 `ready` 快照，手动同步会被拒绝，因为该 window 是不可变的。

## SQLite 备份与恢复

### 数据库位置

默认路径：

```text
.data/videoops-publishing.sqlite
```

如果设置了 `VIDEOOPS_PUBLISHING_DB_PATH`，就使用该路径。

### 现状

仓库里没有备份/恢复脚本。

### 约束

- 数据库启用了 WAL。
- 只做文件级备份时，应该同时考虑主数据库文件以及同目录下的 `-wal` / `-shm` 文件。
- 恢复时，把同一组文件放回原路径，再启动 Web 和 Worker。

推荐在同时停止 Web 和 Worker 后备份。若部署机安装了 `sqlite3`，可先执行 checkpoint，再创建一致性备份：

```bash
sqlite3 "$VIDEOOPS_PUBLISHING_DB_PATH" "PRAGMA wal_checkpoint(TRUNCATE);"
sqlite3 "$VIDEOOPS_PUBLISHING_DB_PATH" ".backup '/secure-backup/videoops-publishing.sqlite'"
```

恢复时先停止 Web 和 Worker，备份当前故障库，把备份文件放到 `VIDEOOPS_PUBLISHING_DB_PATH`，确认文件权限后再启动两个进程。恢复完成后检查频道、publication、job 和 snapshot 数量，再恢复发布操作。

## 撤销频道但保留历史数据

### 入口

| 方法 | 路径 | 作用 |
| --- | --- | --- |
| `DELETE` | `/api/youtube/connections/{connectionId}` | 撤销 Google 端 refresh token，并清理本地凭据 |

### 实际行为

- 如果本地有 refresh token，代码会先尝试调用 Google revoke endpoint。
- 随后会把本地 connection 标记为 `revoked`，并清空 `encrypted_refresh_token` 和 `access_token_expires_at`。
- publications、jobs、performance snapshots 和 strategy 数据不会因此被删除。

### 注意

- 这不是“删除历史数据”。
- 这是“断开频道授权，但保留全部发布历史”。

## 外部接口总览

| 领域 | 真实端点 |
| --- | --- |
| OAuth | `https://accounts.google.com/o/oauth2/v2/auth` |
| Token exchange / refresh | `https://oauth2.googleapis.com/token` |
| Token revoke | `https://oauth2.googleapis.com/revoke` |
| Channel lookup | `https://www.googleapis.com/youtube/v3/channels` |
| Upload | `https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable` |
| Processing check | `https://www.googleapis.com/youtube/v3/videos?part=status,processingDetails&id=...` |
| Analytics | `https://youtubeanalytics.googleapis.com/v2/reports` |

## 未提供的内容

仓库当前没有这些专用脚本或接口：

- 独立的 key 轮换命令
- 独立的备份/恢复命令
- 独立的 dead-letter 队列查看 API

这些动作只能按上面的现有接口和 SQLite 文件语义来操作。
