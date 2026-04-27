export type DiscoveryFailureCode =
  | "missing_api_key"
  | "forbidden"
  | "rate_limited"
  | "upstream_error"
  | "not_found";

export type DiscoveryFailure = {
  code: DiscoveryFailureCode;
  message: string;
  source: "github" | "youtube" | "browser";
};

export type DiscoveryResult<T> = {
  items: T[];
  error: DiscoveryFailure | null;
};

export function mapUpstreamStatus(status: number): DiscoveryFailureCode {
  if (status === 403) {
    return "forbidden";
  }
  if (status === 429) {
    return "rate_limited";
  }
  if (status === 404) {
    return "not_found";
  }
  return "upstream_error";
}

export function makeDiscoveryFailure(
  source: "github" | "youtube" | "browser",
  code: DiscoveryFailureCode
): DiscoveryFailure {
  return {
    source,
    code,
    message: describeDiscoveryFailure(source, code)
  };
}

export function describeDiscoveryFailure(
  source: "github" | "youtube" | "browser",
  code: DiscoveryFailureCode
) {
  const sourceLabel = source === "youtube" ? "YouTube" : source === "github" ? "GitHub" : "Browser";
  if (code === "missing_api_key") {
    return `${sourceLabel} API key 未配置，当前无法加载该来源。`;
  }
  if (code === "forbidden") {
    return `${sourceLabel} 暂时拒绝请求（403），请检查 key、权限或配额。`;
  }
  if (code === "rate_limited") {
    return `${sourceLabel} 当前已触发限流，请稍后重试。`;
  }
  if (code === "not_found") {
    return `${sourceLabel} 当前没有找到对应内容。`;
  }
  return `${sourceLabel} 当前不可用，请稍后重试。`;
}
