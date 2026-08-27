# 在线视频按需片段物化实施方案（YouTube 首期）

## 1. 结论

采用“虚拟在线视频资产 + 独立片段物化服务”的方案：在线视频完成分析并由用户确认切片后，只把启用的时间区间下载、精裁为本地 MP4，再进入现有运营策略、编辑、合成和发布流程。平台差异只留在 `MediaResolver`；下载与精裁按 HLS、DASH、Progressive HTTP 三类协议复用。

首期建议用 YouTube 验证技术闭环，但必须放在策略开关后，只处理用户拥有权利或已获授权的内容。YouTube 官方政策明确限制未经书面批准下载或缓存视听内容，因此“技术支持”不能直接等同“生产环境默认开放”：[YouTube Developer Policies](https://developers.google.com/youtube/terms/developer-policies)。若没有对应授权，首期代码仍可用自有测试视频验证通用能力，生产首开渠道再切到 B 站。

关键约束：

- 本地上传流程不改语义：继续使用完整 `VideoAsset.storagePath` 和源视频绝对时间裁剪。
- 在线 URL 不写入 `VideoAsset.storagePath`，避免把一段局部文件误认为完整源视频。
- 不复用现有 `ClipAsset`。它目前在编辑计划生成后才创建，表达可复用编辑资产，而不是切片确认后的物理媒体（`src/video/clip-asset-store.ts:58`、`src/video/types.ts:362`）。
- 新增独立的 `MaterializedSegment`，保存“源资产 + 原始时间区间 + rendition -> 本地片段文件”的映射；物理片段不以 `portraitSliceId` 作为身份。
- `PortraitSlice` 和 `OutputTimelineClip` 始终保存源视频绝对时间；本地完整源和在线局部源统一通过 `sourceOriginMs` 映射成本地文件时间。
- 每次确认切片都生成服务端 `sliceSetRevision` 和不可变快照；旧下载任务不能解锁已经修改过的切片集合。
- MVP 的 JSON Store 仅支持单进程、单写入者，所有状态更新串行化；启用多进程 Worker 前迁移 SQLite/数据库队列。
- 临时文件、失败任务和无引用缓存的回收属于 MVP，不留到协议优化阶段。
- 首期支持由部署者手动提供 Netscape 格式 Cookie 文件，并由 yt-dlp 在使用时回写更新 Cookie jar；不从浏览器自动抓取 Cookie，不托管账号密码，不绕过 DRM，也不做完整协议自研。

## 2. 当前问题与项目事实

1. YouTube adapter 只返回 iframe、元数据和字幕，媒体能力明确为 `unavailable`（`src/video/sources/youtube.ts:127`）。
2. 深度视频分析依赖 `asset.storagePath`，线上视频通常只能走字幕/已有信号降级路径（`src/video/analysis/coordinator.ts:410`、`src/video/analysis/coordinator.ts:659`）。这不阻碍先通过字幕得到切片时间，但说明在线视频仍是“虚拟资产”。
3. `PortraitSlice` 只有逻辑时间和启用状态；Store 更新也只覆盖 `enabled/startMs/endMs`，没有物理媒体状态（`src/video/slices/types.ts:1`、`src/video/slices/store.ts:68`）。
4. 切片页当前点击继续后直接进入运营策略；`slicesReady` 只代表存在启用切片，并不代表本地媒体存在（`src/ui/clip/video-editor.tsx:3004`、`src/ui/clip/video-editor.tsx:3010`）。
5. 渲染阶段按 `sourceAssetId` 查找唯一完整源文件，缺失就失败（`src/video/render/service.ts:127`）；FFmpeg 再以绝对 `startMs/endMs` 从该文件裁剪（`src/youtube/highlights/render-ffmpeg.ts:189` 附近）。这正是线上成片失败的根因。
6. 评审建议确认总体架构成立，但指出时间映射、物理片段身份、切片版本、并发与 GC 必须在开工前补齐（`docs/在线视频的方案建议.md:5`、`:112`、`:285`、`:407`、`:726`）。

## 3. 目标流程

```text
本地上传
VideoAsset.storagePath ───────────────────────────────┐
                                                     ├─ ClipMediaInputResolver ─→ 现有 FFmpeg 合成
在线视频 URL                                          │
  └─ 分析 → PortraitSlice → 用户确认                  │
       └─ sliceSetRevision + MaterializationJob 快照   │
            └─ Platform MediaResolver                 │
                 └─ 通用区间获取 + FFmpeg 精裁        │
                      └─ MaterializedSegment          │
                           └─ SliceBinding ────────────┘
```

对渲染器统一暴露：

```ts
type ClipMediaInput = {
  clipId: string;
  storagePath: string;
  sourceOriginMs: number;
  inputStartMs: number;
  inputEndMs: number;
};
```

- 本地上传：`storagePath = asset.storagePath`，`sourceOriginMs = 0`。
- 在线片段：`storagePath = segment.storagePath`，`sourceOriginMs = segment.sourceStartMs`。
- 两类输入统一计算：`inputStartMs = outputClip.startMs - sourceOriginMs`，`inputEndMs = outputClip.endMs - sourceOriginMs`。

例如物化源区间为 `100s-130s`，后续编辑把输出片段裁成 `108s-121s`，渲染必须读取局部文件的 `8s-21s`，不能固定读取 `0s-13s`。现有编辑器支持再次裁剪和拆分（`src/ui/clip/output-plan-editor-state.ts:74`、`:91`），因此该映射属于正确性约束。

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
  sourceRevision: string;
  sourceStartMs: number;
  sourceEndMs: number;
  quality: "720p" | "1080p";
  normalizationProfile: string;
  resolverVersion: string;
  fingerprint: string;
  status: "queued" | "resolving" | "fetching" | "normalizing" | "validating" | "ready" | "failed" | "cancelled";
  attempt: number;
  storagePath?: string;
  durationMs?: number;
  sizeBytes?: number;
  errorCode?: string;
  retryable?: boolean;
  startedAt?: string;
  heartbeatAt?: string;
  finishedAt?: string;
  lastAccessedAt?: string;
  expiresAt?: string;
  createdAt: string;
  updatedAt: string;
};

type MaterializationSliceSnapshot = {
  portraitSliceId: string;
  sourceAssetId: string;
  sourceStartMs: number;
  sourceEndMs: number;
  enabled: boolean;
  materializedSegmentId?: string;
};

type MaterializationJob = {
  id: string;
  videoOpsJobId: string;
  portraitId: string;
  sliceSetRevision: string;
  slices: MaterializationSliceSnapshot[];
  status: "queued" | "running" | "ready" | "failed" | "cancelled";
  attempt: number;
  createdAt: string;
  updatedAt: string;
};
```

物理片段指纹至少包含 `source identity + source media revision + startMs + endMs + quality + normalizationProfile + resolverVersion`，不得包含 `portraitSliceId`。同一源区间即使属于不同画像或切片也能命中缓存；用户修改一个范围时只产生该范围的新指纹。

`sliceSetRevision` 由服务端对排序后的 `sliceId + sourceAssetId + startMs + endMs + enabled` 计算稳定哈希。`MaterializationJob` 保存一次确认动作的不可变快照，切片与物理片段的关系保存在快照中，而不是写入 `MaterializedSegment` 身份。

片段状态分别持久化。服务进程中断后，heartbeat 过期且未超过最大 `attempt` 的任务重新进入 `queued`；达到重试上限才进入 `failed`。可参考 render store 的中断恢复方式（`src/video/render/store.ts:18` 附近），但长下载不能只挂在一次 HTTP 请求或 `queueMicrotask` 上。

## 5. 模块职责与建议文件

### 5.1 通用核心

- 新增 `src/video/materialization/types.ts`
  - 定义 `ResolvedMedia`、`MaterializedSegment`、`MaterializationJob`、`ClipMediaInput`。
- 新增 `src/video/materialization/revision.ts`
  - 对服务端读取的完整切片集合生成稳定 `sliceSetRevision`，并验证客户端的 expected revision；enabled 状态变化必须改变 revision。
- 新增 `src/video/materialization/store.ts`
  - 使用现有 `videoOpsStorePath()` 和原子 JSON 写入模式持久化 job/segment。
  - 提供按 fingerprint 命中且检查文件仍存在的查询。
  - MVP 所有 read-modify-write 经过单一串行写入队列；文档和运行时健康检查明确禁止多进程写入同一 JSON Store。
- 新增 `src/video/materialization/registry.ts`
  - 注册 `OnlineMediaResolver`；调用方只按 URL/`VideoSource` 选择 adapter。
- 新增 `src/video/materialization/service.ts`
  - 接受启用的 `PortraitSlice[]`；本地资产直接返回 `not_required`，在线资产创建或复用片段任务。
  - 编排 resolve、粗获取、精裁、内容校验、状态持久化、恢复和失败清理。
  - 定期清理失败/取消临时文件以及超过 TTL 的无引用片段；缓存命中更新 `lastAccessedAt`。
- 新增 `src/video/materialization/ffmpeg.ts`
  - 对粗下载结果做准确裁剪和统一 MP4/H.264/AAC 输出。
  - 为避开 GOP/关键帧偏差，下载区间前后留小幅 padding，最后重新编码精裁，不使用 `-c copy` 作为精确结果。
- 新增 `src/video/materialization/clip-media-input.ts`
  - 渲染前逐 clip 解析输入；本地走现有 asset path，在线读取绑定的 ready segment。
  - 验证 segment 覆盖最终 clip 的绝对源区间，并集中计算 `sourceOriginMs/inputStartMs/inputEndMs`，其他层不得自行计算偏移。

### 5.2 YouTube 首期 adapter

- 新增 `src/video/materialization/resolvers/youtube.ts`
  - 只负责将 YouTube URL 解析为通用媒体信息，或在 MVP runner 中提供受控的 extractor 输入。
- 新增 `src/video/materialization/yt-dlp-runner.ts`
  - 用 Node `execFile/spawn` 参数数组调用，不经 shell。
  - 使用 `--download-sections` 获取确认区间；输出到服务生成的受限目录。
  - 通过 `YT_DLP_COOKIES_PATH` 为元数据解析和区间下载统一追加 `--cookies <path>`；Cookie 路径只存在于进程配置，内容不进入业务 Store、API 或日志。
  - Worker 启动时校验 Cookie 文件是可读写普通文件且具有 Netscape Cookie 头；首次 Cookie 由部署者导出，后续允许 yt-dlp 回写更新 Cookie jar。
  - 不在常驻 Worker 中使用 `--cookies-from-browser`：跨 WSL/Windows 的浏览器配置路径、密钥解密与文件锁不适合作为稳定服务端依赖。
  - 固定允许的参数、超时、最大输出大小、并发数和进程取消；校验二进制版本与产物路径。
  - 当前仓库没有 yt-dlp 依赖，因此部署必须固定并检查 yt-dlp/FFmpeg 版本组合，在启动健康检查中报告兼容矩阵结果；FFmpeg 已是项目既有依赖路径。

注意：`--download-sections` 是 MVP 的粗物化手段，不负责最终精确片段，也不保证所有 CDN/协议都只传输目标字节。yt-dlp runner 不得启用会造成重复精裁或重复转码的选项；唯一的精确裁剪与规范化由 `ffmpeg.ts` 完成。应记录实际下载字节量和耗时；后续再把底层替换成 HLS segment、DASH fragment、HTTP Range 的协议实现，而上层实体、API、UI、渲染接口保持不变。

首期稳定错误码：

```ts
type MaterializationErrorCode =
  | "youtube_auth_required"
  | "cookie_file_unavailable"
  | "resolver_failed"
  | "media_unavailable"
  | "section_fetch_failed"
  | "video_stream_missing"
  | "audio_stream_missing"
  | "mux_failed"
  | "normalize_failed"
  | "duration_mismatch"
  | "content_alignment_failed"
  | "expired_media_url"
  | "policy_blocked";
```

### 5.3 API 与 UI

- 修改 `app/api/video/slices/route.ts`
  - GET/POST/PATCH 响应同时返回服务端计算的 `sliceSetRevision`，供 UI 发起带乐观并发校验的物化请求。
- 新增 `app/api/video/materializations/route.ts`
  - `POST { portraitId, expectedSliceSetRevision }`：服务端读取切片、校验 revision、生成 `MaterializationJob.id` 并保存不可变快照；不能信任客户端提交任意 URL、范围或文件路径。
  - `GET ?materializationJobId=...`：返回指定 job、快照 revision 和每个切片/片段状态。
  - `GET ?portraitId=...&sliceSetRevision=...`：页面恢复时查找当前切片版本对应的最新任务；旧版本任务不能被误恢复为当前状态。
  - 可选 `POST /retry` 只重试失败片段。
- 修改 `src/ui/clip/video-slice-panel.tsx`
  - “确认片段”对本地资产保持原行为。
  - 对 URL 资产先触发物化，展示每段排队/下载/精裁/完成/失败状态。
  - 只有 job 的 `sliceSetRevision` 与当前服务端切片 revision 一致，且全部启用片段 ready，才调用原 `onContinue`。
  - 下载过程中修改范围或 enabled 状态时，旧 job 显示为 stale，不能解锁下一阶段；失败时提供“重试”和“上传原文件”回退。
- 修改 `src/ui/clip/video-editor.tsx`
  - 将媒体就绪状态与当前逻辑 `slicesReady` 分开；只对 `inputType === "url"` 增加门禁。
  - 本地上传不调用物化 API，不改变阶段切换条件。

### 5.4 编辑计划与渲染

- 修改 `src/video/render/service.ts`
  - 不再假设每个 `sourceAssetId` 必须对应一个完整文件；改为逐 clip 生成 `ClipMediaInput`。
  - 在线任一启用 clip 缺少 ready segment 时，在 preparing 阶段返回明确、可重试的 `segment_not_ready`，不进入 FFmpeg。
- 修改 `src/youtube/highlights/render-ffmpeg.ts`
  - 每个 timeline clip 按 `clip.id` 获取 `ClipMediaInput`，并使用其本地时间。
  - 保留旧 `sourcePathByAssetId` 兼容入口，直到本地链路回归测试稳定；最终内部也可统一转换成 `ClipMediaInput`。
- 不修改 `PortraitSlice` 的源时间语义。`OutputTimelineClip` 增加可选 `materializedSegmentId`：本地 clip 保持 `undefined`；在线 clip 在生成 OutputPlan 时从切片快照绑定，并在后续 trim/split 时保留该 ID。渲染仍需验证 segment 的 `sourceAssetId` 一致且区间覆盖 clip，不能盲信 ID。

## 6. 策略、安全与运维边界

- 配置 `VIDEO_MATERIALIZATION_ENABLED=false` 默认关闭，按平台再设 allowlist；YouTube 生产开关需要业务确认授权策略。
- 用户在执行前确认其对内容有下载、编辑和发布权利；服务不绕过 DRM。
- URL 只能来自已入库、已归一化的 `VideoAsset.originalUrl`；resolver 返回的 CDN URL需阻止内网/loopback/link-local，限制重定向和协议，避免 SSRF。
- Cookie、Authorization、签名 header 不写 JSON store、API 响应或日志。MVP 仅在 Worker 进程中通过 `YT_DLP_COOKIES_PATH` 引用部署者管理的 Cookie 文件；文件不得放入仓库或公开静态目录，建议权限设为仅运行账户可读写。多人或分布式部署再迁移到独立加密凭据存储。
- 设置单片最长时长、单任务总时长、最大字节、并发和磁盘配额；产物只写入 `videoOpsStorePath("media/materialized/..." )` 下。
- 临时文件使用独立 `.tmp` 目录；失败、取消立即清理，ready 且没有 MaterializationJob/OutputPlan 活动引用的缓存按 TTL 回收。删除前再次核对引用和目标路径边界。
- DRM、地区限制、登录验证等返回稳定错误码，并提供上传回退，不做无限重试。

## 7. 分阶段实施

### Phase 0：契约与回归基线

1. 为“本地完整源”和“在线局部源”写 `ClipMediaInput` 时间原点与偏移契约测试。
2. 固化现有本地上传 -> 切片 -> 输出计划 -> render 测试，证明改动前基线。
3. 定义错误码、状态机、`sliceSetRevision`、缓存指纹、单写者约束、TTL 和策略开关。
4. 制作带画面时间码和可识别音频标记的确定性媒体夹具。

完成标准：没有任何下载实现时，本地现有测试全部通过；裁剪/拆分后的在线 clip 能计算正确局部偏移；URL clip 缺媒体会得到 `segment_not_ready`，而不是到 FFmpeg 才报笼统的 missing path。

### Phase 1：通用物化核心 + 可控媒体夹具

1. 实现 types/revision/store/service/ffmpeg、串行状态更新、GC 和任务 API。
2. 用本地 HTTP 测试服务器提供 progressive/HLS 测试媒体，验证区间物化、精裁和内容对齐。
3. 接入切片页 revision 状态、OutputPlan segment 绑定和渲染 `ClipMediaInput`。
4. 验证失败/取消临时文件清理、缓存复用、TTL 回收和进程中断重试。

完成标准：3 个不同区间生成 3 个真实 MP4；首尾画面时间码与请求区间一致，时长误差不超过 250ms，A/V drift 不超过 100ms，音视频首个 PTS 均非负；编辑器再次裁剪/拆分后仍能正确合成。

### Phase 2：YouTube 技术试点

1. 增加 yt-dlp runner、YouTube resolver、yt-dlp/FFmpeg 兼容矩阵健康检查和 feature flag。
2. 增加可选 `YT_DLP_COOKIES_PATH`，统一用于 inspect 与 download；校验文件格式、权限并识别 `youtube_auth_required`，不记录 Cookie 内容或路径。
3. 用团队自有/明确授权的公开视频做 opt-in smoke test。
4. 记录下载字节、处理耗时、实际工具版本和失败类别；确认区间下载是否达到业务节流目标。

完成标准：不预先下载完整源文件即可将多个已选时间段落成本地片段并完成一条成片；产物通过 duration、首尾内容对齐、音视频流和 PTS 校验；所有外部命令无 shell 拼接，日志无凭据和临时媒体 URL。

### Phase 3：证明平台复用（B 站）

只新增 B 站 resolver、registry 注册、平台策略和测试夹具；通用 service/store/API/UI/render 不因 B 站新增条件分支。

完成标准：代码评审可确认 B 站接入不修改通用编排和渲染协议；若出现平台差异，差异封装在 resolver/request context 中。

### Phase 4：协议级优化

根据 Phase 2 的流量指标，先对 padding 后重叠或相邻的区间做合并获取，再按收益依次实现 HLS segment、DASH fragment、Progressive Range fetcher，逐步替换 yt-dlp 的下载执行层。此阶段不改变上层 API 和数据模型。

## 8. 测试清单

新增建议：

- `test/video/materialization-store.test.ts`：单写者串行更新、heartbeat 过期恢复、最大重试、文件丢失、缓存访问时间和 TTL GC。
- `test/video/materialization-revision.test.ts`：稳定排序、范围/启用状态变化、旧 revision 冲突。
- `test/video/materialization-service.test.ts`：本地 no-op、快照绑定、跨切片缓存复用、部分失败、重试、取消和临时文件清理。
- `test/video/clip-media-input.test.ts`：本地 `sourceOriginMs=0`、在线子区间偏移、trim/split 后映射、越界拒绝。
- `test/video/yt-dlp-runner.test.ts`：参数数组、版本兼容检查、超时、稳定错误分类、越界输出路径、日志脱敏和避免双重转码。
- `test/video/yt-dlp-runner.test.ts`：Cookie 文件校验、inspect/download 参数一致性、Cookie 自动回写兼容、登录验证错误分类，以及错误与日志中不出现 Cookie 内容。
- `test/app/video-materializations-route.test.ts`：服务端切片来源、revision 冲突、权限/输入校验、轮询状态。
- 扩展 `test/ui/video-slice-panel.test.tsx`：本地直接继续、在线等待、旧 job stale、成功继续、失败重试/上传回退。
- 扩展 `test/video/render-service.test.ts` 和 `test/youtube/highlights/render-ffmpeg.test.ts`：混合输入、源时间到局部时间映射、缺片段前置失败、本地兼容。
- 新增带烧录时间码和音频标记的集成 fixture：验证首尾内容、duration、A/V drift、音视频流及 PTS，而不只验证文件时长。
- 集成测试使用仓库夹具和本地 HTTP server；YouTube live test 仅 opt-in，不进入默认 CI。

验证命令：

```bash
pnpm vitest run test/video/materialization-store.test.ts test/video/materialization-revision.test.ts test/video/materialization-service.test.ts test/video/clip-media-input.test.ts
pnpm vitest run test/app/video-materializations-route.test.ts test/ui/video-slice-panel.test.tsx
pnpm vitest run test/video/render-service.test.ts test/youtube/highlights/render-ffmpeg.test.ts test/app/video-slices-route.test.ts
pnpm test
pnpm build
```

## 9. 验收标准

- 本地上传全流程行为不变，现有上传、切片、编辑、渲染和发布测试通过。
- 在线 URL 分析后，确认的每个启用切片都有实际、可 ffprobe 的本地 MP4；未 ready 不能进入最终渲染。
- 用户修改范围或启用状态后，旧 `sliceSetRevision` 即使全部 ready 也不能解锁；只重新物化变化范围，未修改片段命中缓存。
- 不同 `portraitSliceId` 引用相同源资产、区间、质量和 normalization profile 时，只保留一个物理片段。
- OutputPlan 对在线片段再次 trim/split 后，首尾仍对应正确的源绝对时间，不会从局部文件 0ms 错位读取。
- 精裁时长误差不超过 250ms，A/V drift 不超过 100ms，首尾内容与烧录时间码相符，音视频流存在且首个 PTS 非负。
- 失败可定位到 resolver/fetch/mux/normalize/validate/policy，支持仅重试失败片段并保留已成功片段。
- 失败和取消任务无残留临时文件；无引用缓存到达 TTL 后被回收，活跃引用文件不被删除。
- 单进程 MVP 不发生并发状态覆盖；配置为多进程写入时健康检查拒绝启动，迁移数据库队列后方可开放。
- 数据库/JSON/API/日志中不出现 Cookie、Authorization 或可复用的签名媒体地址。
- 配置有效 Cookie 文件后，需要登录验证的自有/授权 YouTube 视频可完成物化；Cookie 缺失或失效时返回 `youtube_auth_required`，无需重新分析即可配置后重试。
- 增加第二个平台时，只新增 resolver 与配置/测试，不修改通用物化、UI 和渲染核心。

## 10. 实施前唯一需要产品确认的事项

默认按以下假设执行：YouTube 是技术首期，但生产默认关闭，只用于自有/已授权内容；待业务确认 YouTube 授权与平台政策方案后再开放普通用户。这个选择不影响通用架构，也不妨碍后续把 B 站设为第一个公开生产渠道。
