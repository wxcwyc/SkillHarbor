# 单视频分析与画像增强实施计划

> 本计划是 `2026-07-15-videoops-content-to-campaign-*` 中分析与画像阶段的增量实施，不替代原有全链路计划。

## Task 1：以测试固化分析输出契约

**Files**
- Modify: `test/video/local-event-understanding.test.ts`
- Modify: `test/video/global-understanding.test.ts`
- Modify: `test/video/semantic-understanding.test.ts`

**Steps**
1. 增加局部事件中文输出、标签、用途和评分的失败测试。
2. 增加全局理解输入包含片段价值数据、提示词要求中文的失败测试。
3. 增加语义理解提示词要求中文的失败测试。
4. 运行上述测试，确认失败原因与新增契约一致。

## Task 2：增强分析数据

**Files**
- Modify: `src/video/analysis-types.ts`
- Modify: `src/video/analysis/local-event-understanding.ts`
- Modify: `src/video/analysis/global-understanding.ts`
- Modify: `src/video/analysis/semantic-understanding.ts`
- Modify as needed: `src/video/analysis-store.ts`

**Steps**
1. 增加片段标签、用途说明和六维用途评分类型。
2. 扩展局部事件结构化输出校验，限制长度并将分数约束到 `0..1`。
3. 所有用户可见自然语言提示明确要求简体中文。
4. 全局理解输入携带新增片段价值数据。
5. 保持证据 ID、时间边界和候选事件归属不可由 LLM 改写。

## Task 3：以测试固化画像合并与价值筛选

**Files**
- Modify: `test/video/video-portrait-service.test.ts`
- Modify: `test/video/video-portrait-store.test.ts`

**Steps**
1. 增加重叠且连续的语义片段合并测试。
2. 增加画像聚合返回中文标签、用途与多维评分测试。
3. 增加低价值移动片段不进入切片机会测试。
4. 增加旧画像缺失新增字段仍可读取测试。

## Task 4：实现画像增强

**Files**
- Modify: `src/video/portrait/types.ts`
- Modify: `src/video/portrait/schema.ts`
- Modify: `src/video/portrait/store.ts`
- Modify: `src/video/portrait/service.ts`

**Steps**
1. 增加时间单元标签、多维评分、最佳用途、不适用场景和剪辑建议。
2. 在画像服务中合并重复/连续时间单元并保留证据并集。
3. 扩展画像 LLM 聚合契约，限制其只能丰富语义，不能改写事实边界。
4. 增加确定性保守评分和切片机会阈值。
5. 为持久化旧数据补齐兼容默认值并加强 schema 校验。

## Task 5：更新画像 UI

**Files**
- Modify: `src/ui/clip/video-portrait-panel.tsx`
- Modify: `test/ui/video-portrait-panel.test.tsx`

**Steps**
1. 用中文显示内部角色与评分维度。
2. 每个时间单元展示价值分、标签、最佳用途、不适用场景和剪辑建议。
3. 保持点击时间单元定位预览的现有交互。
4. 控制信息密度，不展示原始诊断字段堆栈。

## Task 6：验证与审查

**Steps**
1. 运行新增和相关回归测试。
2. 运行全部视频测试。
3. 运行 TypeScript 类型检查和 Next.js 生产构建。
4. 执行代码审查，重点检查证据越权、旧数据兼容、重复片段和下游切片回归。
5. 只提交本计划相关文件，不包含 `AGENTS.md` 和 `123.png`。
