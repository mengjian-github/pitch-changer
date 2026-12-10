import { PageShell } from "@/components/site/SiteChrome";
import type { PageContent } from "@/lib/content";
import { renderCopy } from "@/lib/render-copy";
import type { SiteConfig } from "@/lib/site-config";

export function LegalPage({ config, page, path }: { config: SiteConfig; page: PageContent; path: string }) {
  return (
    <PageShell config={config} path={path}>
      <section className="page-head">
        <h1>{page.h1}</h1>
        {page.heroText ? <p className="lede">{page.heroText}</p> : null}
        {path === "/privacy/" ? (
          <figure className="media">
            <img src="/images/piano-bench-note.png" alt="Piano bench with a handwritten note" width={880} height={586} />
          </figure>
        ) : null}
      </section>
      {(page.sections ?? []).map((section) => (
        <section key={section.id} id={section.id} className="prose-block">
          <h2>{section.title}</h2>
          {section.body ? section.body.split("\n\n").map((paragraph) => <p key={paragraph.slice(0, 48)}>{renderCopy(paragraph)}</p>) : null}
          {section.items?.map((item) => (
            <div key={item.title} className="item">
              <h3>{item.title}</h3>
              <p>{renderCopy(item.body)}</p>
            </div>
          ))}
        </section>
      ))}
    </PageShell>
  );
}
