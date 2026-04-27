import React, { type ReactNode } from "react";
import Link from "next/link";

type SignalDeckProps = {
  eyebrow: string;
  title: string;
  lede: string;
  children?: ReactNode;
};

export function SignalDeck({
  eyebrow,
  title,
  lede,
  children
}: SignalDeckProps) {
  return (
    <div className="deck">
      <header className="masthead">
        <span className="eyebrow">{eyebrow}</span>
        <h1>{title}</h1>
        <p className="lede">{lede}</p>
      </header>
      {children}
    </div>
  );
}

type SignalCardProps = {
  badge: string;
  rank?: string;
  title: string;
  summary: string;
  reason: string;
  meta?: string[];
  href?: string;
  external?: boolean;
  compact?: boolean;
};

export function SignalCard({
  badge,
  rank,
  title,
  summary,
  reason,
  meta = [],
  href,
  external = false,
  compact = false
}: SignalCardProps) {
  const cardClassName = compact ? "signal-card signal-card-compact" : "signal-card";
  const linkClassName = compact ? "signal-link signal-link-compact" : "signal-link";
  const metaContent =
    meta.length > 0 ? (
      <div className="meta-row">
        {meta.map((entry) => (
          <span className="meta-chip" key={entry}>
            {entry}
          </span>
        ))}
      </div>
    ) : null;
  const content = (
    <>
      <div className="signal-top">
        <span className="signal-badge">{badge}</span>
        {rank ? <span className="rank">{rank}</span> : null}
      </div>
      <h3>{title}</h3>
      {compact ? metaContent : null}
      {summary ? <p>{summary}</p> : null}
      {reason ? <p className="reason">{reason}</p> : null}
      {compact ? null : metaContent}
    </>
  );

  if (href) {
    if (external) {
      return (
        <article className={cardClassName}>
          <a className={linkClassName} href={href} target="_blank" rel="noreferrer noopener">
            {content}
          </a>
        </article>
      );
    }

    return (
      <article className={cardClassName}>
        <Link className={linkClassName} href={href}>
          {content}
        </Link>
      </article>
    );
  }

  return <article className={cardClassName}>{content}</article>;
}

type PanelProps = {
  title: string;
  children: ReactNode;
};

export function Panel({ title, children }: PanelProps) {
  return (
    <section className="panel">
      <h3>{title}</h3>
      {children}
    </section>
  );
}
