# Skill Script Checkpoint Confirmation (Phase 3)

## Goal

为多步脚本 skill 增加“半自动执行”能力：先展示执行计划，用户确认后逐步执行每个 checkpoint。

## Implemented Behavior

1. 当命令模板解析出多步链路（当前最多 3 步）时：
   - 不直接执行
   - 返回 `requiresConfirmation: true`
   - 在 `nextContext.pendingAction` 写入 `skill_execution_plan`

2. 用户确认后（`confirm: true`）：
   - 仅执行当前 step
   - 若仍有后续 step，继续返回 `requiresConfirmation: true` 并更新 `nextStep`
   - 最后一步执行完成后，返回正常 skill 结果

3. 若用户未确认：
   - 保持 pending 状态并提示“回复确认后继续”
4. 用户输入容错：
   - 直接输入“确认/继续/下一步”等也会视为确认推进（无需前端显式 `confirm=true`）
   - 输入“取消/停止/cancel”等会中断并清理 pending 计划

## Context Payload

`pendingAction.kind = "skill_execution_plan"` 结构：

```json
{
  "kind": "skill_execution_plan",
  "skillId": "scripted-skill",
  "originalMessage": "用户原始请求",
  "templateRaws": ["python3 scripts/step1.py", "python3 scripts/step2.py"],
  "nextStep": 0,
  "totalSteps": 2
}
```

## Safety

- 仍沿用模板安全规则（过滤复杂 shell 运算符）
- 每一步都受统一超时/退出码/stderr 失败处理
- 计划上下文失效时，返回可读错误并要求重新发起
