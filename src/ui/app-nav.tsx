"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import React from "react";

const NAV_ITEMS = [
  { href: "/", label: "首页" },
  { href: "/clip", label: "剪辑" },
  { href: "/clip/library", label: "素材库" },
  { href: "/clip/publications", label: "发布运营" },
  { href: "/search", label: "搜索" },
  { href: "/projects", label: "解析项目库" },
  { href: "/chat", label: "Chat" },
  { href: "/admin/model", label: "模型" },
  { href: "/admin/sources", label: "来源" },
  { href: "/admin/runs", label: "运行" }
] as const;

function isActive(pathname: string, href: string) {
  if (href === "/") {
    return pathname === "/";
  }
  if (href === "/clip") {
    return pathname === "/clip" || (
      pathname.startsWith("/clip/")
      && !pathname.startsWith("/clip/library")
      && !pathname.startsWith("/clip/publications")
      && !pathname.startsWith("/clip/insights")
    );
  }
  if (href === "/clip/publications") {
    return pathname.startsWith("/clip/publications")
      || pathname.startsWith("/clip/insights");
  }

  return pathname === href || pathname.startsWith(`${href}/`);
}

export function AppNav() {
  const pathname = usePathname();

  return (
    <header className="app-nav-shell">
      <div className="app-nav-inner">
        <Link href="/" className="app-nav-brand">
          SkillHarbor
        </Link>
        <nav className="app-nav-links" aria-label="主导航">
          {NAV_ITEMS.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className={isActive(pathname, item.href) ? "app-nav-link active" : "app-nav-link"}
            >
              {item.label}
            </Link>
          ))}
        </nav>
      </div>
    </header>
  );
}
