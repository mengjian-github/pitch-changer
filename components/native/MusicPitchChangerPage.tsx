"use client";

import { Fragment } from "react";
import type { NativeRouteProps } from "./registry";
import { SiteHeader, SiteFooter } from "@/components/site/SiteChrome";
import { Section } from "@/components/Layout";
import { PitchTool } from "./PitchTool";
import { KeyShiftExample } from "./KeyShiftExample";
import { uiStringsFor } from "@/lib/ui-strings";
import { renderCopy } from "@/lib/render-copy";
import type { PageTable } from "@/lib/content";

// Older links and table-of-contents entries point at these section ids; each
// one lands on the current section that carries the same answer.
const SECTION_ANCHORS: Record<string, string[]> = {
  "semitone-reference": ["semitone-table"],
  "same-tonic-major-minor": ["key-change"],
};

export function MusicPitchChangerPage({ config, content, route }: NativeRouteProps) {
  const ui = uiStringsFor(config.language);
  const sections = (content.sections ?? []) as Array<{
    id: string;
    title: string;
    body?: string;
    type?: string;
    steps?: Array<{ title: string; body: string }>;
    items?: Array<{ title?: string; body?: string }>;
    table?: PageTable;
  }>;

  return (
    <>
      <SiteHeader config={config} currentPath={route?.path ?? "/music-pitch-changer/"} />
      <main id="content" className="wine" tabIndex={-1}>
        <section className="stage" id="tool" aria-labelledby="page-title">
          <div className="stage-inner">
            <h1 id="page-title">{content.h1}</h1>
            {content.toolHint ? <p className="below-tool">{renderCopy(content.toolHint)}</p> : null}
            <PitchTool ui={ui} keyEntry />
          </div>
        </section>
        {sections.map((section) => {
          const withAside = ["tool-upload", "worked-example-g-to-f", "same-tonic-major-minor"].includes(section.id);
          const body = (
            <>
              {(SECTION_ANCHORS[section.id] ?? []).map((anchor) => (
                <span key={anchor} id={anchor} className="anchor" aria-hidden="true" />
              ))}
              {section.type === "example" && !withAside ? <KeyShiftExample /> : null}
              {section.body && !section.items ? <BodyParas text={section.body} /> : null}
              {section.steps ? (
                <ol className="steps ss-points">
                  {section.steps.map((step) => (
                    <li key={step.title}>
                      <h3>{step.title}</h3>
                      <p>{renderCopy(step.body)}</p>
                    </li>
                  ))}
                </ol>
              ) : null}
              {section.items ? (
                <ul className="plain-list split-list scan-3">
                  {section.items.map((item, index) => (
                    <li key={item.title ?? index}>
                      {item.title ? <strong>{item.title}</strong> : null}
                      <p>{renderCopy(item.body ?? "")}</p>
                    </li>
                  ))}
                </ul>
              ) : null}
              {section.table ? (
                <div className="ss-scroll">
                  <table className="compare key-chart" aria-label={section.table.caption ?? `${section.title} reference`}>
                    {section.table.caption ? <caption>{section.table.caption}</caption> : null}
                    <thead>
                      <tr>
                        {section.table.columns.map((column) => (
                          <th key={column} scope="col">{column}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {section.table.rows.map((row, rowIndex) => (
                        <tr key={`${section.id}-${rowIndex}`}>
                          {row.cells.map((cell, cellIndex) =>
                            cellIndex === 0 ? (
                              <th key={cellIndex} scope="row">{renderCopy(cell)}</th>
                            ) : (
                              <td key={cellIndex}>{renderCopy(cell)}</td>
                            ),
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}
            </>
          );

          return withAside ? (
            <Section
              key={section.id}
              id={section.id}
              className="band prose-block"
              title={section.title}
              aside={<SectionAside id={section.id} />}
            >
              {body}
            </Section>
          ) : (
            <section key={section.id} id={section.id} className="band prose-block" aria-labelledby={`${section.id}-title`}>
              <div className="band-inner">
                <h2 id={`${section.id}-title`}>{section.title}</h2>
                {body}
              </div>
            </section>
          );
        })}
        {content.faq && content.faq.length > 0 ? (
          <section id="faq" className="band prose-block" aria-labelledby="faq-title">
            <div className="band-inner">
              <span id="harmony" className="anchor" aria-hidden="true" />
              <h2 id="faq-title">{content.faqTitle ?? "Questions"}</h2>
              <div className="faq-list">
                {content.faq.map((item) => (
                  <details key={item.question} className="faq-item">
                    <summary>{item.question}</summary>
                    <div className="faq-a">
                      <p>{renderCopy(item.answer)}</p>
                    </div>
                  </details>
                ))}
              </div>
            </div>
          </section>
        ) : null}
        <div className="band-inner">
          <p className="updated">
            Last updated <time dateTime="2026-12-29">29 December 2026</time>
          </p>
        </div>
        <div className="back-to-tool">
          <p>
            {(content.ctas ?? []).map((cta, index) => (
              <Fragment key={cta.href + cta.label}>
                {index > 0 ? <span className="cta-sep"> · </span> : null}
                <a href={cta.href === "/" ? "#tool" : cta.href}>{cta.label}</a>
              </Fragment>
            ))}
          </p>
        </div>
      </main>
      <SiteFooter config={config} />
    </>
  );
}

function SectionAside({ id }: { id: string }) {
  if (id === "tool-upload") {
    return (
      <table className="key-chart">
        <caption>Local conversion, at a glance</caption>
        <tbody>
          <tr><th scope="row">Processing</th><td>In your browser</td></tr>
          <tr><th scope="row">Tempo</th><td>Unchanged</td></tr>
          <tr><th scope="row">Key detection</th><td>Starts from the filename</td></tr>
          <tr><th scope="row">Export</th><td>MP3 or WAV</td></tr>
        </tbody>
      </table>
    );
  }
  if (id === "worked-example-g-to-f") return <KeyShiftExample />;
  if (id === "same-tonic-major-minor") {
    return (
      <table className="key-chart">
        <caption>Relative major and minor pairs</caption>
        <thead><tr><th scope="col">Major</th><th scope="col">Minor</th></tr></thead>
        <tbody>
          <tr><td>C major</td><td>A minor</td></tr>
          <tr><td>E♭ major</td><td>C minor</td></tr>
        </tbody>
      </table>
    );
  }
  return null;
}

function BodyParas({ text }: { text: string }) {
  const paras = String(text ?? "").split(/\n\n+/).filter(Boolean);
  return (
    <>
      {paras.map((p, index) => (
        <p key={index}>{renderCopy(p)}</p>
      ))}
    </>
  );
}
