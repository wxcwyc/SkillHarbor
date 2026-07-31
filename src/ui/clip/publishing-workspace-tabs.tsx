import Link from "next/link";
import React from "react";

import styles from "./publishing-workspace.module.css";

type Props = {
  active: "publications" | "insights";
};

export function PublishingWorkspaceTabs({ active }: Props) {
  return (
    <div className={styles.tabs} aria-label="发布运营视图">
      <Link
        href="/clip/publications"
        className={active === "publications" ? styles.tabActive : styles.tab}
        aria-current={active === "publications" ? "page" : undefined}
      >
        数据监控
      </Link>
      <Link
        href="/clip/insights"
        className={active === "insights" ? styles.tabActive : styles.tab}
        aria-current={active === "insights" ? "page" : undefined}
      >
        策略洞察
      </Link>
    </div>
  );
}
