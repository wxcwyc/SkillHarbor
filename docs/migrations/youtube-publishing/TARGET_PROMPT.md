# 目标项目执行提示词

将下面内容发送给目标项目中的 Codex/OMX，并把 `<TARGET_PROJECT_ROOT>` 替换为目标项目绝对路径。

```text
$ralplan

任务：把 SkillHarbor 当前的 YouTube 发布运营能力一次性移植到本项目，移植后由本项目独立维护，不创建共享 npm 包或微服务。

源项目：/home/dministrator/projects/SkillHarbor
目标项目：<TARGET_PROJECT_ROOT>
移植入口：/home/dministrator/projects/SkillHarbor/docs/migrations/youtube-publishing/README.md
机器清单：/home/dministrator/projects/SkillHarbor/docs/migrations/youtube-publishing/manifest.json
契约：/home/dministrator/projects/SkillHarbor/docs/migrations/youtube-publishing/contracts.md

执行约束：
1. 先读取目标项目 AGENTS.md、package.json、数据库、鉴权、媒体上传/存储、导航和测试配置。
2. 禁止递归扫描整个 SkillHarbor；只能读取 manifest.json 列出的文件及为解决明确编译依赖所需的直接依赖。
3. 先判断目标项目是否只需要直接发布。若没有编辑/渲染流程，禁止移植 optionalEditorIntegration，并删除 SkillHarbor campaign/brief/portrait/output-plan/render 依赖。
4. copy-first 文件优先保持原实现；adapt 文件必须接入目标项目现有数据库、鉴权、租户和媒体存储模式。
5. 不重新设计状态机、重试、租约、幂等、预约发布确认和 analytics 时间窗。
6. 使用测试先行：先复制/改写相关测试并确认失败，再实现最小适配。
7. 不修改目标项目无关功能，不覆盖现有用户改动，不启动或停止用户已有服务器。
8. 计划中明确列出：直接复制文件、需要适配文件、不需要移植文件、数据库迁移、环境变量、worker 运行方式和验收命令。

成功标准以 contracts.md 第 8 节为准。先输出可执行迁移计划和风险，不开始编码，等待批准。
```

计划批准后发送：

```text
$ralph

执行已批准的 YouTube 发布运营移植计划。按 manifest 分组推进，每组完成后运行对应测试；最后运行类型检查、构建、发布专项测试，并在目标项目已有服务上检查桌面与 390px 移动端。不要重新扫描源项目，不要建立共享包。
```

## 同一会话直接执行

如果当前 Agent 同时拥有两个项目的写权限，可以跳过第二次背景说明，直接在第一段提示中补充：

```text
计划批准后继续在当前会话执行，不重新建立源项目上下文。
```

这通常是 Token 最低的做法。
