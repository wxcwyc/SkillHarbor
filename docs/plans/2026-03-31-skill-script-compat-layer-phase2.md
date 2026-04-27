# Skill Script Compatibility Layer (Phase 2)

## Scope Completed

本阶段在 V1（脚本入口识别 + stdin/stdout JSON 执行）基础上，新增：

1. `SKILL.md` 命令模板提取（shell code block）
2. 参数槽位识别与自动填充（`{{question}}`、`[URL]` 等）
3. 命令执行计划选择（按用户消息意图选模板）
4. 多步链路（最多 3 步串行）
5. 文件产物适配（脚本无 stdout 时，从候选文件构造 artifact）

## Command Template Rules

仅从以下代码块提取模板：

- ```bash
- ```sh
- ```shell
- ```zsh

每行命令需满足：

- 包含 `scripts/...` 路径（`.js/.mjs/.py/.sh`）
- 不含高风险/复杂 shell 运算符（`| & ; < > \` $()`）

## Supported Slots

- `message`
- `question`
- `query`
- `url`
- `notebook_url`
- `notebook_id`
- `file_path`
- `cwd`
- `previous_output`

## Execution Preference

`script` 模式 skill 执行优先级：

1. 若存在可匹配命令模板 -> 按模板执行
2. 否则回退到 V1 stdin/stdout JSON 入口执行

## Output Adaption

- 若最终 stdout 为合法 JSON 且包含 `reply`，映射到标准结果。
- 若 stdout 非 JSON，作为文本 `reply`。
- 若 stdout 为空但命令写出了可读文件（`.md/.txt/.json`），构造 `report` artifact。

## Current Boundaries

仍未覆盖：

- 需要人工登录/验证码的全自动化流程
- 复杂管道、重定向、子 shell 链路（被模板安全规则过滤）
- 需要模型自由规划长链路的 skill（仍建议 prompt 模式）
