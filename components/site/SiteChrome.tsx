"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import type { SiteConfig } from "@/lib/site-config";
import { uiStringsFor } from "@/lib/ui-strings";
import { recordPageView } from "@/lib/events";
import { AccountArea } from "@/components/AccountArea";

export function SiteHeader({ config, currentPath }: { config: SiteConfig; currentPath?: string }) {
  const t = uiStringsFor(config.language);
  const [open, setOpen] = useState(false);
  const pathname = usePathname() || "/";
  const path = currentPath || pathname;
  useEffect(() => {
    recordPageView();
  }, [path]);
  const links = config.nav ?? [];
  return (
    <>
    <a className="skip" href="#content">{t.skip}</a>
    <header className="site-header">
      <div className="inner" style={{ width: "100%", padding: 0, margin: 0 }}>
        <Link href="/" className="brand" aria-label={config.brandName}>
          {config.brandLogo ? <img src={config.brandLogo} alt="" width={28} height={28} /> : null}
          <span>{config.brandName}</span>
        </Link>
        <nav className="nav-links" aria-label="Primary">
          {links.map((l) => (
            <Link key={l.href} href={l.href} aria-current={l.href === path ? "page" : undefined}>{l.label}</Link>
          ))}
        </nav>
        <AccountArea />
        <button type="button" className="menu-btn" aria-expanded={open} aria-label={open ? t.menuClose : t.menuOpen} onClick={() => setOpen((v) => !v)}>
          {open ? "✕" : "☰"}
        </button>
      </div>
      {open ? (
        <div className="phone-menu">
          {links.map((l) => (
            <Link key={l.href} href={l.href} onClick={() => setOpen(false)} aria-current={l.href === path ? "page" : undefined}>{l.label}</Link>
          ))}
          <AccountArea layout="list" />
        </div>
      ) : null}
    </header>
    </>
  );
}

export function PageShell({ config, path = "/", children }: { config: SiteConfig; path?: string; children: React.ReactNode }) {
  return (
    <>
      <SiteHeader config={config} currentPath={path} />
      <main id="content" className="page">{children}</main>
      <SiteFooter config={config} />
    </>
  );
}

export function SiteFooter({ config }: { config: SiteConfig }) {
  return (
    <footer className="site-footer">
      <div className="inner">
        {(config.footerGroups ?? []).map((g) => (
          <div key={g.title} className="foot-col">
            <p className="foot-title">{g.title}</p>
            <ul>
              {g.links.map((l) => (
                <li key={l.href}><Link href={l.href}>{l.label}</Link></li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      {config.footerNote ? <div className="inner"><p className="foot-note">{config.footerNote}</p></div> : null}
    </footer>
  );
}
