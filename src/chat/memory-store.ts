import type { Database } from "../db/client";
import { getSharedDatabase } from "../db/shared";

export type PreferenceSnapshot = {
  city?: string;
  cuisine?: string;
  budget?: string;
  transport?: string;
  shopping?: string;
};

export type PreferenceStore = {
  observeFromMessage: (message: string) => void;
  recall: () => PreferenceSnapshot;
};

const CITY_CANDIDATES = ["上海", "北京", "深圳", "广州", "杭州", "成都", "苏州", "南京"] as const;
const CUISINE_CANDIDATES = [
  "川菜",
  "火锅",
  "粤菜",
  "湘菜",
  "日料",
  "韩餐",
  "烧烤",
  "轻食",
  "面食",
  "咖啡"
] as const;
const TRANSPORT_CANDIDATES = ["高铁", "地铁", "打车", "公交", "自驾", "飞机", "火车", "骑行"] as const;
const SHOPPING_CANDIDATES = ["双肩包", "耳机", "显示器", "键盘", "鼠标", "运动鞋", "外套", "手机"] as const;
const FOOD_CONTEXT_PATTERN = /(吃|餐|馆|店|外卖|口味|川菜|火锅|粤菜|湘菜|日料|韩餐|烧烤|轻食|咖啡)/i;
const TRAVEL_CONTEXT_PATTERN = /(出行|去|高铁|地铁|打车|公交|自驾|飞机|火车|骑行|交通方式)/i;
const SHOPPING_CONTEXT_PATTERN = /(买|购物|双肩包|耳机|显示器|键盘|鼠标|运动鞋|外套|手机|通勤包)/i;
const BUDGET_PATTERN = /预算\s*([0-9]+)\s*(以内|以下)?|([0-9]+)\s*(元|块)\s*(以内|以下)?/i;

function detectCity(message: string) {
  return CITY_CANDIDATES.find((candidate) => message.includes(candidate));
}

function detectCuisine(message: string) {
  return CUISINE_CANDIDATES.find((candidate) => message.includes(candidate));
}

function detectTransport(message: string) {
  return TRANSPORT_CANDIDATES.find((candidate) => message.includes(candidate));
}

function detectShopping(message: string) {
  return SHOPPING_CANDIDATES.find((candidate) => message.includes(candidate));
}

function detectBudget(message: string) {
  const matched = message.match(BUDGET_PATTERN);
  if (!matched) {
    return undefined;
  }

  const numeric = matched[1] ?? matched[3];
  const suffix = matched[2] ?? matched[5] ?? "";
  if (!numeric) {
    return undefined;
  }

  return `${numeric}${suffix}`.trim();
}

function pickTop(counter: Map<string, number>) {
  let topValue: string | undefined;
  let topCount = -1;

  for (const [value, count] of counter.entries()) {
    if (count >= topCount) {
      topValue = value;
      topCount = count;
    }
  }

  return topValue;
}

export function createInMemoryPreferenceStore(): PreferenceStore {
  const cityCounts = new Map<string, number>();
  const cuisineCounts = new Map<string, number>();
  const budgetCounts = new Map<string, number>();
  const transportCounts = new Map<string, number>();
  const shoppingCounts = new Map<string, number>();

  function bump(counter: Map<string, number>, value: string | undefined) {
    if (!value) {
      return;
    }

    const next = (counter.get(value) ?? 0) + 1;
    counter.delete(value);
    counter.set(value, next);
  }

  return {
    observeFromMessage(message) {
      if (FOOD_CONTEXT_PATTERN.test(message)) {
        bump(cityCounts, detectCity(message));
        bump(cuisineCounts, detectCuisine(message));
        bump(budgetCounts, detectBudget(message));
      }

      if (TRAVEL_CONTEXT_PATTERN.test(message)) {
        bump(cityCounts, detectCity(message));
        bump(transportCounts, detectTransport(message));
        bump(budgetCounts, detectBudget(message));
      }

      if (SHOPPING_CONTEXT_PATTERN.test(message)) {
        bump(shoppingCounts, detectShopping(message));
        bump(budgetCounts, detectBudget(message));
      }
    },
    recall() {
      return {
        city: pickTop(cityCounts),
        cuisine: pickTop(cuisineCounts),
        budget: pickTop(budgetCounts),
        transport: pickTop(transportCounts),
        shopping: pickTop(shoppingCounts)
      };
    }
  };
}

function observeParsedPreferences(
  message: string,
  write: (
    category: "city" | "cuisine" | "budget" | "transport" | "shopping",
    value: string
  ) => void
) {
  if (FOOD_CONTEXT_PATTERN.test(message)) {
    const city = detectCity(message);
    const cuisine = detectCuisine(message);
    const budget = detectBudget(message);

    if (city) {
      write("city", city);
    }
    if (cuisine) {
      write("cuisine", cuisine);
    }
    if (budget) {
      write("budget", budget);
    }
  }

  if (TRAVEL_CONTEXT_PATTERN.test(message)) {
    const city = detectCity(message);
    const transport = detectTransport(message);
    const budget = detectBudget(message);

    if (city) {
      write("city", city);
    }
    if (transport) {
      write("transport", transport);
    }
    if (budget) {
      write("budget", budget);
    }
  }

  if (SHOPPING_CONTEXT_PATTERN.test(message)) {
    const shopping = detectShopping(message);
    const budget = detectBudget(message);

    if (shopping) {
      write("shopping", shopping);
    }
    if (budget) {
      write("budget", budget);
    }
  }
}

export function createPersistentPreferenceStore(db: Database): PreferenceStore {
  return {
    observeFromMessage(message) {
      observeParsedPreferences(message, (category, value) => {
        db.incrementPreference({
          category,
          value
        });
      });
    },
    recall() {
      const preferences = db.listPreferences();
      return {
        city: preferences.find((record) => record.category === "city")?.value,
        cuisine: preferences.find((record) => record.category === "cuisine")?.value,
        budget: preferences.find((record) => record.category === "budget")?.value,
        transport: preferences.find((record) => record.category === "transport")?.value,
        shopping: preferences.find((record) => record.category === "shopping")?.value
      };
    }
  };
}

let sharedPreferenceStore: PreferenceStore | undefined;

export function getSharedPreferenceStore() {
  if (!sharedPreferenceStore) {
    sharedPreferenceStore = createPersistentPreferenceStore(getSharedDatabase());
  }

  return sharedPreferenceStore;
}
