import React from "react";
import Link from "next/link";
import { Panel, SignalDeck } from "../signal-deck";
import type { ListParsedGithubProjectsResult } from "../../rankings/item-detail-store";

type ParsedProjectsViewProps = {
  data: ListParsedGithubProjectsResult;
};

function clampSummary(text: string, maxLength = 110) {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (normalized.length <= maxLength) {
    return normalized;
  }

  return `${normalized.slice(0, maxLength).trimEnd()}...`;
}

function formatStars(stars: number) {
  return new Intl.NumberFormat("en-US").format(stars);
}

function formatDate(value: string | undefined) {
  if (!value) {
    return "unknown";
  }

  const epoch = Date.parse(value);
  if (Number.isNaN(epoch)) {
    return "unknown";
  }

  return new Date(epoch).toISOString().slice(0, 10);
}

function hasAnyFilter(data: ListParsedGithubProjectsResult) {
  return Boolean(data.appliedLanguage || data.appliedProjectType);
}

function buildAppliedFilterLabel(data: ListParsedGithubProjectsResult) {
  const language = data.appliedLanguage ?? "全部语言";
  const projectType = data.appliedProjectType ?? "全部类型";
  return `当前筛选：${language} / ${projectType}`;
}

function normalizeTotalPages(totalPages: number) {
  return Math.max(1, totalPages);
}

function getCurrentPage(data: ListParsedGithubProjectsResult) {
  const totalPages = normalizeTotalPages(data.totalPages);
  return Math.min(Math.max(data.page, 1), totalPages);
}

function buildQuery(input: {
  page?: number;
  language?: string;
  projectType?: string;
}) {
  const params = new URLSearchParams();

  if (input.page && input.page > 1) {
    params.set("page", String(input.page));
  }
  if (input.language) {
    params.set("language", input.language);
  }
  if (input.projectType) {
    params.set("type", input.projectType);
  }

  const query = params.toString();
  return query ? `/projects?${query}` : "/projects";
}

function buildFilterHref(input: {
  selectedLanguage?: string;
  selectedProjectType?: string;
  change?: {
    language?: string;
    projectType?: string;
  };
}) {
  const language =
    input.change && "language" in input.change
      ? input.change.language
      : input.selectedLanguage;
  const projectType =
    input.change && "projectType" in input.change
      ? input.change.projectType
      : input.selectedProjectType;

  return buildQuery({
    page: 1,
    language,
    projectType
  });
}

function buildCardMeta(item: ListParsedGithubProjectsResult["items"][number]) {
  const meta = [`Stars ${formatStars(item.stars)}`];

  if (item.language) {
    meta.push(item.language);
  }
  if (item.projectType) {
    meta.push(item.projectType);
  }
  meta.push(`Updated ${formatDate(item.sourcePushedAt ?? item.sourceUpdatedAt)}`);

  return meta;
}

export function ParsedProjectsView({ data }: ParsedProjectsViewProps) {
  const totalPages = normalizeTotalPages(data.totalPages);
  const currentPage = getCurrentPage(data);
  const hasPrevious = currentPage > 1;
  const hasNext = currentPage < totalPages;
  const startRank = (currentPage - 1) * data.pageSize;
  const clearFilterHref = buildQuery({
    page: 1
  });

  return (
    <SignalDeck
      eyebrow="Parsed Projects"
      title="解析项目库"
      lede="优先看高星项目，再按项目类型和语言收窄范围。列表按 Stars 从高到低，筛选与分页全部在服务端执行。"
    >
      <Panel title="数据概览">
        <div className="parsed-summary-grid">
          <article className="parsed-summary-card">
            <p className="parsed-summary-label">已解析项目总数</p>
            <p className="parsed-summary-value">{data.total}</p>
          </article>
          <article className="parsed-summary-card">
            <p className="parsed-summary-label">当前页 / 总页数</p>
            <p className="parsed-summary-value">
              {currentPage} / {totalPages}
            </p>
          </article>
          <article className="parsed-summary-card">
            <p className="parsed-summary-label">每页数量</p>
            <p className="parsed-summary-value">{data.pageSize}</p>
          </article>
        </div>
      </Panel>

      <Panel title="筛选器">
        <p className="parsed-filter-caption">{buildAppliedFilterLabel(data)}</p>
        <div className="parsed-filter-grid">
          <div>
            <p className="parsed-filter-title">项目类型</p>
            <div className="meta-row">
              <Link
                href={buildFilterHref({
                  selectedLanguage: data.appliedLanguage,
                  selectedProjectType: data.appliedProjectType,
                  change: { projectType: undefined }
                })}
                className={!data.appliedProjectType ? "meta-chip active-chip" : "meta-chip"}
                aria-current={!data.appliedProjectType ? "page" : undefined}
              >
                全部
              </Link>
              {data.availableProjectTypes.map((value) => (
                <Link
                  key={value}
                  href={buildFilterHref({
                    selectedLanguage: data.appliedLanguage,
                    selectedProjectType: data.appliedProjectType,
                    change: { projectType: value }
                  })}
                  className={data.appliedProjectType === value ? "meta-chip active-chip" : "meta-chip"}
                  aria-current={data.appliedProjectType === value ? "page" : undefined}
                >
                  {value}
                </Link>
              ))}
            </div>
          </div>
          <div>
            <p className="parsed-filter-title">编程语言</p>
            <div className="meta-row">
              <Link
                href={buildFilterHref({
                  selectedLanguage: data.appliedLanguage,
                  selectedProjectType: data.appliedProjectType,
                  change: { language: undefined }
                })}
                className={!data.appliedLanguage ? "meta-chip active-chip" : "meta-chip"}
                aria-current={!data.appliedLanguage ? "page" : undefined}
              >
                全部
              </Link>
              {data.availableLanguages.map((value) => (
                <Link
                  key={value}
                  href={buildFilterHref({
                    selectedLanguage: data.appliedLanguage,
                    selectedProjectType: data.appliedProjectType,
                    change: { language: value }
                  })}
                  className={data.appliedLanguage === value ? "meta-chip active-chip" : "meta-chip"}
                  aria-current={data.appliedLanguage === value ? "page" : undefined}
                >
                  {value}
                </Link>
              ))}
            </div>
          </div>
        </div>
        {hasAnyFilter(data) ? (
          <div className="parsed-filter-tools">
            <Link href={clearFilterHref} className="meta-chip">
              清空筛选
            </Link>
          </div>
        ) : null}
      </Panel>

      {data.items.length > 0 ? (
        <section className="parsed-project-section" aria-label="项目列表">
          <p className="parsed-result-lede">
            共 {data.total} 个已解析项目，当前第 {currentPage} / {totalPages} 页。
          </p>
          <div className="parsed-project-list" role="list">
            {data.items.map((item, index) => (
              <article className="parsed-project-card" key={item.itemId} role="listitem">
                <div className="parsed-project-main">
                  <div className="parsed-project-topline">
                    <span className="signal-badge">GitHub</span>
                    <span className="rank">#{startRank + index + 1}</span>
                    <span className="meta-chip">
                      {item.analysisSource === "llm" ? "LLM 结构化解析" : "规则化解析"}
                    </span>
                  </div>
                  <h3>
                    <Link
                      href={`/item/${encodeURIComponent(item.itemId)}`}
                      className="parsed-project-title-link"
                    >
                      {item.title}
                    </Link>
                  </h3>
                  <p className="parsed-project-description">
                    {clampSummary(item.valueProposition || "暂无摘要", 150)}
                  </p>
                  <div className="meta-row">
                    {buildCardMeta(item).map((entry) => (
                      <span className="meta-chip" key={`${item.itemId}:${entry}`}>
                        {entry}
                      </span>
                    ))}
                  </div>
                  <div className="parsed-project-actions">
                    <Link
                      className="home-chat-link home-chat-link-secondary"
                      href={`/item/${encodeURIComponent(item.itemId)}`}
                    >
                      查看解析详情
                    </Link>
                    <a
                      className="meta-chip parsed-source-link"
                      href={item.url}
                      target="_blank"
                      rel="noreferrer noopener"
                    >
                      打开 GitHub 仓库
                    </a>
                  </div>
                </div>
                <div className="parsed-project-side">
                  <p className="parsed-stars-label">Stars</p>
                  <p className="parsed-stars-value">{formatStars(item.stars)}</p>
                  <p className="parsed-sync-note">解析缓存：{formatDate(item.cachedAt)}</p>
                </div>
              </article>
            ))}
          </div>
        </section>
      ) : (
        <Panel title="当前筛选为空">
          <p>没有匹配结果。可以切换项目类型或语言筛选条件。</p>
        </Panel>
      )}

      <Panel title="分页">
        <div className="parsed-pagination-row">
          {hasPrevious ? (
            <Link
              className="meta-chip"
              href={buildQuery({
                page: currentPage - 1,
                language: data.appliedLanguage,
                projectType: data.appliedProjectType
              })}
            >
              上一页
            </Link>
          ) : (
            <span className="meta-chip parsed-pagination-disabled">上一页</span>
          )}
          <span className="meta-chip active-chip" aria-current="page">
            第 {currentPage} / {totalPages} 页
          </span>
          {hasNext ? (
            <Link
              className="meta-chip"
              href={buildQuery({
                page: currentPage + 1,
                language: data.appliedLanguage,
                projectType: data.appliedProjectType
              })}
            >
              下一页
            </Link>
          ) : (
            <span className="meta-chip parsed-pagination-disabled">下一页</span>
          )}
        </div>
      </Panel>
    </SignalDeck>
  );
}
