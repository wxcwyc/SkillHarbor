# 在线视频按需片段物化实施方案（YouTube 首期）

## 1. 结论

采用“虚拟在线视频资产 + 独立片段物化服务”的方案：在线视频完成分析并由用户确认切片后，只把启用的时间区间下载、精裁为本地 MP4，再进入现有运营策略、编辑、合成和发布流程。平台差异只留在 `MediaResolver`；下载与精裁按 HLS、DASH、Progressive HTTP 三类协议复用。

首期建议用 YouTube 验证技术闭环，但必须放在策略开关后，只处理用户拥有权利或已获授权的内容。YouTube 官方政策明确限制未经书面批准下载或缓存视听内容，因此“技术支持”不能直接等同“生产环境默认开放”：[YouTube Developer Policies](https://developers.google.com/youtube/terms/developer-policies)。若没有对应授权，首期代码仍可用自有测试视频验证通用能力，生产首开渠道再切到 B 站。

关键约束：

- 本地上传流程不改语义：继续使用完整 `VideoAsset.storagePath` 和源视频绝对时间裁剪。
- 在线 URL 不写入 `VideoAsset.storagePath`，避免把一段局部文件误认为完整源视频。
- 不复用现有 `ClipAsset`。它目前在编辑计划生成后才创建，表达可复用编辑资产，而不是切片确认后的物理媒体（`src/video/clip-asset-store.ts:58`、`src/video/types.ts:362`）。
- 新增独立的 `MaterializedSegment`，保存“原始时间区间 -> 本地片段文件”的映射。
- 首期不做浏览器 Cookie 抓取、登录态托管、DRM 绕过和完整协议自研。

## 2. 当前问题与项目事实

1. YouTube adapter 只返回 iframe、元数据和字幕，媒体能力明确为 `unavailable`（`src/video/sources/youtube.ts:127`）。
2. 深度视频分析依赖 `asset.storagePath`，线上视频通常只能走字幕/已有信号降级路径（`src/video/analysis/coordinator.ts:410`、`src/video/analysis/coordinator.ts:659`）。这不阻碍先通过字幕得到切片时间，但说明在线视频仍是“虚拟资产”。
3. `PortraitSlice` 只有逻辑时间和启用状态；Store 更新也只覆盖 `enabled/startMs/endMs`，没有物理媒体状态（`src/video/slices/types.ts:1`、`src/video/slices/store.ts:68`）。
4. 切片页当前点击继续后直接进入运营策略；`slicesReady` 只代表存在启用切片，并不代表本地媒体存在（`src/ui/clip/video-editor.tsx:3004`、`src/ui/clip/video-editor.tsx:3010`）。
5. 渲染阶段按 `sourceAssetId` 查找唯一完整源文件，缺失就失败（`src/video/render/service.ts:127`）；FFmpeg 再以绝对 `startMs/endMs` 从该文件裁剪（`src/youtube/highlights/render-ffmpeg.ts:189` 附近）。这正是线上成片失败的根因。
6. 文档已经给出正确边界：Analysis 与 Materialization 分离；平台 Adapter 只解析为统一媒体描述，Materializer 只关心 HLS/DASH/MP4（`docs/在线视频的方案建议.md:454`、`:946`、`:1010`）；MVP 可用 `yt-dlp --download-sections` 快速验证（`:1281`）。

## 3. 目标流程

```text
本地上传
VideoAsset.storagePath ───────────────────────────────┐
                                                     ├─ ClipMediaInputResolver ─→ 现有 FFmpeg 合成
在线视频 URL                                          │
  └─ 分析 → PortraitSlice → 用户确认                  │
       └─ MaterializationJob                          │
            └─ Platform MediaResolver                 │
                 └─ 通用区间获取 + FFmpeg 精裁        │
                      └─ MaterializedSegment ─────────┘
```

对渲染器统一暴露：

```ts
type ClipMediaInput = {
  clipId: string;
  storagePath: string;
  inputStartMs: number;
  inputEndMs: number;
};
```

- 本地上传：`storagePath = asset.storagePath`，`inputStartMs/inputEndMs = 输出片段的源绝对时间`。
- 在线片段：`storagePath = segment.storagePath`，`inputStartMs = 0`，`inputEndMs = 实际片段时长`。

业务上的 `PortraitSlice` 和 `OutputTimelineClip` 继续保存源视频绝对时间，证据、字幕和回溯不被局部文件时间污染。

## 4. 通用领域模型

新增 `src/video/materialization/`，不扩张现有 source adapter 的职责。

```ts
type MediaProtocol = "progressive" | "hls" | "dash";

type ResolvedMedia = {
  source: VideoSource;
  sourceUrl: string;
  protocol: MediaProtocol;
  durationMs: number;
  videoStreams: ResolvedStream[];
  audioStreams: ResolvedStream[];
  expiresAt?: string;
  requestContextRef?: string; // 只引用受保护的短期凭据，不保存 Cookie/Header 明文
};

type MaterializedSegment = {
  id: string;
  sourceAssetId: string;
  portraitSliceId: string;
  sourceStartMs: number;
  sourceEndMs: number;
  quality: "720p" | "1080p";
  fingerprint: string;
  status: "queued" | "resolving" | "fetching" | "normalizing" | "ready" | "failed";
  storagePath?: string;
  durationMs?: number;
  sizeBytes?: number;
  errorCode?: string;
  retryable?: boolean;
  createdAt: string;
  updatedAt: string;
};
```

指纹至少包含 `source + platformVideoId/originalUrl + startMs + endMs + quality + resolverVersion`。同一段重复使用时直接命中缓存；用户修改时间后只让对应片段产生新指纹，其他片段不重下。

`MaterializationJob` 保存整次确认动作的进度，片段保存各自状态。服务进程中断时，把 `queued/running` 恢复成可重试失败，可沿用 render store 的恢复方式（`src/video/render/store.ts:18` 附近），但不要把长下载仅挂在一次 HTTP 请求或 `queueMicrotask` 上。

## 5. 模块职责与建议文件

### 5.1 通用核心

- 新增 `src/video/materialization/types.ts`
  - 定义 `ResolvedMedia`、`MaterializedSegment`、`MaterializationJob`、`ClipMediaInput`。
- 新增 `src/video/materialization/store.ts`
  - 使用现有 `videoOpsStorePath()` 和原子 JSON 写入模式持久化 job/segment。
  - 提供按 fingerprint 命中且检查文件仍存在的查询。
- 新增 `src/video/materialization/registry.ts`
  - 注册 `OnlineMediaResolver`；调用方只按 URL/`VideoSource` 选择 adapter。
- 新增 `src/video/materialization/service.ts`
  - 接受启用的 `PortraitSlice[]`；本地资产直接返回 `not_required`，在线资产创建或复用片段任务。
  - 编排 resolve、粗获取、精裁、ffprobe 校验、状态持久化和失败清理。
- 新增 `src/video/materialization/ffmpeg.ts`
  - 对粗下载结果做准确裁剪和统一 MP4/H.264/AAC 输出。
  - 为避开 GOP/关键帧偏差，下载区间前后留小幅 padding，最后重新编码精裁，不使用 `-c copy` 作为精确结果。
- 新增 `src/video/materialization/clip-media-input.ts`
  - 渲染前逐 clip 解析输入；本地走现有 asset path，在线按 range/fingerprint 找 ready segment。

### 5.2 YouTube 首期 adapter

- 新增 `src/video/materialization/resolvers/youtube.ts`
  - 只负责将 YouTube URL 解析为通用媒体信息，或在 MVP runner 中提供受控的 extractor 输入。
- 新增 `src/video/materialization/yt-dlp-runner.ts`
  - 用 Node `execFile/spawn` 参数数组调用，不经 shell。
  - 使用 `--download-sections` 获取确认区间；输出到服务生成的受限目录。
  - 固定允许的参数、超时、最大输出大小、并发数和进程取消；校验二进制版本与产物路径。
  - 当前仓库没有 yt-dlp 依赖，因此部署必须显式安装并在启动健康检查中报告版本；FFmpeg 已是项目既有依赖路径。

注意：`--download-sections` 是 MVP 的业务闭环方案，不保证所有 CDN/协议都只传输目标字节。应记录实际下载字节量和耗时；后续再把底层替换成 HLS segment、DASH fragment、HTTP Range 的协议实现，而上层实体、API、UI、渲染接口保持不变。

### 5.3 API 与 UI

- 新增 `app/api/video/materializations/route.ts`
  - `POST { jobId, portraitId }`：读取服务端启用切片并创建任务，不能信任客户端提交任意 URL/文件路径。
  - `GET ?jobId=...&portraitId=...`：返回 job 和每个切片状态。
  - 可选 `POST /retry` 只重试失败片段。
- 修改 `src/ui/clip/video-slice-panel.tsx`
  - “确认片段”对本地资产保持原行为。
  - 对 URL 资产先触发物化，展示每段排队/下载/精裁/完成/失败状态。
  - 只有全部启用片段 ready 才调用原 `onContinue`；失败时给“重试”和“上传原文件”回退，不丢失用户已经确认的时间区间。
- 修改 `src/ui/clip/video-editor.tsx`
  - 将媒体就绪状态与当前逻辑 `slicesReady` 分开；只对 `inputType === "url"` 增加门禁。
  - 本地上传不调用物化 API，不改变阶段切换条件。

### 5.4 编辑计划与渲染

- 修改 `src/video/render/service.ts`
  - 不再假设每个 `sourceAssetId` 必须对应一个完整文件；改为生成 `ClipMediaInput` 列表。
  - 在线任一启用 clip 缺少 ready segment 时，在 preparing 阶段返回明确、可重试的 `segment_not_ready`，不进入 FFmpeg。
- 修改 `src/youtube/highlights/render-ffmpeg.ts`
  - 每个 timeline clip 按 `clip.id` 获取 `ClipMediaInput`，并使用其本地时间。
  - 保留旧 `sourcePathByAssetId` 兼容入口，直到本地链路回归测试稳定；最终内部也可统一转换成 `ClipMediaInput`。
- 不要求修改 `PortraitSlice` 的源时间语义；可在 `OutputTimelineClip` 增加可选 `materializedSegmentId` 快照以保证确定性，但渲染仍需验证它和 `sourceAssetId/startMs/endMs` 一致，不能盲信 ID。

## 6. 策略、安全与运维边界

- 配置 `VIDEO_MATERIALIZATION_ENABLED=false` 默认关闭，按平台再设 allowlist；YouTube 生产开关需要业务确认授权策略。
- 用户在执行前确认其对内容有下载、编辑和发布权利；服务不绕过 DRM。
- URL 只能来自已入库、已归一化的 `VideoAsset.originalUrl`；resolver 返回的 CDN URL需阻止内网/loopback/link-local，限制重定向和协议，避免 SSRF。
- Cookie、Authorization、签名 header 不写 JSON store、API 响应或日志；若后续支持登录态，放入独立加密凭据存储并只用短期引用。
- 设置单片最长时长、单任务总时长、最大字节、并发和磁盘配额；产物只写入 `videoOpsStorePath("media/materialized/..." )` 下。
- DRM、地区限制、登录验证等返回稳定错误码，并提供上传回退，不做无限重试。

## 7. 分阶段实施

### Phase 0：契约与回归基线

1. 为“本地完整源”和“在线局部源”写 `ClipMediaInput` 契约测试。
2. 固化现有本地上传 -> 切片 -> 输出计划 -> render 测试，证明改动前基线。
3. 定义错误码、状态机、缓存指纹和策略开关。

完成标准：没有任何下载实现时，本地现有测试全部通过；URL clip 缺媒体会得到 `segment_not_ready`，而不是到 FFmpeg 才报笼统的 missing path。

### Phase 1：通用物化核心 + 可控媒体夹具

1. 实现 types/store/service/ffmpeg 和任务 API。
2. 用本地 HTTP 测试服务器提供 progressive/HLS 测试媒体，验证区间物化与精裁。
3. 接入切片页状态和渲染 `ClipMediaInput`。

完成标准：3 个不同区间生成 3 个真实 MP4；ffprobe 时长与请求时长误差不超过 250ms；编辑/合成能消费这些局部文件。

### Phase 2：YouTube 技术试点

1. 增加 yt-dlp runner、YouTube resolver、健康检查和 feature flag。
2. 用团队自有/明确授权的公开视频做 opt-in smoke test。
3. 记录下载字节、处理耗时、失败类别；确认区间下载是否达到业务节流目标。

完成标准：不下载完整源文件即可将多个已选时间段落成本地片段并完成一条成片；所有外部命令无 shell 拼接，日志无凭据和临时媒体 URL。

### Phase 3：证明平台复用（B 站）

只新增 B 站 resolver、registry 注册、平台策略和测试夹具；通用 service/store/API/UI/render 不因 B 站新增条件分支。

完成标准：代码评审可确认 B 站接入不修改通用编排和渲染协议；若出现平台差异，差异封装在 resolver/request context 中。

### Phase 4：协议级优化

根据 Phase 2 的流量指标，按收益依次实现 HLS segment、DASH fragment、Progressive Range fetcher，逐步替换 yt-dlp 的下载执行层。此阶段不改变上层 API 和数据模型。

## 8. 测试清单

新增建议：

- `test/video/materialization-store.test.ts`：状态恢复、文件丢失、指纹复用、区间变更失效。
- `test/video/materialization-service.test.ts`：本地 no-op、线上任务、部分失败、重试、取消、并发去重。
- `test/video/clip-media-input.test.ts`：本地绝对时间与在线局部时间映射。
- `test/video/yt-dlp-runner.test.ts`：参数数组、超时、错误分类、越界输出路径、日志脱敏。
- `test/app/video-materializations-route.test.ts`：服务端切片来源、权限/输入校验、轮询状态。
- 扩展 `test/ui/video-slice-panel.test.tsx`：本地直接继续、在线等待、成功继续、失败重试/上传回退。
- 扩展 `test/video/render-service.test.ts` 和 `test/youtube/highlights/render-ffmpeg.test.ts`：混合输入映射、缺片段前置失败、本地兼容。
- 集成测试使用仓库夹具和本地 HTTP server；YouTube live test 仅 opt-in，不进入默认 CI。

验证命令：

```bash
pnpm vitest run test/video/materialization-store.test.ts test/video/materialization-service.test.ts test/video/clip-media-input.test.ts
pnpm vitest run test/app/video-materializations-route.test.ts test/ui/video-slice-panel.test.tsx
pnpm vitest run test/video/render-service.test.ts test/youtube/highlights/render-ffmpeg.test.ts test/app/video-slices-route.test.ts
pnpm test
pnpm build
```

## 9. 验收标准

- 本地上传全流程行为不变，现有上传、切片、编辑、渲染和发布测试通过。
- 在线 URL 分析后，确认的每个启用切片都有实际、可 ffprobe 的本地 MP4；未 ready 不能进入最终渲染。
- 用户修改一个切片范围时，只重新物化该片段；未修改片段命中缓存。
- 精裁时长误差不超过 250ms，音视频可解码且首尾无明显黑帧/静音异常。
- 失败可定位到 resolver/fetch/normalize/validate，支持仅重试失败片段并保留已成功片段。
- 数据库/JSON/API/日志中不出现 Cookie、Authorization 或可复用的签名媒体地址。
- 增加第二个平台时，只新增 resolver 与配置/测试，不修改通用物化、UI 和渲染核心。

## 10. 实施前唯一需要产品确认的事项

默认按以下假设执行：YouTube 是技术首期，但生产默认关闭，只用于自有/已授权内容；待业务确认 YouTube 授权与平台政策方案后再开放普通用户。这个选择不影响通用架构，也不妨碍后续把 B 站设为第一个公开生产渠道。
