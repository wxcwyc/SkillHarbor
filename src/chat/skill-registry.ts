import path from "node:path";

import { loadProjectSkills, loadSkillInstructions } from "./skill-loader";
import { selectSkillForMessage } from "./skill-router";
import type { LoadedProjectSkill, ProjectSkill, ProjectSkillRegistry } from "./types";

class FileSystemSkillRegistry implements ProjectSkillRegistry {
  private cachedSkills: ProjectSkill[] | null = null;

  constructor(private readonly rootDir = path.join(process.cwd(), "skills")) {}

  async list() {
    if (process.env.NODE_ENV !== "production") {
      return loadProjectSkills({
        rootDir: this.rootDir
      });
    }

    if (!this.cachedSkills) {
      this.cachedSkills = await loadProjectSkills({
        rootDir: this.rootDir
      });
    }

    return this.cachedSkills;
  }

  async match(message: string) {
    return selectSkillForMessage(message, await this.list());
  }

  async getById(id: string): Promise<LoadedProjectSkill | undefined> {
    const skill = (await this.list()).find((entry) => entry.id === id);
    if (!skill) {
      return undefined;
    }

    return loadSkillInstructions(skill);
  }
}

let sharedRegistry: ProjectSkillRegistry | null = null;

export function getProjectSkillRegistry() {
  if (!sharedRegistry) {
    sharedRegistry = new FileSystemSkillRegistry();
  }

  return sharedRegistry;
}

export function createProjectSkillRegistry(rootDir: string) {
  return new FileSystemSkillRegistry(rootDir);
}
