"use client";

import { Fragment } from "react";
import type { NativeRouteProps } from "./registry";
import { SiteHeader, SiteFooter } from "@/components/site/SiteChrome";
import { PitchTool } from "./PitchTool";
import { uiStringsFor } from "@/lib/ui-strings";
import { renderCopy } from "@/lib/render-copy";

const SEMITONES: Array<[string, string, string]> = [
  ["+1", "Minor second", "C to C#"],
  ["+2", "Major second", "C to D"],
  ["+3", "Minor third", "C to D#"],
  ["+4", "Major third", "C to E"],
  ["+5", "Perfect fourth", "C to F"],
  ["+7", "Perfect fifth", "C to G"],
  ["+12", "Octave up", "C to C"],
  ["−2", "Major second down", "C to A#"],
  ["−5", "Perfect fourth down", "C to G"],
  ["−12", "Octave down", "C to C"],
];

const ANCHORS: Record<string, string> = {
  "free-online-pitch-changer": "who-uses",
  "free-limits": "limits",
  "three-steps": "how-it-works",
  "semitone-table": "why-this-one",
};

export function HomePage({ content, config, route }: NativeRouteProps) {
  const t = uiStringsFor(config.language);
  const sections = (content.sections ?? []) as Array<{
    id: string;
    title: string;
    body?: string;
    steps?: Array<{ title: string; body: string }>;
    items?: Array<{ title?: string; body?: string; q?: string; a?: string }>;
    qa?: Array<{ q: string; a: string }>;
  }>;

  return (
    <>
      <SiteHeader config={config} currentPath={route.path} />
      <main id="content" className="wine" tabIndex={-1}>
        <section className="stage" id="tool" aria-labelledby="page-title">
          <div className="stage-inner">
            <h1 id="page-title">{content.h1}</h1>
            <PitchTool ui={t} />
            {content.toolDefinition ? <p className="below-tool">{renderCopy(content.toolDefinition)}</p> : null}
            {content.workedExample ? <p className="below-tool">{renderCopy(content.workedExample)}</p> : null}
            {content.heroText ? <p className="lede">{renderCopy(content.heroText)}</p> : null}
            <nav className="on-this-page" aria-label="On this page">
              <a href="#who-uses">Who uses it</a>
              <a href="#how-it-works">How it works</a>
              <a href="#why-this-one">Why this one</a>
              <a href="#limits">What to expect</a>
            </nav>
            {content.limitsNote ? <p className="below-tool">{renderCopy(content.limitsNote)}</p> : null}
          </div>
        </section>
        {sections.map((section) => (
          <section key={section.id} id={section.id} className="band" aria-labelledby={`${section.id}-title`}>
            <div className="band-inner">
              {ANCHORS[section.id] ? <span id={ANCHORS[section.id]} className="anchor" aria-hidden="true" /> : null}
              <h2 id={`${section.id}-title`}>{section.title}</h2>
              {section.body && !section.items ? <BodyParas text={section.body} /> : null}
              {section.id === "no-upload" ? (
                <figure className="no-upload-flow">
                  <div className="flow-steps" role="img" aria-label="Your browser decodes the audio, shifts the key and encodes the saved file; no server is involved">
                    <span className="flow-box">Your browser</span>
                    <span className="flow-arrow" aria-hidden="true">→</span>
                    <span className="flow-box">decode → shift key → encode</span>
                    <span className="flow-arrow" aria-hidden="true">→</span>
                    <span className="flow-box">saved file</span>
                  </div>
                  <figcaption className="flow-none">No server, no upload: nothing leaves this device.</figcaption>
                </figure>
              ) : null}
              {section.id === "semitone-table" ? (
                <div className="ss-scroll">
                <table className="key-chart">
                  <caption>Semitone chart: what each slider step does, starting from C</caption>
                  <thead>
                    <tr><th>Semitones</th><th>Interval</th><th>From C</th></tr>
                  </thead>
                  <tbody>
                    {SEMITONES.map((row) => (
                      <tr key={row[0]}>
                        <td>{row[0]}</td>
                        <td>{row[1]}</td>
                        <td>{row[2]}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                </div>
              ) : null}
              {section.id === "why-this-one" ? (
                <div className="listen-compare" role="group" aria-label="Before and after">
                  <div>
                    <h3>Before</h3>
                    <p>Original key. Original speed. Original length.</p>
                  </div>
                  <div>
                    <h3>After</h3>
                    <p>New key from the slider. Same speed. Same length. The file stays on this device.</p>
                  </div>
                </div>
              ) : null}
              {section.id === "pitch-only" ? (
                <figure className="no-upload-flow">
                  <div className="flow-steps" role="img" aria-label="With the shift applied, the key moves while the tempo and the length stay exactly as they were">
                    <span className="flow-box">Key: moves ±12</span>
                    <span className="flow-arrow" aria-hidden="true">→</span>
                    <span className="flow-box">Tempo: stays</span>
                    <span className="flow-arrow" aria-hidden="true">→</span>
                    <span className="flow-box">Length: stays</span>
                  </div>
                  <figcaption className="flow-none">Only the key moves; the tempo and the length never do.</figcaption>
                </figure>
              ) : null}
              {section.body && section.items ? (
                <>
                  <BodyParas text={section.body} />
                  <ul className="plain-list split-list scan-3">
                    {section.items.map((item, index) => (
                      <li key={item.title ?? item.q ?? index}>
                        {item.title ? <strong>{item.title}</strong> : null}
                        <p>{renderCopy(item.body ?? "")}</p>
                      </li>
                    ))}
                  </ul>
                </>
              ) : null}
              {section.steps ? (
                <ol className="steps">
                  {section.steps.map((step) => (
                    <li key={step.title}>
                      <strong>{step.title}</strong>
                      <p>{renderCopy(step.body)}</p>
                    </li>
                  ))}
                </ol>
              ) : null}
              {section.qa && section.qa.length > 0 ? (
                <div className="faq-list">
                  {section.qa.map((qaItem, index) => (
                    <details key={qaItem.q} className="faq-item" {...(index === 0 ? { open: true } : {})}>
                      <summary>{qaItem.q}</summary>
                      <div className="faq-a">{renderCopy(qaItem.a)}</div>
                    </details>
                  ))}
                </div>
              ) : null}
              {section.items && !section.body ? (
                <ul className="plain-list">
                  {section.items.map((item, index) => (
                    <li key={item.title ?? item.q ?? index}>
                      {item.title ? <strong>{item.title}</strong> : null}
                      {item.q ? <strong>{item.q}</strong> : null}
                      <p>{renderCopy(item.body ?? item.a ?? "")}</p>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          </section>
        ))}
        <div className="band-inner">
          <p className="updated">
            Last updated <time dateTime="2026-12-09">9 December 2026</time>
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
