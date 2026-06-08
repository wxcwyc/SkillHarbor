import type { ReactNode } from "react";
import "./globals.css";
import { AppNav } from "../src/ui/app-nav";

type RootLayoutProps = {
  children: ReactNode;
};

export default function RootLayout({ children }: RootLayoutProps) {
  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <body suppressHydrationWarning>
        <div className="app-shell">
          <AppNav />
          <main className="shell">{children}</main>
        </div>
      </body>
    </html>
  );
}
