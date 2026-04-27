import type { PreferenceSnapshot } from "./memory-store";
import type { ChatTurnResult, RecommendationPlan } from "./types";

const FOOD_RECOMMENDATION_PATTERN = /(今晚吃什么|吃什么|吃点什么|推荐.*(餐|馆|店|外卖|吃)|想吃什么)/i;
const TRAVEL_RECOMMENDATION_PATTERN = /(怎么出行|怎么去|出行比较合适|交通方式|坐什么去)/i;
const SHOPPING_RECOMMENDATION_PATTERN = /(想买|买点什么|买什么|购置|购物|买个)/i;

function present(parts: Array<string | undefined>) {
  return parts.filter((value): value is string => Boolean(value));
}

function buildFoodReply(preferences: PreferenceSnapshot) {
  const parts = present([preferences.city, preferences.cuisine, preferences.budget]);
  if (parts.length === 0) {
    return null;
  }

  const cuisine = preferences.cuisine ?? "你最近常选的口味";
  const budget = preferences.budget ?? "你最近常用的预算";
  const options = [
    {
      label: `${cuisine}快餐或小馆`,
      rationale: `优先控制在${budget}`,
      nextAction: "refine_food_options" as const
    },
    {
      label: "更稳妥的工作餐/一人食",
      rationale: "减少选择成本",
      nextAction: "refine_food_options" as const
    },
    {
      label: "同口味但稍微舒服一点的堂食方案",
      rationale: "兼顾口味和体验",
      nextAction: "refine_food_options" as const
    }
  ];
  const followUpQuestion = "如果你告诉我现在更偏向一个人吃、和别人吃、还是想吃得快一点，我就能继续把建议收得更准。";

  return {
    mode: "chat" as const,
    riskLevel: "low" as const,
    requiresConfirmation: false,
    plan: ["回忆你最近使用中形成的生活偏好", "按偏好收窄推荐范围", "给出候选方向并补最小追问"],
    reply: `按你最近的偏好，我会优先从${parts.join("、")}这个范围来想。我先给你 3 个方向：1. ${options[0].label}，${options[0].rationale}；2. ${options[1].label}，${options[1].rationale}；3. ${options[2].label}，${options[2].rationale}。 ${followUpQuestion}`,
    recommendation: {
      domain: "food" as const,
      options,
      followUpQuestion,
      preferenceSignals: parts
    },
    nextContext: null
  };
}

function buildTravelReply(preferences: PreferenceSnapshot) {
  const parts = present([preferences.city, preferences.transport, preferences.budget]);
  if (parts.length === 0) {
    return null;
  }

  const transport = preferences.transport ?? "你最近常用的交通方式";
  const budget = preferences.budget ?? "你最近常用的预算";
  const options = [
    {
      label: `继续以${transport}为主`,
      rationale: "优先兼顾稳定性和时间可控",
      nextAction: "refine_travel_options" as const
    },
    {
      label: `预算压到${budget}附近`,
      rationale: "优先省钱路线",
      nextAction: "refine_travel_options" as const
    },
    {
      label: "效率和成本之间做折中",
      rationale: "适合更赶的行程",
      nextAction: "refine_travel_options" as const
    }
  ];
  const followUpQuestion = "如果你告诉我出发地、目的地，或者大概几点出发，我就能把路线和交通选择继续细化。";

  return {
    mode: "chat" as const,
    riskLevel: "low" as const,
    requiresConfirmation: false,
    plan: ["回忆你最近使用中的出行偏好", "按偏好收窄交通方式和预算", "给出候选路线并补最小追问"],
    reply: `按你最近的偏好，我会优先从${parts.join("、")}这个范围来考虑出行方案。我先给你 3 个方向：1. ${options[0].label}，${options[0].rationale}；2. ${options[1].label}，${options[1].rationale}；3. ${options[2].label}，${options[2].rationale}。 ${followUpQuestion}`,
    recommendation: {
      domain: "travel" as const,
      options,
      followUpQuestion,
      preferenceSignals: parts
    },
    nextContext: null
  };
}

function buildShoppingReply(preferences: PreferenceSnapshot) {
  const parts = present([preferences.shopping, preferences.budget]);
  if (parts.length === 0) {
    return null;
  }

  const shopping = preferences.shopping ?? "你最近常看的品类";
  const budget = preferences.budget ?? "你最近常用的预算";
  const options = [
    {
      label: `偏通勤实用型的${shopping}`,
      rationale: `优先控制在${budget}`,
      nextAction: "refine_shopping_options" as const
    },
    {
      label: "更轻便耐用的日常款",
      rationale: "减少负担",
      nextAction: "refine_shopping_options" as const
    },
    {
      label: "容量和收纳更强的版本",
      rationale: "适合装更多东西",
      nextAction: "refine_shopping_options" as const
    }
  ];
  const followUpQuestion = "如果你告诉我更在意通勤、外观、还是容量，我就能继续把候选收得更准。";

  return {
    mode: "chat" as const,
    riskLevel: "low" as const,
    requiresConfirmation: false,
    plan: ["回忆你最近使用中的购物偏好", "按偏好收窄品类和预算", "给出候选方向并补最小追问"],
    reply: `按你最近的偏好，我会优先从${parts.join("、")}这个范围来筛购物建议。我先给你 3 个方向：1. ${options[0].label}，${options[0].rationale}；2. ${options[1].label}，${options[1].rationale}；3. ${options[2].label}，${options[2].rationale}。 ${followUpQuestion}`,
    recommendation: {
      domain: "shopping" as const,
      options,
      followUpQuestion,
      preferenceSignals: parts
    },
    nextContext: null
  };
}

export function buildLifestyleRecommendation(input: {
  message: string;
  preferences: PreferenceSnapshot;
}): ChatTurnResult | null {
  if (!FOOD_RECOMMENDATION_PATTERN.test(input.message)) {
    if (TRAVEL_RECOMMENDATION_PATTERN.test(input.message)) {
      return buildTravelReply(input.preferences);
    }

    if (SHOPPING_RECOMMENDATION_PATTERN.test(input.message)) {
      return buildShoppingReply(input.preferences);
    }

    return null;
  }

  return buildFoodReply(input.preferences);
}

function buildFoodRefinement(input: {
  message: string;
  preferences: PreferenceSnapshot;
  pending: RecommendationPlan;
}): ChatTurnResult {
  const signals = present([input.preferences.city, input.preferences.cuisine, input.preferences.budget, input.message]);
  const options = [
    {
      label: "一人食快餐或小馆",
      rationale: "更贴近一个人吃、想快一点的诉求",
      nextAction: "search_food_options" as const
    },
    {
      label: "出餐更快的简餐方案",
      rationale: "优先减少等待时间",
      nextAction: "search_food_options" as const
    },
    {
      label: "预算内的稳妥工作餐",
      rationale: "保持口味和预算约束不变",
      nextAction: "search_food_options" as const
    }
  ];
  const followUpQuestion = "如果你愿意，我下一步可以继续按距离、商圈，或者是否能外卖来继续细化。";

  return {
    mode: "chat",
    riskLevel: "low",
    requiresConfirmation: false,
    plan: ["读取上一轮 recommendation 上下文", "结合用户刚补充的偏好收窄候选", "返回 refined recommendation"],
    reply: `收到，你刚补充的是“${input.message}”。我会把它理解成更偏向一个人吃、快一点。基于这个方向，我把候选收成 3 个：1. ${options[0].label}，${options[0].rationale}；2. ${options[1].label}，${options[1].rationale}；3. ${options[2].label}，${options[2].rationale}。 ${followUpQuestion}`,
    recommendation: {
      domain: input.pending.domain,
      options,
      followUpQuestion,
      preferenceSignals: signals
    },
    nextContext: null
  };
}

function buildTravelRefinement(input: {
  message: string;
  preferences: PreferenceSnapshot;
  pending: RecommendationPlan;
}): ChatTurnResult {
  const signals = present([input.preferences.city, input.preferences.transport, input.preferences.budget, input.message]);
  const transport = input.preferences.transport ?? "高效交通方式";
  const options = [
    {
      label: `${transport}直达优先`,
      rationale: "更贴近已给出的出发地和时间信息",
      nextAction: "search_travel_options" as const
    },
    {
      label: "成本更稳的早间方案",
      rationale: "优先兼顾预算和准点性",
      nextAction: "search_travel_options" as const
    },
    {
      label: "到站后衔接更省心的路线",
      rationale: "减少换乘和不确定性",
      nextAction: "search_travel_options" as const
    }
  ];
  const followUpQuestion = "如果你愿意，我下一步可以继续按返程时间、是否接受换乘，或者到站后的打车/地铁衔接来继续细化。";

  return {
    mode: "chat",
    riskLevel: "low",
    requiresConfirmation: false,
    plan: ["读取上一轮 recommendation 上下文", "结合用户刚补充的路线细节收窄候选", "返回 refined recommendation"],
    reply: `收到，你刚补充的是“${input.message}”。我会把它理解成更明确的出发地、目的地和时间窗口。基于这个方向，我把候选收成 3 个：1. ${options[0].label}，${options[0].rationale}；2. ${options[1].label}，${options[1].rationale}；3. ${options[2].label}，${options[2].rationale}。 ${followUpQuestion}`,
    recommendation: {
      domain: input.pending.domain,
      options,
      followUpQuestion,
      preferenceSignals: signals
    },
    nextContext: null
  };
}

function buildShoppingRefinement(input: {
  message: string;
  preferences: PreferenceSnapshot;
  pending: RecommendationPlan;
}): ChatTurnResult {
  const signals = present([input.preferences.shopping, input.preferences.budget, input.message]);
  const shopping = input.preferences.shopping ?? "目标品类";
  const options = [
    {
      label: `更偏通勤优先的${shopping}`,
      rationale: "优先照顾日常背负和使用频率",
      nextAction: "search_shopping_options" as const
    },
    {
      label: "容量更强的版本",
      rationale: "更贴近你刚强调的容量诉求",
      nextAction: "search_shopping_options" as const
    },
    {
      label: "在通勤与外观之间做平衡",
      rationale: "保留一定风格感，同时不牺牲实用性",
      nextAction: "search_shopping_options" as const
    }
  ];
  const followUpQuestion = "如果你愿意，我下一步可以继续按尺寸、材质，或者是否需要电脑仓来继续细化。";

  return {
    mode: "chat",
    riskLevel: "low",
    requiresConfirmation: false,
    plan: ["读取上一轮 recommendation 上下文", "结合用户刚补充的购物优先级收窄候选", "返回 refined recommendation"],
    reply: `收到，你刚补充的是“${input.message}”。我会把它理解成更偏向通勤和容量。基于这个方向，我把候选收成 3 个：1. ${options[0].label}，${options[0].rationale}；2. ${options[1].label}，${options[1].rationale}；3. ${options[2].label}，${options[2].rationale}。 ${followUpQuestion}`,
    recommendation: {
      domain: input.pending.domain,
      options,
      followUpQuestion,
      preferenceSignals: signals
    },
    nextContext: null
  };
}

export function refineLifestyleRecommendation(input: {
  message: string;
  pending: RecommendationPlan;
  preferences: PreferenceSnapshot;
}): ChatTurnResult | null {
  if (input.pending.domain === "food") {
    return buildFoodRefinement(input);
  }

  if (input.pending.domain === "travel") {
    return buildTravelRefinement(input);
  }

  if (input.pending.domain === "shopping") {
    return buildShoppingRefinement(input);
  }

  return null;
}
