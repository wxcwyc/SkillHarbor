# YouTube 摘要优先与 LongCut 式分析管线设计

**状态：** 已确认方向，待实施

## 目标

为 SkillHarbor 增加一条仅面向 YouTube 的视频分析管线，满足两类体验：

1. **列表/搜索阶段**：低成本生成视频概要，帮助用户快速决定是否点击。
2. **详情阶段**：在用户点击后，分阶段提供 LongCut 风格能力，包括逐句 transcript、双语切换、按需翻译、高光提取与后续问答素材。

该设计的首要优化目标是：**能省 token 就省 token**。

---

## 一、产品约束与原则

### 约束
- 仅支持 **YouTube URL**。
- 双语字幕优先抓取原生字幕；翻译仅作为兜底。
- 详情页能力采用 **分阶段生成**，不做点击即全量预计算。
- 现有 `steipete/summarize` 接入保留并作为概要入口。

### 设计原则
1. **摘要与分析解耦**：列表页只做摘要；详情页才做 transcript 与高光。
2. **原始字幕优先于 LLM**：能直接抓到字幕就不做模型转录。
3. **单语分析、双语展示**：高光/问答/概要分析基于单一源语言 transcript；UI 层再决定是否翻译。
4. **缓存优先**：所有中间产物都持久化，避免重复 token 消耗。
5. **按需增强**：翻译、高光、问答都延后到用户真实触发时执行。

---

## 二、总体架构

```text
YouTube URL
  ├─ 阶段 A: 搜索/列表页摘要
  │    └─ summarize CLI → short summary → DiscoveryCard / 搜索结果
  │
  └─ 阶段 B: 详情页进入后
       ├─ ingest metadata + caption tracks
       ├─ fetch source transcript (优先英文，其次主字幕)
       ├─ fetch native zh transcript (如存在)
       ├─ normalize to sentence-level timeline
       ├─ persist transcript + alignment + metadata
       │
       ├─ 首屏直接展示：summary + transcript + 语言切换
       │
       ├─ 用户触发“翻译” → 仅翻译缺失段落 → 缓存
       ├─ 用户触发“高光” → transcript chunking + LLM reduce → 缓存
       └─ 用户触发“问答/导出” → 基于 transcript 再生成
```

---

## 三、能力边界

### 由当前方案负责
- 视频概要摘要
- YouTube 字幕抓取
- 句子级 transcript 标准化
- 双语字幕切换
- 缺失语言按需翻译
- 高光片段发现（含时间范围）
- 为后续问答/导出预留 transcript 底座

### 明确不在 V1 的内容
- 原始视频下载/转码/剪辑导出
- 无限制多平台接入
- 无条件预生成所有高光与翻译
- 复杂多轮视频问答系统
- 视觉帧级分析、多模态镜头理解

---

## 四、数据流设计

## 4.1 列表页摘要流

输入：YouTube URL / 搜索结果中的视频 URL  
输出：短概要字符串

### 流程
1. 继续使用 `src/discovery/youtube-summary-cli.ts`。
2. 调用 `summarize <url> --youtube auto --length short --max-output-tokens 280`。
3. 结果写入已有 summary cache。
4. 搜索结果与推荐流只展示短概要，不触发 transcript 抓取。

### 原则
- 列表页不抓 transcript。
- 列表页不做翻译。
- 列表页不做高光。

这一步是最低成本的“是否值得点进去”筛选器。

---

## 4.2 详情页 transcript 流

输入：videoId  
输出：句子级 transcript 及可用语言轨

### 字幕获取优先级
1. YouTube 原生人工字幕（优先）
2. YouTube 自动字幕
3. 外部带时间戳的 ASR（仅在完全无字幕时，作为后续扩展）

### 关键决定
- **不将 MarkItDown 作为主 transcript fallback**。
- 原因：后续 LongCut 能力依赖稳定的句子时间轴；MarkItDown 更适合作为文档/文本抽取，不适合作为时间轴分析底座。

### 标准化步骤
1. 拉取 caption track 列表。
2. 选择 source language：
   - 优先 `en`
   - 否则选择最稳定的主字幕轨
3. 尝试抓取中文轨：
   - `zh-CN` / `zh-Hans` / `zh-HK` / `zh-TW`
4. 将原始 caption segments 统一为内部 segment 结构：
   - `text`
   - `startMs`
   - `durationMs`
   - `lang`
   - `trackKind` (`manual` / `auto`)
5. 执行 sentence merge：
   - 以时间、标点、段长为约束合并
   - 输出句子级 segment
6. 若有双语轨，按时间范围进行句子级对齐。

---

## 4.3 双语与翻译流

### 场景 A：原生双语都存在
- 存两套 transcript：`source` 与 `zh`
- 前端切语言时直接切换，不走 LLM
- 可额外维护对齐关系，便于双栏或句对句切换

### 场景 B：只有英文
- 首屏仅展示英文
- 用户切到中文时：
  1. 只翻译当前可见段落
  2. 后台预取后续一小段窗口
  3. 结果持久化缓存

### 场景 C：只有中文
- 分析链路直接基于中文 transcript
- 若需要英文，可按需反向翻译，但默认不做

### 翻译原则
- 翻译不参与摘要/高光主分析输入
- 翻译只用于 UI 展示层
- 同一视频、同一 transcriptVersion、同一 targetLang 的翻译必须复用缓存

---

## 4.4 高光流

输入：句子级 source transcript  
输出：高光列表（title, startMs, endMs, quote, confidence）

### 生成策略
1. 按时间窗切块（推荐 4–5 分钟一块，重叠 30–45 秒）
2. 每块生成极少量候选（例如 1–2 个）
3. 做一次 reduce，去掉重叠与弱候选
4. 返回 3–5 个最终 highlights

### 关键原则
- 只对 **source transcript** 做高光分析
- 不对双语合并文本做分析
- 中文 UI 只翻译高光标题和必要 quote
- 如果已有中文原生字幕，则优先直接显示中文 quote

### 何时触发
- 用户点“生成高光”
- 或用户进入“高光”tab 时懒加载
- 绝不在所有点击详情页时强制生成

---

## 五、建议的数据模型

建议新增 Mongo collections（或等价持久化层）：

### 1. `youtube_videos`
基础视频信息与分析状态。

```ts
{
  _id: string,              // youtube:{videoId}
  videoId: string,
  url: string,
  title?: string,
  channelTitle?: string,
  publishedAt?: string,
  durationSec?: number,
  thumbnailUrl?: string,
  summary?: {
    text: string,
    provider: 'summarize-cli',
    promptVersion: string,
    createdAt: string
  },
  transcriptStatus: 'missing' | 'processing' | 'ready' | 'failed',
  availableCaptionTracks?: Array<{
    lang: string,
    kind: 'manual' | 'auto',
    source: 'youtube'
  }>,
  sourceLang?: string,
  nativeTargetLangs?: string[],
  transcriptVersion?: string,
  createdAt: string,
  updatedAt: string
}
```

### 2. `youtube_transcripts`
按视频和语言存 sentence-level transcript。

```ts
{
  _id: string,              // youtube:{videoId}:{lang}:{version}
  videoId: string,
  lang: string,
  version: string,
  source: 'youtube-manual' | 'youtube-auto' | 'asr',
  segments: Array<{
    index: number,
    text: string,
    startMs: number,
    durationMs: number,
    endMs: number
  }>,
  segmentCount: number,
  createdAt: string,
  updatedAt: string
}
```

### 3. `youtube_transcript_alignments`
双语对齐关系。

```ts
{
  _id: string,
  videoId: string,
  sourceLang: string,
  targetLang: string,
  transcriptVersion: string,
  pairs: Array<{
    sourceIndex: number,
    targetIndex: number | null,
    overlapScore: number
  }>,
  createdAt: string
}
```

### 4. `youtube_translations`
机器翻译缓存。

```ts
{
  _id: string,
  videoId: string,
  sourceLang: string,
  targetLang: string,
  transcriptVersion: string,
  provider: string,
  segments: Array<{
    index: number,
    text: string
  }>,
  createdAt: string,
  updatedAt: string
}
```

### 5. `youtube_highlights`
高光缓存。

```ts
{
  _id: string,
  videoId: string,
  sourceLang: string,
  transcriptVersion: string,
  promptVersion: string,
  model: string,
  items: Array<{
    id: string,
    title: string,
    quote: string,
    startMs: number,
    endMs: number,
    confidence?: number
  }>,
  createdAt: string,
  updatedAt: string
}
```

---

## 六、API 设计（V1）

建议新增以下 API routes：

### `POST /api/youtube/ingest`
用途：抓取 metadata、caption track、必要 transcript，并初始化缓存。

**请求**
```json
{ "url": "https://www.youtube.com/watch?v=..." }
```

**返回**
```json
{
  "videoId": "...",
  "summary": "...",
  "sourceLang": "en",
  "availableCaptionTracks": [
    { "lang": "en", "kind": "manual" },
    { "lang": "zh-CN", "kind": "manual" }
  ],
  "transcriptReady": true,
  "transcriptVersion": "v1-..."
}
```

### `GET /api/youtube/transcript?videoId=...&lang=en`
用途：读取指定语言 transcript。

### `GET /api/youtube/transcript/status?videoId=...`
用途：查看是否已完成 transcript 抓取与可用语言。

### `POST /api/youtube/translate`
用途：对 transcript 的缺失语言做按需翻译。

**请求**
```json
{
  "videoId": "...",
  "sourceLang": "en",
  "targetLang": "zh-CN",
  "segmentIndexes": [0,1,2,3,4]
}
```

### `POST /api/youtube/highlights`
用途：懒加载生成或读取高光。

**请求**
```json
{
  "videoId": "...",
  "sourceLang": "en"
}
```

### `GET /api/youtube/summary?videoId=...`
用途：读取已有概要，优先复用列表页缓存。

---

## 七、模块设计（代码层）

建议按当前项目结构拆成以下服务：

### `src/youtube/ingest.ts`
负责：
- URL → videoId
- metadata 拉取
- caption track 枚举
- 原始字幕抓取
- transcriptVersion 计算

### `src/youtube/transcript-normalizer.ts`
负责：
- 原始 caption segment → sentence-level segments
- 时间戳标准化
- 句子边界规则

### `src/youtube/transcript-align.ts`
负责：
- source/target transcript 时间对齐
- 构建双语映射关系

### `src/youtube/summary-service.ts`
负责：
- 复用现有 `summarize` CLI
- 结果缓存
- 列表页与详情页统一读取接口

### `src/youtube/translation-service.ts`
负责：
- 按 segmentIndexes 翻译
- 结果回填到缓存
- 避免重复翻译

### `src/youtube/highlight-service.ts`
负责：
- transcript chunking
- prompt 组装
- 候选/聚合/reduce
- 高光缓存

### `src/youtube/store.ts`
负责：
- 与 Mongo 读写交互
- 视频、transcript、translation、highlight 持久化

---

## 八、前端交互设计（V1）

### 列表页
显示：
- 标题
- 短概要
- 发布时间/频道等元信息
- “打开分析”按钮

### 详情页首屏
先显示：
- 视频播放器/嵌入
- 概要
- 原文 transcript
- 可用语言切换按钮

### 用户触发行为
- 切到中文：如果无原生中文，则仅翻译可见窗口
- 打开高光：开始生成 highlights
- 进入问答：后续版本按 transcript 做 retrieval

### 建议 UI 状态
- `transcriptStatus`: idle / loading / ready / failed
- `translationStatus`: idle / loading / partial / ready / failed
- `highlightsStatus`: idle / loading / ready / failed

---

## 九、缓存与 token 节流策略

## 9.1 强缓存键

### 概要缓存键
```text
youtube-summary:{videoId}:{summaryVersion}
```

### transcript 缓存键
```text
youtube-transcript:{videoId}:{lang}:{transcriptVersion}
```

### 翻译缓存键
```text
youtube-translation:{videoId}:{sourceLang}:{targetLang}:{transcriptVersion}:{translationVersion}
```

### 高光缓存键
```text
youtube-highlights:{videoId}:{sourceLang}:{transcriptVersion}:{highlightPromptVersion}:{model}
```

## 9.2 降本规则
1. 同一视频只要 transcriptVersion 没变，就绝不重复分析。
2. 翻译按 segment 索引增量写入，不整条重跑。
3. 高光只在用户进入高光区域时触发。
4. 摘要与高光使用不同缓存，不互相失效。
5. 分析统一基于 source transcript，避免双语重复 token 输入。

---

## 十、为何不把 MarkItDown 作为主方案

`microsoft/markitdown` 适合做：
- 文本抽取
- Markdown 标准化
- 文档/网页/音频内容转文本

但本方案核心需要的是：
- 句子级时间轴
- 双语句对齐
- 高光时间范围
- 后续 clip 定位

这些能力依赖高质量的 **timestamped transcript**。因此：
- MarkItDown 可作为未来辅助工具
- 但不应成为 YouTube LongCut 流水线的主底座

---

## 十一、V1 成功标准

### 功能成功标准
1. 搜索页可以为 YouTube 结果稳定展示短概要。
2. 详情页可以为有字幕视频展示句子级 transcript。
3. 若存在原生中文轨，用户可零 token 成本切换中英。
4. 若不存在中文轨，用户切中文时能按需增量翻译。
5. 用户打开高光区域时能生成并缓存 3–5 个高光片段。

### 成本成功标准
1. 未点击详情页的视频，除了短概要，不产生额外 LLM 成本。
2. 已点击详情页但未触发翻译/高光时，不产生额外 LLM 成本。
3. 同一视频再次访问时，大部分 transcript / translation / highlights 直接命中缓存。

---

## 十二、推荐实施顺序

### Phase 1
- YouTube ingest
- transcript normalize
- summary 复用
- transcript API
- 详情页 transcript 展示

### Phase 2
- 双语原生字幕切换
- 按需翻译
- 翻译缓存

### Phase 3
- 高光提取与缓存
- 高光时间跳转

### Phase 4
- 问答 / quotes / 导出

---

## 最终结论

V1 的正确主线不是在 `summarize`、`LongCut`、`MarkItDown` 三者之间二选一，而是：

- **用 `summarize` 做列表页和详情页概要**
- **用 YouTube transcript + 句子化 + 持久化缓存 做 LongCut 式底座**
- **用按需翻译和按需高光生成控制 token 成本**

这条路线与现有 SkillHarbor 结构兼容性最好，且最符合“先概要、后分析、能省 token 就省 token”的目标。
