import type { ProjectSkill, ProjectSkillSummary } from "./types";

type SkillLike = Pick<ProjectSkillSummary, "id" | "name" | "description" | "triggers">;

function normalizeText(value: string) {
  return value.trim().toLowerCase();
}

function extractDescriptionHints(description: string) {
  const hints = new Set<string>();
  const normalizedDescription = normalizeText(description);

  for (const fragment of normalizedDescription.split(/[\n\r,.;:!?，。；：！？()（）/]+/)) {
    const trimmed = fragment.trim();
    if (trimmed.length >= 4 && trimmed.length <= 24) {
      hints.add(trimmed);
    }
  }

  for (const sequence of normalizedDescription.match(/[\u4e00-\u9fff]{4,}/g) ?? []) {
    const maxWidth = Math.min(8, sequence.length);
    for (let width = 4; width <= maxWidth; width += 1) {
      for (let start = 0; start <= sequence.length - width; start += 1) {
        hints.add(sequence.slice(start, start + width));
      }
    }
  }

  return Array.from(hints);
}

function scoreSkillMatch(message: string, skill: SkillLike) {
  const normalizedMessage = normalizeText(message);
  const directCandidates = [skill.id, skill.name, ...skill.triggers];
  const directScore = directCandidates.reduce((best, trigger) => {
    const normalizedTrigger = normalizeText(trigger);
    if (!normalizedTrigger || !normalizedMessage.includes(normalizedTrigger)) {
      return best;
    }

    return Math.max(best, normalizedTrigger.length * 10);
  }, 0);

  const descriptionScore = extractDescriptionHints(skill.description).reduce((best, hint) => {
    if (!hint || !normalizedMessage.includes(hint)) {
      return best;
    }

    return Math.max(best, hint.length);
  }, 0);

  return Math.max(directScore, descriptionScore);
}

export function selectSkillForMessage<T extends SkillLike>(message: string, skills: T[]) {
  let selected: T | undefined;
  let selectedScore = 0;

  for (const skill of skills) {
    const score = scoreSkillMatch(message, skill);
    if (score <= 0 || score < selectedScore) {
      continue;
    }

    selected = skill;
    selectedScore = score;
  }

  return selected;
}
