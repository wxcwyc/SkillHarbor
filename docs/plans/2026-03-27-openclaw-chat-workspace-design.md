# OpenClaw-Style Chat Workspace Design

**Date:** 2026-03-27

**Goal:** 将 `/chat` 从当前的内容页式 `SignalDeck` 页面，重构为更接近 OpenClaw 的独立沉浸式聊天工作区，同时保持 SkillHarbor 已有 runtime、streaming、artifact 和调试能力。

## Why

当前 `/chat` 的主要问题不是功能缺失，而是页面骨架和信息架构不对：

- 页面仍然挂在内容页壳里，更像“产品功能页”而不是“工作中的会话线程”
- `执行计划 / 运行时 / 内部路由诊断` 直接混进主聊天流，破坏阅读节奏
- artifact、recommendation、report、list 等结果没有形成统一的消息内卡片体系
- runtime 细节默认暴露，导致聊天线程看起来像调试台

用户目标不是做一个更华丽的 dashboard，而是做一个更像 OpenClaw 的聊天工作区：

- 主线程干净
- runtime 默认隐藏
- 结果内容更像消息内卡片
- 页面整体更像一个真实可用的 assistant workspace

## Product Direction

采用 `独立工作区 + 隐式 runtime` 的方向。

### 核心体验原则

1. `/chat` 不再复用 `SignalDeck` 内容页壳
2. 主界面只服务于“连续对话和结果消费”
3. runtime 状态保留，但默认只显示轻量入口
4. 详细调试信息移入隐藏 inspector，不进入主消息正文
5. assistant 结果优先按消息卡片表达，而不是按后台字段表达

### 参考 OpenClaw 的具体点

- 单栏主线程，受控最大宽度
- 用户/assistant 消息明显分层，但整体克制
- streaming、pending、tool 状态以轻量线程内反馈呈现
- 系统信息默认折叠，不压过消息正文
- 底部 composer 固定为工作台核心交互区

## Target Layout

### 1. Workspace Shell

`/chat` 页面改为独立工作区结构：

- `chat-workspace`
- `chat-workspace-header`
- `chat-thread`
- `chat-composer-dock`
- `chat-inspector-sheet`

不再使用 `SignalDeck` 的 masthead 和双栏 panel 布局。

### 2. Header

头部收窄，只保留：

- 会话标题，如 `Chat Copilot`
- 当前状态摘要，如模型已连接/未连接
- 可选的次级入口，如运行面板开关

头部不再承载产品说明长文案。

### 3. Thread

主线程为单栏滚动区：

- assistant 消息左对齐
- user 消息右对齐
- 气泡宽度受控，避免整行拉满
- streaming 状态采用轻量的“生成中”形态
- artifact 直接嵌在 assistant 消息下方

### 4. Composer Dock

底部输入区固定吸附：

- 大输入框
- 发送按钮
- 少量辅助说明

视觉上更像工作区的输入 dock，而不是普通表单。

### 5. Inspector

runtime / debug / routing 细节默认隐藏：

- 消息右上角保留轻量状态入口
- 点开后显示该消息对应的 run 信息
- 内容包括 run status、阶段、事件、routing、JSON 链接

这样保留工程可观测性，但不污染主线程。

## Content Architecture

### Main Thread Keeps Only User-Facing Content

主线程默认只展示：

- assistant reply
- artifact card
- recommendation card
- 轻量状态 chip

主线程不再默认展示：

- 执行计划长列表
- 事件流水
- 内部路由诊断全文
- run 元数据大块说明

### Result Cards

统一消息内结果表达：

- `report` -> 文档卡片
- `list` -> 候选列表卡片
- recommendation -> 候选方向卡片
- confirm/proposal -> 行动确认卡片

这样 recommendation/list/report 都会更像 assistant 的产物，而不是 API 返回 dump。

## Visual Direction

视觉方向命名为：`Quiet Operator Workspace`

### 一句话概括

一个克制、可持续使用、带少量技术氛围的助手工作台，而不是营销页，也不是后台控制台。

### One Memorable Move

主线程像一条安静的对话河道，所有系统复杂度都退到消息边缘和隐藏 inspector。

### System

- 背景：浅雾灰底 + 非平面的柔和氛围层
- assistant 气泡：浅色磨砂卡面
- user 气泡：更深的青蓝/石墨色强调
- 卡片：与消息气泡统一表面语言
- 字体层次：正文清晰稳重，标题克制，不走营销味

## Behavior Changes

### Runtime Visibility

- 默认隐藏 runtime 详情
- 主线程只保留状态 chip，如 `思考中 / 调用工具 / 已完成`
- 展开后再看 lifecycle、events、routing 细节

### Message Hydration

保持现有 async run + SSE 机制不变，只改呈现方式：

- assistant delta 仍实时更新消息文本
- tool 事件驱动状态 chip 变化
- 完成后 hydrate artifact 和 inspector 数据

### Context Features Stay

以下能力保持，不在这次 UI 改版中改变逻辑：

- recommendation continuation
- list item continuation
- opened page summary continuation
- runtime runId / SSE / polling fallback
- routing debug 数据结构

## Scope

### In Scope

- `/chat` 页面整体重构为独立工作区
- 主线程消息重新排版
- runtime 默认隐藏
- assistant 结果卡片样式重做
- composer 视觉和布局升级
- inspector 入口与展示重构

### Out of Scope

- 新的执行器能力
- recommendation planner 逻辑升级
- runtime 协议变更
- 历史会话管理系统
- 多会话切换器

## Testing Strategy

重点验证：

- 现有 chat 发送、streaming、completion 交互不回归
- runtime 状态仍可见，但默认不在主线程展开
- artifact 仍然正确渲染
- fallback polling 和 SSE 仍然工作
- 窄屏下 composer 与线程布局正常

## Risks

1. 只改样式但不改 DOM 结构，最后仍然像 dashboard
2. 过度隐藏调试信息，削弱当前 runtime 可观测性
3. artifact/recommendation 卡片拆分不统一，导致 UI 再次碎片化

## Recommendation

先做一次彻底但范围受控的页面骨架重构：

- 去掉 `SignalDeck`
- 建立独立 workspace shell
- 重排消息与卡片
- 折叠 runtime/debug

这会比继续在现有页面上小修小补更快逼近 OpenClaw 风格，也更符合后续 embedded runtime 的演进方向。
