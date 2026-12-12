import { PageShell } from "@/components/site/SiteChrome";
import type { NativeRouteProps } from "./registry";

export function MusicPitchChangerPage({ config, content }: NativeRouteProps) {
  const sections = (content.sections ?? []) as Array<{
    id: string;
    title: string;
    body?: string;
    type?: string;
    steps?: Array<{ title: string; body: string }>;
    items?: Array<{ title?: string; body?: string }>;
  }>;

  return (
    <PageShell config={config} path="/music-pitch-changer/">
      <section className="page-head">
        <h1>{content.h1}</h1>
        {content.heroText ? <p className="lede">{renderCopy(content.heroText)}</p> : null}
        {content.ctas?.length ? (
          <p className="cta-row">
            {content.ctas.map((cta, index) => (
              <span key={cta.href + cta.label}>
                {index > 0 ? " · " : null}
                <a href={cta.href}>{cta.label}</a>
              </span>
            ))}
          </p>
        ) : null}
      </section>
      {sections.map((section) => {
        if (section.type === "faq") {
          return content.faq && content.faq.length > 0 ? (
            <section key={section.id} id="faq" className="prose-block">
              <h2>{content.faqTitle ?? "Questions"}</h2>
              {content.faq.map((item) => (
                <div key={item.question} className="faq-list">
                  <details className="faq-item">
                    <summary>{item.question}</summary>
                    <div className="faq-a">
                      <p>{renderCopy(item.answer)}</p>
                    </div>
                  </details>
                </div>
              ))}
            </section>
          ) : null;
        }
        return (
        <section key={section.id} id={section.id} className="prose-block">
          <h2>{section.title}</h2>
          {section.steps ? (
            <ol className="steps scan">
              {section.steps.map((step) => (
                <li key={step.title}>
                  <strong>{step.title}</strong>
                  <p>{renderCopy(step.body)}</p>
                </li>
              ))}
            </ol>
          ) : null}
          {section.items ? (
            <ul className="plain-list">
              {section.items.map((item) => (
                <li key={item.title}>
                  <strong>{item.title}</strong>
                  <p>{renderCopy(item.body ?? "")}</p>
                </li>
              ))}
            </ul>
          ) : null}
          {section.body ? <p>{renderCopy(section.body)}</p> : null}
        </section>
        );
      })}
    </PageShell>
  );
}

function renderCopy(value: string) {
  const text = String(value ?? "");
  const chunks = text.split(/(\*\*[^*]+\*\*|\[[^\]]+\]\([^)\s]+\))/g);
  return chunks.map((chunk, index) => {
    const bold = /^\*\*([^*]+)\*\*$/.exec(chunk);
    if (bold) return <strong key={index}>{bold[1]}</strong>;
    const link = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(chunk);
    if (!link) return chunk;
    const label = link[1];
    const href = link[2];
    return <a key={index} href={href} data-prose-link="">{label}</a>;
  });
}
