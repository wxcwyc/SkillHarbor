# YouTube Analysis Workspace Design

**状态：** 已确认方向，待实施

## 目标

把 SkillHarbor 当前“点击 YouTube 条目后直接外链”的体验，升级为站内的 YouTube 分析工作页：用户点击视频卡片后进入 `/youtube/[videoId]`，在页面内直接播放 YouTube iframe，并获得 transcript、摘要、语言切换、高光与时间戳联动体验。整体交互参考 `~/projects/longcut` 的观看分析流，但只集成当前第一版真正需要的能力。

## 范围

### 第一版包含
- 首页、搜索页、条目详情中的 YouTube 卡片统一跳转到站内 `/youtube/[videoId]`
- 站内 YouTube iframe player
- 自动 transcript ingest
- 自动摘要生成
- transcript viewer
- language switch
- highlights panel
- transcript / highlight 时间戳跳播
- 播放时间联动当前句高亮
- 模型增强路径：vLLM、Ollama、OpenAI auth
- 无模型时的本地 transcript 抽取式摘要与 metadata fallback

### 第一版不包含
- AI chat
- notes
- export
- takeaways / quotes / 问答工作区
- 非 YouTube 视频源
- llama.cpp

## 路由与入口

### 统一视频详情路由
- `/youtube/[videoId]`

### 需要改造的入口
- `src/ui/home/home-view.tsx`
- `src/ui/search/search-view.tsx`
- `src/ui/item-detail/item-detail-view.tsx`

规则：
- `youtube` 结果不再直接打开 `item.url`
- 统一提取 `videoId` 并跳转到 `/youtube/[videoId]`
- 原始 YouTube 链接保留在站内页的“打开原视频”按钮中

## 页面结构

### 顶部区域
- 视频标题
- transcript 状态
- 返回搜索 / 返回来源页
- 打开原视频

### 主工作区
- 左侧：YouTube iframe player
- 右侧：摘要 + highlights panel

### 下部区域
- transcript viewer
- language switch
- 当前句高亮
- 点击 transcript 句子跳播

## 自动行为

用户首次进入 `/youtube/[videoId]` 时：
1. 查询 transcript status
2. 如 transcript 未就绪，则自动触发 ingest
3. transcript ready 后加载 source transcript
4. 自动生成摘要

仍保持手动触发：
- highlights 生成

这样首屏可立即用于“看内容 + 看字幕 + 判断是否继续深入”，同时避免首次进入就承担高光生成成本。

## 摘要策略

### 优先级
1. vLLM
2. Ollama
3. OpenAI auth
4. 本地 transcript 抽取式摘要
5. metadata fallback

### 行为说明
- 有 transcript 时，优先尝试模型增强摘要
- 无模型时，必须退回本地 transcript 摘要，不依赖 summarize CLI
- 无 transcript 时，退回 metadata-aware summary
- 不再把 `summarize CLI` 视为主摘要路径

## 翻译策略

### 语言切换逻辑
- source transcript 永远可看
- 若存在原生中文轨，则直接切换加载
- 若不存在原生中文轨，则按需翻译

### 翻译优先级
1. vLLM
2. Ollama
3. OpenAI auth

### 兜底
若所有增强路径都不可用：
- 保持 source transcript 可浏览
- UI 明确提示当前暂时无法翻译

## 高光策略

### 触发方式
- 用户手动点击“生成高光”

### 生成优先级
1. vLLM
2. Ollama
3. OpenAI auth
4. 规则化 fallback highlights

### 交互要求
- 展示 3–5 个高光片段
- 点击高光后播放器跳转到对应时间区间
- 播放时间进入某个高光区间时，高亮对应条目

## 组件拆分

### 服务端
- `app/youtube/[videoId]/page.tsx`
- `src/youtube/view-model.ts`

### 客户端新增组件
- `src/ui/youtube/youtube-player.tsx`
- `src/ui/youtube/transcript-viewer.tsx`
- `src/ui/youtube/highlights-panel.tsx`
- `src/ui/youtube/video-workspace.tsx`

### 继续复用的数据/服务层
- `src/youtube/ingest.ts`
- `src/youtube/translation-service.ts`
- `src/youtube/highlight-service.ts`
- `src/youtube/store.ts`
- `src/youtube/view-model.ts`

## 统一模型执行层

建议新增统一入口，例如：
- `src/youtube/inference.ts`

职责：
- summary generation
- translation generation
- highlight generation
- provider fallback orchestration

统一固定优先级：
- `vLLM → Ollama → OpenAI auth → local fallback`

不要把 provider 选择逻辑散落到 summary / highlights / translation 各自内部。

## 对 longcut 的借鉴边界

### 借鉴
- workspace 式布局
- YouTube player + transcript + highlights 的联动形态
- 时间戳跳播体验

### 不直接迁移
- Supabase / auth / rate limit / notes / chat / export 等完整产品系统
- 任何不属于第一版观看分析流的功能

## 成功标准

第一版完成后，用户应能：
1. 在首页 / 搜索页 / 条目详情中点击 YouTube 卡片进入站内页
2. 在站内页内直接播放 YouTube iframe
3. 首次进入时自动 ingest transcript
4. 看到真实摘要（优先 transcript/content-based）
5. 点击 transcript 句子跳播
6. 点击 highlights 跳播
7. 播放时当前句自动联动高亮
8. 无 API key 时仍可工作
9. 配置了 vLLM / Ollama / OpenAI auth 时自动增强结果质量
