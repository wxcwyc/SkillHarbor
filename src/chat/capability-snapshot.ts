import type { ProjectSkillSummary } from "./types";

export type CapabilitySnapshot = {
  browser: {
    available: boolean;
  };
  localFile: {
    available: boolean;
  };
  mail: {
    available: boolean;
  };
  skills: {
    availableSkillIds: string[];
  };
};

export function buildCapabilitySnapshot(input: {
  browserAvailable: boolean;
  fileAvailable: boolean;
  mailAvailable: boolean;
  availableSkills: ProjectSkillSummary[];
}): CapabilitySnapshot {
  return {
    browser: {
      available: input.browserAvailable
    },
    localFile: {
      available: input.fileAvailable
    },
    mail: {
      available: input.mailAvailable
    },
    skills: {
      availableSkillIds: input.availableSkills.map((skill) => skill.id)
    }
  };
}
