# YouTube AI Connection Visibility Design

## Goal

在 `/admin/model` 现有 OpenAI 模型连接页内，补充 YouTube 相关 AI 能力的可见状态和最小测试入口，让用户能直接看出：

- 当前 YouTube 的摘要、翻译、高光会不会用到大模型
- 当前可用后端是 `vLLM`、`Ollama` 还是项目内保存的 `OpenAI` 连接
- OpenAI 连接是否能被 YouTube 这条链直接复用

不新增第二套配置系统，不把 Codex 本机登录态误当成项目模型连接。

## Scope

只改三层：

1. `/admin/model` 页面 UI
2. 一个新的 YouTube AI 状态/测试接口
3. 相关前后端测试

不改 YouTube 播放页面本身，不改摘要/翻译/高光核心业务逻辑。

## Architecture

YouTube 现有推理 runtime 已经有固定顺序：`vLLM -> Ollama -> OpenAI provider -> null`。这次不重写 runtime，只把它暴露成一个管理页可消费的状态模型。

新增一个服务端状态构建函数，统一判断：

- `vLLM` 是否已配置且健康
- `Ollama` 是否已配置且健康
- 是否存在可用的项目模型连接（`Codex OAuth` 或显式保存的 `API Key`）
- 当前 YouTube 三类能力是否理论可用
- 当前优先后端是什么

再提供一个最小测试接口，直接调用 provider 层做一个小型 JSON 请求，验证 OpenAI provider 是否真的可用；同时对 `vLLM` / `Ollama` 做健康检查回显。

## UX

在 `/admin/model` 新增一个 “YouTube AI 能力” 面板，展示：

- 当前推理顺序
- 各后端状态
- 当前优先后端
- 三项能力状态：摘要 / 中文字幕翻译 / 高光
- 说明文案：
  - 原生中文字幕不需要大模型
  - 中文翻译、摘要、高光需要 AI 后端
  - 项目内保存的 `Codex OAuth` / `API Key` 会被 YouTube 功能复用

再加一个 “测试 YouTube AI 能力” 按钮：

- 成功时显示各后端可用性和 provider 最小测试结果
- 失败时显示明确错误，不要求用户去猜是 OAuth、API Key、vLLM 还是 Ollama

## Error Handling

- 没有任何 AI 后端时：页面明确显示 “当前 YouTube 仅能使用原始字幕，不支持摘要/翻译/高光”
- 只有 OpenAI 连接时：显示 `OpenAI` 可用，`vLLM/Ollama` 未配置
- 有连接但 provider 返回认证失败时：测试结果显示真实错误
- 不把本机 `codex-session` 当作有效项目连接

## Testing

- 新增服务端状态构建与测试接口测试
- 扩展 `/admin/model` 页面组件测试，覆盖：
  - 无连接状态
  - 有 OpenAI 连接时的 YouTube AI 状态展示
  - 点击测试按钮后的成功/失败反馈
