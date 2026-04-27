import { describe, expect, test } from "vitest";

import { analyzeUserIntent } from "../../src/chat/intent-analyzer";

describe("analyzeUserIntent", () => {
  test("infers a known taobao seed url for structured ecommerce extraction requests", async () => {
    const result = await analyzeUserIntent({
      message: "爬取淘宝爆款商品，以表格显示呈现。包含商品名 链接地址 价格 销量"
    });

    expect(result.agent).toBe("browser_crawl");
    expect(result.taskType).toBe("public_page_crawl");
    expect(result.slots.outputFormat).toBe("table");
    expect(result.slots.fields).toEqual(["商品名", "链接地址", "价格", "销量"]);
    expect(result.slots.seedUrl).toBe("https://www.taobao.com");
    expect(result.missingSlots).toEqual([]);
    expect(result.needsClarification).toBe(false);
    expect(result.diagnostics?.chosenBy).toBe("fallback:known_site_seed_url:browser_crawl");
  });

  test("still asks for a seed url when the site is not recognizable", async () => {
    const result = await analyzeUserIntent({
      message: "抓取热门商品，以表格显示呈现。包含商品名 链接地址 价格 销量"
    });

    expect(result.agent).toBe("browser_crawl");
    expect(result.missingSlots).toContain("seedUrl");
    expect(result.needsClarification).toBe(true);
  });

  test("resumes a pending browser_crawl task when the user replies with a bare domain", async () => {
    const result = await analyzeUserIntent(
      {
        message: "www.taobao.com",
        context: {
          pendingTask: {
            agent: "browser_crawl",
            taskType: "ecommerce_listing_extract",
            confidence: 0.94,
            riskLevel: "low",
            summary: "抓取列表页并结构化输出",
            slots: {
              outputFormat: "table",
              fields: ["商品名", "链接地址", "价格", "销量"]
            },
            missingSlots: ["seedUrl"],
            needsClarification: true,
            clarifyingQuestions: ["请提供入口页 URL，例如搜索结果页、榜单页或店铺商品页。"],
            status: "collecting"
          }
        }
      },
      {
        inferWithLlm: async () => null
      }
    );

    expect(result.agent).toBe("browser_crawl");
    expect(result.slots.seedUrl).toBe("https://www.taobao.com");
    expect(result.missingSlots).toEqual([]);
    expect(result.needsClarification).toBe(false);
    expect(result.diagnostics?.chosenBy).toBe("fallback:pending_task_slot_fill:browser_crawl");
  });

  test("resumes a pending browser_extract task when the user replies with a url", async () => {
    const result = await analyzeUserIntent(
      {
        message: "https://example.com/docs",
        context: {
          pendingTask: {
            agent: "browser_extract",
            taskType: "public_page_extract",
            confidence: 0.82,
            riskLevel: "low",
            summary: "抓取单个公开网页",
            slots: {},
            missingSlots: ["url"],
            needsClarification: true,
            clarifyingQuestions: ["请提供要提取的网页 URL。"],
            status: "collecting"
          }
        }
      },
      {
        inferWithLlm: async () => null
      }
    );

    expect(result.agent).toBe("browser_extract");
    expect(result.slots.url).toBe("https://example.com/docs");
    expect(result.missingSlots).toEqual([]);
    expect(result.needsClarification).toBe(false);
  });

  test("resumes a pending browser_crawl task when the user authorizes automatic ai news source selection", async () => {
    const result = await analyzeUserIntent(
      {
        message: "我希望你自己获取聚合ai新闻的网站进行抓取",
        context: {
          pendingTask: {
            agent: "browser_crawl",
            taskType: "news_collection",
            confidence: 0.93,
            riskLevel: "low",
            summary: "抓取最新 AI 新闻",
            slots: {
              outputFormat: "table",
              topic: "ai_news"
            },
            missingSlots: ["seedUrl"],
            needsClarification: true,
            clarifyingQuestions: ["请提供一个起始网址（seedUrl）"],
            suggestedAction: "ask",
            status: "collecting"
          }
        }
      },
      {
        inferWithLlm: async () => null
      }
    );

    expect(result.agent).toBe("browser_crawl");
    expect(result.slots.seedUrl).toBe("https://www.artificialintelligence-news.com/");
    expect(result.missingSlots).toEqual([]);
    expect(result.needsClarification).toBe(false);
    expect(result.suggestedAction).toBe("handoff");
  });

  test("asks for required browser_extract slots from child-agent contracts instead of falling back to chat", async () => {
    const result = await analyzeUserIntent(
      {
        message: "提取网页正文并总结重点",
        availableAgentContracts: [
          {
            agentType: "browser_extract",
            targetId: "browser_extract",
            requiredSlots: ["url"],
            outputKinds: ["report"],
            allowedTools: ["browser.extract"],
            handoffMode: "direct",
            routingHints: ["链接页面", "单页", "页面总结"]
          }
        ]
      },
      {
        inferWithLlm: async () => null
      }
    );

    expect(result.agent).toBe("browser_extract");
    expect(result.missingSlots).toEqual(["url"]);
    expect(result.needsClarification).toBe(true);
    expect(result.clarifyingQuestions[0]).toContain("URL");
  });

  test("derives browser_crawl missing slots from child-agent contracts", async () => {
    const result = await analyzeUserIntent(
      {
        message: "抓取热门商品，以表格显示呈现。包含商品名 链接地址 价格 销量",
        availableAgentContracts: [
          {
            agentType: "browser_crawl",
            targetId: "browser_crawl",
            requiredSlots: ["seedUrl", "maxPages"],
            outputKinds: ["report", "table", "json"],
            allowedTools: ["browser.extract", "browser.crawl"],
            handoffMode: "direct",
            routingHints: ["多页面", "子链接", "分页", "列表页", "批量"]
          }
        ]
      },
      {
        inferWithLlm: async () => null
      }
    );

    expect(result.agent).toBe("browser_crawl");
    expect(result.missingSlots).toEqual(["seedUrl", "maxPages"]);
    expect(result.needsClarification).toBe(true);
  });

  test("uses contract routing hints to infer browser_extract when legacy patterns do not match", async () => {
    const result = await analyzeUserIntent(
      {
        message: "帮我看看这个链接页面 https://example.com/about 并总结一下",
        availableAgentContracts: [
          {
            agentType: "browser_extract",
            targetId: "browser_extract",
            requiredSlots: ["url"],
            outputKinds: ["report"],
            allowedTools: ["browser.extract"],
            handoffMode: "direct",
            routingHints: ["链接页面", "单页", "页面总结"]
          }
        ]
      },
      {
        inferWithLlm: async () => null
      }
    );

    expect(result.agent).toBe("browser_extract");
    expect(result.slots.url).toBe("https://example.com/about");
    expect(result.needsClarification).toBe(false);
    expect(result.diagnostics?.chosenBy).toBe("fallback:contract_hint:browser_extract");
    expect(result.diagnostics?.reasoningSummary).toContain("routingHints");
  });

  test("uses contract routing hints to infer browser_crawl for pagination-style requests", async () => {
    const result = await analyzeUserIntent(
      {
        message: "把这个站的分页列表整理成表格",
        availableAgentContracts: [
          {
            agentType: "browser_crawl",
            targetId: "browser_crawl",
            requiredSlots: ["seedUrl"],
            outputKinds: ["report", "table", "json"],
            allowedTools: ["browser.extract", "browser.crawl"],
            handoffMode: "direct",
            routingHints: ["多页面", "子链接", "分页", "列表页", "批量"]
          }
        ]
      },
      {
        inferWithLlm: async () => null
      }
    );

    expect(result.agent).toBe("browser_crawl");
    expect(result.missingSlots).toEqual(["seedUrl"]);
    expect(result.needsClarification).toBe(true);
  });

  test("uses contract routing hints to infer report tasks even when legacy report pattern does not match", async () => {
    const result = await analyzeUserIntent(
      {
        message: "帮我做一份行业研判文档，重点看竞争格局和进入机会",
        availableAgentContracts: [
          {
            agentType: "report",
            targetId: "report",
            requiredSlots: [],
            outputKinds: ["report"],
            allowedTools: ["llm.report"],
            handoffMode: "direct",
            routingHints: ["研判", "分析文档", "研究报告"]
          }
        ]
      },
      {
        inferWithLlm: async () => null
      }
    );

    expect(result.agent).toBe("report");
    expect(result.taskType).toBe("report_generation");
    expect(result.needsClarification).toBe(false);
  });

  test("uses llm output when structured intent inference succeeds", async () => {
    const result = await analyzeUserIntent(
      {
        message: "帮我抓这个商品列表并导出 json"
      },
      {
        inferWithLlm: async () => ({
          agent: "browser_crawl",
          taskType: "listing_extract",
          confidence: 0.96,
          riskLevel: "low",
          summary: "抓取商品列表并输出 json",
          slots: {
            outputFormat: "json",
            seedUrl: "https://example.com/list"
          },
          missingSlots: [],
          needsClarification: false,
          clarifyingQuestions: []
        })
      }
    );

    expect(result.agent).toBe("browser_crawl");
    expect(result.slots.outputFormat).toBe("json");
    expect(result.missingSlots).toEqual([]);
    expect(result.needsClarification).toBe(false);
    expect(result.diagnostics?.source).toBe("llm");
    expect(result.diagnostics?.chosenBy).toBe("llm");
  });

  test("repairs llm crawl results with a known-site seed url when the model omits it", async () => {
    const result = await analyzeUserIntent(
      {
        message: "抓取淘宝最热商品top10"
      },
      {
        inferWithLlm: async () => ({
          agent: "browser_crawl",
          taskType: "ecommerce_listing_extract",
          confidence: 0.95,
          riskLevel: "low",
          summary: "抓取淘宝最热商品",
          slots: {
            outputFormat: "table",
            fields: ["商品名", "链接地址", "价格", "销量"]
          },
          missingSlots: ["seedUrl"],
          needsClarification: true,
          clarifyingQuestions: ["请提供淘宝“最热商品”对应的起始页面链接（seedUrl），我才能开始抓取 Top 10。"]
        })
      }
    );

    expect(result.agent).toBe("browser_crawl");
    expect(result.taskType).toBe("public_page_crawl");
    expect(result.slots.seedUrl).toBe("https://www.taobao.com");
    expect(result.missingSlots).toEqual([]);
    expect(result.needsClarification).toBe(false);
    expect(result.diagnostics?.chosenBy).toBe("llm:repaired:known_site_seed_url");
  });

  test("passes the full skill registry summary into llm inference input", async () => {
    let capturedInput:
      | {
          message: string;
          availableSkills?: Array<{
            id: string;
            name: string;
          }>;
        }
      | undefined;

    await analyzeUserIntent(
      {
        message: "现在有哪些 skill 可以用",
        availableSkills: [
          {
            id: "find-skills",
            name: "find-skills",
            description: "List project skills",
            triggers: ["skill", "技能"],
            layer: "system",
            riskLevel: "low",
            requiresTools: []
          },
          {
            id: "hot-videos",
            name: "hot-videos",
            description: "Collect hot videos",
            triggers: ["最火的视频"],
            layer: "business",
            riskLevel: "low",
            requiresTools: []
          }
        ]
      },
      {
        inferWithLlm: async (input) => {
          capturedInput = input as typeof capturedInput;
          return null;
        }
      }
    );

    expect(capturedInput?.availableSkills?.map((skill) => skill.id)).toEqual([
      "find-skills",
      "hot-videos"
    ]);
  });

  test("can infer a skill task from available skill summaries even without a pre-matched skill", async () => {
    const result = await analyzeUserIntent(
      {
        message: "现在有哪些 skill 可以用",
        availableSkills: [
          {
            id: "find-skills",
            name: "find-skills",
            description: "List project skills",
            triggers: ["skill", "技能"],
            layer: "system",
            riskLevel: "low",
            requiresTools: []
          }
        ]
      },
      {
        inferWithLlm: async () => null
      }
    );

    expect(result.agent).toBe("skill_task");
    expect(result.matchedSkillId).toBe("find-skills");
  });

  test("can infer a skill task from skill description summary when triggers do not match", async () => {
    const result = await analyzeUserIntent(
      {
        message: "帮我把这个多步骤项目拆解成执行计划",
        availableSkills: [
          {
            id: "planning-with-files",
            name: "planning-with-files",
            description: "适用于拆解多步骤项目、规划执行阶段和跟踪进度。",
            triggers: ["plan-files"],
            layer: "system",
            riskLevel: "low",
            requiresTools: []
          }
        ]
      },
      {
        inferWithLlm: async () => null
      }
    );

    expect(result.agent).toBe("skill_task");
    expect(result.matchedSkillId).toBe("planning-with-files");
    expect(result.diagnostics?.chosenBy).toBe("fallback:skill_summary:planning-with-files");
    expect(result.diagnostics?.reasoningSummary).toContain("skill summary");
  });

  test("keeps discussion-style routing questions in chat instead of forcing execution", async () => {
    const result = await analyzeUserIntent(
      {
        message: "淘宝列表抓取更适合 browser_crawl 还是 browser_extract？帮我分析一下取舍"
      },
      {
        inferWithLlm: async () => null
      }
    );

    expect(result.agent).toBe("chat");
    expect(result.suggestedAction).toBe("stay_in_chat");
    expect(result.summary).toContain("讨论");
  });

  test("records rejected fallback candidates for internal debugging", async () => {
    const result = await analyzeUserIntent(
      {
        message: "帮我做一份行业研判文档，顺便看看 skill 能不能处理",
        availableSkills: [
          {
            id: "find-skills",
            name: "find-skills",
            description: "List project skills",
            triggers: ["skill", "技能"],
            layer: "system",
            riskLevel: "low",
            requiresTools: []
          }
        ],
        availableAgentContracts: [
          {
            agentType: "report",
            targetId: "report",
            requiredSlots: [],
            outputKinds: ["report"],
            allowedTools: ["llm.report"],
            handoffMode: "direct",
            routingHints: ["研判", "分析文档", "研究报告"]
          }
        ]
      },
      {
        inferWithLlm: async () => null
      }
    );

    expect(result.agent).toBe("report");
    expect(result.diagnostics?.rejectedCandidates).toContain("skill:find-skills");
    expect(result.diagnostics?.candidateAgents).toEqual(["report"]);
    expect(result.diagnostics?.candidateSkills).toEqual(["find-skills"]);
  });

  test("passes child agent contract summaries into llm inference input", async () => {
    let capturedInput:
      | {
          availableAgentContracts?: Array<{
            agentType: string;
            targetId: string;
          }>;
        }
      | undefined;

    await analyzeUserIntent(
      {
        message: "帮我抓取一个网页并继续分析子链接",
        availableAgentContracts: [
          {
            agentType: "browser_extract",
            targetId: "browser_extract",
            requiredSlots: ["url"],
            outputKinds: ["report"],
            allowedTools: ["browser.extract"],
            handoffMode: "direct",
            routingHints: ["链接页面", "单页", "页面总结"]
          },
          {
            agentType: "browser_crawl",
            targetId: "browser_crawl",
            requiredSlots: ["seedUrl"],
            outputKinds: ["report", "table", "json"],
            allowedTools: ["browser.extract", "browser.crawl"],
            handoffMode: "direct",
            routingHints: ["多页面", "子链接", "分页", "列表页", "批量"]
          }
        ]
      },
      {
        inferWithLlm: async (input) => {
          capturedInput = input as typeof capturedInput;
          return null;
        }
      }
    );

    expect(capturedInput?.availableAgentContracts?.map((entry) => entry.targetId)).toEqual([
      "browser_extract",
      "browser_crawl"
    ]);
  });

  test("passes decision-policy skill instructions into llm inference input", async () => {
    let capturedInput:
      | {
          packet?: {
            hints?: {
              directiveKind?: string;
            };
          };
          decisionPolicy?: {
            id: string;
            instructions: string;
          };
        }
      | undefined;

    await analyzeUserIntent(
      {
        message: "帮我分析这个任务下一步怎么做",
        decisionPolicy: {
          id: "decision-policy",
          name: "decision-policy",
          description: "Guide the main agent's routing choices",
          layer: "system",
          triggers: ["决策"],
          path: "/tmp/skills/system/decision-policy/SKILL.md",
          directory: "/tmp/skills/system/decision-policy",
          resources: [],
          riskLevel: "low",
          requiresTools: [],
          metadata: {},
          instructions: "Ask for missing required slots before execution."
        }
      },
      {
        inferWithLlm: async (input) => {
          capturedInput = input as typeof capturedInput;
          return null;
        }
      }
    );

    expect(capturedInput?.packet?.hints?.directiveKind).toBeTruthy();
    expect(capturedInput?.decisionPolicy?.id).toBe("decision-policy");
    expect(capturedInput?.decisionPolicy?.instructions).toContain("missing required slots");
  });
});
