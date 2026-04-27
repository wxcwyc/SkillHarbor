import type { GithubDetailContext } from "../../discovery/github-detail-context";
import type { ItemDetailOutput } from "../../llm/summarize";
import { dedupeLines, extractInstallSteps } from "./extract-signals";

function firstMeaningfulParagraph(readmeText: string) {
  const paragraphs = readmeText
    .split(/\n\s*\n/)
    .map((chunk) => chunk.replace(/^#+\s*/gm, "").trim())
    .filter((chunk) => chunk && !chunk.startsWith("```"));

  return paragraphs[0] ?? "";
}

function detectStack(context: GithubDetailContext) {
  const files = new Set(context.rootFiles);
  if (files.has("package.json")) return "Node.js/TypeScript";
  if (files.has("pyproject.toml") || files.has("requirements.txt")) return "Python";
  if (files.has("Cargo.toml")) return "Rust";
  if (files.has("go.mod")) return "Go";
  return context.repo.language ?? "通用";
}

function detectTheme(text: string) {
  const lower = text.toLowerCase();
  if (lower.includes("agent")) return "多代理协作";
  if (lower.includes("workflow")) return "工作流自动化";
  if (lower.includes("automation")) return "自动化执行";
  if (lower.includes("template")) return "模板化项目搭建";
  if (lower.includes("api")) return "API 集成";
  if (lower.includes("cli")) return "命令行工具";
  return "特定业务能力";
}

function buildProjectIdeas(title: string, theme: string, stack: string) {
  return dedupeLines([
    `基于 ${title} 做一个面向 ${theme} 的内部工具或工作台。`,
    `把 ${title} 接到现有 ${stack} 工程流程里，减少重复操作和人工编排。`,
    `围绕 ${title} 封装一个更适合团队复用的模板、脚手架或服务层。`
  ]);
}

function buildBestFor(theme: string, stack: string) {
  return dedupeLines([
    `正在评估 ${theme} 方案的工程团队`,
    `希望在 ${stack} 项目里快速验证新工具价值的开发者`,
    "需要先判断开源项目是否值得引入，再决定是否深入改造的技术负责人"
  ]);
}

export function buildGithubFallbackDetail(
  context: GithubDetailContext
): ItemDetailOutput {
  const stack = detectStack(context);
  const readmeLead = firstMeaningfulParagraph(context.readmeText);
  const theme = detectTheme(
    [context.repo.description ?? "", readmeLead, context.rootFiles.join(" ")].join("\n")
  );
  const quickStart = dedupeLines(extractInstallSteps(context.readmeText));
  const keyFileNames = context.keyFiles.map((file) => file.path).join(", ");
  const repoLead = context.repo.description?.trim() || readmeLead || `${context.repo.full_name} 的 README 信息较少。`;

  return {
    valueProposition: `${repoLead} 已经具备可试装、可改造、可验证的基础，更适合拿来做一次真实原型，而不是只停留在收藏列表里。`,
    projectIdeas: buildProjectIdeas(context.repo.full_name, theme, stack),
    reasonsToWatch: dedupeLines([
      `根目录已经有 ${context.rootFiles.join("、") || "基础文件"}${keyFileNames ? `，并带着 ${keyFileNames} 这类关键入口` : ""}，不像只有想法没有落地。`,
      `从 README 和工程文件看，它更像能直接拉起来试跑的项目，而不是只适合阅读的概念仓库。`,
      `如果你正在判断 ${theme} 值不值得做，这类现成工程骨架能显著缩短试错时间。`
    ]),
    bestFor: buildBestFor(theme, stack),
    quickStart:
      quickStart.length > 0
        ? quickStart
        : ["先阅读 README 的安装与示例部分，再根据根目录入口文件确认运行方式。"],
    prompt: "fallback:github-open-source-analysis"
  };
}
