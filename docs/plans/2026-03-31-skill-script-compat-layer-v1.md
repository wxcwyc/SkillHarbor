# Skill Script Compatibility Layer (V1)

## Why

为复用 OpenClaw / Codex 风格技能，`SkillHarbor` 需要支持“不改宿主代码即可执行 skill 目录内脚本”的通路，而不是要求每个 skill 都改成固定 `handler.js`。

## V1 Execution Protocol

宿主自动执行 `script` 模式 skill 时，统一协议为：

1. 入口文件类型只认：
   - `*.js` / `*.mjs` -> `node`
   - `*.py` -> `python3`
   - `*.sh` -> `bash`
2. 宿主向脚本 `stdin` 发送 JSON：

```json
{
  "message": "用户原始请求",
  "context": {},
  "skill": {
    "id": "hot-videos",
    "name": "hot-videos"
  },
  "workspace": {
    "cwd": "/abs/path"
  }
}
```

3. 脚本向 `stdout` 返回 JSON（最小字段）：

```json
{
  "reply": "给用户的文本",
  "artifact": {
    "kind": "list"
  },
  "nextContext": {}
}
```

4. 失败判定：
   - 非零退出码 -> 失败
   - 任意 `stderr` 输出 -> 失败
   - 非法 JSON / 缺少 `reply` -> 失败

5. 宿主统一补齐：
   - `mode`, `action`, `riskLevel`, `skill`, `runtime`, `debug`

## Entry Discovery Strategy

`SKILL.md` 未显式 `entry` 时，loader 自动推断脚本入口：

1. 优先识别正文中的 `entry/入口/执行入口: scripts/...`
2. 其次查找默认入口：
   - `scripts/run.js`
   - `scripts/run.mjs`
   - `scripts/run.py`
   - `scripts/run.sh`
3. 最后扫描 `SKILL.md` 中 `scripts/*.js|mjs|py|sh` 引用：
   - 仅当候选唯一，或频次最高且明显高于第二名时才采用
   - 歧义时回退为 `prompt` 模式

## Compatibility

- 保留原有 `handler` 模式（显式 frontmatter `entry`），避免已迁移能力回归。
- 新增 `script` 模式用于通用 skill 脚本执行。
- `orchestrator` 统一把非 `prompt` 的 skill 委托给 `skill-executor`。
