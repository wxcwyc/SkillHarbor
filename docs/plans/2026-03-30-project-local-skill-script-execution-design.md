# Project-Local Skill Script Execution Design

**Goal:** 让 `skills/**` 下的项目内 skill 不仅能被 `/chat` 发现和匹配，还能通过 skill 目录内的受控 handler 执行已有内建能力。

**Scope:** 第一版只覆盖把现有内建 skill handler 迁成“目录内执行入口”这条通路，不开放任意本地脚本类型，不开放 shell 执行，不改变现有 chat runtime/UI 的结果结构。

## Problem

当前 skill 系统已经具备以下能力：

- 扫描 `skills/**/SKILL.md`
- 解析 frontmatter 元数据
- 基于 trigger 和描述做 skill 匹配
- 将纯说明型 skill 注入 LLM prompt

但当前 skill 还不能作为真正的执行单元。即使 `/chat` 命中了某个 skill，实际执行逻辑仍主要依赖运行时代码中的内建 handler。这带来两个问题：

- 新增一个可执行 skill 时，仍然要修改主程序代码
- skill 的说明、资源、执行逻辑不能封装在同一个目录里

## Non-Goals

第一版明确不做以下事情：

- 不执行任意 shell 命令
- 不支持任意解释器或任意脚本类型
- 不把整个 orchestrator 依赖直接暴露给 skill
- 不做多进程隔离、stdio 协议或插件 marketplace
- 不修改现有 SSE、runtime event、chat result 的传输协议

## Recommended Approach

第一版采用“进程内动态加载 skill 目录下 ESM handler”的方案。

每个 skill 继续以 `SKILL.md` 作为主入口，并允许在 frontmatter 中声明一个可选字段：

```md
---
name: Write Report
description: Generate a report artifact from a user request
layer: business
triggers:
  - report
entry: handler.js
---
```

当 `entry` 存在时，表示该 skill 为执行型 skill。运行时会在 skill 目录内解析这个文件，并通过动态 `import()` 加载模块。模块必须导出 `run()` 函数。该函数接收一个受控上下文对象，并返回标准化结果，最终仍然映射到现有 `ChatTurnResult`。

没有 `entry` 的 skill 继续视为说明型 skill，沿用现有 `generateSkillReply()` 路径。

## Why This Approach

相比子进程执行，这个方案更适合第一版：

- 实现面最小，能快速验证架构
- 最适合把现有内建 skill 迁移为“目录内逻辑”
- 无需引入额外运行时或跨进程通信协议

相比只做一层新的映射表，这个方案是真正的“project-local skill script execution”，不是把硬编码换个地方存放。

## Skill Model Changes

`ProjectSkill` 需要新增以下概念：

- `entry?: string`
  - 来自 frontmatter
  - 表示 skill 目录内的相对执行入口
- `entryPath?: string`
  - 解析后的绝对路径
  - 仅当 `entry` 合法时存在
- `executionMode`
  - `prompt` 或 `handler`
  - 由是否存在 `entry` 推导

`LoadedProjectSkill` 继续包含完整 `instructions`，以便说明型 skill 仍能进入 LLM prompt。

## Runtime Flow

执行链路如下：

1. loader 扫描 `skills/**/SKILL.md`
2. 解析 frontmatter，并读取 `entry`
3. 若声明了 `entry`，将其解析为 skill 目录内的绝对路径
4. registry 和 router 像现在一样暴露 skill 摘要和匹配能力
5. orchestrator 命中 skill 后：
   - 若 skill 为 `prompt` 模式，继续走 `generateSkillReply()`
   - 若 skill 为 `handler` 模式，交给新的 `skill-executor`
6. `skill-executor` 动态加载 handler 模块并调用 `run()`
7. executor 对返回值做校验、补齐 skill 元信息和错误包装
8. 上层继续返回现有 `ChatTurnResult`

## Handler Contract

第一版约定每个执行型 skill handler 必须导出：

```ts
export async function run(input: SkillExecutionInput): Promise<SkillExecutionResult>
```

建议的输入结构：

```ts
type SkillExecutionInput = {
  message: string;
  context?: ChatTurnContext;
  skill: {
    id: string;
    name: string;
    layer: ProjectSkillLayer;
  };
  helpers: {
    writeReport: ChatDeps["writeReport"];
    collectHotVideos: ChatDeps["collectHotVideos"];
    reply: ChatDeps["reply"];
  };
};
```

建议的输出结构：

```ts
type SkillExecutionResult = Omit<ChatTurnResult, "skill">;
```

`skill` 字段由 executor 统一补齐，避免每个 handler 重复写元信息。

## Safety Model

由于这是进程内执行，第一版必须收紧边界：

- `entry` 必须是 skill 目录内的相对路径
- 禁止路径逃逸，如 `../`
- 只允许加载项目工作区内、该 skill 自己目录下的文件
- 只接受明确导出的 `run()` 函数
- 为 handler 执行增加超时
- 所有异常统一包装为用户可读错误

第一版不尝试阻止 handler 进行任意 import，因此只把该能力用于项目自带、受版本控制的内建 skill 迁移。

## Orchestrator Integration

`src/chat/orchestrator.ts` 只保留 skill 选路与公共依赖装配，不再持有每个已迁移 skill 的具体业务逻辑分支。

迁移策略：

- 先迁 `write-report`
- 再迁 `hot-videos`
- 迁移后，这两个 skill 从“内建分支”改为“命中 skill 后通过 handler 执行”

未迁移的能力仍保留原路径，避免一次性改动面过大。

## Error Handling

以下情况由 executor 统一处理：

- `entry` 缺失或路径非法
- 入口文件不存在
- handler 未导出 `run`
- handler 超时
- handler 抛错
- handler 返回结构缺少关键字段

对用户返回的错误应简洁可读，例如：

- “这个 skill 配置不完整，缺少可执行入口。”
- “这个 skill 的执行模块加载失败。”
- “这个 skill 执行超时，请稍后重试。”

## Testing Strategy

采用 TDD，测试分三层：

### 1. Loader Tests

验证：

- 解析 `entry`
- 解析后的 `entryPath` 位于 skill 目录内
- 非法 `entry` 被拒绝或标记为无效

### 2. Executor Tests

新增 `skill-executor` 单测，验证：

- 可以加载合法 handler
- 调用 `run()` 并返回结果
- 缺少 `run()` 时返回配置错误
- 抛错时被正确包装
- 超时时返回超时错误

### 3. Orchestrator Tests

验证：

- 命中执行型 skill 时走 executor
- 未声明 `entry` 的 skill 仍走 LLM skill reply
- 迁移后的 `write-report` 和 `hot-videos` 可以通过 skill handler 产生预期结果

## Migration Plan

第一版迁移顺序：

1. 扩展类型、loader、registry
2. 新增 executor
3. 为 `write-report` 和 `hot-videos` 增加 handler 文件
4. 修改 orchestrator，使其优先执行 handler 型 skill
5. 保留其余未迁移能力的原逻辑

## Open Questions Resolved

- 是否支持任意脚本类型：否，第一版不支持
- 是否做子进程隔离：否，第一版不做
- 是否以最小改动先打通执行通路：是

## Success Criteria

完成后应满足：

- skill 可以声明目录内执行入口
- `/chat` 命中该 skill 后可直接调用其 handler
- 现有 `write-report` / `hot-videos` 至少一个完成迁移
- 未声明 `entry` 的 skill 继续正常工作
- 所有新增测试通过，现有 chat surface 不回归
