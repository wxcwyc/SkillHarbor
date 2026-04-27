import { describe, expect, test } from "vitest";

import { prepareMessagePacket } from "../../src/chat/preflight";

describe("prepareMessagePacket", () => {
  test("normalizes bare domains into url candidates during preflight", () => {
    const packet = prepareMessagePacket({
      message: "请抓取 www.taobao.com 这个入口页"
    });

    expect(packet.message).toBe("请抓取 www.taobao.com 这个入口页");
    expect(packet.hints.urlCandidate).toBe("https://www.taobao.com");
    expect(packet.hints.directiveKind).toBe("execution");
  });

  test("infers known-site seed urls and structured output hints before decision routing", () => {
    const packet = prepareMessagePacket({
      message: "爬取淘宝爆款商品，以表格显示呈现。包含商品名 链接地址 价格 销量"
    });

    expect(packet.hints.knownSiteSeedUrl).toBe("https://www.taobao.com");
    expect(packet.hints.outputFormat).toBe("table");
    expect(packet.hints.requestedFields).toEqual(["商品名", "链接地址", "价格", "销量"]);
    expect(packet.hints.directiveKind).toBe("execution");
  });

  test("surfaces pending-task slot continuation hints without finalizing routing", () => {
    const packet = prepareMessagePacket({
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
    });

    expect(packet.hints.pendingTaskSlotFill).toEqual({
      url: "https://example.com/docs"
    });
    expect(packet.hints.pendingTaskContinuation?.agent).toBe("browser_extract");
  });

  test("keeps discussion-only risk topics out of high-risk execution mode", () => {
    const packet = prepareMessagePacket({
      message: "解释一下为什么登录态抓取风险高"
    });

    expect(packet.hints.directiveKind).toBe("conversation");
    expect(packet.hints.riskLevel).toBe("low");
  });

  test("fills a default ai news seed when the user allows automatic public source selection", () => {
    const packet = prepareMessagePacket({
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
    });

    expect(packet.hints.seedUrlCandidate).toBe("https://www.artificialintelligence-news.com/");
    expect(packet.hints.pendingTaskSlotFill).toEqual({
      outputFormat: "table",
      topic: "ai_news",
      seedUrl: "https://www.artificialintelligence-news.com/"
    });
  });

  test("uses recent reference url from context when current message has no explicit url", () => {
    const packet = prepareMessagePacket({
      message: "请详细解析这个仓库",
      context: {
        recentReference: {
          lastUrl: "https://github.com/acme/rocket",
          lastGithubRepoUrl: "https://github.com/acme/rocket"
        }
      }
    });

    expect(packet.hints.urlCandidate).toBe("https://github.com/acme/rocket");
    expect(packet.hints.seedUrlCandidate).toBe("https://github.com/acme/rocket");
  });
});
