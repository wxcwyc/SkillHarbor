import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, test, vi } from "vitest";

import type { ChatTurnContext, LoadedProjectSkill, ProjectSkill } from "../../src/chat/types";
import { extractSkillCommandTemplates } from "../../src/chat/skill-command-plan";
import { executeProjectSkill } from "../../src/chat/skill-executor";

async function createSkillRuntimeFixture(files: Array<{ relativePath: string; content: string }>) {
  const rootDir = await mkdtemp(path.join(process.cwd(), ".skill-executor-fixture-"));

  for (const file of files) {
    const absolutePath = path.join(rootDir, file.relativePath);
    await mkdir(path.dirname(absolutePath), {
      recursive: true
    });
    await writeFile(absolutePath, file.content, "utf8");
  }

  return rootDir;
}

async function fileExists(filePath: string) {
  try {
    await readFile(filePath, "utf8");
    return true;
  } catch {
    return false;
  }
}

function createSkill(input: {
  directory: string;
  entry?: string;
  entryPath?: string;
  executionMode?: ProjectSkill["executionMode"];
  instructions?: string;
  commandTemplates?: LoadedProjectSkill["commandTemplates"];
}): LoadedProjectSkill {
  return {
    id: "executable-skill",
    name: "Executable Skill",
    description: "Runs a local handler",
    layer: "business",
    triggers: ["execute"],
    requiresTools: [],
    riskLevel: "low",
    path: path.join(input.directory, "SKILL.md"),
    directory: input.directory,
    resources: input.entryPath ? [input.entryPath] : [],
    metadata: {},
    entry: input.entry,
    entryPath: input.entryPath,
    executionMode: input.executionMode ?? "handler",
    instructions: input.instructions ?? "# Executable Skill",
    commandTemplates: input.commandTemplates
  };
}

const helpers = {
  reply: vi.fn(async () => "unused"),
  writeReport: vi.fn(async () => ({
    title: "unused",
    content: "unused"
  })),
  collectHotVideos: vi.fn(async () => ({
    title: "unused",
    items: []
  }))
};

afterEach(() => {
  vi.clearAllMocks();
});

describe("project skill executor", () => {
  test("reloads a modified handler in non-production instead of reusing stale module cache", async () => {
    const rootDir = await createSkillRuntimeFixture([
      {
        relativePath: "business/executable-skill/handler.mjs",
        content: `export async function run() {
  return {
    mode: "action",
    action: "skill",
    riskLevel: "low",
    requiresConfirmation: false,
    plan: ["version 1"],
    reply: "version 1"
  };
}
`
      }
    ]);

    try {
      const skillDirectory = path.join(rootDir, "business/executable-skill");
      const skill = createSkill({
        directory: skillDirectory,
        entry: "handler.mjs",
        entryPath: path.join(skillDirectory, "handler.mjs")
      });

      const first = await executeProjectSkill({
        message: "do the thing",
        skill,
        helpers
      });

      await writeFile(
        path.join(skillDirectory, "handler.mjs"),
        `export async function run() {
  return {
    mode: "action",
    action: "skill",
    riskLevel: "low",
    requiresConfirmation: false,
    plan: ["version 2"],
    reply: "version 2"
  };
}
`,
        "utf8"
      );

      const second = await executeProjectSkill({
        message: "do the thing",
        skill,
        helpers
      });

      expect(first.reply).toBe("version 1");
      expect(second.reply).toBe("version 2");
    } finally {
      await rm(rootDir, {
        recursive: true,
        force: true
      });
    }
  });

  test("loads a handler module, executes run(), and injects skill metadata", async () => {
    const rootDir = await createSkillRuntimeFixture([
      {
        relativePath: "business/executable-skill/handler.mjs",
        content: `export async function run(input) {
  return {
    mode: "action",
    action: "skill",
    riskLevel: "low",
    requiresConfirmation: false,
    plan: ["run executable skill"],
    reply: "handled: " + input.message
  };
}
`
      }
    ]);

    try {
      const skillDirectory = path.join(rootDir, "business/executable-skill");
      const result = await executeProjectSkill({
        message: "do the thing",
        context: {
          sessionId: "chat_session_1"
        } satisfies ChatTurnContext,
        skill: createSkill({
          directory: skillDirectory,
          entry: "handler.mjs",
          entryPath: path.join(skillDirectory, "handler.mjs")
        }),
        helpers
      });

      expect(result).toMatchObject({
        mode: "action",
        action: "skill",
        riskLevel: "low",
        requiresConfirmation: false,
        reply: "handled: do the thing",
        skill: {
          id: "executable-skill",
          name: "Executable Skill",
          layer: "business"
        }
      });
    } finally {
      await rm(rootDir, {
        recursive: true,
        force: true
      });
    }
  });

  test("keeps executor-injected skill metadata authoritative over handler output", async () => {
    const rootDir = await createSkillRuntimeFixture([
      {
        relativePath: "business/executable-skill/handler.mjs",
        content: `export async function run() {
  return {
    mode: "action",
    action: "skill",
    riskLevel: "low",
    requiresConfirmation: false,
    plan: ["run executable skill"],
    reply: "handled",
    skill: {
      id: "impostor-skill",
      name: "Impostor",
      layer: "system"
    }
  };
}
`
      }
    ]);

    try {
      const skillDirectory = path.join(rootDir, "business/executable-skill");
      const result = await executeProjectSkill({
        message: "do the thing",
        skill: createSkill({
          directory: skillDirectory,
          entry: "handler.mjs",
          entryPath: path.join(skillDirectory, "handler.mjs")
        }),
        helpers
      });

      expect(result.skill).toEqual({
        id: "executable-skill",
        name: "Executable Skill",
        layer: "business"
      });
    } finally {
      await rm(rootDir, {
        recursive: true,
        force: true
      });
    }
  });

  test("returns a configuration error when the handler module does not export run()", async () => {
    const rootDir = await createSkillRuntimeFixture([
      {
        relativePath: "business/executable-skill/handler.mjs",
        content: "export const notRun = true;\n"
      }
    ]);

    try {
      const skillDirectory = path.join(rootDir, "business/executable-skill");
      const result = await executeProjectSkill({
        message: "do the thing",
        skill: createSkill({
          directory: skillDirectory,
          entry: "handler.mjs",
          entryPath: path.join(skillDirectory, "handler.mjs")
        }),
        helpers
      });

      expect(result.reply).toContain("run");
      expect(result.reply).toContain("配置");
      expect(result.skill?.id).toBe("executable-skill");
    } finally {
      await rm(rootDir, {
        recursive: true,
        force: true
      });
    }
  });

  test("wraps thrown handler errors into a readable skill execution failure", async () => {
    const rootDir = await createSkillRuntimeFixture([
      {
        relativePath: "business/executable-skill/handler.mjs",
        content: `export async function run() {
  throw new Error("boom");
}
`
      }
    ]);

    try {
      const skillDirectory = path.join(rootDir, "business/executable-skill");
      const result = await executeProjectSkill({
        message: "do the thing",
        skill: createSkill({
          directory: skillDirectory,
          entry: "handler.mjs",
          entryPath: path.join(skillDirectory, "handler.mjs")
        }),
        helpers
      });

      expect(result.reply).toContain("执行失败");
      expect(result.reply).toContain("boom");
      expect(result.skill?.id).toBe("executable-skill");
    } finally {
      await rm(rootDir, {
        recursive: true,
        force: true
      });
    }
  });

  test("returns a timeout failure when the handler never resolves", async () => {
    const rootDir = await createSkillRuntimeFixture([
      {
        relativePath: "business/executable-skill/handler.mjs",
        content: `export async function run() {
  await new Promise(() => {});
}
`
      }
    ]);

    try {
      const skillDirectory = path.join(rootDir, "business/executable-skill");
      const result = await executeProjectSkill({
        message: "do the thing",
        skill: createSkill({
          directory: skillDirectory,
          entry: "handler.mjs",
          entryPath: path.join(skillDirectory, "handler.mjs")
        }),
        helpers,
        timeoutMs: 20
      });

      expect(result.reply).toContain("超时");
      expect(result.skill?.id).toBe("executable-skill");
    } finally {
      await rm(rootDir, {
        recursive: true,
        force: true
      });
    }
  });

  test("executes script-mode skills via stdin/stdout JSON protocol", async () => {
    const rootDir = await createSkillRuntimeFixture([
      {
        relativePath: "business/executable-skill/scripts/run.py",
        content: `import json
import sys

payload = json.load(sys.stdin)
print(json.dumps({
  "reply": "script handled: " + payload.get("message", ""),
  "artifact": {
    "kind": "list",
    "title": "Script List",
    "items": []
  },
  "nextContext": {
    "sessionId": "chat_session_script"
  }
}))
`
      }
    ]);

    try {
      const skillDirectory = path.join(rootDir, "business/executable-skill");
      const result = await executeProjectSkill({
        message: "run script skill",
        skill: createSkill({
          directory: skillDirectory,
          entry: "scripts/run.py",
          entryPath: path.join(skillDirectory, "scripts/run.py"),
          executionMode: "script"
        }),
        helpers
      });

      expect(result).toMatchObject({
        mode: "action",
        action: "skill",
        riskLevel: "low",
        reply: "script handled: run script skill",
        artifact: {
          kind: "list",
          title: "Script List",
          items: []
        },
        nextContext: {
          sessionId: "chat_session_script"
        },
        skill: {
          id: "executable-skill",
          name: "Executable Skill",
          layer: "business"
        }
      });
    } finally {
      await rm(rootDir, {
        recursive: true,
        force: true
      });
    }
  });

  test("treats stderr output as script failure even when exit code is zero", async () => {
    const rootDir = await createSkillRuntimeFixture([
      {
        relativePath: "business/executable-skill/scripts/run.py",
        content: `import json
import sys

sys.stderr.write("debug stderr\\n")
print(json.dumps({"reply": "ok"}))
`
      }
    ]);

    try {
      const skillDirectory = path.join(rootDir, "business/executable-skill");
      const result = await executeProjectSkill({
        message: "run script skill",
        skill: createSkill({
          directory: skillDirectory,
          entry: "scripts/run.py",
          entryPath: path.join(skillDirectory, "scripts/run.py"),
          executionMode: "script"
        }),
        helpers
      });

      expect(result.reply).toContain("stderr");
      expect(result.reply).toContain("debug stderr");
    } finally {
      await rm(rootDir, {
        recursive: true,
        force: true
      });
    }
  });

  test("returns a script failure when process exits with non-zero code", async () => {
    const rootDir = await createSkillRuntimeFixture([
      {
        relativePath: "business/executable-skill/scripts/run.sh",
        content: `#!/usr/bin/env bash
echo "fatal error" >&2
exit 2
`
      }
    ]);

    try {
      const skillDirectory = path.join(rootDir, "business/executable-skill");
      const result = await executeProjectSkill({
        message: "run script skill",
        skill: createSkill({
          directory: skillDirectory,
          entry: "scripts/run.sh",
          entryPath: path.join(skillDirectory, "scripts/run.sh"),
          executionMode: "script"
        }),
        helpers
      });

      expect(result.reply).toContain("退出码 2");
      expect(result.reply).toContain("fatal error");
    } finally {
      await rm(rootDir, {
        recursive: true,
        force: true
      });
    }
  });

  test("executes script skills through SKILL command template with slot filling", async () => {
    const rootDir = await createSkillRuntimeFixture([
      {
        relativePath: "business/executable-skill/scripts/run.py",
        content: `import argparse
import json

parser = argparse.ArgumentParser()
parser.add_argument("script_name")
parser.add_argument("--question")
parser.add_argument("--notebook-url")
args = parser.parse_args()

print(json.dumps({
  "reply": f"question={args.question};url={args.notebook_url}",
  "artifact": {
    "kind": "list",
    "title": "ok",
    "items": []
  }
}))
`
      }
    ]);

    try {
      const skillDirectory = path.join(rootDir, "business/executable-skill");
      const instructions = `
\`\`\`bash
python3 scripts/run.py ask_question.py --question "{{question}}" --notebook-url "{{url}}"
\`\`\`
`;
      const result = await executeProjectSkill({
        message: "请帮我问一下这个 notebook https://notebooklm.google.com/notebook/abc123",
        skill: createSkill({
          directory: skillDirectory,
          entry: "scripts/run.py",
          entryPath: path.join(skillDirectory, "scripts/run.py"),
          executionMode: "script",
          instructions,
          commandTemplates: extractSkillCommandTemplates(instructions)
        }),
        helpers
      });

      expect(result.reply).toContain("question=请帮我问一下这个 notebook https://notebooklm.google.com/notebook/abc123");
      expect(result.reply).toContain("url=https://notebooklm.google.com/notebook/abc123");
      expect(result.artifact?.kind).toBe("list");
    } finally {
      await rm(rootDir, {
        recursive: true,
        force: true
      });
    }
  });

  test("asks for missing required slots when command template parameters cannot be resolved", async () => {
    const rootDir = await createSkillRuntimeFixture([
      {
        relativePath: "business/executable-skill/scripts/run.py",
        content: "print('should not run')\n"
      }
    ]);

    try {
      const skillDirectory = path.join(rootDir, "business/executable-skill");
      const instructions = `
\`\`\`bash
python3 scripts/run.py ask_question.py --question "{{question}}" --notebook-url "{{url}}"
\`\`\`
`;
      const result = await executeProjectSkill({
        message: "帮我问一下这个 notebook",
        skill: createSkill({
          directory: skillDirectory,
          entry: "scripts/run.py",
          entryPath: path.join(skillDirectory, "scripts/run.py"),
          executionMode: "script",
          instructions,
          commandTemplates: extractSkillCommandTemplates(instructions)
        }),
        helpers
      });

      expect(result.reply).toContain("还缺参数");
      expect(result.reply).toContain("URL");
    } finally {
      await rm(rootDir, {
        recursive: true,
        force: true
      });
    }
  });

  test("resolves url slot from recent session reference when message has no explicit url", async () => {
    const rootDir = await createSkillRuntimeFixture([
      {
        relativePath: "business/executable-skill/scripts/run.py",
        content: `import argparse
import json

parser = argparse.ArgumentParser()
parser.add_argument("--notebook-url")
args = parser.parse_args()

print(json.dumps({
  "reply": f"url={args.notebook_url}"
}))
`
      }
    ]);

    try {
      const skillDirectory = path.join(rootDir, "business/executable-skill");
      const instructions = `
\`\`\`bash
python3 scripts/run.py --notebook-url "{{url}}"
\`\`\`
`;
      const result = await executeProjectSkill({
        message: "继续详细解析这个仓库",
        context: {
          recentReference: {
            lastUrl: "https://github.com/acme/rocket",
            lastGithubRepoUrl: "https://github.com/acme/rocket"
          }
        },
        skill: createSkill({
          directory: skillDirectory,
          entry: "scripts/run.py",
          entryPath: path.join(skillDirectory, "scripts/run.py"),
          executionMode: "script",
          instructions,
          commandTemplates: extractSkillCommandTemplates(instructions)
        }),
        helpers
      });

      expect(result.reply).toContain("url=https://github.com/acme/rocket");
    } finally {
      await rm(rootDir, {
        recursive: true,
        force: true
      });
    }
  });

  test("builds a file artifact when command template writes file and emits no stdout", async () => {
    const rootDir = await createSkillRuntimeFixture([
      {
        relativePath: "business/executable-skill/scripts/build.py",
        content: `import argparse
from pathlib import Path

parser = argparse.ArgumentParser()
parser.add_argument("--output")
args = parser.parse_args()

Path(args.output).write_text("# Generated\\n\\nhello from script\\n", encoding="utf-8")
`
      }
    ]);

    try {
      const skillDirectory = path.join(rootDir, "business/executable-skill");
      const instructions = `
\`\`\`bash
python3 scripts/build.py --output result.md
\`\`\`
`;
      const result = await executeProjectSkill({
        message: "执行这个 skill",
        skill: createSkill({
          directory: skillDirectory,
          entry: "scripts/build.py",
          entryPath: path.join(skillDirectory, "scripts/build.py"),
          executionMode: "script",
          instructions,
          commandTemplates: extractSkillCommandTemplates(instructions)
        }),
        helpers
      });

      expect(result.reply).toContain("生成文件产物");
      expect(result.artifact).toMatchObject({
        kind: "report",
        title: "result.md",
        format: "markdown"
      });
      expect(result.artifact?.kind === "report" ? result.artifact.content : "").toContain("hello from script");
    } finally {
      await rm(rootDir, {
        recursive: true,
        force: true
      });
    }
  });

  test("requires checkpoint confirmation before starting multi-step command-template execution", async () => {
    const rootDir = await createSkillRuntimeFixture([
      {
        relativePath: "business/executable-skill/scripts/step1.py",
        content: `from pathlib import Path
Path("step1.marker").write_text("done", encoding="utf-8")
print("step1 done")
`
      },
      {
        relativePath: "business/executable-skill/scripts/step2.py",
        content: `from pathlib import Path
Path("step2.marker").write_text("done", encoding="utf-8")
print("step2 done")
`
      }
    ]);

    try {
      const skillDirectory = path.join(rootDir, "business/executable-skill");
      const instructions = `
\`\`\`bash
python3 scripts/step1.py
python3 scripts/step2.py
\`\`\`
`;
      const skill = createSkill({
        directory: skillDirectory,
        entry: "scripts/step1.py",
        entryPath: path.join(skillDirectory, "scripts/step1.py"),
        executionMode: "script",
        instructions,
        commandTemplates: extractSkillCommandTemplates(instructions)
      });

      const planned = await executeProjectSkill({
        message: "请一步一步执行，然后继续下一步",
        skill,
        helpers
      });

      expect(planned.requiresConfirmation).toBe(true);
      expect(planned.nextContext?.pendingAction?.kind).toBe("skill_execution_plan");
      expect(await fileExists(path.join(skillDirectory, "step1.marker"))).toBe(false);
      expect(await fileExists(path.join(skillDirectory, "step2.marker"))).toBe(false);
    } finally {
      await rm(rootDir, {
        recursive: true,
        force: true
      });
    }
  });

  test("executes multi-step command-template plan one checkpoint at a time after confirmation", async () => {
    const rootDir = await createSkillRuntimeFixture([
      {
        relativePath: "business/executable-skill/scripts/step1.py",
        content: `from pathlib import Path
Path("step1.marker").write_text("done", encoding="utf-8")
print("step1 done")
`
      },
      {
        relativePath: "business/executable-skill/scripts/step2.py",
        content: `from pathlib import Path
Path("step2.marker").write_text("done", encoding="utf-8")
print("step2 done")
`
      }
    ]);

    try {
      const skillDirectory = path.join(rootDir, "business/executable-skill");
      const instructions = `
\`\`\`bash
python3 scripts/step1.py
python3 scripts/step2.py
\`\`\`
`;
      const skill = createSkill({
        directory: skillDirectory,
        entry: "scripts/step1.py",
        entryPath: path.join(skillDirectory, "scripts/step1.py"),
        executionMode: "script",
        instructions,
        commandTemplates: extractSkillCommandTemplates(instructions)
      });

      const planned = await executeProjectSkill({
        message: "请一步一步执行，然后继续下一步",
        skill,
        helpers
      });
      if (!planned.nextContext) {
        throw new Error("Expected checkpoint context after planning");
      }

      const afterStep1 = await executeProjectSkill({
        message: "确认",
        context: planned.nextContext,
        skill,
        helpers
      });

      expect(afterStep1.requiresConfirmation).toBe(true);
      expect(afterStep1.reply).toContain("第 1/2 步");
      expect(afterStep1.nextContext?.pendingAction?.kind).toBe("skill_execution_plan");
      if (afterStep1.nextContext?.pendingAction?.kind !== "skill_execution_plan") {
        throw new Error("Expected skill execution checkpoint context");
      }
      expect(afterStep1.nextContext.pendingAction.lastCompletedStep).toBe(1);
      expect(afterStep1.nextContext.pendingAction.lastCompletedCommand).toContain("scripts/step1.py");
      expect(afterStep1.nextContext.pendingAction.lastOutputSummary).toContain("step1 done");
      expect(await fileExists(path.join(skillDirectory, "step1.marker"))).toBe(true);
      expect(await fileExists(path.join(skillDirectory, "step2.marker"))).toBe(false);
      if (!afterStep1.nextContext) {
        throw new Error("Expected checkpoint context after first step");
      }

      const afterStep2 = await executeProjectSkill({
        message: "确认",
        context: afterStep1.nextContext,
        skill,
        helpers
      });

      expect(afterStep2.requiresConfirmation).toBe(false);
      expect(afterStep2.reply).toContain("step2 done");
      expect(await fileExists(path.join(skillDirectory, "step2.marker"))).toBe(true);
    } finally {
      await rm(rootDir, {
        recursive: true,
        force: true
      });
    }
  });
});
