import { describe, expect, test } from "vitest";

import {
  buildGithubTrendingUrl,
  parseGithubTrendingHtml
} from "../../src/discovery/github";

describe("github trending parser", () => {
  test("only extracts the repository heading link instead of sponsor links", () => {
    const cards = parseGithubTrendingHtml(`
      <article class="Box-row">
        <h2 class="h3 lh-condensed">
          <a href="/microsoft/typescript">
            microsoft / typescript
          </a>
        </h2>
        <div>
          <a href="/sponsors/msitarzewski">Sponsor</a>
        </div>
        <p>TypeScript is a language for application-scale JavaScript.</p>
        <span itemprop="programmingLanguage">TypeScript</span>
        <a href="/microsoft/typescript/stargazers">99,000</a>
      </article>
    `);

    expect(cards).toHaveLength(1);
    expect(cards[0]?.id).toBe("github:microsoft/typescript");
    expect(cards[0]?.url).toBe("https://github.com/microsoft/typescript");
  });

  test("extracts repository description from trending cards even when p has attributes", () => {
    const cards = parseGithubTrendingHtml(`
      <article class="Box-row">
        <h2 class="h3 lh-condensed">
          <a href="/msitarzewski/agency-agents">
            msitarzewski / agency-agents
          </a>
        </h2>
        <p class="col-9 color-fg-muted my-1 pr-4">
          Multi-agent orchestration toolkit for real workflows.
        </p>
        <span itemprop="programmingLanguage">Shell</span>
        <a href="/msitarzewski/agency-agents/stargazers">12,000</a>
      </article>
    `);

    expect(cards[0]?.summary).toBe("Multi-agent orchestration toolkit for real workflows.");
  });

  test("builds github trending urls for daily weekly and monthly", () => {
    expect(buildGithubTrendingUrl("daily")).toBe("https://github.com/trending?since=daily");
    expect(buildGithubTrendingUrl("weekly")).toBe("https://github.com/trending?since=weekly");
    expect(buildGithubTrendingUrl("monthly")).toBe("https://github.com/trending?since=monthly");
  });
});
