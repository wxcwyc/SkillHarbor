# VideoOps 通用视频运营管线设计

**日期：** 2026-06-08  
**状态：** 设计已确认，待实施计划  
**目标：** 将现有 YouTube/本地高光能力升级为通用视频运营管线，支持链接和本地上传，结合 ffmpeg 确定性信号与 AI 大模型生成合规、有效的传播型剪辑方案。

## 背景

SkillHarbor 当前已有一套以 YouTube 命名为主的能力：

- 本地视频上传入口。
- YouTube ingest、字幕、摘要、翻译、高光生成。
- `src/youtube/highlights/*` 下的 profile、signal、engine、timeline、compose plan、ffmpeg render plan。
- 从 noiz-clip 迁移来的 ffmpeg metadata/audio/scene/frame 抽取能力。
- 游戏高光 profile 和短剧/剧情切片方向的迁移基础。

问题是当前系统仍偏向 YouTube 和游戏高光，不能自然覆盖 B站、TikTok、抖音、小红书、本地视频，也不能以视频运营目标为中心生成剪辑方案。

## 产品目标

用户可以粘贴一个视频链接，或上传一个本地视频。系统应：

1. 识别视频来源平台。
2. 尝试公开、合规地获取 metadata、字幕或媒体信息。
3. 如果平台受限，提示用户上传原视频，而不是绕过登录、反爬、版权或水印限制。
4. 对视频做多模态分析：标题、描述、字幕、ASR、OCR、关键帧、音频峰值、场景切换、画面节奏。
5. 自动分类内容类型。
6. 根据内容类型和运营目标切片、重排、生成文案。
7. 输出一个可编辑的 `VideoEditPlan`，用于传播价值、引流、种草、教育、娱乐或品牌心智建设，同时避免违规。

## 非目标

第一版不做以下事项：

- 强行自动下载所有平台视频。
- 绕过登录、反爬、访问控制或平台水印限制。
- 承诺去水印、盗链下载或规避版权。
- 一次性重写所有 `youtube` 命名模块。
- 直接生成不可审查的最终违规营销内容。

## 核心架构

新增通用 `video` 概念，保留旧 `/api/youtube/*` 兼容层。

### VideoSource

统一视频来源类型：

- `youtube`
- `bilibili`
- `tiktok`
- `douyin`
- `xiaohongshu`
- `local`
- `unknown`

### VideoAsset

统一视频资产记录：

- `id`
- `source`
- `inputType`: `url` 或 `upload`
- `originalUrl`
- `storagePath`
- `title`
- `description`
- `author`
- `durationMs`
- `thumbnailUrl`
- `platformMetadata`
- `ingestStatus`
- `needsUpload`
- `createdAt`
- `updatedAt`
- `lastError`

### VideoIngestAdapter

每个平台一个 adapter，只负责：

- 判断 URL 是否属于该平台。
- 提取平台 ID 或基础 metadata。
- 尝试公开可用的 transcript、caption 或媒体信息。
- 如果受限，返回结构化失败原因。

第一版策略：

- YouTube/B站：优先公开 metadata / 字幕 / transcript。
- TikTok/抖音/小红书：优先识别链接和基础信息；遇到登录、反爬、权限、水印、版权限制时返回 `needsUpload`。
- 本地上传：直接保存为 `VideoAsset`，进入本地分析链。

### VideoAnalysisBundle

统一分析结果：

- `assetId`
- `metadata`
- `transcript`
- `asrTranscript`
- `audioSignals`
- `sceneSignals`
- `keyframes`
- `ocrSignals`
- `visualSummary`
- `classification`
- `riskSignals`

ffmpeg/ffprobe 负责稳定信号：

- duration、codec、resolution。
- audio peaks。
- silence breaks。
- scene changes。
- keyframe extraction。

AI 大模型负责高层理解：

- 内容类型。
- 运营目标。
- 高价值片段解释。
- 切片重排。
- hook、标题、字幕、CTA。
- 合规风险提示。

## 内容类型与 Profile

新增通用 `ContentProfile`，复用并扩展现有游戏 profile。

第一版至少覆盖：

- 游戏
- 短剧/剧情
- 知识科普
- 种草/带货
- 探店
- 教程
- 产品评测
- 访谈
- Vlog

### 游戏 Profile

继续使用现有游戏高光基础：

- FPS、MOBA、RPG、竞速、恐怖、沙盒、生存等。
- 重点识别技能表达、反转、击杀、Boss、资源争夺、强反应、胜负节点。
- 使用音频峰值、HUD/OCR、字幕关键词、场景变化、情绪反应等信号。

### 短剧 Profile

在已迁移的短剧思路上增强：

- 冲突
- 误会
- 反转
- 揭露
- 打脸
- 情绪爆点
- 悬念

短剧不应按固定秒数硬切。需要保护对白完整性、剧情单元和反转链。

### 运营类 Profile

种草/带货：

- 痛点
- 卖点
- 证据
- 对比
- 使用场景
- 价格/福利
- CTA

知识科普：

- 问题
- 结论
- 案例
- 步骤
- 误区
- 总结

探店/Vlog：

- 开场钩子
- 环境
- 体验
- 亮点
- 避坑
- 推荐理由

产品评测：

- 结论先行
- 场景测试
- 优缺点
- 对比
- 适合人群

教程：

- 目标
- 步骤
- 关键操作
- 结果
- 常见错误

## AI 协同方式

AI 不替代确定性信号，而是在候选片段上做理解和重排。

### 输入

- 标题、描述、平台信息。
- transcript / ASR。
- OCR。
- 关键帧摘要。
- 音频峰值和静音段。
- 场景切换。
- 候选片段。
- 目标平台与运营目标。

### 输出

- `contentType`
- `objective`
- `selectedProfile`
- `rankedClips`
- `hook`
- `storyline`
- `captionPlan`
- `ctaPlan`
- `platformVariants`
- `riskNotes`

AI 的任务：

- 分类：判断视频是什么类型。
- rerank：哪些片段更适合传播。
- reason：说明为什么值得剪。
- structure：按传播结构重排。
- rewrite：生成标题、字幕、hook、CTA。
- compliance：指出风险和替代表达。

## VideoEditPlan

最终输出不只是高光片段，而是运营导向成片计划。

字段建议：

- `id`
- `assetId`
- `objective`
- `targetPlatform`
- `contentType`
- `selectedProfileId`
- `clips`
- `hook`
- `storyline`
- `captionPlan`
- `ctaPlan`
- `riskNotes`
- `platformVariants`
- `renderTarget`
- `createdAt`

其中 clips 至少包含：

- `sourceAssetId`
- `startMs`
- `endMs`
- `title`
- `reason`
- `role`: `hook`、`proof`、`turning_point`、`cta` 等
- `enabled`

## API 设计

### POST /api/video/ingest

输入：

- `url`

输出：

- `VideoAsset`

职责：

- 识别平台。
- 调用对应 `VideoIngestAdapter`。
- 保存资产记录。
- 不可解析时返回 `needsUpload`。

### POST /api/video/upload

输入：

- 视频文件。

输出：

- `VideoAsset`

职责：

- 保存文件。
- 读取 ffprobe metadata。
- 建立本地视频资产。

### POST /api/video/analyze

输入：

- `assetId`

输出：

- `VideoAnalysisBundle`

职责：

- 聚合 ffmpeg signals、字幕、ASR/OCR、关键帧。
- 调用 AI 分类。

### POST /api/video/edit-plan

输入：

- `assetId`
- `targetPlatform`
- `objective`
- `keywords`

输出：

- `VideoEditPlan`

职责：

- 根据 `ContentProfile` 生成候选。
- 调用 AI rerank/rewrite/compliance。
- 返回可编辑成片计划。

### POST /api/video/render

输入：

- `editPlanId`

输出：

- 渲染任务或 MP4 路径。

职责：

- 后续通过 ffmpeg 输出成片。

## 兼容策略

- 旧 `/api/youtube/*` 暂时保留。
- 新 `/api/video/*` 作为通用入口。
- `src/youtube/highlights/*` 初期作为底层 highlight engine 复用。
- 后续再逐步迁移到 `src/video/highlights/*` 或 `src/video/editing/*`。
- 本地上传和平台链接最终都进入 `VideoAsset -> VideoAnalysisBundle -> ContentProfile -> VideoEditPlan`。

## 合规策略

系统应避免：

- 诱导绕过平台权限。
- 去水印规避。
- 未授权素材下载。
- 医疗、金融、功效类夸大承诺。
- 虚假折扣、虚假效果、绝对化用语。
- 低俗擦边或违规引流。

系统应输出：

- 风险标签。
- 替代表达建议。
- CTA 合规建议。
- 平台适配建议。

## 实施阶段

### Phase 1：通用 VideoAsset 与入口统一

- 新增 `src/video/*`。
- 支持 URL 平台识别。
- 支持本地上传统一资产模型。
- `/clip` 页面改成链接或上传都先生成 `VideoAsset`。

### Phase 2：平台适配器

- YouTube 迁移为 `youtubeAdapter`。
- 新增 B站、TikTok、抖音、小红书 URL classifier。
- 第一版不强行下载受限视频，只返回 `needsUpload`。

### Phase 3：AnalysisBundle

- 复用 ffmpeg metadata/audio/scene/frame 能力。
- 聚合 transcript/asr/ocr/keyframes。
- 统一本地和平台视频的 signals。

### Phase 4：ContentProfile

- 把现有游戏 profile 接入通用 profile。
- 增强短剧 profile。
- 新增种草、知识、探店、教程、产品评测 profile。
- AI 分类选择 profile。

### Phase 5：AI EditPlan

- 大模型生成结构化剪辑计划。
- 输出 hook、片段顺序、标题/字幕/CTA、风险提示。
- 支持抖音/小红书/B站/YouTube 平台差异。

### Phase 6：编辑器和渲染

- 编辑器从 clips 升级到 editPlan。
- 用户可调整片段、文案、CTA、平台版本。
- ffmpeg 按计划导出 MP4。

## 第一版验收标准

- 粘贴 YouTube/B站/抖音/TikTok/小红书链接能识别平台。
- 公开可解析内容自动进入分析。
- 不可解析内容明确提示上传。
- 上传本地视频可生成 `VideoAsset`。
- 系统能自动分类至少：游戏、短剧、种草、知识、探店、教程。
- 游戏和短剧使用对应 profile，不走通用均匀切段。
- 输出 `VideoEditPlan`，包含 clips、hook、运营目标、风险提示。
- 本地视频不再误走 YouTube ingest。

