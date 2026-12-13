"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Header, Brand } from "@/components/Layout";
import type { SiteConfig } from "@/lib/site-config";
import { uiStringsFor } from "@/lib/ui-strings";
import { AccountArea } from "@/components/AccountArea";

export function SiteHeader({ config, currentPath }: { config: SiteConfig; currentPath?: string }) {
  const t = uiStringsFor(config.language);
  const pathname = usePathname() || "/";
  const path = currentPath || pathname;
  const links = config.nav ?? [];
  return (
    <>
      <a className="skip" href="#content">{t.skip}</a>
      <Header
        brand={<Brand name={config.brandName} logo={config.brandLogo ? <img src={config.brandLogo} alt="" width={28} height={28} /> : undefined} />}
        links={links.map((l) => (
          <Link key={l.href} href={l.href} aria-current={l.href === path ? "page" : undefined}>{l.label}</Link>
        ))}
        actions={<AccountArea />}
        menuLabel={t.menuOpen}
      />
    </>
  );
}

export function PageShell({ config, path = "/", children }: { config: SiteConfig; path?: string; children: React.ReactNode }) {
  return (
    <>
      <SiteHeader config={config} currentPath={path} />
      <main id="content" className="page" tabIndex={-1}>{children}</main>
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
