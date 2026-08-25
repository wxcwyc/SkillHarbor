# 在线视频片段物化运行说明

当前首期只注册 YouTube resolver，并默认关闭。仅应对自有或已明确授权的视频开启；不支持 Cookie 托管、登录态抓取、DRM 绕过或受限内容下载。

## 运行依赖

- `ffmpeg` 与 `ffprobe`：负责精确裁剪、统一编码和产物校验。
- `yt-dlp`：负责 YouTube 元数据解析与 `--download-sections` 区间获取。安装方式以 [yt-dlp 官方安装文档](https://github.com/yt-dlp/yt-dlp/wiki/Installation) 为准。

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
```

`VIDEO_MATERIALIZATION_ENABLED` 默认必须保持 `false`。`VIDEO_MATERIALIZATION_PLATFORMS` 是逗号分隔的平台白名单；即使加入未注册 resolver 的平台，API 也会拒绝创建任务。

如二进制不在 `PATH` 中，`YT_DLP_PATH` 应填写部署机上的明确可执行文件路径。

## 启动 worker

Web 服务只持久化任务，不在 HTTP 请求生命周期内执行长下载。部署时需要同时运行单实例 worker：

```bash
pnpm videoops:materialization-worker
```

单次处理一项排队任务可用于部署检查：

```bash
pnpm videoops:materialization-worker:once
```

worker 启动时会先取得独占进程锁，再检查 `yt-dlp` 版本并恢复上次中断任务；依赖缺失时立即退出。当前 JSON 存储实现按单 worker 实例部署，第二个常驻或 `--once` worker 会以 `materialization_worker_already_running` 拒绝启动。

## 数据与失败行为

- 粗下载文件位于 VideoOps 数据目录下的 `media/materialized/tmp/`，精裁后会删除。
- 最终片段位于 `media/materialized/`，不会写入 `VideoAsset.storagePath`。
- API 不返回服务端文件路径、提取器临时媒体 URL、Cookie 或 Authorization 信息。
- 切片范围变化会生成新的修订号和片段指纹；未变化片段可复用。
- 下载、精裁或时长校验失败时，任务进入 `failed`，用户可保留原切片范围重试，或改为上传原文件。

## 当前限制

`yt-dlp --download-sections` 能限制输出时间段，但不保证所有协议/CDN 都只传输对应字节。首期目标是验证只落盘所选片段及后续编辑合成闭环；实际下载流量需要在授权试点中测量，后续可在不改变上层接口的情况下替换为 HLS/DASH/HTTP Range 获取器。
