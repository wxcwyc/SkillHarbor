import { describe, expect, test } from "vitest";
import { parseGithubRepoFullName } from "../../src/discovery/github-repo-input";

describe("parseGithubRepoFullName", () => {
  test("parses github url and owner/repo", () => {
    expect(parseGithubRepoFullName("https://github.com/vercel/next.js")).toBe("vercel/next.js");
    expect(parseGithubRepoFullName("https://github.com/vercel/next.js/tree/canary")).toBe("vercel/next.js");
    expect(parseGithubRepoFullName("vercel/next.js")).toBe("vercel/next.js");
  });

  test("rejects invalid inputs", () => {
    expect(parseGithubRepoFullName("")).toBeNull();
    expect(parseGithubRepoFullName("https://gitlab.com/vercel/next.js")).toBeNull();
    expect(parseGithubRepoFullName("https://github.com/vercel")).toBeNull();
  });
});
