# 在线视频片段物化运行说明

当前首期只注册 YouTube resolver，并默认关闭。仅应对自有或已明确授权的视频开启。支持部署者提供 Cookie 文件，但不自动读取浏览器登录态、不托管账号密码，也不绕过 DRM。

## 运行依赖

- `ffmpeg` 与 `ffprobe`：负责精确裁剪、统一编码和产物校验。
- `yt-dlp`：负责 YouTube 元数据解析与 `--download-sections` 区间获取。安装方式以 [yt-dlp 官方安装文档](https://github.com/yt-dlp/yt-dlp/wiki/Installation) 为准。
- Node.js 22 或更高版本：供 yt-dlp 的 YouTube EJS challenge solver 使用。Worker 会固定启用 `--js-runtimes node`，Node 必须位于 `PATH` 中。

启动前可检查：

```bash
yt-dlp --ignore-config --version
ffmpeg -version
ffprobe -version
```

## 配置

```dotenv
VIDEO_MATERIALIZATION_ENABLED=true
VIDEO_MATERIALIZATION_PLATFORMS=youtube
YT_DLP_PATH=yt-dlp
YT_DLP_COOKIES_PATH=/run/secrets/youtube-cookies.txt
# 可选：输出 yt-dlp 退出码、信号和脱敏错误分类
VIDEO_MATERIALIZATION_DEBUG=true
```

`VIDEO_MATERIALIZATION_ENABLED` 默认必须保持 `false`。`VIDEO_MATERIALIZATION_PLATFORMS` 是逗号分隔的平台白名单；即使加入未注册 resolver 的平台，API 也会拒绝创建任务。

如二进制不在 `PATH` 中，`YT_DLP_PATH` 应填写部署机上的明确可执行文件路径。

`YT_DLP_COOKIES_PATH` 是可选的 Netscape 格式 Cookie 文件。匿名请求被 YouTube 要求登录验证时需要配置它；Worker 启动时会验证该路径是可读写普通文件且首行为 `# Netscape HTTP Cookie File` 或 `# HTTP Cookie File`。路径和 Cookie 内容都不会进入业务 Store、API 或日志。

Worker 默认只输出启动信息、失败事件和任务完成摘要。设置 `VIDEO_MATERIALIZATION_DEBUG=true` 后，才会额外输出逐片段处理阶段、耗时，以及 yt-dlp 退出码、进程信号、超时状态和脱敏后的错误分类；原始 stderr、Cookie、鉴权信息、源地址和签名媒体地址不会输出，也不会写入业务 Store。

首次 Cookie 需要由已登录的浏览器会话导出。例如在浏览器所在系统执行：

```bash
yt-dlp --cookies-from-browser firefox --cookies /安全目录/youtube-cookies.txt
chmod 600 /安全目录/youtube-cookies.txt
```

该命令可能导出浏览器中其他站点的 Cookie，文件必须按凭据保管，不能放入仓库或公开静态目录。WSL 中的 Worker 不应直接读取 Windows 浏览器数据库；可以在 Windows 侧导出后，把 Netscape 文件放到 Worker 可访问的受保护路径。

运行期间 yt-dlp 会从 `--cookies` 文件读取并在退出时回写 Cookie jar，因此服务可以保留服务器返回的 Cookie 更新。若 YouTube 会话彻底过期或撤销，仍需重新导出并覆盖该文件，然后重启 Worker。

YouTube 探测和区间下载会统一使用 `youtube:player_client=default,web_embedded`。当前授权试点已验证 Cookie、Node EJS 和该客户端组合能够完成真实片段下载，因此暂不需要部署 PO Token Provider。

## 启动 worker

Web 服务只持久化任务，不在 HTTP 请求生命周期内执行长下载。部署时需要同时运行单实例 worker：

```bash
pnpm videoops:materialization-worker
```

单次处理一项排队任务可用于部署检查：

```bash
pnpm videoops:materialization-worker:once
```

worker 启动时会先取得独占进程锁，校验已配置的 Cookie 文件，再检查 `yt-dlp` 版本并恢复上次中断任务；依赖或 Cookie 文件无效时立即退出。启动日志只报告 `cookies=configured|disabled`，不会输出路径。当前 JSON 存储实现按单 worker 实例部署，第二个常驻或 `--once` worker 会以 `materialization_worker_already_running` 拒绝启动。

## 数据与失败行为

- 粗下载文件位于 VideoOps 数据目录下的 `media/materialized/tmp/`，精裁后会删除。
- 最终片段位于 `media/materialized/`，不会写入 `VideoAsset.storagePath`。
- API 不返回服务端文件路径、提取器临时媒体 URL、Cookie 或 Authorization 信息。
- 切片范围变化会生成新的修订号和片段指纹；未变化片段可复用。
- 下载、精裁或时长校验失败时，任务进入 `failed`，用户可保留原切片范围重试，或改为上传原文件。
- YouTube 要求登录验证时记录 `youtube_auth_required`。配置或更新 Cookie 后，在原切片页点击“重试下载”即可，不需要重新分析。

## 当前限制

`yt-dlp --download-sections` 能限制输出时间段，但不保证所有协议/CDN 都只传输对应字节。首期目标是验证只落盘所选片段及后续编辑合成闭环；实际下载流量需要在授权试点中测量，后续可在不改变上层接口的情况下替换为 HLS/DASH/HTTP Range 获取器。
