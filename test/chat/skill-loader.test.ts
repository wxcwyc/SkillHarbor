import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, test } from "vitest";

import { loadProjectSkills, loadSkillInstructions } from "../../src/chat/skill-loader";

const fixtureRoot = path.resolve(__dirname, "../fixtures/project-skills");

async function createSkillFixture(skills: Array<{ relativePath: string; content: string }>) {
  const rootDir = await mkdtemp(path.join(os.tmpdir(), "skill-loader-fixture-"));

  for (const skill of skills) {
    const absolutePath = path.join(rootDir, skill.relativePath);
    await mkdir(path.dirname(absolutePath), {
      recursive: true
    });
    await writeFile(absolutePath, skill.content, "utf8");
  }

  return rootDir;
}

describe("project skill loader", () => {
  test("loads metadata from skill folders and exposes sibling resources", async () => {
    const skills = await loadProjectSkills({
      rootDir: fixtureRoot
    });
    const skill = skills.find((entry) => entry.id === "planning-with-files");

    expect(skills.length).toBeGreaterThanOrEqual(1);
    expect(skill).toMatchObject({
      id: "planning-with-files",
      name: "planning-with-files",
      description: "Break down complex tasks into plan, findings, and progress files.",
      layer: "system",
      riskLevel: "low"
    });
    expect(skill?.triggers).toEqual(["plan", "规划", "拆解任务"]);
    expect(skill?.resources.some((resource) => resource.endsWith("run.sh"))).toBe(true);
  });

  test("loads full instructions only when requested", async () => {
    const [skill] = await loadProjectSkills({
      rootDir: fixtureRoot
    });
    const loaded = await loadSkillInstructions(skill);

    expect(loaded.instructions).toContain("Create `task_plan.md`");
    expect(loaded.instructions).toContain("Create `progress.md`");
  });

  test("supports generic codex-style skills copied from nested collections", async () => {
    const skills = await loadProjectSkills({
      rootDir: fixtureRoot
    });
    const skill = skills.find((entry) => entry.id === "systematic-debugging");

    expect(skill).toBeDefined();
    expect(skill?.name).toBe("systematic-debugging");
    expect(skill?.description).toContain("unexpected behavior");
    expect(skill?.triggers).toContain("systematic-debugging");
    expect(skill?.resources.some((resource) => resource.endsWith("scripts/check.sh"))).toBe(true);
    expect(skill?.metadata["allowed-tools"]).toBe("Read, Edit, Bash");
    expect(skill?.metadata["user-invocable"]).toBe("true");
  });

  test("loads the system decision-policy skill from the project skills directory", async () => {
    const skills = await loadProjectSkills({
      rootDir: path.resolve(process.cwd(), "skills")
    });
    const skill = skills.find((entry) => entry.id === "decision-policy");

    expect(skill).toBeDefined();
    expect(skill?.layer).toBe("system");
    expect(skill?.triggers).toContain("决策");
  });

  test("parses executable skill metadata and resolves a handler entry inside the skill directory", async () => {
    const rootDir = await createSkillFixture([
      {
        relativePath: "business/executable-skill/SKILL.md",
        content: `---\nname: Executable Skill\ndescription: Runs a local handler\nlayer: business\ntriggers:\n  - executable\nentry: handler.js\n---\n\n# Executable Skill\n`
      },
      {
        relativePath: "business/executable-skill/handler.js",
        content: "export async function run() { return { ok: true }; }\n"
      }
    ]);

    try {
      const skills = await loadProjectSkills({
        rootDir
      });
      const skill = skills.find((entry) => entry.id === "executable-skill") as
        | (typeof skills[number] & {
            entry?: string;
            entryPath?: string;
            executionMode?: string;
          })
        | undefined;

      expect(skill).toMatchObject({
        id: "executable-skill",
        entry: "handler.js",
        executionMode: "handler"
      });
      expect(skill?.entryPath).toBe(path.join(rootDir, "business/executable-skill/handler.js"));
    } finally {
      await rm(rootDir, {
        recursive: true,
        force: true
      });
    }
  });

  test("keeps invalid handler entries non-executable when they escape the skill directory", async () => {
    const rootDir = await createSkillFixture([
      {
        relativePath: "business/unsafe-skill/SKILL.md",
        content: `---\nname: Unsafe Skill\ndescription: Invalid handler path\nlayer: business\ntriggers:\n  - unsafe\nentry: ../escape.js\n---\n\n# Unsafe Skill\n`
      }
    ]);

    try {
      const skills = await loadProjectSkills({
        rootDir
      });
      const skill = skills.find((entry) => entry.id === "unsafe-skill") as
        | (typeof skills[number] & {
            entry?: string;
            entryPath?: string;
            executionMode?: string;
          })
        | undefined;

      expect(skill).toMatchObject({
        id: "unsafe-skill",
        entry: "../escape.js",
        executionMode: "prompt"
      });
      expect(skill?.entryPath).toBeUndefined();
    } finally {
      await rm(rootDir, {
        recursive: true,
        force: true
      });
    }
  });

  test("infers scripts/run.py from SKILL instructions and marks skill as script-executable", async () => {
    const rootDir = await createSkillFixture([
      {
        relativePath: "business/script-skill/SKILL.md",
        content: `---\nname: Script Skill\ndescription: Runs a local script\nlayer: business\ntriggers:\n  - script\n---\n\n# Script Skill\n\nUse the skill entry script:\n\n\`\`\`bash\npython scripts/run.py --mode once\n\`\`\`\n`
      },
      {
        relativePath: "business/script-skill/scripts/run.py",
        content: "import json\nprint(json.dumps({'reply': 'ok'}))\n"
      }
    ]);

    try {
      const skills = await loadProjectSkills({
        rootDir
      });
      const skill = skills.find((entry) => entry.id === "script-skill") as
        | (typeof skills[number] & {
            entry?: string;
            entryPath?: string;
            executionMode?: string;
          })
        | undefined;

      expect(skill).toMatchObject({
        id: "script-skill",
        entry: "scripts/run.py",
        executionMode: "script"
      });
      expect(skill?.entryPath).toBe(path.join(rootDir, "business/script-skill/scripts/run.py"));
      expect(skill?.commandTemplates?.some((template) => template.raw.includes("python scripts/run.py"))).toBe(true);
    } finally {
      await rm(rootDir, {
        recursive: true,
        force: true
      });
    }
  });

  test("keeps skill prompt-only when multiple script entries are equally plausible", async () => {
    const rootDir = await createSkillFixture([
      {
        relativePath: "business/ambiguous-script-skill/SKILL.md",
        content: `---\nname: Ambiguous Script Skill\ndescription: Has two possible script entries\nlayer: business\ntriggers:\n  - script\n---\n\n# Ambiguous\n\n\`\`\`bash\npython scripts/a.py\n\`\`\`\n\n\`\`\`bash\npython scripts/b.py\n\`\`\`\n`
      },
      {
        relativePath: "business/ambiguous-script-skill/scripts/a.py",
        content: "print('a')\n"
      },
      {
        relativePath: "business/ambiguous-script-skill/scripts/b.py",
        content: "print('b')\n"
      }
    ]);

    try {
      const skills = await loadProjectSkills({
        rootDir
      });
      const skill = skills.find((entry) => entry.id === "ambiguous-script-skill") as
        | (typeof skills[number] & {
            entry?: string;
            entryPath?: string;
            executionMode?: string;
          })
        | undefined;

      expect(skill?.entry).toBeUndefined();
      expect(skill?.entryPath).toBeUndefined();
      expect(skill?.executionMode).toBe("prompt");
    } finally {
      await rm(rootDir, {
        recursive: true,
        force: true
      });
    }
  });
});
