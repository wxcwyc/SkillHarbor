import { describe, expect, test } from "vitest";

import { chooseSkillCommandTemplates, extractSkillCommandTemplates } from "../../src/chat/skill-command-plan";

describe("skill command plan", () => {
  test("extracts command templates from shell code blocks with slot placeholders", () => {
    const templates = extractSkillCommandTemplates(`
# Example

\`\`\`bash
python scripts/run.py ask_question.py --question "{{message}}" --notebook-url "[URL]"
\`\`\`
`);

    expect(templates).toHaveLength(1);
    expect(templates[0]?.raw).toContain("python scripts/run.py");
    expect(templates[0]?.slots).toEqual(expect.arrayContaining(["message", "url"]));
  });

  test("ignores unsafe or non-script command lines", () => {
    const templates = extractSkillCommandTemplates(`
\`\`\`bash
echo hello | sed 's/h/H/'
python tool.py
bash scripts/run.sh
\`\`\`
`);

    expect(templates).toHaveLength(1);
    expect(templates[0]?.raw).toBe("bash scripts/run.sh");
  });

  test("chooses the best template based on message intent", () => {
    const templates = extractSkillCommandTemplates(`
\`\`\`bash
python scripts/run.py auth_manager.py status
python scripts/run.py ask_question.py --question "{{question}}"
\`\`\`
`);

    const selected = chooseSkillCommandTemplates({
      message: "帮我问一下这个 notebook",
      templates
    });

    expect(selected).toHaveLength(1);
    expect(selected[0]?.raw).toContain("ask_question.py");
  });
});
