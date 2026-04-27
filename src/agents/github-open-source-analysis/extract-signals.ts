export function extractInstallSteps(readme: string) {
  const codeBlocks = Array.from(readme.matchAll(/```(?:bash|sh)?\n([\s\S]*?)```/g))
    .map((match) => match[1]?.trim())
    .filter(Boolean) as string[];

  if (codeBlocks.length > 0) {
    return codeBlocks.flatMap((block) =>
      block.split("\n").map((line) => line.trim()).filter(Boolean)
    );
  }

  return readme
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => /^npm |^pnpm |^yarn |^npx |^go install|^cargo install/.test(line))
    .slice(0, 4);
}

export function dedupeLines(values: string[]) {
  return values
    .map((value) => value.trim())
    .filter(Boolean)
    .filter((value, index, all) => all.indexOf(value) === index);
}

function isNoiseLine(line: string) {
  const lower = line.toLowerCase();

  return (
    line.startsWith("<img") ||
    line.startsWith("<div") ||
    line.startsWith("</div") ||
    lower.includes("align=\"center\"") ||
    lower.includes("trendshift.io") ||
    lower.includes("shields.io") ||
    lower.includes("badge") ||
    lower.includes("logo") ||
    /^<a\s/i.test(line) ||
    /^!\[.*\]\(.*\)$/.test(line)
  );
}

export function makeEvidence(sourceDescription: string, readmeText: string) {
  return dedupeLines([
    sourceDescription,
    ...readmeText
      .split("\n")
      .map((line) => line.trim())
      .filter(
        (line) =>
          Boolean(line) &&
          !isNoiseLine(line) &&
          !line.startsWith("#") &&
          line !== "```" &&
          line !== "```bash" &&
          !/^npm |^pnpm |^yarn |^npx |^go install|^cargo install/.test(line)
      )
      .slice(0, 3)
  ]);
}

export function fallbackProjectIdeas(title: string) {
  return [
    `围绕 ${title} 做一个更贴近你业务场景的自动化工具。`,
    `把 ${title} 接入现有研发流程，减少重复验证和手工操作。`,
    `基于 ${title} 做一个更易上手的内部产品或模板方案。`
  ];
}

export function fallbackBestFor() {
  return [
    "正在寻找更高杠杆工具的独立开发者或小团队",
    "想快速评估开源项目是否值得引入的工程负责人"
  ];
}
