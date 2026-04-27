import { describe, expect, test } from "vitest";

import {
  buildLifestyleRecommendation,
  refineLifestyleRecommendation
} from "../../src/chat/recommendation-planner";

describe("recommendation planner", () => {
  test("builds a food recommendation reply from recalled lifestyle preferences", () => {
    const result = buildLifestyleRecommendation({
      message: "今晚吃什么",
      preferences: {
        city: "上海",
        cuisine: "川菜",
        budget: "100以内"
      }
    });

    expect(result).not.toBeNull();
    expect(result?.reply).toContain("上海");
    expect(result?.reply).toContain("川菜");
    expect(result?.reply).toContain("100以内");
    expect(result?.reply).toContain("3 个方向");
    expect(result?.reply).toContain("如果你告诉我");
    expect(result?.recommendation?.domain).toBe("food");
    expect(result?.recommendation?.options).toHaveLength(3);
    expect(result?.recommendation?.options[0]?.label).toContain("川菜");
    expect(result?.recommendation?.options[0]?.rationale).toContain("100以内");
    expect(result?.recommendation?.options[0]?.nextAction).toBe("refine_food_options");
    expect(result?.recommendation?.followUpQuestion).toContain("一个人吃");
  });

  test("returns null when no relevant preference can be recalled", () => {
    const result = buildLifestyleRecommendation({
      message: "今晚吃什么",
      preferences: {}
    });

    expect(result).toBeNull();
  });

  test("builds a travel recommendation reply from recalled transport preferences", () => {
    const result = buildLifestyleRecommendation({
      message: "周末怎么出行比较合适",
      preferences: {
        city: "上海",
        transport: "高铁",
        budget: "300以内"
      }
    });

    expect(result).not.toBeNull();
    expect(result?.reply).toContain("高铁");
    expect(result?.reply).toContain("300以内");
    expect(result?.reply).toContain("路线");
    expect(result?.reply).toContain("出发地");
    expect(result?.recommendation?.domain).toBe("travel");
    expect(result?.recommendation?.options).toHaveLength(3);
    expect(result?.recommendation?.options[0]?.label).toContain("高铁");
    expect(result?.recommendation?.options[0]?.nextAction).toBe("refine_travel_options");
    expect(result?.recommendation?.followUpQuestion).toContain("出发地");
  });

  test("builds a shopping recommendation reply from recalled shopping preferences", () => {
    const result = buildLifestyleRecommendation({
      message: "最近想买点东西，有什么建议",
      preferences: {
        shopping: "双肩包",
        budget: "500以内"
      }
    });

    expect(result).not.toBeNull();
    expect(result?.reply).toContain("双肩包");
    expect(result?.reply).toContain("500以内");
    expect(result?.reply).toContain("通勤");
    expect(result?.reply).toContain("容量");
    expect(result?.recommendation?.domain).toBe("shopping");
    expect(result?.recommendation?.options).toHaveLength(3);
    expect(result?.recommendation?.options[0]?.label).toContain("双肩包");
    expect(result?.recommendation?.options[0]?.nextAction).toBe("refine_shopping_options");
    expect(result?.recommendation?.followUpQuestion).toContain("容量");
  });

  test("refines a travel recommendation from follow-up details", () => {
    const pending = buildLifestyleRecommendation({
      message: "周末怎么出行比较合适",
      preferences: {
        city: "上海",
        transport: "高铁",
        budget: "300以内"
      }
    })?.recommendation;

    if (!pending) {
      throw new Error("Expected pending travel recommendation");
    }

    const result = refineLifestyleRecommendation({
      message: "从上海出发去杭州，上午九点左右",
      pending,
      preferences: {
        city: "上海",
        transport: "高铁",
        budget: "300以内"
      }
    });

    expect(result).not.toBeNull();
    expect(result?.reply).toContain("上海出发去杭州");
    expect(result?.reply).toContain("上午九点");
    expect(result?.recommendation?.domain).toBe("travel");
    expect(result?.recommendation?.options).toHaveLength(3);
    expect(result?.recommendation?.options[0]?.nextAction).toBe("search_travel_options");
  });

  test("refines a shopping recommendation from follow-up priorities", () => {
    const pending = buildLifestyleRecommendation({
      message: "最近想买点东西，有什么建议",
      preferences: {
        shopping: "双肩包",
        budget: "500以内"
      }
    })?.recommendation;

    if (!pending) {
      throw new Error("Expected pending shopping recommendation");
    }

    const result = refineLifestyleRecommendation({
      message: "更在意通勤和容量，外观其次",
      pending,
      preferences: {
        shopping: "双肩包",
        budget: "500以内"
      }
    });

    expect(result).not.toBeNull();
    expect(result?.reply).toContain("通勤");
    expect(result?.reply).toContain("容量");
    expect(result?.recommendation?.domain).toBe("shopping");
    expect(result?.recommendation?.options).toHaveLength(3);
    expect(result?.recommendation?.options[0]?.nextAction).toBe("search_shopping_options");
  });
});
