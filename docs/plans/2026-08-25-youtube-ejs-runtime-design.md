# YouTube EJS 挑战求解设计

## 背景

YouTube 在线视频物化已经支持通过 `YT_DLP_COOKIES_PATH` 向 yt-dlp 提供登录 Cookie，但当前运行环境中 yt-dlp 默认没有启用 JavaScript runtime。YouTube 的 `n` challenge 无法求解时，即使 Cookie 有效，也可能最终返回 `The page needs to be reloaded`，导致视频探测和片段下载失败。

实测在现有 Node.js 22 环境中加入以下参数后，无需 PO Token Provider 即可成功解析视频并下载 0–5 秒片段：

```text
--js-runtimes node
--extractor-args youtube:player_client=default,web_embedded
```

## 目标与边界

- YouTube 元数据探测和区间下载使用相同的 EJS 与播放器客户端参数。
- 保持 Cookie 文件配置和错误脱敏行为不变。
- 不修改本地上传、切片选择、渲染或发布流程。
- 不安装或运行 PO Token Provider；只有未来实测再次要求时再单独设计。
- 不开放任意 yt-dlp 参数环境变量，避免不受控参数注入和部署差异。

## 方案

在 `yt-dlp-runner` 中定义单一的 YouTube 兼容参数列表，并由探测命令和区间下载命令共同使用：

```text
--js-runtimes node
--extractor-args youtube:player_client=default,web_embedded
```

继续保留 `--ignore-config`，确保运行行为只由项目代码控制。Node 可执行文件从 Worker 的 `PATH` 解析；部署文档明确要求 Node.js 22 或更高版本。项目 Worker 本身已由 Node 启动，不新增独立守护进程。

## 数据流

1. Worker 读取 `YT_DLP_PATH` 和 `YT_DLP_COOKIES_PATH`。
2. YouTube resolver 调用 yt-dlp 探测命令，统一携带 Cookie、Node EJS 和播放器客户端参数。
3. 每个选中切片调用 yt-dlp 区间下载命令，并携带同一组参数。
4. 下载结果继续进入现有 FFmpeg 精裁、校验、编辑和合成链路。

本地上传不会经过 YouTube resolver，因此不受影响。

## 错误处理

- Cookie 缺失或失效继续使用现有 `youtube_auth_required`。
- Node 不可用或 EJS 挑战失败时，保留 yt-dlp 原始错误作为内部 `cause`，业务日志仍只输出安全错误码。
- 首期不新增自动安装、远端脚本下载或 PO Token 回退，避免扩大供应链与运行面。

## 测试与验收

- 命令构造测试确认探测和下载都包含两组兼容参数，且仍包含 Cookie 参数。
- 相关 materialization、worker 与 UI 回归测试通过。
- TypeScript 类型检查通过。
- 使用已登录 Cookie 对目标视频执行真实 0–5 秒下载，并用 ffprobe 验证时长、720p 视频流和音频流。
- 原失败任务可以在重启 Worker 后直接重试，不需要重新分析。
