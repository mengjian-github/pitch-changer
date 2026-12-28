import { PageShell } from "@/components/site/SiteChrome";
import { PitchTool } from "./PitchTool";
import { uiStringsFor } from "@/lib/ui-strings";
import type { PageTable } from "@/lib/content";
import type { NativeRouteProps } from "./registry";

// Older links and table-of-contents entries point at these section ids; each one
// lands on the current section that carries the same answer.
const SECTION_ANCHORS: Record<string, string[]> = {
  "vocal-range": ["common-shifts"],
  "target-key": ["how"],
  "tempo-unchanged": ["no-chipmunk"],
  "formats-export": ["export"],
  faq: ["harmony"],
};

export function VocalPitchChangerPage({ config, content }: NativeRouteProps) {
  const ui = uiStringsFor(config.language);
  const sections = (content.sections ?? []) as Array<{
    id: string;
    title: string;
    body?: string;
    items?: Array<{ title?: string; body?: string }>;
    table?: { caption?: string; columns: string[]; rows: Array<string[] | PageTable["rows"][number]> };
  }>;

  return (
    <PageShell config={config} path="/vocal-pitch-changer/">
      <h1>{content.h1}</h1>
      <section id="tool" aria-label={content.h1}>
        <PitchTool ui={ui} />
      </section>
      {content.toolHandoff ? <p className="lede">{renderCopy(content.toolHandoff)}</p> : null}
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
      {sections.map((section) => (
          <section key={section.id} id={section.id === "target-key" ? "target-key-guide" : section.id} className="prose-block">
            {(SECTION_ANCHORS[section.id] ?? []).map((anchor) => (
              <span key={anchor} id={anchor} className="section-anchor" aria-hidden="true" />
            ))}
            <h2>{section.title}</h2>
            {section.items ? (
              <ul className="plain-list scan-3">
                {section.items.map((item) => (
                  <li key={item.title}>
                    <strong>{item.title}</strong>
                    {(() => {
                      const body = item.body ?? "";
                      const cut = body.indexOf(". ");
                      const lead = cut === -1 ? body : body.slice(0, cut + 1);
                      const rest = cut === -1 ? "" : body.slice(cut + 2);
                      return (
                        <>
                          <p className="fact-lead">{renderCopy(lead)}</p>
                          {rest ? <p>{renderCopy(rest)}</p> : null}
                        </>
                      );
                    })()}
                  </li>
                ))}
              </ul>
            ) : null}
            {section.body ? <p>{renderCopy(section.body)}</p> : null}
            {section.table ? (
              <div className="ss-scroll">
                <table
                  className="compare key-chart"
                  aria-label={section.table.caption ?? `${section.title} comparison`}
                >
                  {section.table.caption ? <caption>{section.table.caption}</caption> : null}
                  <thead>
                    <tr>
                      {section.table.columns.map((column) => (
                        <th key={column} scope="col">{column}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {section.table.rows.map((row, rowIndex) => {
                      const cells: string[] = Array.isArray(row) ? row : row.cells;
                      return (
                      <tr key={`${section.id}-${rowIndex}`}>
                        {cells.map((cell, cellIndex) => cellIndex === 0 ? (
                          <th key={cellIndex} scope="row">{renderCopy(cell)}</th>
                        ) : (
                          <td key={cellIndex}>{renderCopy(cell)}</td>
                        ))}
                      </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : null}
          </section>
        ))}
        {content.faq && content.faq.length > 0 ? (
          <section id="faq" className="prose-block">
            {(SECTION_ANCHORS.faq ?? []).map((anchor) => (
              <span key={anchor} id={anchor} className="section-anchor" aria-hidden="true" />
            ))}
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
        ) : null}
        <section className="back-to-tool" aria-label="Back to the tool">
          <p>Ready to hear it on your own vocal? The tool is at the top of this page.</p>
          <a href="#pitch-tool">Choose a song</a>
        </section>
        <p className="updated">
          Last updated <time dateTime="2026-12-15">15 December 2026</time>
        </p>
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
