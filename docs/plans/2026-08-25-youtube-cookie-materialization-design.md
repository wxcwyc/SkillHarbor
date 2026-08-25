# YouTube 片段物化 Cookie 支持设计

## 背景

YouTube 对部分匿名请求返回“Sign in to confirm you’re not a bot”。当前 Worker 只传递 yt-dlp 路径，inspect 与区间下载都未携带登录 Cookie，底层错误又被统一映射为 `resolver_failed`，因此操作人员无法区分 Cookie 问题和普通解析失败。

## 决策

采用“手动初始化、yt-dlp 自动回写维护”的 Cookie 文件方案：

- 部署者通过 `YT_DLP_COOKIES_PATH` 提供 Netscape 格式 Cookie 文件。
- inspect 和 `--download-sections` 使用同一个 `--cookies <path>` 参数。
- yt-dlp 读取文件并在退出时回写 Cookie jar；系统不自行解释、复制或持久化 Cookie 内容。
- Worker 启动时仅验证文件存在、是普通文件、可读写并具有 Netscape Cookie 文件头。
- Cookie 配置可选，以保留匿名可访问公开视频的兼容性；遇到 YouTube 登录验证时返回稳定错误码 `youtube_auth_required`。
- 不自动执行 `--cookies-from-browser`。常驻 Worker 可能运行在 WSL、容器或远程服务器，浏览器配置路径、系统密钥解密、浏览器数据库锁和凭据权限都不稳定，也会扩大对浏览器全部 Cookie 的访问范围。

## 数据流

```text
.env.local: YT_DLP_COOKIES_PATH
              │
              ▼
Worker 启动校验 ──失败──> cookie_file_unavailable（不启动）
              │
              ▼
createMaterializationExecutorDependencies
       ├─ YouTube inspect:  --cookies <path>
       └─ 区间下载:         --cookies <path>
                              │
                              └─ yt-dlp 原位回写 Cookie jar
```

Cookie 路径不写入 MaterializationJob、MaterializedSegment、API 响应或业务日志。日志只允许输出 `cookies=configured|disabled` 和稳定错误码。

## 错误处理

- 未配置 Cookie：允许匿名执行；若 YouTube 要求登录，片段失败并记录 `youtube_auth_required`。
- 路径不存在、不是普通文件、不可读写或头格式错误：Worker 启动失败，输出 `cookie_file_unavailable`，不输出 Cookie 内容。
- Cookie 过期或账号会话被 YouTube 拒绝：记录 `youtube_auth_required`；用户重新导出文件后点击原切片页“重试下载”，无需重新分析。
- 其他 yt-dlp 解析和网络错误保持现有 `resolver_failed` / `section_fetch_failed` 分类。

## 安全边界

- Cookie 文件不进入 Git，建议放在应用数据目录之外并设置为仅 Worker 账户可读写。
- 不打印 Cookie 文件内容、命令完整参数、Authorization、签名媒体 URL或原始 stderr。
- 只允许 yt-dlp 以参数数组读取配置路径，不使用 shell 拼接。
- 仅用于用户自有或明确授权内容，不绕过 DRM。

## 验收

- inspect 与区间下载测试均包含同一个 `--cookies` 参数。
- Worker 能拒绝无效 Cookie 文件，并且错误输出不含文件内容。
- YouTube 登录验证错误稳定映射为 `youtube_auth_required`，UI 提示 Cookie 缺失或失效。
- 未配置 Cookie 时现有匿名流程和本地上传流程不受影响。
- 配置 Cookie 后，已失败任务可以从切片页重试，四个区间都生成可探测的本地 MP4。
