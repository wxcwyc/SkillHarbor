# YouTube 发布运营一次性移植包

本目录用于把 SkillHarbor 的发布运营能力一次性移植到同一台机器上的另一个项目。目标项目移植后独立维护，不建立共享包，也不要扫描整个 SkillHarbor。

## 权威来源

- 源项目：`/home/dministrator/projects/SkillHarbor`
- 基准提交：`8561864ce981d4b7554923b411967748f43b896c`
- 源状态：以移植时的工作区文件为准；当前发布运营包含基准提交后的未提交实现。
- 机器清单：`manifest.json`
- 接口和不变量：`contracts.md`
- 目标项目执行提示词：`TARGET_PROMPT.md`

目标 Agent 必须先阅读本目录，再只读取 `manifest.json` 指定的源文件。不得通过递归扫描 SkillHarbor 重新理解系统。

## 移植范围

完整范围包括：

1. YouTube OAuth 授权、刷新、删除和凭据加密。
2. 每频道默认可见性和默认立即/预约模式。
3. 已剪辑 MP4 的单条、批量、多频道发布任务矩阵。
4. 幂等发布记录、持久队列、租约、上传进度、断点续传、重试和取消。
5. YouTube 平台处理状态检查以及预约发布时间确认。
6. 24h、72h、7d 数据同步、数据监控、策略评测和策略洞察。
7. 预留 `platform` 边界，但本次只启用 YouTube。

不包含视频分析、画像、切片、剪辑、配音和渲染系统。目标项目没有编辑流程时，只接入“直接上传发布”路径。

## 最低 Token 执行顺序

1. 在目标项目读取其 `AGENTS.md`、`package.json`、数据库入口、鉴权中间件、文件上传/存储入口和主导航。
2. 阅读本目录三个文件。
3. 按 `manifest.json.copyGroups` 逐组读取并移植，不提前读取后续组。
4. 优先复制纯领域文件；仅对 `adapt` 文件做目标项目适配。
5. 先运行源测试证明复制代码可工作，再补目标项目集成测试。
6. 不重构无关代码，不引入公共包或微服务。

## 关键决策

- 批量不是新的数据库实体，而是前端最多 3 个并发的独立发布请求。
- 每一行最终生成一条 `Publication` 和一条 `youtube_upload` job，失败和重试互不影响。
- 直接发布使用目标项目已有视频资产；不要伪造完整剪辑流程。
- 直接发布的策略分类固定为 `direct_publish/direct_upload/uploaded_video/uploaded-video`，因此会进入监控和洞察，但只与同类发布比较。
- OAuth refresh token 必须使用 AES-256-GCM 加密后持久化。
- worker 必须作为独立长驻进程运行；Web 请求只入队，不在请求生命周期上传 YouTube。

## 目标项目必须确认

- Node.js 支持 `node:sqlite`；否则将 `database.ts` 适配到目标数据库。
- 上传完成后可通过稳定资产 ID 解析 MP4 文件路径或对象存储流。
- Web 进程和 worker 访问同一个发布数据库与媒体存储。
- Google OAuth 控制台回调地址与 `YOUTUBE_REDIRECT_URI` 完全一致。
- 生产环境设置固定的 `YOUTUBE_TOKEN_ENCRYPTION_KEY`，不能重新生成后覆盖。

## 验收入口

- 频道账号：`/clip/publications/channels`
- 内容发布：`/clip/publications/new`
- 数据监控：`/clip/publications`
- 策略洞察：`/clip/insights`
- worker：目标项目中等价于 `npm run videoops:worker`

详细验收条件见 `contracts.md`。
